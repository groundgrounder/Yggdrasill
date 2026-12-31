import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {parseYaml} from '../core/yaml.mjs';
import {
  ANDROID_SEVERE_LOG_PATTERNS,
  DEFAULT_BOOT_MS,
  SEVERE_LOG_PATTERNS,
  UsageError,
  buildMacOpenArgs,
  evaluateG1,
  evaluateG2,
  evaluateG3,
  evaluateG4,
  findSevereLogMatches,
  median,
  normalizeOptions,
  parseArgs,
  probeAppDataGuard,
  resolveBundledMcpPath,
  runSmoke,
  snapshotAppData,
  terminateWindowsPid,
  verifyBundledMcpVersion,
} from '../client/scripts/smoke-packaged-app.mjs';

const execFileAsync = promisify(execFile);
const repo = fileURLToPath(new URL('..', import.meta.url));
const smokeScript = path.join(repo, 'client/scripts/smoke-packaged-app.mjs');

async function makeTempDir(t, prefix = 'ygg-smoke-test-') {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

const FAKE_APP_SCRIPT = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const process = require('node:process');

const behavior = path.basename(process.argv[1]);
const known = new Set([
  'normal',
  'idle-guard',
  'early-crash',
  'severe-log',
  'busy-loop',
  'delayed-meta',
  'late-meta',
  'camelot-first-launch',
  'camelot-invalid-json',
]);
if (!known.has(behavior)) process.exit(0);

if (behavior === 'early-crash') {
  process.stderr.write('early crash\\n');
  process.exit(3);
}

const appDataDir = process.env.XDG_DATA_HOME
  ? path.join(process.env.XDG_DATA_HOME, 'dev.groundgrounder.yggdrasill_client')
  : null;
const writeFirstLaunch = behavior === 'normal' || behavior === 'severe-log' || behavior === 'busy-loop';
if (writeFirstLaunch && appDataDir) {
  fs.mkdirSync(path.join(appDataDir, 'worlds', 'sanguo-bundled'), {recursive: true});
  fs.writeFileSync(path.join(appDataDir, 'settings.json'), '{}\\n');
  fs.writeFileSync(path.join(appDataDir, 'worlds', 'sanguo-bundled', 'meta.json'), '{"id":"sanguo-bundled"}\\n');
}

if ((behavior === 'camelot-first-launch' || behavior === 'camelot-invalid-json') && appDataDir) {
  fs.mkdirSync(path.join(appDataDir, 'worlds', 'camelot-bundled'), {recursive: true});
  fs.writeFileSync(path.join(appDataDir, 'settings.json'), '{}\\n');
  fs.writeFileSync(
    path.join(appDataDir, 'worlds', 'camelot-bundled', 'meta.json'),
    behavior === 'camelot-first-launch' ? '{"id":"camelot-bundled"}\\n' : '{invalid\\n',
  );
}

if ((behavior === 'delayed-meta' || behavior === 'late-meta') && appDataDir) {
  const worldDir = path.join(appDataDir, 'worlds', 'sanguo-bundled');
  fs.mkdirSync(worldDir, {recursive: true});
  fs.writeFileSync(path.join(appDataDir, 'settings.json'), '{}\\n');
  if (behavior === 'late-meta') process.stderr.write('world extraction still pending\\n');
  const delayMs = behavior === 'delayed-meta' ? 650 : 3000;
  setTimeout(() => {
    fs.writeFileSync(path.join(worldDir, 'meta.json'), '{"id":"sanguo-bundled"}\\n');
  }, delayMs);
}

if (behavior === 'severe-log') {
  process.stderr.write('RenderFlex overflowed by 12 pixels\\npanicked at boom\\n');
}

process.on('SIGTERM', () => { process.exit(0); });

if (behavior === 'busy-loop') {
  function burn() {
    const end = Date.now() + 60;
    while (Date.now() < end) {}
    setImmediate(burn);
  }
  burn();
} else {
  setInterval(() => {}, 1000);
}
`;

let fixtureDir = null;
let fixtureApp = null;
const fakeAppBefore = before(async () => {
  fixtureDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-smoke-fixtures-'));
  fixtureApp = path.join(fixtureDir, 'app.cjs');
  await fs.writeFile(fixtureApp, FAKE_APP_SCRIPT, {mode: 0o755});
  await fs.chmod(fixtureApp, 0o755);
  // 预热 macOS 首次执行新脚本的启动缓存，后续同 inode 符号链接可快速启动。
  await execFileAsync(fixtureApp, [], {timeout: 10000});
});

after(async () => {
  await fakeAppBefore;
  if (fixtureDir) await fs.rm(fixtureDir, {recursive: true, force: true});
});

async function linkFakeApp(dir, behavior) {
  const link = path.join(dir, behavior);
  await fs.symlink(fixtureApp, link);
  return link;
}

function collectStrings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

test('命令行参数解析、默认值与错误报告', () => {
  const local = parseArgs(['--platform', 'linux', '--app', 'some/app'], {});
  assert.equal(local.platform, 'linux');
  assert.equal(local.bootMs, 8000);
  assert.equal(local.sampleSeconds, 6);
  assert.equal(local.maxIdleCpu, 10);
  assert.equal(local.maxRssMb, 650);
  assert.equal(local.exitTimeoutMs, 5000);
  assert.equal(local.json, false);
  assert.equal(local.cleanupFreshAppdata, false);
  assert.equal(local.ci, false);
  assert.ok(path.isAbsolute(local.app));

  const ci = parseArgs(['--platform=linux', '--app', 'some/app'], {CI: 'true'});
  assert.equal(ci.maxIdleCpu, 15);
  assert.equal(ci.ci, true);

  const explicit = parseArgs([
    '--platform', 'linux',
    '--app', 'some/app',
    '--boot-ms', '123',
    '--sample-seconds', '0.4',
    '--max-idle-cpu', '4',
    '--max-rss-mb', '128',
    '--exit-timeout-ms', '900',
    '--json',
    '--cleanup-fresh-appdata',
  ], {});
  assert.equal(explicit.bootMs, 123);
  assert.equal(explicit.sampleSeconds, 0.4);
  assert.equal(explicit.maxIdleCpu, 4);
  assert.equal(explicit.maxRssMb, 128);
  assert.equal(explicit.exitTimeoutMs, 900);
  assert.equal(explicit.json, true);
  assert.equal(explicit.cleanupFreshAppdata, true);

  assert.deepEqual(parseArgs(['--help'], {}), {help: true});
  assert.throws(() => parseArgs(['--platform', 'bsd', '--app', 'x'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--boot-ms'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--boot-ms', 'abc'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--boot-ms', '1.5'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--sample-seconds', '0'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--max-idle-cpu', '-1'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--max-rss-mb', '0'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--json=1'], {}), UsageError);
  assert.throws(() => parseArgs(['--platform', 'linux', '--app', 'x', '--unknown'], {}), UsageError);
  assert.throws(() => normalizeOptions({platform: 'linux', app: ''}), UsageError);
});

test('严重日志扫描模式与中位数工具函数', () => {
  assert.equal(SEVERE_LOG_PATTERNS.length, 7);
  assert.equal(ANDROID_SEVERE_LOG_PATTERNS.length, 2);
  const lines = [
    ...SEVERE_LOG_PATTERNS.map(pattern => `log line: ${pattern} happened`),
    'FATAL EXCEPTION: main',
    'ANR in dev.groundgrounder.yggdrasill_client',
  ];
  const linuxMatches = findSevereLogMatches(lines.join('\n'), 'linux');
  assert.equal(linuxMatches.length, SEVERE_LOG_PATTERNS.length);
  assert.deepEqual([...new Set(linuxMatches.map(match => match.pattern))], [...SEVERE_LOG_PATTERNS]);

  const androidMatches = findSevereLogMatches(lines.join('\n'), 'android');
  assert.equal(androidMatches.length, SEVERE_LOG_PATTERNS.length + ANDROID_SEVERE_LOG_PATTERNS.length);
  assert.equal(findSevereLogMatches('all good, fingerprint ok', 'linux').length, 0);
  assert.equal(findSevereLogMatches('all good, fingerprint ok', 'android').length, 0);

  assert.equal(median([3]), 3);
  assert.equal(median([1, 5]), 3);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([Number.NaN, 2]), 2);
});

test('G1 进程存活与 G2 冷启动落盘证物判定器', () => {
  const g1Pass = evaluateG1({
    launched: true,
    exitedEarly: false,
    aliveAtBoot: true,
    pid: 4321,
    bootMs: 8000,
  });
  assert.equal(g1Pass.pass, true);
  assert.equal(g1Pass.errors.length, 0);

  const g1EarlyExit = evaluateG1({launched: true, exitedEarly: true, aliveAtBoot: false, exitCode: 3});
  assert.equal(g1EarlyExit.pass, false);
  assert.ok(g1EarlyExit.errors.some(message => message.includes('exited before')));

  const g1LaunchError = evaluateG1({launched: false, launchError: 'open failed'});
  assert.equal(g1LaunchError.pass, false);
  assert.ok(g1LaunchError.errors.some(message => message.includes('open failed')));

  const g1Signal = evaluateG1({launched: true, exitedEarly: false, aliveAtBoot: true, signal: 'SIGSEGV'});
  assert.equal(g1Signal.pass, false);
  assert.ok(g1Signal.errors.some(message => message.includes('SIGSEGV')));

  const freshPass = evaluateG2({
    mode: 'fresh',
    dataDir: '/tmp/data',
    readable: true,
    settingsExists: true,
    metaExists: true,
    settingsValidJson: true,
    metaValidJson: true,
  });
  assert.equal(freshPass.pass, true);
  assert.equal(freshPass.skipped, false);
  assert.equal(freshPass.bundledWorldId, null);

  const camelotPass = evaluateG2({
    mode: 'fresh',
    dataDir: '/tmp/data',
    readable: true,
    settingsExists: true,
    metaExists: true,
    settingsValidJson: true,
    metaValidJson: true,
    bundledWorldId: 'camelot-bundled',
  });
  assert.equal(camelotPass.pass, true);
  assert.equal(camelotPass.bundledWorldId, 'camelot-bundled');

  const freshMissingMeta = evaluateG2({
    mode: 'fresh',
    dataDir: '/tmp/data',
    readable: true,
    settingsExists: true,
    metaExists: false,
    settingsValidJson: true,
    metaValidJson: false,
  });
  assert.equal(freshMissingMeta.pass, false);
  assert.ok(
    freshMissingMeta.errors.some(
      message =>
        message.includes('meta.json') &&
        message.includes('camelot-bundled') &&
        message.includes('sanguo-bundled'),
    ),
  );

  const freshInvalidJson = evaluateG2({
    mode: 'fresh',
    readable: true,
    settingsExists: true,
    metaExists: true,
    settingsValidJson: false,
    metaValidJson: true,
  });
  assert.equal(freshInvalidJson.pass, false);
  assert.ok(freshInvalidJson.errors.some(message => message.includes('not valid JSON')));

  const freshInvalidMetaJson = evaluateG2({
    mode: 'fresh',
    readable: true,
    settingsExists: true,
    metaExists: true,
    settingsValidJson: true,
    metaValidJson: false,
    bundledWorldId: 'camelot-bundled',
  });
  assert.equal(freshInvalidMetaJson.pass, false);
  assert.equal(freshInvalidMetaJson.bundledWorldId, 'camelot-bundled');
  assert.ok(
    freshInvalidMetaJson.errors.some(
      message =>
        message.includes('meta.json') &&
        message.includes('not valid JSON') &&
        message.includes('camelot-bundled') &&
        message.includes('sanguo-bundled'),
    ),
  );

  const readonlyPass = evaluateG2({
    mode: 'existing-readonly',
    dataDir: '/tmp/existing',
    readable: true,
    preservedExisting: true,
    metaValidJson: true,
    bundledWorldId: 'camelot-bundled',
  });
  assert.equal(readonlyPass.pass, true);
  assert.equal(readonlyPass.skipped, true);
  assert.equal(readonlyPass.bundledWorldId, 'camelot-bundled');
  assert.equal(readonlyPass.metaValidJson, true);

  const readonlyDestroyed = evaluateG2({
    mode: 'existing-readonly',
    dataDir: '/tmp/existing',
    readable: true,
    preservedExisting: false,
  });
  assert.equal(readonlyDestroyed.pass, false);
  assert.ok(readonlyDestroyed.errors.some(message => message.includes('not preserved')));

  const unsupported = evaluateG2({mode: 'unsupported', reason: 'android record-only'});
  assert.equal(unsupported.pass, true);
  assert.equal(unsupported.skipped, true);
});

test('macOS open 启动参数：后台不抢焦点、隔离主目录且不使用隐藏模式', () => {
  const args = buildMacOpenArgs({
    appPath: '/Applications/Yggdrasill.app',
    isolatedHome: '/tmp/ygg-smoke-macos-x/home',
    outLog: '/tmp/ygg-smoke-macos-x/out.log',
    errLog: '/tmp/ygg-smoke-macos-x/err.log',
  });
  assert.ok(args.includes('-g'));
  assert.ok(args.includes('-n'));
  assert.ok(!args.includes('-j'));
  const envValues = args.filter((value, index) => args[index - 1] === '--env');
  assert.ok(envValues.includes('HOME=/tmp/ygg-smoke-macos-x/home'));
  assert.ok(envValues.includes('CFFIXED_USER_HOME=/tmp/ygg-smoke-macos-x/home'));
  assert.deepEqual(args.slice(-3), ['--stderr', '/tmp/ygg-smoke-macos-x/err.log', '/Applications/Yggdrasill.app']);
});

test('G3 空闲资源收敛与 G4 严重告警/崩溃/优雅退出判定器', () => {
  const sample = (cpuPercent, rssMb) => ({cpuPercent, rssKb: rssMb * 1024});
  const converged = evaluateG3({
    samples: [
      sample(40, 120),
      sample(30, 130),
      sample(20, 140),
      sample(4, 145),
      sample(2, 147),
      sample(1, 148),
    ],
    maxIdleCpu: 10,
    maxRssMb: 650,
  });
  assert.equal(converged.pass, true);
  assert.equal(converged.tailCount, 3);
  assert.equal(converged.tailCpuMedian, 2);
  assert.ok(converged.maxRssMbObserved < 650);
  assert.ok(converged.tailRssGrowthMb < 50);

  const busy = evaluateG3({
    samples: [sample(95, 100), sample(98, 100), sample(100, 101), sample(100, 101)],
    maxIdleCpu: 10,
    maxRssMb: 650,
  });
  assert.equal(busy.pass, false);
  assert.ok(busy.errors.some(message => message.includes('CPU median')));

  const highRss = evaluateG3({
    samples: [sample(1, 200), sample(1, 700), sample(1, 260), sample(1, 260)],
    maxIdleCpu: 10,
    maxRssMb: 650,
  });
  assert.equal(highRss.pass, false);
  assert.ok(highRss.errors.some(message => message.includes('peak RSS')));

  const leaking = evaluateG3({
    samples: [sample(1, 100), sample(1, 110), sample(1, 150), sample(1, 210)],
    maxIdleCpu: 10,
    maxRssMb: 650,
  });
  assert.equal(leaking.pass, false);
  assert.ok(leaking.errors.some(message => message.includes('RSS growth')));

  const insufficient = evaluateG3({samples: [], maxIdleCpu: 10, maxRssMb: 650});
  assert.equal(insufficient.pass, false);
  assert.ok(insufficient.errors.some(message => message.includes('insufficient')));

  const cleanExit = {
    requested: true,
    exitedBeforeRequest: false,
    exitedWithinTimeout: true,
    forcedKill: false,
    exitCode: 0,
    signal: null,
  };
  const g4Pass = evaluateG4({platform: 'linux', logText: 'started ok\nidle', crashReportNewCount: 0, exit: cleanExit});
  assert.equal(g4Pass.pass, true);
  assert.equal(g4Pass.severeMatches.length, 0);

  const g4Severe = evaluateG4({
    platform: 'linux',
    logText: 'RenderFlex overflowed by 12 pixels\npanicked at boom',
    crashReportNewCount: 0,
    exit: cleanExit,
  });
  assert.equal(g4Severe.pass, false);
  assert.equal(g4Severe.severeMatches.length, 2);

  const g4AndroidFatal = evaluateG4({
    platform: 'android',
    logText: 'FATAL EXCEPTION: main',
    crashReportNewCount: 0,
    exit: cleanExit,
  });
  assert.equal(g4AndroidFatal.pass, false);
  assert.ok(g4AndroidFatal.severeMatches.some(match => match.pattern === 'FATAL EXCEPTION'));

  const g4CrashReport = evaluateG4({
    platform: 'macos',
    logText: 'fine',
    crashReportNewCount: 1,
    exit: cleanExit,
  });
  assert.equal(g4CrashReport.pass, false);
  assert.ok(g4CrashReport.errors.some(message => message.includes('new crash report')));

  const g4CrashCheckError = evaluateG4({
    platform: 'macos',
    logText: 'fine',
    crashReportNewCount: null,
    crashCheckError: 'DiagnosticReports unreadable',
    exit: cleanExit,
  });
  assert.equal(g4CrashCheckError.pass, false);

  const g4Timeout = evaluateG4({
    platform: 'linux',
    logText: 'fine',
    crashReportNewCount: 0,
    exit: {...cleanExit, exitedWithinTimeout: false, forcedKill: true},
  });
  assert.equal(g4Timeout.pass, false);

  const g4EarlyExit = evaluateG4({
    platform: 'linux',
    logText: 'fine',
    crashReportNewCount: 0,
    exit: {requested: false, exitedBeforeRequest: true, exitedWithinTimeout: false, forcedKill: false},
  });
  assert.equal(g4EarlyExit.pass, false);
});

test('Windows 退出处理：区分交互主窗口 WM_CLOSE 与无头会话 NO_WINDOW', async () => {
  // 分支 1：CloseMainWindow() 返回 True 且在超时内退出 → 正常退出。
  {
    let clock = 0;
    let alive = true;
    const calls = [];
    const result = await terminateWindowsPid(1001, 500, {
      isAlive: () => alive,
      now: () => clock,
      sleep: async ms => {
        clock += ms;
        if (clock >= 200) alive = false;
      },
      runPowerShell: async script => {
        calls.push(['ps', script]);
        return {ok: true, stdout: 'SENT\r\n', stderr: '', code: 0};
      },
      runTaskkill: async pid => {
        calls.push(['taskkill', pid]);
        return {ok: true, stdout: '', stderr: '', code: 0};
      },
    });
    assert.deepEqual(result, {exitedWithinTimeout: true, forcedKill: false, exitCode: null, signal: null});
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'ps');
  }

  // 分支 2：CloseMainWindow() 返回 True 但超时未退出 → forcedKill: true。
  {
    let clock = 0;
    const calls = [];
    const result = await terminateWindowsPid(1002, 300, {
      isAlive: () => true,
      now: () => clock,
      sleep: async ms => {
        clock += ms;
      },
      runPowerShell: async script => {
        calls.push(['ps', script]);
        if (script.includes('CloseMainWindow')) return {ok: true, stdout: 'SENT\n', stderr: '', code: 0};
        return {ok: true, stdout: '', stderr: '', code: 0};
      },
      runTaskkill: async pid => {
        calls.push(['taskkill', pid]);
        return {ok: true, stdout: '', stderr: '', code: 0};
      },
    });
    assert.deepEqual(result, {exitedWithinTimeout: false, forcedKill: true, exitCode: null, signal: null});
    assert.equal(calls.filter(([kind]) => kind === 'taskkill').length, 0);
    assert.ok(calls.some(([, script]) => String(script).includes('Stop-Process')));
  }

  // 分支 3：无头会话 CloseMainWindow() 返回 False，经 taskkill /T 正常退出。
  {
    let clock = 0;
    let alive = true;
    let taskkillCalled = false;
    let stopCalled = false;
    const result = await terminateWindowsPid(1003, 5000, {
      isAlive: () => alive,
      now: () => clock,
      sleep: async ms => {
        clock += ms;
        if (taskkillCalled && clock >= 200) alive = false;
      },
      runPowerShell: async script => {
        if (script.includes('CloseMainWindow')) return {ok: true, stdout: 'NO_WINDOW\r\n', stderr: '', code: 0};
        if (script.includes('Stop-Process')) stopCalled = true;
        return {ok: true, stdout: '', stderr: '', code: 0};
      },
      runTaskkill: async () => {
        taskkillCalled = true;
        return {ok: true, stdout: '', stderr: '', code: 0};
      },
    });
    assert.deepEqual(result, {exitedWithinTimeout: true, forcedKill: false, exitCode: null, signal: null});
    assert.equal(taskkillCalled, true);
    assert.equal(stopCalled, false);
  }

  // 分支 4：无头会话 CloseMainWindow() 返回 False 且 taskkill /T 仍无响应 → Stop-Process 后退出仍记正常退出。
  {
    let clock = 0;
    let alive = true;
    let taskkillCalled = false;
    let stopCalled = false;
    const result = await terminateWindowsPid(1004, 5000, {
      isAlive: () => alive,
      now: () => clock,
      sleep: async ms => {
        clock += ms;
      },
      runPowerShell: async script => {
        if (script.includes('CloseMainWindow')) return {ok: true, stdout: 'NO_WINDOW\n', stderr: '', code: 0};
        if (script.includes('Stop-Process')) {
          stopCalled = true;
          alive = false;
        }
        return {ok: true, stdout: '', stderr: '', code: 0};
      },
      runTaskkill: async () => {
        taskkillCalled = true;
        return {ok: false, stdout: '', stderr: 'no window', code: 1};
      },
    });
    assert.deepEqual(result, {exitedWithinTimeout: true, forcedKill: false, exitCode: null, signal: null});
    assert.equal(taskkillCalled, true);
    assert.equal(stopCalled, true);
  }
});

test('工作流 YAML 语法、cargokit 锁版与四端冷启动烟测接线', async () => {
  const clientCiText = await fs.readFile(path.join(repo, '.github/workflows/client-ci.yml'), 'utf8');
  const releaseText = await fs.readFile(path.join(repo, '.github/workflows/release.yml'), 'utf8');
  const cargokitText = await fs.readFile(path.join(repo, 'client/rust/cargokit.yaml'), 'utf8');

  const clientCi = parseYaml(clientCiText);
  const release = parseYaml(releaseText);
  const cargokit = parseYaml(cargokitText);
  assert.ok(clientCi && typeof clientCi === 'object' && clientCi.jobs, 'client-ci.yml parsed');
  assert.ok(release && typeof release === 'object' && release.jobs, 'release.yml parsed');
  for (const configuration of ['debug', 'profile', 'release']) {
    assert.deepEqual(cargokit.cargo[configuration].extra_flags, ['--locked', '--lib'], `cargokit ${configuration} extra_flags`);
  }

  const clientCiJoined = collectStrings(clientCi).join('\n');
  const releaseJoined = collectStrings(release).join('\n');
  for (const [label, text] of [['client-ci.yml', clientCiJoined], ['release.yml', releaseJoined]]) {
    const cargoLines = text.split('\n').map(line => line.trim()).filter(line => /\bcargo\s+(tree|clippy|test|build)\b/.test(line));
    assert.ok(cargoLines.length >= 4, `${label} has cargo gate commands`);
    for (const line of cargoLines) {
      assert.match(line, /--locked/, `${label} cargo command missing --locked: ${line}`);
    }
    const pubGetLines = text.split('\n').map(line => line.trim()).filter(line => line.startsWith('flutter pub get'));
    assert.ok(pubGetLines.length >= 3, `${label} has flutter pub get commands`);
    for (const line of pubGetLines) {
      assert.match(line, /--enforce-lockfile/, `${label} flutter pub get missing --enforce-lockfile: ${line}`);
    }
    const condensed = text.replace(/\\\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ');
    for (const platform of ['linux', 'macos', 'windows']) {
      assert.ok(
        condensed.includes(`smoke-packaged-app.mjs --platform ${platform}`),
        `${label} wiring for packaged ${platform} smoke test`,
      );
    }
    assert.ok(
      condensed.includes('smoke-packaged-app.mjs --platform macos --app "$APP_BUNDLE" --boot-ms 60000 --json'),
      `${label} macOS smoke test uses 60s boot window`,
    );
  }

  assert.ok(clientCiJoined.includes('cargo build --locked --manifest-path client/rust/Cargo.toml --release'));
  assert.ok(clientCiJoined.includes('cargo build --locked --manifest-path client/rust/Cargo.toml --lib'));
  assert.ok(clientCiJoined.includes('YGG_FFI_RELEASE=1 flutter test test/ffi_smoke_test.dart -r expanded'));
  assert.ok(releaseJoined.includes('YGG_FFI_RELEASE=1 flutter test test/ffi_smoke_test.dart -r expanded'));
  for (const [label, text] of [['client-ci.yml', clientCiJoined], ['release.yml', releaseJoined]]) {
    assert.ok(text.includes('xvfb-run -a -s "-screen 0 1360x860x24"'), `${label} xvfb smoke invocation`);
    assert.ok(text.includes('libgl1-mesa-dri'), `${label} installs libgl1-mesa-dri`);
    assert.ok(text.includes('xvfb'), `${label} installs xvfb`);
    assert.ok(text.includes('not found'), `${label} ldd checks missing libraries`);
    assert.ok(text.includes('lib(ssl|crypto)\\.so'), `${label} ldd checks OpenSSL libraries`);
  }

  const androidSteps = release.jobs['build-android'].steps;
  const apksignerStep = androidSteps.find(step => typeof step.run === 'string' && step.run.includes('apksigner'));
  assert.ok(apksignerStep, 'release.yml build-android verifies Android release certificate with apksigner');
  assert.ok(
    apksignerStep.run.includes('build/app/outputs/flutter-apk/app-arm64-v8a-release.apk'),
    'release.yml apksigner check covers arm64-v8a split APK',
  );
  assert.ok(
    apksignerStep.run.includes('build/app/outputs/flutter-apk/app-x86_64-release.apk'),
    'release.yml apksigner check covers x86_64 split APK',
  );
  assert.match(
    apksignerStep.run,
    /for\s+apk\s+in\s+[\s\S]*app-arm64-v8a-release\.apk[\s\S]*app-x86_64-release\.apk[\s\S]*do[\s\S]*apksigner"\s+verify\s+--verbose\s+--print-certs\s+"\$apk"/,
    'release.yml loops apksigner verification over both split APKs',
  );
  const emulatorStep = androidSteps.find(step => typeof step.uses === 'string' && step.uses.includes('reactivecircus/android-emulator-runner@v2'));
  assert.ok(emulatorStep, 'release.yml build-android uses android-emulator-runner');
  assert.equal(emulatorStep.with['api-level'], 34);
  assert.equal(emulatorStep.with.arch, 'x86_64');
  assert.ok(String(emulatorStep.with['emulator-options']).includes('-no-window'));
  assert.ok(String(emulatorStep.with['emulator-options']).includes('-gpu swiftshader_indirect'));
  assert.ok(String(emulatorStep.with['emulator-options']).includes('-no-audio'));
  assert.ok(
    String(emulatorStep.with.script).includes(
      'smoke-packaged-app.mjs --platform android --app client/build/app/outputs/flutter-apk/app-x86_64-release.apk',
    ),
    'release.yml Android emulator smoke test targets x86_64 split APK',
  );

  // Verify bundled yggdrasill-mcp wiring across all three desktop targets & Nix
  for (const [label, text] of [['client-ci.yml', clientCiJoined], ['release.yml', releaseJoined]]) {
    assert.ok(
      text.includes('cargo build --locked --release --manifest-path client/rust/Cargo.toml --bin yggdrasill-mcp'),
      `${label} builds bundled yggdrasill-mcp with --locked`,
    );
    assert.ok(
      text.includes('Contents/Helpers/yggdrasill-mcp'),
      `${label} installs yggdrasill-mcp into macOS Contents/Helpers/`,
    );
    const macInstallIdx = text.indexOf('Contents/Helpers/yggdrasill-mcp');
    const macSignIdx = text.indexOf('codesign --force --deep');
    assert.ok(macInstallIdx >= 0 && macSignIdx > macInstallIdx, `${label} installs macOS helper before codesign`);
    assert.ok(
      text.includes('client/build/linux/${MATRIX_ARCH}/release/bundle/yggdrasill-mcp'),
      `${label} installs yggdrasill-mcp into arch-scoped Linux bundle`,
    );
    assert.ok(
      text.includes('test -x "$BUNDLE_DIR/yggdrasill-mcp"'),
      `${label} checks Linux yggdrasill-mcp executable`,
    );
    assert.ok(
      text.includes('ldd "$BUNDLE_DIR/yggdrasill-mcp"'),
      `${label} checks Linux yggdrasill-mcp shared libs`,
    );
    assert.ok(
      text.includes('yggdrasill-mcp.exe'),
      `${label} packages and verifies Windows yggdrasill-mcp.exe`,
    );
    assert.ok(
      text.includes('file -b "$bin"'),
      `${label} verifies Linux ELF architecture via file`,
    );
    assert.ok(
      text.includes('lipo -archs'),
      `${label} verifies macOS Mach-O architecture via lipo`,
    );
    assert.ok(
      text.includes('Assert-PeMachine'),
      `${label} verifies Windows PE COFF Machine header`,
    );
    assert.ok(
      text.includes('"/DArchAllowed=$env:MATRIX_INNO_ARCH"'),
      `${label} passes ArchAllowed to Inno Setup`,
    );
    assert.ok(
      text.includes('git clone --branch 3.44.5 --depth 1 https://github.com/flutter/flutter.git'),
      `${label} bootstraps native ARM64 Flutter SDK via git clone`,
    );
  }
  assert.equal(clientCi.jobs['desktop-build'].strategy.matrix.include.length, 6, 'client-ci desktop matrix has 6 targets');
  assert.equal(release.jobs['build-desktop'].strategy.matrix.include.length, 6, 'release desktop matrix has 6 targets');
  assert.equal(clientCi.jobs['desktop-build'].strategy['fail-fast'], false, 'client-ci desktop matrix must disable fail-fast');
  assert.equal(release.jobs['build-desktop'].strategy['fail-fast'], false, 'release desktop matrix must disable fail-fast');
  const issText = await fs.readFile(path.join(repo, 'client/windows/installer/yggdrasill.iss'), 'utf8');
  assert.match(issText, /#define ArchAllowed "x64compatible"/);
  assert.match(issText, /ArchitecturesAllowed=\{#ArchAllowed\}/);
  const xcconfigText = await fs.readFile(path.join(repo, 'client/macos/Flutter/Flutter-Release.xcconfig'), 'utf8');
  assert.match(xcconfigText, /^YGG_HOST_ARCH_arm64\s*=\s*arm64$/m);
  assert.match(xcconfigText, /^YGG_HOST_ARCH_arm64e\s*=\s*arm64$/m);
  assert.match(xcconfigText, /^YGG_HOST_ARCH_x86_64\s*=\s*x86_64$/m);
  assert.match(xcconfigText, /^ARCHS\s*=\s*\$\(YGG_HOST_ARCH_\$\(NATIVE_ARCH_ACTUAL\)\)$/m);
  assert.doesNotMatch(xcconfigText, /^ARCHS\s*=\s*\$\(NATIVE_ARCH_ACTUAL\)$/m);
  assert.doesNotMatch(xcconfigText, /ARCHS_STANDARD/);
  assert.doesNotMatch(xcconfigText, /^ARCHS\s*=\s*arm64$/m);
  const podfileText = await fs.readFile(path.join(repo, 'client/macos/Podfile'), 'utf8');
  assert.match(podfileText, /build_settings\['YGG_HOST_ARCH_arm64'\]\s*=\s*'arm64'/);
  assert.match(podfileText, /build_settings\['YGG_HOST_ARCH_arm64e'\]\s*=\s*'arm64'/);
  assert.match(podfileText, /build_settings\['YGG_HOST_ARCH_x86_64'\]\s*=\s*'x86_64'/);
  assert.match(podfileText, /build_settings\['ARCHS'\]\s*=\s*'\$\(YGG_HOST_ARCH_\$\(NATIVE_ARCH_ACTUAL\)\)'/);
  assert.doesNotMatch(podfileText, /build_settings\['ARCHS'\]\s*=\s*'\$\(NATIVE_ARCH_ACTUAL\)'/);
  assert.doesNotMatch(podfileText, /build_settings\['ARCHS'\]\s*=\s*'arm64'/);
  assert.doesNotMatch(podfileText, /ARCHS_STANDARD/);
  const nixClient = await fs.readFile(path.join(repo, 'nix/client.nix'), 'utf8');
  assert.ok(nixClient.includes('"--bin" "yggdrasill-mcp"'), 'nix/client.nix builds yggdrasill-mcp binary');
  assert.ok(nixClient.includes('$out/app/yggdrasill/yggdrasill-mcp'), 'nix/client.nix installs sibling helper');
  assert.ok(nixClient.includes('$out/bin/yggdrasill-mcp'), 'nix/client.nix installs bin symlink/file');
});

test('随包 yggdrasill-mcp 路径解析与 --version 可选校验', async t => {
  assert.equal(
    resolveBundledMcpPath('macos', '/tmp/Yggdrasill.app'),
    '/tmp/Yggdrasill.app/Contents/Helpers/yggdrasill-mcp',
  );
  assert.equal(
    resolveBundledMcpPath('linux', '/tmp/bundle/yggdrasill_client'),
    '/tmp/bundle/yggdrasill-mcp',
  );
  assert.equal(
    resolveBundledMcpPath('windows', '/tmp/Release/yggdrasill_client.exe'),
    '/tmp/Release/yggdrasill-mcp.exe',
  );
  assert.equal(resolveBundledMcpPath('android', '/tmp/app.apk'), null);

  const dir = await makeTempDir(t, 'ygg-mcp-smoke-');
  const linuxBin = path.join(dir, 'yggdrasill_client');
  await fs.writeFile(linuxBin, '#!/bin/sh\n', {mode: 0o755});

  // 旧合成包不含 yggdrasill-mcp 时按 skipped 兼容通过
  const missing = await verifyBundledMcpVersion('linux', linuxBin);
  assert.equal(missing.present, false);
  assert.equal(missing.pass, true);
  assert.equal(missing.skipped, true);

  // 存在且 --version 返回 0 时通过
  const mcpBin = path.join(dir, 'yggdrasill-mcp');
  await fs.writeFile(mcpBin, '#!/bin/sh\necho "yggdrasill-mcp 1.4.1"\n', {mode: 0o755});
  const ok = await verifyBundledMcpVersion('linux', linuxBin);
  assert.equal(ok.present, true);
  assert.equal(ok.pass, true);
  assert.equal(ok.version, 'yggdrasill-mcp 1.4.1');

  // 存在但返回非 0 时失败
  await fs.writeFile(mcpBin, '#!/bin/sh\necho "boom" >&2\nexit 2\n', {mode: 0o755});
  const fail = await verifyBundledMcpVersion('linux', linuxBin);
  assert.equal(fail.present, true);
  assert.equal(fail.pass, false);
  assert.match(fail.error, /boom/);
});

test('模拟子进程：正常首启收敛退出（CLI JSON 输出）', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'normal');
  const env = {...process.env};
  delete env.CI;
  delete env.GITHUB_ACTIONS;
  const {stdout} = await execFileAsync(process.execPath, [
    smokeScript,
    '--platform', 'linux',
    '--app', fake,
    '--boot-ms', '250',
    '--sample-seconds', '0.25',
    '--json',
  ], {timeout: 15000, env});
  const report = JSON.parse(stdout);
  assert.equal(report.ok, true);
  assert.equal(report.platform, 'linux');
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G1.aliveAtBoot, true);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G2.skipped, false);
  assert.equal(report.gates.G2.mode, 'fresh');
  assert.equal(report.gates.G2.settingsExists, true);
  assert.equal(report.gates.G2.metaExists, true);
  assert.equal(report.gates.G3.pass, true);
  assert.ok(report.gates.G3.samples.length >= 2);
  assert.equal(report.gates.G4.pass, true);
  assert.equal(report.gates.G4.severeMatches.length, 0);
  assert.equal(report.gates.G4.exit.exitedWithinTimeout, true);
  assert.equal(report.cleanup.isolationTempDirRemoved, true);
});

test('模拟子进程：英文首启仅落盘 camelot-bundled meta.json 时 G2 通过', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'camelot-first-launch');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.25,
    exitTimeoutMs: 1000,
    env: {},
  });
  assert.equal(report.ok, true);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G2.mode, 'fresh');
  assert.equal(report.gates.G2.metaExists, true);
  assert.equal(report.gates.G2.metaValidJson, true);
  assert.equal(report.gates.G2.bundledWorldId, 'camelot-bundled');
  assert.equal(report.gates.G3.pass, true);
  assert.equal(report.gates.G4.pass, true);
});

test('模拟子进程：camelot-bundled meta.json 为非法 JSON 时 G2 失败', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'camelot-invalid-json');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.25,
    exitTimeoutMs: 1000,
    env: {},
  });
  assert.equal(report.ok, false);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, false);
  assert.equal(report.gates.G2.mode, 'fresh');
  assert.equal(report.gates.G2.metaExists, true);
  assert.equal(report.gates.G2.metaValidJson, false);
  assert.equal(report.gates.G2.bundledWorldId, 'camelot-bundled');
  assert.ok(
    report.gates.G2.errors.some(
      message => message.includes('meta.json') && message.includes('not valid JSON'),
    ),
  );
  assert.equal(report.gates.G4.pass, true);
});

test('模拟子进程：延迟落盘 meta.json 经 G3 后复检通过', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'delayed-meta');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.9,
    exitTimeoutMs: 1000,
    env: {},
  });
  assert.equal(report.ok, true);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G2.mode, 'fresh');
  assert.equal(report.gates.G2.settingsExists, true);
  assert.equal(report.gates.G2.metaExists, true);
  assert.equal(report.gates.G3.pass, true);
  assert.equal(report.gates.G4.pass, true);
});

test('模拟子进程：高 bootMs 下 G2 就绪后自适应提前完成', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'normal');
  const bootMs = 12000;
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs,
    sampleSeconds: 0.25,
    exitTimeoutMs: 1000,
    env: {},
  });
  assert.equal(report.ok, true);
  assert.equal(report.process.bootMs, bootMs);
  assert.equal(report.gates.G1.bootMs, bootMs);
  assert.equal(typeof report.process.bootElapsedMs, 'number');
  assert.equal(report.gates.G1.bootElapsedMs, report.process.bootElapsedMs);
  assert.ok(report.process.bootElapsedMs >= DEFAULT_BOOT_MS);
  assert.ok(report.process.bootElapsedMs < bootMs - 1000);
  assert.ok(report.durationMs < bootMs);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G3.pass, true);
  assert.equal(report.gates.G4.pass, true);
});

test('模拟子进程：G2 最终失败附带轻量诊断', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'late-meta');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.25,
    exitTimeoutMs: 1000,
    env: {},
  });
  assert.equal(report.ok, false);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, false);
  assert.equal(report.gates.G2.mode, 'fresh');
  assert.equal(report.gates.G2.metaExists, false);
  assert.ok(report.gates.G2.diagnostics, 'G2 failure diagnostics should be present');
  assert.ok(report.gates.G2.diagnostics.dataDirEntries.includes('settings.json'));
  assert.ok(report.gates.G2.diagnostics.dataDirEntries.includes('worlds'));
  assert.ok(report.gates.G2.diagnostics.worldsEntries.includes('sanguo-bundled'));
  assert.match(report.gates.G2.diagnostics.logSummary, /world extraction still pending/);
  assert.ok(report.gates.G2.diagnostics.logSummary.length <= 500);
  assert.equal(report.gates.G4.pass, true);
});

test('模拟子进程：existing-readonly 下既有 camelot-bundled meta.json 纳入只读快照', async t => {
  const workDir = await makeTempDir(t, 'ygg-smoke-guard-camelot-');
  const dataDir = path.join(workDir, 'data', 'dev.groundgrounder.yggdrasill_client');
  const camelotMeta = path.join(dataDir, 'worlds', 'camelot-bundled', 'meta.json');
  await fs.mkdir(path.dirname(camelotMeta), {recursive: true});
  await fs.writeFile(camelotMeta, '{"id":"camelot-bundled"}\n');

  const guard = await probeAppDataGuard([dataDir]);
  const snapshot = await snapshotAppData(guard);
  assert.ok(
    snapshot.files.some(
      entry => entry.dir === dataDir && entry.rel === 'worlds/camelot-bundled/meta.json',
    ),
    'camelot-bundled meta.json should be captured in the read-only snapshot',
  );

  const fake = await linkFakeApp(workDir, 'idle-guard');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.25,
    exitTimeoutMs: 1000,
    cleanupFreshAppdata: true,
    workDir,
    env: {},
  });
  assert.equal(report.ok, true);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G2.skipped, true);
  assert.equal(report.gates.G2.mode, 'existing-readonly');
  assert.equal(report.gates.G2.bundledWorldId, 'camelot-bundled');
  assert.equal(report.gates.G2.metaExists, true);
  assert.equal(report.gates.G2.metaValidJson, true);
  assert.equal(report.gates.G2.existingFileHashesUnchanged, true);
  assert.equal(report.gates.G3.pass, true);
  assert.equal(report.gates.G4.pass, true);
  assert.equal(await fs.readFile(camelotMeta, 'utf8'), '{"id":"camelot-bundled"}\n');
});

test('模拟子进程：既有 appDataDir 非破坏性保护', async t => {
  const workDir = await makeTempDir(t, 'ygg-smoke-guard-');
  const dataDir = path.join(workDir, 'data', 'dev.groundgrounder.yggdrasill_client');
  const sentinel = path.join(dataDir, 'existing-user-file.txt');
  await fs.mkdir(dataDir, {recursive: true});
  await fs.writeFile(sentinel, 'keep-me\n');
  const fake = await linkFakeApp(workDir, 'idle-guard');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.25,
    exitTimeoutMs: 1000,
    cleanupFreshAppdata: true,
    workDir,
    env: {},
  });
  assert.equal(report.ok, true);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G2.skipped, true);
  assert.equal(report.gates.G2.mode, 'existing-readonly');
  assert.equal(report.gates.G2.preservedExisting, true);
  assert.equal(report.gates.G3.pass, true);
  assert.equal(report.gates.G4.pass, true);
  assert.equal(report.cleanup.freshAppDataCleaned, false);
  assert.ok(report.cleanup.freshAppDataCleanupSkippedReason.includes('preserved'));
  assert.equal(await fs.readFile(sentinel, 'utf8'), 'keep-me\n');
  const stat = await fs.stat(dataDir);
  assert.equal(stat.isDirectory(), true);
});

test('模拟子进程：提前崩溃退出', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'early-crash');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.25,
    exitTimeoutMs: 800,
    env: {},
  });
  assert.equal(report.ok, false);
  assert.equal(report.gates.G1.pass, false);
  assert.equal(report.gates.G1.exitedEarly, true);
  assert.equal(report.gates.G2.pass, false);
  assert.equal(report.gates.G3.pass, false);
  assert.equal(report.gates.G4.pass, false);
  assert.ok(report.gates.G4.errors.some(message => message.includes('exited before graceful shutdown')));
});

test('模拟子进程：严重日志告警触发 G4 失败', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'severe-log');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.25,
    exitTimeoutMs: 1000,
    env: {},
  });
  assert.equal(report.ok, false);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G3.pass, true);
  assert.equal(report.gates.G4.pass, false);
  const patterns = report.gates.G4.severeMatches.map(match => match.pattern);
  assert.ok(patterns.includes('RenderFlex overflowed'));
  assert.ok(patterns.includes('panicked at'));
});

test('模拟子进程：CPU 死循环不收敛触发 G3 失败', async t => {
  const dir = await makeTempDir(t);
  const fake = await linkFakeApp(dir, 'busy-loop');
  const report = await runSmoke({
    platform: 'linux',
    app: fake,
    bootMs: 250,
    sampleSeconds: 0.35,
    maxIdleCpu: 10,
    maxRssMb: 650,
    exitTimeoutMs: 1000,
    env: {},
  });
  assert.equal(report.ok, false);
  assert.equal(report.gates.G1.pass, true);
  assert.equal(report.gates.G2.pass, true);
  assert.equal(report.gates.G3.pass, false);
  assert.ok(report.gates.G3.tailCpuMedian > 10);
  assert.ok(report.gates.G3.errors.some(message => message.includes('CPU median')));
  assert.equal(report.gates.G4.pass, true);
});
