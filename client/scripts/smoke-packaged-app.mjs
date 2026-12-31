// 真实打包产物后台冷启动烟测：纯黑盒启动四端真实产物，核验 G1–G4 四重客观门禁。
// 零生产代码侵入、零新增依赖（仅 node:*），所有平台逻辑均可在本地以模拟子进程单测。
import {execFile, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const execFileAsync = promisify(execFile);

export const SEVERE_LOG_PATTERNS = Object.freeze([
  'EXCEPTION CAUGHT BY',
  'RenderFlex overflowed',
  'Unhandled Exception',
  'Failed to load dynamic library',
  'UnsatisfiedLinkError',
  'panicked at',
  'Fatal error',
]);

export const ANDROID_SEVERE_LOG_PATTERNS = Object.freeze([
  'FATAL EXCEPTION',
  'ANR in',
]);

export const LINUX_APP_DATA_IDS = Object.freeze([
  'dev.groundgrounder.yggdrasill_client',
  'yggdrasill_client',
]);

export const BUNDLED_WORLD_IDS = Object.freeze([
  'camelot-bundled',
  'sanguo-bundled',
]);

export const WINDOWS_APP_DATA_SEGMENTS = Object.freeze([
  ['dev.groundgrounder', 'Yggdrasill'],
  ['dev.groundgrounder', 'yggdrasill_client'],
]);

export const MACOS_APP_DATA_BUNDLE_ID = 'dev.groundgrounder.yggdrasillClient';

export const ANDROID_PACKAGE = 'dev.groundgrounder.yggdrasill_client';
export const ANDROID_COMPONENT = 'dev.groundgrounder.yggdrasill_client/.MainActivity';

export const DEFAULT_CI_MAX_IDLE_CPU = 15;
export const DEFAULT_LOCAL_MAX_IDLE_CPU = 10;
export const DEFAULT_MAX_RSS_MB = 650;
export const DEFAULT_BOOT_MS = 8000;
export const DEFAULT_SAMPLE_SECONDS = 6;
export const DEFAULT_EXIT_TIMEOUT_MS = 5000;
export const MAX_TAIL_RSS_GROWTH_MB = 50;
const ADAPTIVE_BOOT_POLL_MS = 250;
const G2_DIAGNOSTIC_LOG_LIMIT = 500;

const USAGE = `Usage: node client/scripts/smoke-packaged-app.mjs --platform <macos|linux|windows|android> --app <path> [options]

Options:
  --platform <name>        Target platform: macos, linux, windows, or android (required)
  --app <path>             Packaged artifact: .app bundle, bundle binary, .exe, or .apk (required)
  --boot-ms <ms>           Cold-start survival window before sampling (default ${DEFAULT_BOOT_MS})
  --sample-seconds <sec>   Idle CPU/RSS sampling duration (default ${DEFAULT_SAMPLE_SECONDS})
  --max-idle-cpu <pct>     Tail median CPU threshold (default CI ${DEFAULT_CI_MAX_IDLE_CPU} / local ${DEFAULT_LOCAL_MAX_IDLE_CPU})
  --max-rss-mb <mb>        Peak RSS threshold (default ${DEFAULT_MAX_RSS_MB})
  --exit-timeout-ms <ms>   Graceful shutdown timeout (default ${DEFAULT_EXIT_TIMEOUT_MS})
  --cleanup-fresh-appdata  Remove app data dir only when it did not exist before launch
  --json                   Print machine-readable JSON report to stdout
  -h, --help               Show this help message`;

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
}

function roundNumber(value, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function isCiEnv(env) {
  if (!env) return false;
  if (env.GITHUB_ACTIONS === 'true') return true;
  if (env.CI === undefined || env.CI === null) return false;
  const normalized = String(env.CI).trim().toLowerCase();
  return normalized !== '' && normalized !== '0' && normalized !== 'false';
}

function parsePositiveNumber(name, raw, {integer = false, allowZero = false} = {}) {
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value)) throw new UsageError(`${name} must be a number`);
  if (integer && !Number.isInteger(value)) throw new UsageError(`${name} must be an integer`);
  if (allowZero ? value < 0 : value <= 0) {
    throw new UsageError(`${name} must be ${allowZero ? 'non-negative' : 'positive'}`);
  }
  return value;
}

export function normalizeOptions(input = {}) {
  const env = input.env ?? process.env;
  const ci = input.ci === undefined ? isCiEnv(env) : Boolean(input.ci);
  const options = {
    platform: input.platform,
    app: input.app,
    bootMs: input.bootMs === undefined ? DEFAULT_BOOT_MS : parsePositiveNumber('--boot-ms', input.bootMs, {integer: true}),
    sampleSeconds: input.sampleSeconds === undefined ? DEFAULT_SAMPLE_SECONDS : parsePositiveNumber('--sample-seconds', input.sampleSeconds),
    maxIdleCpu: input.maxIdleCpu === undefined
      ? (ci ? DEFAULT_CI_MAX_IDLE_CPU : DEFAULT_LOCAL_MAX_IDLE_CPU)
      : parsePositiveNumber('--max-idle-cpu', input.maxIdleCpu, {allowZero: true}),
    maxRssMb: input.maxRssMb === undefined ? DEFAULT_MAX_RSS_MB : parsePositiveNumber('--max-rss-mb', input.maxRssMb),
    exitTimeoutMs: input.exitTimeoutMs === undefined
      ? DEFAULT_EXIT_TIMEOUT_MS
      : parsePositiveNumber('--exit-timeout-ms', input.exitTimeoutMs, {integer: true}),
    cleanupFreshAppdata: Boolean(input.cleanupFreshAppdata),
    json: Boolean(input.json),
    ci,
    workDir: input.workDir ?? null,
  };
  if (!['macos', 'linux', 'windows', 'android'].includes(options.platform)) {
    throw new UsageError('--platform must be one of: macos, linux, windows, android');
  }
  if (typeof options.app !== 'string' || options.app.trim() === '') {
    throw new UsageError('--app is required');
  }
  if (options.workDir !== null && typeof options.workDir !== 'string') {
    throw new UsageError('workDir must be a path string');
  }
  options.app = path.resolve(options.app);
  if (options.workDir !== null) options.workDir = path.resolve(options.workDir);
  return options;
}

export function parseArgs(argv = process.argv.slice(2), env = process.env) {
  const raw = {};
  const args = [...argv];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '-h' || token === '--help') {
      raw.help = true;
      continue;
    }
    if (!token.startsWith('--')) throw new UsageError(`Unexpected argument: ${token}`);
    const eq = token.indexOf('=');
    const name = eq >= 0 ? token.slice(0, eq) : token;
    const inline = eq >= 0 ? token.slice(eq + 1) : undefined;
    const takeValue = () => {
      if (inline !== undefined) return inline;
      if (i + 1 >= args.length) throw new UsageError(`Missing value for ${name}`);
      i += 1;
      return args[i];
    };
    switch (name) {
      case '--platform':
        raw.platform = takeValue();
        break;
      case '--app':
        raw.app = takeValue();
        break;
      case '--boot-ms':
        raw.bootMs = takeValue();
        break;
      case '--sample-seconds':
        raw.sampleSeconds = takeValue();
        break;
      case '--max-idle-cpu':
        raw.maxIdleCpu = takeValue();
        break;
      case '--max-rss-mb':
        raw.maxRssMb = takeValue();
        break;
      case '--exit-timeout-ms':
        raw.exitTimeoutMs = takeValue();
        break;
      case '--json':
        if (inline !== undefined) throw new UsageError(`${name} does not take a value`);
        raw.json = true;
        break;
      case '--cleanup-fresh-appdata':
        if (inline !== undefined) throw new UsageError(`${name} does not take a value`);
        raw.cleanupFreshAppdata = true;
        break;
      default:
        throw new UsageError(`Unknown option: ${name}`);
    }
  }
  if (raw.help) return {help: true};
  return normalizeOptions({...raw, env});
}

export function median(values) {
  const numbers = [...values].filter(value => typeof value === 'number' && Number.isFinite(value)).sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  const mid = Math.floor(numbers.length / 2);
  return numbers.length % 2 === 0 ? (numbers[mid - 1] + numbers[mid]) / 2 : numbers[mid];
}

export function severePatternsFor(platform) {
  return platform === 'android'
    ? [...SEVERE_LOG_PATTERNS, ...ANDROID_SEVERE_LOG_PATTERNS]
    : [...SEVERE_LOG_PATTERNS];
}

export function findSevereLogMatches(text, platform) {
  const patterns = severePatternsFor(platform);
  const matches = [];
  const lines = String(text ?? '').split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const pattern of patterns) {
      if (line.includes(pattern)) {
        matches.push({
          pattern,
          line: index + 1,
          excerpt: line.slice(0, 240),
        });
      }
    }
  }
  return matches;
}

export function evaluateG1(input = {}) {
  const launched = input.launched === true;
  const launchError = input.launchError ?? null;
  const exitedEarly = input.exitedEarly === true;
  const aliveAtBoot = input.aliveAtBoot === true;
  const exitCode = input.exitCode ?? null;
  const signal = input.signal ?? null;
  const errors = [];
  if (!launched) errors.push(launchError ? `launch failed: ${launchError}` : 'application process was not launched');
  if (launched && exitedEarly) errors.push('process exited before the boot window completed');
  if (launched && !aliveAtBoot) errors.push('process was not alive at the end of the boot window');
  if (launched && signal) errors.push(`process terminated by signal ${signal}`);
  const pass = launched && !launchError && !exitedEarly && aliveAtBoot && !signal;
  return {
    pass,
    launched,
    launchError,
    exitedEarly,
    aliveAtBoot,
    bootMs: input.bootMs ?? null,
    bootElapsedMs: input.bootElapsedMs ?? null,
    pid: input.pid ?? null,
    exitCode,
    signal,
    errors,
  };
}

export function evaluateG2(input = {}) {
  const mode = input.mode ?? 'fresh';
  const errors = [...(input.errors ?? [])];

  if (mode === 'unsupported') {
    return {
      pass: true,
      skipped: true,
      mode,
      reason: input.reason ?? 'G2 is record-only on this platform',
      dataDir: input.dataDir ?? null,
      errors: [],
    };
  }

  if (mode === 'existing-readonly') {
    const readable = input.readable === true;
    const preservedExisting = input.preservedExisting !== false;
    if (!readable) errors.push('pre-existing app data directory is not readable');
    if (!preservedExisting) errors.push('pre-existing app data entries were not preserved');
    return {
      pass: readable && preservedExisting,
      skipped: true,
      mode,
      reason: input.reason ?? 'app data directory already existed before launch; preserved existing user data and skipped fresh-write assertion',
      dataDir: input.dataDir ?? null,
      readable,
      preservedExisting,
      settingsExists: input.settingsExists ?? null,
      metaExists: input.metaExists ?? null,
      metaValidJson: input.metaValidJson ?? null,
      bundledWorldId: input.bundledWorldId ?? null,
      existingFileHashesUnchanged: input.existingFileHashesUnchanged ?? null,
      errors,
    };
  }

  if (mode !== 'fresh') {
    return {pass: false, skipped: false, mode, dataDir: input.dataDir ?? null, errors: [...errors, `unknown G2 mode: ${mode}`]};
  }

  const readable = input.readable === true;
  const settingsExists = input.settingsExists === true;
  const metaExists = input.metaExists === true;
  const settingsValidJson = input.settingsValidJson === true;
  const metaValidJson = input.metaValidJson === true;
  const bundledWorldId = input.bundledWorldId ?? null;
  const bundledWorldMetaLabel = BUNDLED_WORLD_IDS.map(id => `worlds/${id}/meta.json`).join(' or ');
  if (!readable) errors.push('app data directory is not readable');
  if (!settingsExists) errors.push('settings.json was not created during boot');
  if (!metaExists) errors.push(`${bundledWorldMetaLabel} was not created during boot`);
  if (settingsExists && !settingsValidJson) errors.push('settings.json is not valid JSON');
  if (metaExists && !metaValidJson) errors.push(`${bundledWorldMetaLabel} is not valid JSON`);
  const pass = readable && settingsExists && metaExists && settingsValidJson && metaValidJson;
  return {
    pass,
    skipped: false,
    mode,
    dataDir: input.dataDir ?? null,
    readable,
    settingsExists,
    metaExists,
    settingsValidJson,
    metaValidJson,
    bundledWorldId,
    errors,
  };
}

export function evaluateG3(input = {}) {
  const maxIdleCpu = input.maxIdleCpu;
  const maxRssMb = input.maxRssMb;
  const samples = Array.isArray(input.samples) ? input.samples : [];
  const errors = [];
  if (samples.length < 2) {
    return {
      pass: false,
      samples,
      tailCount: 0,
      tailCpuMedian: null,
      maxRssMbObserved: null,
      tailRssGrowthMb: null,
      maxIdleCpu,
      maxRssMb,
      errors: ['insufficient CPU/RSS samples'],
    };
  }
  const tailCount = Math.ceil(samples.length / 2);
  const tail = samples.slice(samples.length - tailCount);
  const tailCpuMedian = median(tail.map(sample => sample?.cpuPercent));
  const rssValuesMb = samples
    .map(sample => (typeof sample?.rssKb === 'number' && Number.isFinite(sample.rssKb) ? sample.rssKb / 1024 : null));
  const observedRss = rssValuesMb.filter(value => typeof value === 'number' && Number.isFinite(value));
  const maxRssMbObserved = observedRss.length > 0 ? Math.max(...observedRss) : null;
  const tailRss = tail
    .map(sample => (typeof sample?.rssKb === 'number' && Number.isFinite(sample.rssKb) ? sample.rssKb / 1024 : null))
    .filter(value => value !== null);
  const tailRssGrowthMb = tailRss.length === tail.length && tail.length > 0
    ? tailRss[tail.length - 1] - tailRss[0]
    : null;
  const cpuOk = tailCpuMedian !== null && tailCpuMedian <= maxIdleCpu;
  const rssOk = maxRssMbObserved !== null && maxRssMbObserved < maxRssMb;
  const growthOk = tailRssGrowthMb !== null && tailRssGrowthMb < MAX_TAIL_RSS_GROWTH_MB;
  if (!cpuOk) errors.push(`tail CPU median ${tailCpuMedian ?? 'n/a'}% exceeds ${maxIdleCpu}%`);
  if (!rssOk) errors.push(`peak RSS ${maxRssMbObserved ?? 'n/a'} MB exceeds ${maxRssMb} MB`);
  if (!growthOk) errors.push(`tail RSS growth ${tailRssGrowthMb ?? 'n/a'} MB is not below ${MAX_TAIL_RSS_GROWTH_MB} MB or could not be measured`);
  return {
    pass: cpuOk && rssOk && growthOk,
    samples,
    tailCount,
    tailCpuMedian: roundNumber(tailCpuMedian),
    maxRssMbObserved: roundNumber(maxRssMbObserved),
    tailRssGrowthMb: roundNumber(tailRssGrowthMb),
    maxIdleCpu,
    maxRssMb,
    maxTailRssGrowthMb: MAX_TAIL_RSS_GROWTH_MB,
    errors,
  };
}

export function evaluateG4(input = {}) {
  const exit = input.exit ?? {};
  const matches = findSevereLogMatches(input.logText ?? '', input.platform);
  const crashCheckError = input.crashCheckError ?? null;
  const crashCount = typeof input.crashReportNewCount === 'number' && Number.isFinite(input.crashReportNewCount)
    ? input.crashReportNewCount
    : null;
  const errors = [];
  if (matches.length > 0) errors.push(`captured ${matches.length} severe log warning(s)`);
  if (crashCheckError) errors.push(`crash report check failed: ${crashCheckError}`);
  else if (crashCount === null) errors.push('crash report count was not measured');
  else if (crashCount > 0) errors.push(`detected ${crashCount} new crash report(s)`);
  if (exit.exitedBeforeRequest === true) errors.push('process exited before graceful shutdown was requested');
  if (exit.requested !== true) errors.push('graceful shutdown was not requested');
  if (exit.exitedWithinTimeout !== true) errors.push('process did not exit within the graceful shutdown timeout');
  if (exit.forcedKill === true) errors.push('process required a forced kill');
  const pass = matches.length === 0
    && !crashCheckError
    && crashCount === 0
    && exit.requested === true
    && exit.exitedBeforeRequest !== true
    && exit.exitedWithinTimeout === true
    && exit.forcedKill !== true;
  return {
    pass,
    severeMatches: matches,
    crashReportNewCount: crashCount,
    crashCheckError,
    exit: {
      requested: exit.requested === true,
      exitedBeforeRequest: exit.exitedBeforeRequest === true,
      exitedWithinTimeout: exit.exitedWithinTimeout === true,
      forcedKill: exit.forcedKill === true,
      exitCode: exit.exitCode ?? null,
      signal: exit.signal ?? null,
    },
    errors,
  };
}

export function resolveBundledMcpPath(platform, appPath) {
  if (!appPath) return null;
  switch (platform) {
    case 'macos':
      return path.join(appPath, 'Contents', 'Helpers', 'yggdrasill-mcp');
    case 'linux':
      return path.join(path.dirname(appPath), 'yggdrasill-mcp');
    case 'windows':
      return path.join(path.dirname(appPath), 'yggdrasill-mcp.exe');
    default:
      return null;
  }
}

export async function verifyBundledMcpVersion(platform, appPath, {runFile = execFileAsync} = {}) {
  const mcpPath = resolveBundledMcpPath(platform, appPath);
  if (!mcpPath) {
    return {present: false, pass: true, skipped: true, path: null, version: null, error: null};
  }
  let stat = null;
  try {
    stat = await fsp.stat(mcpPath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return {present: false, pass: true, skipped: true, path: mcpPath, version: null, error: null};
    }
    return {present: true, pass: false, skipped: false, path: mcpPath, version: null, error: error?.message ?? String(error)};
  }
  if (!stat.isFile()) {
    return {present: true, pass: false, skipped: false, path: mcpPath, version: null, error: 'bundled yggdrasill-mcp path is not a regular file'};
  }
  try {
    const {stdout} = await runFile(mcpPath, ['--version'], {timeout: 10000});
    const version = String(stdout ?? '').trim();
    if (!version) {
      return {present: true, pass: false, skipped: false, path: mcpPath, version: null, error: 'yggdrasill-mcp --version printed empty output'};
    }
    return {present: true, pass: true, skipped: false, path: mcpPath, version, error: null};
  } catch (error) {
    return {
      present: true,
      pass: false,
      skipped: false,
      path: mcpPath,
      version: null,
      error: error?.stderr?.trim?.() || error?.message || String(error),
    };
  }
}

export function formatHumanReport(report) {
  const gateLine = (name, gate, detail) => `${name}: ${gate.pass ? 'PASS' : 'FAIL'}${gate.skipped ? ' (skipped)' : ''} - ${detail}`;
  const lines = [];
  lines.push(`Packaged cold-start smoke test: ${report.ok ? 'PASS' : 'FAIL'} (${report.platform})`);
  lines.push(`app: ${report.app}`);
  lines.push(`duration: ${report.durationMs} ms`);
  const g1 = report.gates.G1;
  lines.push(gateLine('G1 process alive', g1, `pid=${g1.pid ?? 'n/a'} bootMs=${g1.bootMs ?? 'n/a'} exitedEarly=${g1.exitedEarly} aliveAtBoot=${g1.aliveAtBoot}`));
  const g2 = report.gates.G2;
  lines.push(gateLine('G2 cold-start data evidence', g2, `mode=${g2.mode} dataDir=${g2.dataDir ?? 'n/a'}${g2.reason ? ` reason="${g2.reason}"` : ''}`));
  const g3 = report.gates.G3;
  lines.push(gateLine('G3 idle resource convergence', g3, `tailCpuMedian=${g3.tailCpuMedian ?? 'n/a'}% (<= ${g3.maxIdleCpu}%) maxRss=${g3.maxRssMbObserved ?? 'n/a'}MB (< ${g3.maxRssMb}MB) tailRssGrowth=${g3.tailRssGrowthMb ?? 'n/a'}MB (< ${g3.maxTailRssGrowthMb}MB)`));
  const g4 = report.gates.G4;
  lines.push(gateLine('G4 zero severe logs/crash and graceful exit', g4, `severeMatches=${g4.severeMatches.length} newCrashReports=${g4.crashReportNewCount ?? 'n/a'} exitedWithinTimeout=${g4.exit.exitedWithinTimeout} forcedKill=${g4.exit.forcedKill}`));
  if (report.mcp?.present) {
    lines.push(`MCP bundled helper: ${report.mcp.pass ? 'PASS' : 'FAIL'} - ${report.mcp.version ?? report.mcp.error ?? 'n/a'} (${report.mcp.path})`);
  }
  if (Array.isArray(g3.samples)) {
    const compact = g3.samples.map(sample => `${sample.cpuPercent ?? 'n/a'}%/${sample.rssMb ?? 'n/a'}MB`).join(' ');
    lines.push(`samples: ${compact || 'none'}`);
  }
  const errors = [
    ...(report.errors ?? []),
    ...Object.values(report.gates ?? {}).flatMap(gate => gate?.errors ?? []),
  ];
  if (errors.length > 0) {
    lines.push('errors:');
    for (const message of errors) lines.push(`  - ${message}`);
  }
  return lines.join('\n');
}

// ---------- 应用数据目录保护（G2 防毁数据护栏） ----------

export async function probeAppDataGuard(candidates) {
  const states = [];
  for (const dir of candidates) {
    const state = {dir, exists: false, entryCount: 0, entries: null, inspectFailed: false, error: null};
    try {
      const stat = await fsp.stat(dir);
      if (!stat.isDirectory()) {
        state.exists = true;
        state.inspectFailed = true;
        state.error = 'path exists but is not a directory';
      } else {
        state.exists = true;
        state.entries = await fsp.readdir(dir);
        state.entryCount = state.entries.length;
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        state.exists = true;
        state.inspectFailed = true;
        state.error = error?.message ?? String(error);
      }
    }
    states.push(state);
  }
  const preExistingDirExisted = states.some(state => state.exists);
  const preExistingNonEmpty = states.some(state => state.exists && (state.inspectFailed || state.entryCount > 0));
  return {
    candidates: [...candidates],
    states,
    primary: candidates[0],
    preExistingDirExisted,
    preExistingNonEmpty,
  };
}

async function sha256File(file) {
  const buffer = await fsp.readFile(file);
  return createHash('sha256').update(buffer).digest('hex');
}

export async function snapshotAppData(guard) {
  const snapshot = {dirs: [], files: []};
  for (const state of guard.states) {
    if (!state.exists) continue;
    let entries = null;
    try {
      entries = await fsp.readdir(state.dir);
    } catch {
      entries = null;
    }
    snapshot.dirs.push({dir: state.dir, entries});
    const snapshotFiles = ['settings.json', ...BUNDLED_WORLD_IDS.map(id => `worlds/${id}/meta.json`)];
    for (const rel of snapshotFiles) {
      try {
        const hash = await sha256File(path.join(state.dir, rel));
        snapshot.files.push({dir: state.dir, rel, sha256: hash});
      } catch {
        // 文件不存在或不可读时跳过只读快照
      }
    }
  }
  return snapshot;
}

async function fileExistsNonEmpty(file) {
  try {
    const stat = await fsp.stat(file);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

async function findBundledWorldMeta(dir) {
  for (const id of BUNDLED_WORLD_IDS) {
    const metaPath = path.join(dir, 'worlds', id, 'meta.json');
    if (await fileExistsNonEmpty(metaPath)) return {id, metaPath};
  }
  return null;
}

async function isValidJsonFile(file) {
  try {
    JSON.parse(await fsp.readFile(file, 'utf8'));
    return true;
  } catch {
    return false;
  }
}

async function preservedExistingEntries(guard, snapshot) {
  for (const state of guard.states) {
    if (!state.exists) continue;
    try {
      const stat = await fsp.stat(state.dir);
      if (!stat.isDirectory()) return false;
      const current = await fsp.readdir(state.dir);
      const snapshotEntry = snapshot.dirs.find(entry => entry.dir === state.dir);
      if (snapshotEntry && Array.isArray(snapshotEntry.entries)) {
        for (const name of snapshotEntry.entries) {
          if (!current.includes(name)) return false;
        }
      }
    } catch {
      return false;
    }
  }
  return true;
}

async function existingFileHashesUnchanged(snapshot) {
  for (const record of snapshot.files) {
    try {
      const hash = await sha256File(path.join(record.dir, record.rel));
      if (hash !== record.sha256) return false;
    } catch {
      // 启动前存在的文件现在不可读或不存在，按未保持处理
      return false;
    }
  }
  return true;
}

async function pickFreshDataDir(candidates) {
  for (const dir of candidates) {
    if (await fileExistsNonEmpty(path.join(dir, 'settings.json'))) return dir;
  }
  for (const dir of candidates) {
    try {
      const stat = await fsp.stat(dir);
      if (stat.isDirectory()) return dir;
    } catch {
      // 继续尝试下一个候选目录
    }
  }
  return candidates[0];
}

export async function buildG2State(guard, snapshot) {
  if (guard.preExistingNonEmpty) {
    const existing = guard.states.find(state => state.exists) ?? {dir: guard.primary};
    const dir = existing.dir;
    let readable = false;
    const errors = [];
    try {
      await fsp.readdir(dir);
      readable = true;
    } catch (error) {
      errors.push(`pre-existing app data directory is not readable: ${error?.message ?? error}`);
    }
    const settingsExists = await fileExistsNonEmpty(path.join(dir, 'settings.json'));
    const bundled = await findBundledWorldMeta(dir);
    const bundledWorldId = bundled?.id ?? null;
    const metaExists = bundledWorldId !== null;
    const metaValidJson = bundled ? await isValidJsonFile(bundled.metaPath) : false;
    const preserved = await preservedExistingEntries(guard, snapshot);
    const hashesUnchanged = await existingFileHashesUnchanged(snapshot);
    return {
      mode: 'existing-readonly',
      skipped: true,
      reason: 'app data directory already existed before launch; preserved existing user data and skipped fresh-write assertion',
      dataDir: dir,
      readable,
      preservedExisting: preserved,
      settingsExists,
      metaExists,
      metaValidJson,
      bundledWorldId,
      existingFileHashesUnchanged: hashesUnchanged,
      errors,
      cleanupTargetDir: null,
      preExistingDirExisted: guard.preExistingDirExisted,
    };
  }

  const dir = await pickFreshDataDir(guard.candidates);
  let readable = false;
  const errors = [];
  try {
    await fsp.readdir(dir);
    readable = true;
  } catch (error) {
    errors.push(`app data directory is not readable: ${error?.message ?? error}`);
  }
  const settingsPath = path.join(dir, 'settings.json');
  const bundled = await findBundledWorldMeta(dir);
  const bundledWorldId = bundled?.id ?? null;
  const settingsExists = await fileExistsNonEmpty(settingsPath);
  const metaExists = bundledWorldId !== null;
  const settingsValidJson = settingsExists ? await isValidJsonFile(settingsPath) : false;
  const metaValidJson = bundled ? await isValidJsonFile(bundled.metaPath) : false;
  return {
    mode: 'fresh',
    skipped: false,
    dataDir: dir,
    readable,
    settingsExists,
    metaExists,
    settingsValidJson,
    metaValidJson,
    bundledWorldId,
    errors,
    cleanupTargetDir: dir,
    preExistingDirExisted: guard.preExistingDirExisted,
  };
}

async function prepareDataGuard(candidates) {
  const guard = await probeAppDataGuard(candidates);
  const snapshot = await snapshotAppData(guard);
  return {guard, snapshot};
}

async function evaluateGuardedG2(guard, snapshot) {
  const state = await buildG2State(guard, snapshot);
  const gate = evaluateG2(state);
  return {
    gate,
    cleanup: {
      mode: state.mode,
      preExistingDirExisted: guard.preExistingDirExisted,
      targetDir: state.cleanupTargetDir ?? null,
    },
  };
}

async function collectG2FailureDiagnostics(dataDir, logText) {
  let dataDirEntries = [];
  try {
    const stat = await fsp.stat(dataDir);
    if (!stat.isDirectory()) return null;
    dataDirEntries = (await fsp.readdir(dataDir)).sort();
  } catch {
    return null;
  }
  let worldsEntries = [];
  try {
    worldsEntries = (await fsp.readdir(path.join(dataDir, 'worlds'))).sort();
  } catch {
    worldsEntries = [];
  }
  const logSummary = String(logText ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, G2_DIAGNOSTIC_LOG_LIMIT);
  return {dataDirEntries, worldsEntries, logSummary};
}

async function cleanupFreshDataDir(options, cleanup) {
  const result = {
    isolationTempDir: null,
    isolationTempDirRemoved: false,
    freshAppDataDir: cleanup?.targetDir ?? null,
    freshAppDataCleaned: false,
    freshAppDataCleanupSkippedReason: null,
    freshAppDataCleanupError: null,
  };
  if (!cleanup || cleanup.mode !== 'fresh' || !cleanup.targetDir) {
    result.freshAppDataCleanupSkippedReason = cleanup?.mode === 'existing-readonly'
      ? 'pre-existing user data directory; preserved'
      : 'no fresh app data directory to clean';
    return result;
  }
  if (!options.cleanupFreshAppdata) {
    result.freshAppDataCleanupSkippedReason = '--cleanup-fresh-appdata not requested';
    return result;
  }
  if (cleanup.preExistingDirExisted) {
    result.freshAppDataCleanupSkippedReason = 'app data directory existed before launch; preserved user data';
    return result;
  }
  try {
    await fsp.rm(cleanup.targetDir, {recursive: true, force: true});
    result.freshAppDataCleaned = true;
  } catch (error) {
    result.freshAppDataCleanupError = error?.message ?? String(error);
  }
  return result;
}

// ---------- 通用进程辅助 ----------

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function findExecutableOnPath(name, envPath = process.env.PATH ?? '') {
  if (!name) return null;
  for (const dir of String(envPath).split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, name);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      if (fs.statSync(full).isFile()) return full;
    } catch {
      // 跳过不可执行的候选
    }
  }
  return null;
}

function isElfFile(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(4);
    const bytes = fs.readSync(fd, buffer, 0, 4, 0);
    fs.closeSync(fd);
    return bytes === 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46;
  } catch {
    return false;
  }
}

function parsePsTime(raw) {
  const parts = String(raw).split(':').map(Number);
  if (parts.some(value => !Number.isFinite(value))) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

async function readPsCpuRss(pid) {
  if (!isPidAlive(pid)) return null;
  // Linux 优先读 /proc，提供厘秒级 CPU 精度；macOS 与其它 POSIX 回退 ps。
  try {
    const stat = await fsp.readFile(`/proc/${pid}/stat`, 'utf8');
    const close = stat.lastIndexOf(')');
    if (close >= 0) {
      const fields = stat.slice(close + 1).trim().split(/\s+/);
      const utime = Number(fields[11]);
      const stime = Number(fields[12]);
      if (Number.isFinite(utime) && Number.isFinite(stime)) {
        let rssKb = null;
        try {
          const status = await fsp.readFile(`/proc/${pid}/status`, 'utf8');
          const match = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
          if (match) rssKb = Number(match[1]);
        } catch {
          rssKb = null;
        }
        if (rssKb === null) {
          try {
            const statm = await fsp.readFile(`/proc/${pid}/statm`, 'utf8');
            const pages = Number(statm.trim().split(/\s+/)[1]);
            if (Number.isFinite(pages)) rssKb = pages * 4;
          } catch {
            rssKb = null;
          }
        }
        return {cpuSeconds: (utime + stime) / 100, rssKb};
      }
    }
  } catch {
    // 非 Linux 或 /proc 不可读时回退 ps
  }
  try {
    const {stdout} = await execFileAsync('ps', ['-o', 'time=,rss=', '-p', String(pid)], {timeout: 5000});
    const line = stdout.split('\n').map(item => item.trim()).filter(Boolean).pop();
    if (!line) return null;
    const tokens = line.split(/\s+/);
    const cpuSeconds = parsePsTime(tokens[0]);
    const rssKb = Number(tokens[tokens.length - 1]);
    if (cpuSeconds === null || !Number.isFinite(rssKb)) return null;
    return {cpuSeconds, rssKb};
  } catch {
    return null;
  }
}

function createCumulativeSampler(readRaw) {
  let previousCpu = null;
  let previousTime = null;
  return {
    async reset() {
      previousCpu = null;
      previousTime = null;
      try {
        const raw = await readRaw();
        if (raw && typeof raw.cpuSeconds === 'number' && Number.isFinite(raw.cpuSeconds)) {
          previousCpu = raw.cpuSeconds;
          previousTime = performance.now();
        }
      } catch {
        previousCpu = null;
        previousTime = null;
      }
    },
    async sample() {
      const startedAt = performance.now();
      let raw = null;
      try {
        raw = await readRaw();
      } catch {
        raw = null;
      }
      const sampledAt = performance.now();
      if (!raw) {
        return {cpuPercent: null, rssKb: null};
      }
      const rssKb = typeof raw.rssKb === 'number' && Number.isFinite(raw.rssKb) ? raw.rssKb : null;
      let cpuPercent = null;
      if (typeof raw.cpuSeconds === 'number' && Number.isFinite(raw.cpuSeconds) && previousCpu !== null && previousTime !== null) {
        const wallSeconds = (sampledAt - previousTime) / 1000;
        if (wallSeconds > 0) {
          cpuPercent = Math.max(0, ((raw.cpuSeconds - previousCpu) / wallSeconds) * 100);
        }
      } else if (typeof raw.cpuPercent === 'number' && Number.isFinite(raw.cpuPercent)) {
        cpuPercent = Math.max(0, raw.cpuPercent);
      }
      if (typeof raw.cpuSeconds === 'number' && Number.isFinite(raw.cpuSeconds)) {
        previousCpu = raw.cpuSeconds;
        previousTime = sampledAt;
      }
      void startedAt;
      return {cpuPercent, rssKb};
    },
  };
}

function createPosixSampler(pid) {
  return createCumulativeSampler(() => readPsCpuRss(pid));
}

async function terminatePosixPid(pid, timeoutMs) {
  if (!isPidAlive(pid)) return {exitedWithinTimeout: true, forcedKill: false};
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return {exitedWithinTimeout: !isPidAlive(pid), forcedKill: false};
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(100);
    if (!isPidAlive(pid)) return {exitedWithinTimeout: true, forcedKill: false};
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // 进程可能刚好退出
  }
  const killDeadline = Date.now() + 2000;
  while (Date.now() < killDeadline && isPidAlive(pid)) await sleep(50);
  return {exitedWithinTimeout: false, forcedKill: true};
}

async function readLogFiles(outLog, errLog) {
  let stdout = '';
  let stderr = '';
  try {
    stdout = await fsp.readFile(outLog, 'utf8');
  } catch {
    stdout = '';
  }
  try {
    stderr = await fsp.readFile(errLog, 'utf8');
  } catch {
    stderr = '';
  }
  return `${stdout}${stdout && stderr && !stdout.endsWith('\n') ? '\n' : ''}${stderr}`;
}

function commandMatchesBinary(command, candidates) {
  for (const target of candidates) {
    if (command === target || command.startsWith(`${target} `)) return true;
  }
  return false;
}

function binaryCandidates(binaryPath) {
  const set = new Set([binaryPath]);
  try {
    set.add(fs.realpathSync(binaryPath));
  } catch {
    // 路径暂不可解析时仅保留原路径
  }
  return set;
}

async function resolveNewPidByCommand(binaryPath, beforePids) {
  const candidates = binaryCandidates(binaryPath);
  try {
    const {stdout} = await execFileAsync('ps', ['-ax', '-ww', '-o', 'pid=', '-o', 'command='], {timeout: 5000});
    for (const line of stdout.split('\n')) {
      const match = line.match(/^\s*(\d+)\s+(.*)$/);
      if (!match) continue;
      const pid = Number(match[1]);
      const command = match[2].trim();
      if (commandMatchesBinary(command, candidates)) {
        if (!beforePids.has(pid)) return pid;
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function listMatchingPids(binaryPath) {
  const candidates = binaryCandidates(binaryPath);
  const pids = new Set();
  try {
    const {stdout} = await execFileAsync('ps', ['-ax', '-ww', '-o', 'pid=', '-o', 'command='], {timeout: 5000});
    for (const line of stdout.split('\n')) {
      const match = line.match(/^\s*(\d+)\s+(.*)$/);
      if (!match) continue;
      const pid = Number(match[1]);
      const command = match[2].trim();
      if (commandMatchesBinary(command, candidates)) pids.add(pid);
    }
  } catch {
    // 无匹配时返回空集合
  }
  return pids;
}

async function listLinuxPidsByCmdline(binaryPath) {
  const pids = new Set();
  const realBinary = (() => {
    try {
      return fs.realpathSync(binaryPath);
    } catch {
      return binaryPath;
    }
  })();
  let procEntries = [];
  try {
    procEntries = await fsp.readdir('/proc');
  } catch {
    return pids;
  }
  for (const entry of procEntries) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const cmdline = await fsp.readFile(`/proc/${entry}/cmdline`, 'utf8');
      const args = cmdline.split('\0').filter(Boolean);
      if (args.length === 0) continue;
      if (args[0] === binaryPath || args[0] === realBinary) pids.add(Number(entry));
    } catch {
      // 进程消失或权限禁止，跳过
    }
  }
  return pids;
}

// ---------- Linux ----------

async function runLinuxLdd(binaryPath) {
  if (!isElfFile(binaryPath)) {
    return {executed: false, ok: true, reason: 'app is not an ELF executable'};
  }
  const ldd = findExecutableOnPath('ldd');
  if (!ldd) return {executed: false, ok: true, reason: 'ldd is not available'};
  const targets = [binaryPath];
  const rustLib = path.join(path.dirname(binaryPath), 'lib', 'libygg_rust_core.so');
  if (fs.existsSync(rustLib)) targets.push(rustLib);
  const lines = [];
  let commandFailed = false;
  for (const target of targets) {
    try {
      const {stdout, stderr} = await execFileAsync(ldd, [target], {timeout: 15000});
      lines.push(...stdout.split('\n'), ...stderr.split('\n'));
    } catch (error) {
      commandFailed = true;
      const out = `${error?.stdout ?? ''}${error?.stderr ?? ''}`;
      lines.push(...out.split('\n'));
    }
  }
  const notFound = lines.map(line => line.trim()).filter(line => /\bnot found\b/.test(line));
  const openssl = lines.map(line => line.trim()).filter(line => /lib(ssl|crypto)\.so/.test(line));
  const ok = !commandFailed && notFound.length === 0 && openssl.length === 0;
  return {
    executed: true,
    ok,
    targets,
    notFoundLines: notFound,
    opensslLines: openssl,
    commandFailed,
  };
}

function createLinuxImpl(options) {
  let stat = null;
  try {
    stat = fs.statSync(options.app);
  } catch {
    throw new UsageError(`--app not found: ${options.app}`);
  }
  if (!stat.isFile()) throw new UsageError('linux --app must point to the packaged bundle executable');
  try {
    fs.accessSync(options.app, fs.constants.X_OK);
  } catch {
    throw new UsageError(`linux --app is not executable: ${options.app}`);
  }

  const binaryPath = options.app;
  const envInput = {...process.env};
  const impl = {
    pid: null,
    exitCode: null,
    signal: null,
    bootPollMs: 100,
    preflight: {ok: true, ldd: {executed: false, ok: true, reason: 'not prepared'}},
    workDir: options.workDir,
    createdWorkDir: false,
    outLog: null,
    errLog: null,
    child: null,
    wrapperChild: null,
    exited: false,
    guard: null,
    snapshot: null,
    dataCandidates: [],
    spawnFailed: false,

    async prepare() {
      const env = envInput;
      if (options.workDir) {
        await fsp.mkdir(options.workDir, {recursive: true});
      } else {
        impl.workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ygg-smoke-linux-'));
        impl.createdWorkDir = true;
      }
      const homeDir = path.join(impl.workDir, 'home');
      const dataDir = path.join(impl.workDir, 'data');
      const configDir = path.join(impl.workDir, 'config');
      const cacheDir = path.join(impl.workDir, 'cache');
      const tmpDir = path.join(impl.workDir, 'tmp');
      const logDir = path.join(impl.workDir, 'logs');
      for (const dir of [homeDir, dataDir, configDir, cacheDir, tmpDir, logDir]) {
        await fsp.mkdir(dir, {recursive: true});
      }
      impl.outLog = path.join(logDir, 'out.log');
      impl.errLog = path.join(logDir, 'err.log');
      impl.env = {
        ...env,
        HOME: homeDir,
        XDG_DATA_HOME: dataDir,
        XDG_CONFIG_HOME: configDir,
        XDG_CACHE_HOME: cacheDir,
        LIBGL_ALWAYS_SOFTWARE: '1',
        TMPDIR: tmpDir,
      };
      impl.dataCandidates = LINUX_APP_DATA_IDS.map(id => path.join(dataDir, id));
      const {guard, snapshot} = await prepareDataGuard(impl.dataCandidates);
      impl.guard = guard;
      impl.snapshot = snapshot;
      const ldd = await runLinuxLdd(binaryPath);
      impl.preflight = {ok: ldd.ok !== false, ldd};
    },

    async launch() {
      const env = impl.env;
      const outFd = fs.openSync(impl.outLog, 'w');
      const errFd = fs.openSync(impl.errLog, 'w');
      try {
        const wrapXvfb = !env.DISPLAY && isElfFile(binaryPath) && Boolean(findExecutableOnPath('xvfb-run', env.PATH));
        let beforePids = new Set();
        let command = binaryPath;
        let args = [];
        if (wrapXvfb) {
          beforePids = await listLinuxPidsByCmdline(binaryPath);
          command = findExecutableOnPath('xvfb-run', env.PATH);
          args = ['-a', '-s', '-screen 0 1360x860x24', binaryPath];
        }
        const child = spawn(command, args, {
          cwd: path.dirname(binaryPath),
          env,
          stdio: ['ignore', outFd, errFd],
        });
        impl.child = child;
        if (wrapXvfb) impl.wrapperChild = child;
        await new Promise((resolve, reject) => {
          child.once('spawn', resolve);
          child.once('error', error => reject(new Error(`failed to spawn ${binaryPath}: ${error.message}`)));
        });
        child.on('exit', (code, signal) => {
          impl.exited = true;
          impl.exitCode = code;
          impl.signal = signal;
        });
        if (wrapXvfb) {
          const deadline = Date.now() + 5000;
          let found = null;
          while (Date.now() < deadline && !found) {
            const pids = await listLinuxPidsByCmdline(binaryPath);
            found = [...pids].find(pid => !beforePids.has(pid)) ?? null;
            if (!found) await sleep(100);
          }
          impl.pid = found ?? child.pid;
        } else {
          impl.pid = child.pid;
        }
      } finally {
        fs.closeSync(outFd);
        fs.closeSync(errFd);
      }
      await sleep(20);
      if (impl.exited && impl.pid === null) throw new Error('application exited immediately after spawn');
    },

    async isAlive() {
      if (impl.spawnFailed) return false;
      if (impl.exited) return false;
      return isPidAlive(impl.pid);
    },

    createSampler() {
      return createPosixSampler(impl.pid);
    },

    collectLogs() {
      return readLogFiles(impl.outLog, impl.errLog);
    },

    async crashReportNewCount() {
      return {count: 0, error: null};
    },

    async terminate(timeoutMs) {
      const result = await terminatePosixPid(impl.pid, timeoutMs);
      if (impl.wrapperChild && isPidAlive(impl.wrapperChild.pid)) {
        try {
          process.kill(impl.wrapperChild.pid, 'SIGTERM');
        } catch {
          // 包装进程可能已退出
        }
      }
      await sleep(30);
      return {
        exitedWithinTimeout: result.exitedWithinTimeout,
        forcedKill: result.forcedKill,
        exitCode: impl.exitCode,
        signal: impl.signal,
      };
    },

    async evaluateG2() {
      return evaluateGuardedG2(impl.guard, impl.snapshot);
    },

    async cleanup(cleanupDecision) {
      const result = await cleanupFreshDataDir(options, cleanupDecision);
      result.isolationTempDir = impl.workDir;
      if (impl.createdWorkDir && impl.workDir) {
        try {
          await fsp.rm(impl.workDir, {recursive: true, force: true});
          result.isolationTempDirRemoved = true;
        } catch (error) {
          result.isolationTempDirError = error?.message ?? String(error);
        }
      }
      return result;
    },
  };
  return impl;
}

// ---------- macOS ----------

export function buildMacOpenArgs({appPath, isolatedHome, outLog, errLog}) {
  return [
    '-g',
    '-n',
    '--env', `HOME=${isolatedHome}`,
    '--env', `CFFIXED_USER_HOME=${isolatedHome}`,
    '--stdout', outLog,
    '--stderr', errLog,
    appPath,
  ];
}

async function listMacCrashReports() {
  const reportsDir = path.join(os.homedir(), 'Library', 'Logs', 'DiagnosticReports');
  try {
    const entries = await fsp.readdir(reportsDir);
    return new Set(entries.filter(name => /^Yggdrasill.*\.ips$/i.test(name)));
  } catch {
    return new Set();
  }
}

function createMacImpl(options) {
  const appPath = options.app;
  let stat = null;
  try {
    stat = fs.statSync(appPath);
  } catch {
    throw new UsageError(`--app not found: ${appPath}`);
  }
  if (!stat.isDirectory()) throw new UsageError('macos --app must point to a .app bundle directory');
  const exeName = path.basename(appPath).replace(/\.app$/i, '');
  const binaryPath = path.join(appPath, 'Contents', 'MacOS', exeName);
  if (!fs.existsSync(binaryPath)) {
    throw new UsageError(`macOS bundle executable not found: ${binaryPath}`);
  }

  const impl = {
    pid: null,
    exitCode: null,
    signal: null,
    bootPollMs: 100,
    preflight: {ok: true},
    tempDir: null,
    workDir: options.workDir,
    createdWorkDir: false,
    isolatedHome: null,
    outLog: null,
    errLog: null,
    guard: null,
    snapshot: null,
    crashReportsBefore: new Set(),
    dataCandidates: [],

    async prepare() {
      if (options.workDir) {
        await fsp.mkdir(options.workDir, {recursive: true});
        impl.workDir = options.workDir;
      } else {
        impl.tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ygg-smoke-macos-'));
        impl.workDir = impl.tempDir;
        impl.createdWorkDir = true;
      }
      impl.isolatedHome = path.join(impl.workDir, 'home');
      const appSupportDir = path.join(impl.isolatedHome, 'Library', 'Application Support');
      await fsp.mkdir(appSupportDir, {recursive: true});
      impl.dataCandidates = [path.join(appSupportDir, MACOS_APP_DATA_BUNDLE_ID)];
      impl.outLog = path.join(impl.workDir, 'out.log');
      impl.errLog = path.join(impl.workDir, 'err.log');
      const {guard, snapshot} = await prepareDataGuard(impl.dataCandidates);
      impl.guard = guard;
      impl.snapshot = snapshot;
      impl.crashReportsBefore = await listMacCrashReports();
    },

    async launch() {
      const beforePids = await listMatchingPids(binaryPath);
      try {
        await execFileAsync(
          'open',
          buildMacOpenArgs({
            appPath,
            isolatedHome: impl.isolatedHome,
            outLog: impl.outLog,
            errLog: impl.errLog,
          }),
          {timeout: 15000},
        );
      } catch (error) {
        throw new Error(`open failed: ${(error?.stderr || error?.message || String(error)).toString().trim()}`);
      }
      const deadline = Date.now() + 8000;
      let foundPid = null;
      while (Date.now() < deadline && !foundPid) {
        foundPid = await resolveNewPidByCommand(binaryPath, beforePids);
        if (!foundPid) await sleep(100);
      }
      if (!foundPid) throw new Error(`could not locate new process for ${binaryPath}`);
      impl.pid = foundPid;
    },

    async isAlive() {
      return isPidAlive(impl.pid);
    },

    createSampler() {
      return createPosixSampler(impl.pid);
    },

    collectLogs() {
      return readLogFiles(impl.outLog, impl.errLog);
    },

    async crashReportNewCount() {
      try {
        const after = await listMacCrashReports();
        const newReports = [...after].filter(name => !impl.crashReportsBefore.has(name));
        return {count: newReports.length, error: null, newReports};
      } catch (error) {
        return {count: null, error: error?.message ?? String(error)};
      }
    },

    async terminate(timeoutMs) {
      const result = await terminatePosixPid(impl.pid, timeoutMs);
      return {
        exitedWithinTimeout: result.exitedWithinTimeout,
        forcedKill: result.forcedKill,
        exitCode: impl.exitCode,
        signal: impl.signal,
      };
    },

    async evaluateG2() {
      return evaluateGuardedG2(impl.guard, impl.snapshot);
    },

    async cleanup(cleanupDecision) {
      const result = await cleanupFreshDataDir(options, cleanupDecision);
      result.isolationTempDir = impl.workDir;
      if (impl.createdWorkDir && impl.tempDir) {
        try {
          await fsp.rm(impl.tempDir, {recursive: true, force: true});
          result.isolationTempDirRemoved = true;
        } catch (error) {
          result.isolationTempDirError = error?.message ?? String(error);
        }
      }
      return result;
    },
  };
  return impl;
}

// ---------- Windows ----------

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function runPowerShell(script, {timeout = 15000} = {}) {
  try {
    const {stdout, stderr} = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {timeout, maxBuffer: 8 * 1024 * 1024},
    );
    return {ok: true, stdout, stderr, code: 0};
  } catch (error) {
    return {
      ok: false,
      stdout: error?.stdout ?? '',
      stderr: error?.stderr ?? '',
      code: typeof error?.code === 'number' ? error.code : 1,
      message: error?.message ?? String(error),
    };
  }
}

async function runTaskkill(pid, {timeout = 5000} = {}) {
  try {
    const {stdout, stderr} = await execFileAsync(
      'taskkill.exe',
      ['/PID', String(pid), '/T'],
      {timeout, maxBuffer: 1024 * 1024},
    );
    return {ok: true, stdout, stderr, code: 0};
  } catch (error) {
    return {
      ok: false,
      stdout: error?.stdout ?? '',
      stderr: error?.stderr ?? '',
      code: typeof error?.code === 'number' ? error.code : 1,
      message: error?.message ?? String(error),
    };
  }
}

export async function terminateWindowsPid(pid, timeoutMs, deps = {}) {
  const isAliveFn = deps.isAlive ?? isPidAlive;
  const runPowerShellFn = deps.runPowerShell ?? runPowerShell;
  const runTaskkillFn = deps.runTaskkill ?? runTaskkill;
  const sleepFn = deps.sleep ?? sleep;
  const now = deps.now ?? Date.now;
  const pollMs = deps.pollMs ?? 100;
  const killPollMs = deps.killPollMs ?? 50;
  const taskkillWaitMs = deps.taskkillWaitMs ?? Math.min(timeoutMs, 1500);
  const forceWaitMs = deps.forceWaitMs ?? 2000;
  const exitCode = deps.exitCode ?? null;

  if (!isAliveFn(pid)) {
    return {exitedWithinTimeout: true, forcedKill: false, exitCode, signal: null};
  }

  const closeRes = await runPowerShellFn(
    `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($null -eq $p) { Write-Output 'GONE' } elseif ($p.CloseMainWindow()) { Write-Output 'SENT' } else { Write-Output 'NO_WINDOW' }`,
    {timeout: 10000},
  );
  const status = closeRes?.ok
    ? String(closeRes.stdout ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).pop() ?? ''
    : '';

  if (status === 'GONE' || !isAliveFn(pid)) {
    return {exitedWithinTimeout: true, forcedKill: false, exitCode, signal: null};
  }

  if (status === 'NO_WINDOW') {
    // 无头 CI 会话或无主窗口句柄时 CloseMainWindow() 不会发送 WM_CLOSE，先尝试非强制 taskkill /T。
    await runTaskkillFn(pid, {timeout: 5000});
    const softDeadline = now() + taskkillWaitMs;
    while (now() < softDeadline) {
      await sleepFn(pollMs);
      if (!isAliveFn(pid)) {
        return {exitedWithinTimeout: true, forcedKill: false, exitCode, signal: null};
      }
    }
    await runPowerShellFn(`$null = Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`, {timeout: 10000});
    const killDeadline = now() + forceWaitMs;
    while (now() < killDeadline && isAliveFn(pid)) {
      await sleepFn(killPollMs);
    }
    if (!isAliveFn(pid)) {
      return {exitedWithinTimeout: true, forcedKill: false, exitCode, signal: null};
    }
    return {exitedWithinTimeout: false, forcedKill: true, exitCode, signal: null};
  }

  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    await sleepFn(pollMs);
    if (!isAliveFn(pid)) {
      return {exitedWithinTimeout: true, forcedKill: false, exitCode, signal: null};
    }
  }
  await runPowerShellFn(`$null = Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`, {timeout: 10000});
  const killDeadline = now() + forceWaitMs;
  while (now() < killDeadline && isAliveFn(pid)) {
    await sleepFn(killPollMs);
  }
  return {exitedWithinTimeout: false, forcedKill: true, exitCode, signal: null};
}

function createWindowsImpl(options) {
  const exePath = options.app;
  let stat = null;
  try {
    stat = fs.statSync(exePath);
  } catch {
    throw new UsageError(`--app not found: ${exePath}`);
  }
  if (!stat.isFile()) throw new UsageError('windows --app must point to the packaged executable');
  const appData = process.env.APPDATA;
  if (!appData) throw new UsageError('APPDATA environment variable is required on Windows');
  const dataCandidates = WINDOWS_APP_DATA_SEGMENTS.map(parts => path.join(appData, ...parts));

  const impl = {
    pid: null,
    exitCode: null,
    signal: null,
    bootPollMs: 100,
    preflight: {ok: true},
    tempDir: null,
    outLog: null,
    errLog: null,
    guard: null,
    snapshot: null,
    launchEpochMs: null,
    dataCandidates,
    previousCpu: null,
    previousTime: null,

    async prepare() {
      impl.tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ygg-smoke-win-'));
      impl.outLog = path.join(impl.tempDir, 'out.log');
      impl.errLog = path.join(impl.tempDir, 'err.log');
      const {guard, snapshot} = await prepareDataGuard(impl.dataCandidates);
      impl.guard = guard;
      impl.snapshot = snapshot;
    },

    async launch() {
      impl.launchEpochMs = Date.now();
      const script = [
        `$ErrorActionPreference = 'Stop'`,
        `$p = Start-Process -FilePath ${psQuote(exePath)} -WorkingDirectory ${psQuote(path.dirname(exePath))} -WindowStyle Minimized -RedirectStandardOutput ${psQuote(impl.outLog)} -RedirectStandardError ${psQuote(impl.errLog)} -PassThru`,
        `Write-Output $p.Id`,
      ].join('; ');
      const result = await runPowerShell(script, {timeout: 20000});
      if (!result.ok) {
        throw new Error(`Start-Process failed: ${(result.stderr || result.message || result.stdout).trim()}`);
      }
      const pidLine = result.stdout.split(/\r?\n/).map(line => line.trim()).filter(line => /^\d+$/.test(line)).pop();
      if (!pidLine) throw new Error(`Start-Process did not return a PID: ${result.stdout.trim()}`);
      impl.pid = Number(pidLine);
    },

    async isAlive() {
      return isPidAlive(impl.pid);
    },

    async readProcessStats() {
      const script = [
        `$ErrorActionPreference = 'Stop'`,
        `$p = Get-Process -Id ${impl.pid} -ErrorAction Stop`,
        `$inv = [Globalization.CultureInfo]::InvariantCulture`,
        `Write-Output ($p.CPU.ToString('R', $inv) + ' ' + $p.WorkingSet64)`,
      ].join('; ');
      const result = await runPowerShell(script, {timeout: 10000});
      if (!result.ok) return null;
      const line = result.stdout.trim().split(/\r?\n/).pop()?.trim() ?? '';
      const tokens = line.split(/\s+/);
      if (tokens.length < 2) return null;
      const cpuSeconds = Number(tokens[0]);
      const workingSetBytes = Number(tokens[1]);
      if (!Number.isFinite(cpuSeconds) || !Number.isFinite(workingSetBytes)) return null;
      return {cpuSeconds, rssKb: workingSetBytes / 1024};
    },

    createSampler() {
      return createCumulativeSampler(() => impl.readProcessStats());
    },

    collectLogs() {
      return readLogFiles(impl.outLog, impl.errLog);
    },

    async crashReportNewCount() {
      const startMs = (impl.launchEpochMs ?? Date.now()) - 1000;
      const script = [
        `$ErrorActionPreference = 'SilentlyContinue'`,
        `$start = [DateTimeOffset]::FromUnixTimeMilliseconds(${startMs}).LocalDateTime`,
        `$events = Get-WinEvent -FilterHashtable @{LogName='Application'; Id=1000,1001; StartTime=$start} | Where-Object { $_.Message -match 'yggdrasill_client' }`,
        `if ($null -eq $events) { Write-Output 0 } else { Write-Output @($events).Count }`,
      ].join('; ');
      const result = await runPowerShell(script, {timeout: 20000});
      if (!result.ok) return {count: null, error: (result.stderr || result.message).trim()};
      const count = Number(result.stdout.trim().split(/\r?\n/).pop());
      if (!Number.isFinite(count)) return {count: null, error: `unexpected crash event output: ${result.stdout.trim()}`};
      return {count, error: null};
    },

    async terminate(timeoutMs) {
      return terminateWindowsPid(impl.pid, timeoutMs, {exitCode: impl.exitCode});
    },

    async evaluateG2() {
      return evaluateGuardedG2(impl.guard, impl.snapshot);
    },

    async cleanup(cleanupDecision) {
      const result = await cleanupFreshDataDir(options, cleanupDecision);
      result.isolationTempDir = impl.tempDir;
      if (impl.tempDir) {
        try {
          await fsp.rm(impl.tempDir, {recursive: true, force: true});
          result.isolationTempDirRemoved = true;
        } catch (error) {
          result.isolationTempDirError = error?.message ?? String(error);
        }
      }
      return result;
    },
  };
  return impl;
}

// ---------- Android ----------

function resolveAdbPath(env = process.env) {
  const candidates = [];
  if (env.ADB) candidates.push(env.ADB);
  const onPath = findExecutableOnPath('adb', env.PATH ?? '');
  if (onPath) candidates.push(onPath);
  for (const sdk of [env.ANDROID_HOME, env.ANDROID_SDK_ROOT]) {
    if (sdk) {
      candidates.push(path.join(sdk, 'platform-tools', 'adb'));
      candidates.push(path.join(sdk, 'platform-tools', 'adb.exe'));
    }
  }
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // 继续尝试下一个候选
    }
  }
  return env.ADB ?? 'adb';
}

function parseAndroidMeminfo(text) {
  const pss = text.match(/TOTAL PSS:\s*(\d+)/i);
  if (pss) return Number(pss[1]);
  const total = text.match(/^\s*TOTAL\s+(\d+)\b/m);
  if (total) return Number(total[1]);
  const kb = text.match(/TOTAL\s+(\d+)\s*KB/i);
  if (kb) return Number(kb[1]);
  return null;
}

function parseAndroidTopCpu(text, pid) {
  const lines = text.split(/\r?\n/);
  const pidPattern = new RegExp(`^\\s*${pid}\\s`);
  const headerIndex = lines.findIndex(line => /\bPID\b/.test(line) && /%CPU/.test(line));
  if (headerIndex >= 0) {
    const headerTokens = lines[headerIndex].trim().split(/\s+/);
    const cpuHeaderIndex = headerTokens.findIndex(token => token.includes('%CPU'));
    if (cpuHeaderIndex >= 0) {
      let cpuIndex = cpuHeaderIndex;
      const headerToken = headerTokens[cpuHeaderIndex];
      if (/^S\[/.test(headerToken)) cpuIndex = cpuHeaderIndex + 1;
      const dataLine = lines.slice(headerIndex + 1).find(line => pidPattern.test(line));
      if (dataLine) {
        const tokens = dataLine.trim().split(/\s+/);
        const value = Number(tokens[cpuIndex]);
        if (Number.isFinite(value)) return value;
      }
    }
  }
  const dataLine = lines.find(line => pidPattern.test(line));
  if (dataLine) {
    const tokens = dataLine.trim().split(/\s+/);
    // toybox top 常见列：PID USER PR NI VIRT RES SHR S %CPU ...
    for (const index of [7, 8, 9]) {
      const value = Number(tokens[index]);
      if (Number.isFinite(value)) return value;
    }
  }
  return null;
}

function createAndroidImpl(options) {
  let stat = null;
  try {
    stat = fs.statSync(options.app);
  } catch {
    throw new UsageError(`--app not found: ${options.app}`);
  }
  if (!stat.isFile()) throw new UsageError('android --app must point to the packaged .apk file');

  const adbPath = resolveAdbPath(process.env);
  const impl = {
    pid: null,
    exitCode: null,
    signal: null,
    bootPollMs: 500,
    preflight: {ok: true},
    adbPath,
    startOutput: '',
    logs: '',
    dataCandidates: [],

    async adb(args, {allowFailure = false, timeout = 120000} = {}) {
      try {
        const {stdout, stderr} = await execFileAsync(adbPath, args, {timeout, maxBuffer: 32 * 1024 * 1024});
        return {ok: true, stdout, stderr, code: 0};
      } catch (error) {
        const failure = {
          ok: false,
          stdout: error?.stdout ?? '',
          stderr: error?.stderr ?? '',
          code: typeof error?.code === 'number' ? error.code : 1,
          message: error?.message ?? String(error),
        };
        if (allowFailure) return failure;
        throw new Error(`adb ${args.join(' ')} failed: ${(failure.stderr || failure.message).trim()}`);
      }
    },

    async prepare() {
      const state = await impl.adb(['get-state'], {allowFailure: true, timeout: 60000});
      if (!state.ok || !state.stdout.includes('device')) {
        await impl.adb(['wait-for-device'], {timeout: 120000});
      }
      const bootDeadline = Date.now() + 60000;
      let booted = false;
      while (Date.now() < bootDeadline && !booted) {
        const prop = await impl.adb(['shell', 'getprop', 'sys.boot_completed'], {allowFailure: true, timeout: 15000});
        booted = prop.ok && prop.stdout.trim() === '1';
        if (!booted) await sleep(1000);
      }
      if (!booted) throw new Error('Android emulator did not finish booting (sys.boot_completed != 1)');
      const install = await impl.adb(['install', '-r', options.app], {allowFailure: true, timeout: 180000});
      if (!install.ok || !/Success/.test(install.stdout)) {
        throw new Error(`adb install failed: ${(install.stderr || install.stdout || install.message).trim()}`);
      }
      await impl.adb(['logcat', '-c'], {allowFailure: true});
      await impl.adb(['shell', 'am', 'force-stop', ANDROID_PACKAGE], {allowFailure: true});
    },

    async launch() {
      const result = await impl.adb(['shell', 'am', 'start', '-W', '-n', ANDROID_COMPONENT], {allowFailure: true});
      impl.startOutput = `${result.stdout}${result.stderr}`;
      if (!result.ok || !/Status:\s*ok/i.test(result.stdout)) {
        throw new Error(`am start failed: ${impl.startOutput.trim() || result.message}`);
      }
      const deadline = Date.now() + 10000;
      let foundPid = null;
      while (Date.now() < deadline && !foundPid) {
        const pidResult = await impl.adb(['shell', 'pidof', ANDROID_PACKAGE], {allowFailure: true});
        const first = pidResult.stdout.trim().split(/\s+/)[0];
        const pid = Number(first);
        if (Number.isInteger(pid) && pid > 0) foundPid = pid;
        else await sleep(200);
      }
      if (!foundPid) throw new Error('Android application process did not appear after am start');
      impl.pid = foundPid;
    },

    async isAlive() {
      if (!impl.pid) return false;
      const result = await impl.adb(['shell', 'pidof', ANDROID_PACKAGE], {allowFailure: true, timeout: 15000});
      if (!result.ok) return false;
      return result.stdout.trim().split(/\s+/).includes(String(impl.pid));
    },

    async readRawStats() {
      if (!impl.pid) return null;
      let cpuSeconds = null;
      let cpuPercent = null;
      let rssKb = null;
      const statResult = await impl.adb(['shell', 'cat', `/proc/${impl.pid}/stat`], {allowFailure: true, timeout: 15000});
      if (statResult.ok) {
        const text = statResult.stdout;
        const close = text.lastIndexOf(')');
        if (close >= 0) {
          const fields = text.slice(close + 1).trim().split(/\s+/);
          const utime = Number(fields[11]);
          const stime = Number(fields[12]);
          if (Number.isFinite(utime) && Number.isFinite(stime)) cpuSeconds = (utime + stime) / 100;
        }
      }
      if (cpuSeconds === null) {
        const topResult = await impl.adb(['shell', 'top', '-b', '-n', '1', '-p', String(impl.pid)], {allowFailure: true, timeout: 15000});
        if (topResult.ok) cpuPercent = parseAndroidTopCpu(topResult.stdout, impl.pid);
      }
      const statusResult = await impl.adb(['shell', 'cat', `/proc/${impl.pid}/status`], {allowFailure: true, timeout: 15000});
      if (statusResult.ok) {
        const match = statusResult.stdout.match(/^VmRSS:\s+(\d+)\s+kB/m);
        if (match) rssKb = Number(match[1]);
      }
      if (rssKb === null) {
        const memResult = await impl.adb(['shell', 'dumpsys', 'meminfo', ANDROID_PACKAGE], {allowFailure: true, timeout: 30000});
        if (memResult.ok) rssKb = parseAndroidMeminfo(memResult.stdout);
      }
      if (cpuSeconds === null && cpuPercent === null && rssKb === null) return null;
      return {cpuSeconds, cpuPercent, rssKb};
    },

    createSampler() {
      return createCumulativeSampler(() => impl.readRawStats());
    },

    async collectLogs() {
      const result = await impl.adb(['logcat', '-d'], {allowFailure: true, timeout: 60000});
      impl.logs = result.stdout;
      return result.stdout;
    },

    async crashReportNewCount(logText) {
      const fatalCount = findSevereLogMatches(logText ?? '', 'android')
        .filter(match => match.pattern === 'FATAL EXCEPTION' || match.pattern === 'ANR in').length;
      return {count: fatalCount, error: null};
    },

    async terminate(timeoutMs) {
      if (!impl.pid) return {exitedWithinTimeout: true, forcedKill: false, exitCode: null, signal: null};
      const aliveBefore = await impl.isAlive();
      if (!aliveBefore) {
        return {exitedWithinTimeout: true, forcedKill: false, exitCode: impl.exitCode, signal: impl.signal};
      }
      await impl.adb(['shell', 'am', 'force-stop', ANDROID_PACKAGE], {allowFailure: true});
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (!(await impl.isAlive())) {
          return {exitedWithinTimeout: true, forcedKill: false, exitCode: impl.exitCode, signal: impl.signal};
        }
        await sleep(250);
      }
      await impl.adb(['shell', 'am', 'force-stop', ANDROID_PACKAGE], {allowFailure: true});
      return {exitedWithinTimeout: false, forcedKill: true, exitCode: impl.exitCode, signal: impl.signal};
    },

    async evaluateG2() {
      const gate = evaluateG2({
        mode: 'unsupported',
        skipped: true,
        reason: 'android release APK app data directory is not readable over adb without root; G2 is record-only on android',
      });
      return {gate, cleanup: {mode: 'unsupported', preExistingDirExisted: false, targetDir: null}};
    },

    async cleanup() {
      return {
        isolationTempDir: null,
        isolationTempDirRemoved: false,
        freshAppDataDir: null,
        freshAppDataCleaned: false,
        freshAppDataCleanupSkippedReason: 'android data directory is managed by the device/emulator',
        freshAppDataCleanupError: null,
      };
    },
  };
  return impl;
}

function createPlatformImpl(options) {
  switch (options.platform) {
    case 'macos':
      return createMacImpl(options);
    case 'linux':
      return createLinuxImpl(options);
    case 'windows':
      return createWindowsImpl(options);
    case 'android':
      return createAndroidImpl(options);
    default:
      throw new UsageError(`unsupported platform: ${options.platform}`);
  }
}

async function observeBoot(impl, bootMs, pollMs, {g2Ready = false} = {}) {
  const startedAt = performance.now();
  const minSurvivalMs = Math.min(bootMs, DEFAULT_BOOT_MS);
  let exitedEarly = false;
  const waitTick = async waitMs => {
    const remaining = bootMs - (performance.now() - startedAt);
    await sleep(Math.max(1, Math.min(waitMs, remaining)));
    if (!(await impl.isAlive())) {
      exitedEarly = true;
      return false;
    }
    return true;
  };

  while (!exitedEarly && performance.now() - startedAt < minSurvivalMs) {
    const waitMs = Math.min(pollMs, minSurvivalMs - (performance.now() - startedAt));
    if (!(await waitTick(waitMs))) break;
  }

  if (!exitedEarly && bootMs > minSurvivalMs && g2Ready) {
    while (!exitedEarly && performance.now() - startedAt < bootMs) {
      const waitMs = Math.min(ADAPTIVE_BOOT_POLL_MS, bootMs - (performance.now() - startedAt));
      if (!(await waitTick(waitMs))) break;
      let result = null;
      try {
        result = await impl.evaluateG2();
      } catch {
        result = null;
      }
      if (result?.gate?.pass === true) {
        const confirmRemaining = bootMs - (performance.now() - startedAt);
        if (confirmRemaining > 0) {
          if (!(await waitTick(Math.min(ADAPTIVE_BOOT_POLL_MS, confirmRemaining)))) break;
        } else if (!(await impl.isAlive())) {
          exitedEarly = true;
          break;
        }
        break;
      }
    }
  } else if (!exitedEarly && bootMs > minSurvivalMs) {
    while (!exitedEarly && performance.now() - startedAt < bootMs) {
      const waitMs = Math.min(pollMs, bootMs - (performance.now() - startedAt));
      if (!(await waitTick(waitMs))) break;
    }
  }

  const aliveAtBoot = !exitedEarly && await impl.isAlive();
  return {
    exitedEarly,
    aliveAtBoot,
    elapsedMs: Math.round(performance.now() - startedAt),
  };
}

async function collectSamples(impl, sampleSeconds) {
  const pointCount = Math.max(2, Math.round(sampleSeconds));
  const intervalMs = (sampleSeconds * 1000) / pointCount;
  const sampler = impl.createSampler();
  await sampler.reset();
  const samples = [];
  for (let index = 1; index <= pointCount; index += 1) {
    await sleep(intervalMs);
    let reading = {cpuPercent: null, rssKb: null};
    try {
      reading = await sampler.sample();
    } catch {
      reading = {cpuPercent: null, rssKb: null};
    }
    const cpuPercent = typeof reading.cpuPercent === 'number' && Number.isFinite(reading.cpuPercent)
      ? roundNumber(reading.cpuPercent)
      : null;
    const rssKb = typeof reading.rssKb === 'number' && Number.isFinite(reading.rssKb) ? reading.rssKb : null;
    samples.push({
      index,
      cpuPercent,
      rssKb: rssKb === null ? null : Math.round(rssKb),
      rssMb: rssKb === null ? null : roundNumber(rssKb / 1024),
    });
  }
  return samples;
}

export async function runSmoke(rawOptions = {}) {
  const options = normalizeOptions(rawOptions);
  const startedAt = Date.now();
  const errors = [];
  const impl = createPlatformImpl(options);

  let setupError = null;
  let launchError = null;
  try {
    await impl.prepare();
  } catch (error) {
    setupError = error?.message ?? String(error);
  }
  if (!setupError) {
    try {
      await impl.launch();
    } catch (error) {
      launchError = error?.message ?? String(error);
    }
  } else {
    launchError = setupError;
  }
  if (launchError) errors.push(launchError);
  if (impl.preflight?.ok === false) errors.push('preflight checks failed');

  const g2Ready = !setupError && (impl.guard || options.platform === 'android');
  let bootElapsedMs = null;
  let g1;
  if (!launchError && impl.pid) {
    const boot = await observeBoot(impl, options.bootMs, impl.bootPollMs ?? 100, {g2Ready});
    bootElapsedMs = boot.elapsedMs;
    g1 = evaluateG1({
      launched: true,
      launchError: null,
      exitedEarly: boot.exitedEarly,
      aliveAtBoot: boot.aliveAtBoot,
      bootMs: options.bootMs,
      bootElapsedMs,
      pid: impl.pid,
      exitCode: impl.exitCode,
      signal: impl.signal,
    });
  } else {
    g1 = evaluateG1({
      launched: false,
      launchError,
      bootMs: options.bootMs,
      pid: impl.pid ?? null,
    });
  }

  let g2;
  let cleanupDecision = null;
  if (g2Ready) {
    try {
      const result = await impl.evaluateG2();
      g2 = result.gate;
      cleanupDecision = result.cleanup;
    } catch (error) {
      g2 = evaluateG2({
        mode: options.platform === 'android' ? 'unsupported' : 'fresh',
        errors: [`G2 inspection failed: ${error?.message ?? error}`],
      });
    }
  } else {
    g2 = evaluateG2({
      mode: options.platform === 'android' ? 'unsupported' : 'fresh',
      errors: [`G2 inspection skipped because setup failed: ${setupError ?? 'unknown error'}`],
    });
  }

  let samples = [];
  if (!launchError && impl.pid && g1.pass) {
    try {
      samples = await collectSamples(impl, options.sampleSeconds);
    } catch (error) {
      errors.push(`resource sampling failed: ${error?.message ?? error}`);
      samples = [];
    }
  }
  const g3 = evaluateG3({samples, maxIdleCpu: options.maxIdleCpu, maxRssMb: options.maxRssMb});

  if (g1.pass && g2Ready && g2 && !g2.pass) {
    try {
      if (await impl.isAlive()) {
        const recheck = await impl.evaluateG2();
        g2 = recheck.gate;
        cleanupDecision = recheck.cleanup;
      }
    } catch (error) {
      errors.push(`G2 recheck failed: ${error?.message ?? error}`);
    }
  }

  let exitInfo = {
    requested: false,
    exitedBeforeRequest: false,
    exitedWithinTimeout: false,
    forcedKill: false,
    exitCode: impl.exitCode,
    signal: impl.signal,
  };
  if (!launchError && impl.pid) {
    const alive = await impl.isAlive();
    if (!alive) {
      exitInfo.exitedBeforeRequest = true;
      exitInfo.exitCode = impl.exitCode;
      exitInfo.signal = impl.signal;
    } else {
      try {
        const terminated = await impl.terminate(options.exitTimeoutMs);
        exitInfo = {
          requested: true,
          exitedBeforeRequest: false,
          exitedWithinTimeout: terminated.exitedWithinTimeout === true,
          forcedKill: terminated.forcedKill === true,
          exitCode: terminated.exitCode ?? null,
          signal: terminated.signal ?? null,
        };
      } catch (error) {
        errors.push(`graceful shutdown failed: ${error?.message ?? error}`);
        exitInfo = {
          requested: true,
          exitedBeforeRequest: false,
          exitedWithinTimeout: false,
          forcedKill: false,
          exitCode: null,
          signal: null,
        };
      }
    }
  }

  let logText = '';
  if (!setupError) {
    try {
      logText = await impl.collectLogs();
    } catch (error) {
      errors.push(`log collection failed: ${error?.message ?? error}`);
    }
  }
  let crashCount = 0;
  let crashCheckError = null;
  if (!setupError && options.platform !== 'android') {
    try {
      const crashResult = await impl.crashReportNewCount();
      crashCount = crashResult.count;
      crashCheckError = crashResult.error;
    } catch (error) {
      crashCount = null;
      crashCheckError = error?.message ?? String(error);
    }
  } else if (options.platform === 'android') {
    try {
      const crashResult = await impl.crashReportNewCount(logText);
      crashCount = crashResult.count;
      crashCheckError = crashResult.error;
    } catch (error) {
      crashCount = null;
      crashCheckError = error?.message ?? String(error);
    }
  }
  if (g2 && g2.mode === 'fresh' && !g2.pass && g2.readable === true && g2.dataDir) {
    const diagnostics = await collectG2FailureDiagnostics(g2.dataDir, logText);
    if (diagnostics) g2 = {...g2, diagnostics};
  }
  const g4 = evaluateG4({
    platform: options.platform,
    logText,
    crashReportNewCount: crashCount,
    crashCheckError,
    exit: exitInfo,
  });

  let cleanup = null;
  try {
    cleanup = await impl.cleanup(cleanupDecision);
  } catch (error) {
    cleanup = {cleanupError: error?.message ?? String(error)};
  }

  const mcpCheck = await verifyBundledMcpVersion(options.platform, options.app);
  if (mcpCheck.present && !mcpCheck.pass) {
    errors.push(`bundled yggdrasill-mcp check failed: ${mcpCheck.error}`);
  }

  const preflight = impl.preflight ?? {ok: true};
  const ok = g1.pass && g2.pass && g3.pass && g4.pass && mcpCheck.pass && preflight.ok !== false && !launchError;
  return {
    ok,
    platform: options.platform,
    app: options.app,
    startedAt: new Date(startedAt).toISOString(),
    durationMs: Date.now() - startedAt,
    options: {
      bootMs: options.bootMs,
      sampleSeconds: options.sampleSeconds,
      maxIdleCpu: options.maxIdleCpu,
      maxRssMb: options.maxRssMb,
      exitTimeoutMs: options.exitTimeoutMs,
      cleanupFreshAppdata: options.cleanupFreshAppdata,
      ci: options.ci,
    },
    preflight,
    mcp: mcpCheck,
    process: {
      pid: impl.pid ?? null,
      bootMs: options.bootMs,
      bootElapsedMs,
    },
    gates: {
      G1: g1,
      G2: g2,
      G3: g3,
      G4: g4,
    },
    cleanup,
    errors,
  };
}

async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`smoke-packaged-app: ${error.message}`);
      console.error('');
      console.error(USAGE);
      return 2;
    }
    throw error;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  let report;
  try {
    report = await runSmoke(options);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`smoke-packaged-app: ${error.message}`);
      return 2;
    }
    console.error(`smoke-packaged-app: ${error?.stack || error}`);
    return 1;
  }
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else console.log(formatHumanReport(report));
  return report.ok ? 0 : 1;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().then(code => {
    process.exitCode = code;
  }).catch(error => {
    console.error(error?.stack || String(error));
    process.exitCode = 1;
  });
}
