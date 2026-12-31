import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {codepointCompare} from '../../core/utils.mjs';

const client = fileURLToPath(new URL('..', import.meta.url));
const lockPath = path.join(client, 'skills-lock.json');
const bundlePath = path.join(client, 'rust/assets/ygg_skills.generated.json.gz');
const pin = {
  repository: 'https://github.com/groundgrounder/yggdrasill-skills',
  tag: 'v0.4.0',
  commit: '7cfea5a2fe413b7089fb5bf0c54e1ad920e5a03d',
  schemaVersion: 1,
  skillsCount: 16,
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function readIfPresent(filename) {
  try {
    return await fs.readFile(filename);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

async function defaultSource() {
  // 支持常规 checkout 与放在独立 worktrees 目录下的 checkout。
  for (const base of ['../..', '../../..']) {
    const dir = path.resolve(client, base, 'yggdrasill-skills');
    try {
      if ((await fs.stat(dir)).isDirectory()) return dir;
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
}

export async function prepareSkills(args = process.argv.slice(2)) {
  let selected;
  let refresh = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--refresh') refresh = true;
    else if (args[i] === '--skills-dir' && args[i + 1] && !args[i + 1].startsWith('--')) {
      selected = args[++i];
    } else {
      throw new Error('用法：prepare-skills.mjs [--skills-dir <dir>] [--refresh]');
    }
  }
  const source = selected || process.env.YGG_SKILLS_DIR || await defaultSource();
  const existing = await readIfPresent(bundlePath);
  const lockSource = await readIfPresent(lockPath);
  const lockBytes = lockSource && Buffer.from(lockSource.toString('utf8').replace(/\r\n/gu, '\n'));
  const lock = lockBytes && JSON.parse(lockBytes);
  if (!source) {
    if (refresh || !existing || !lock) throw new Error('缺少锁定的 Skills 源仓或离线资产');
    if (!Object.entries(pin).every(([key, value]) => lock[key] === value) ||
        lock.bundleSha256Scope !== 'gzip' || hash(existing) !== lock.bundleSha256) {
      throw new Error('离线 Skills 资产与锁定清单不一致');
    }
    console.log(`[prepare-skills] ${existing.length} bytes sha256=${lock.bundleSha256} (up-to-date, offline)`);
    return;
  }

  // 只读取锁定 Git 树，避免本地未跟踪文件或工作区换行转换进入产物。
  const git = (...args) => execFileSync('git', ['-C', source, ...args], {maxBuffer: 8 * 1024 * 1024});
  if (git('cat-file', '-t', pin.commit).toString().trim() !== 'commit') {
    throw new Error('锁定 Skills 提交不存在或不是 commit');
  }
  let hasTag = false;
  try {
    git('show-ref', '--verify', '--quiet', `refs/tags/${pin.tag}`);
    hasTag = true;
  } catch (err) {
    if (err?.status !== 1) throw err;
  }
  if (hasTag && git('rev-parse', `${pin.tag}^{commit}`).toString().trim() !== pin.commit) {
    throw new Error('Skills 标签与锁定提交不一致');
  }
  const readBlob = name => git('show', `${pin.commit}:${name}`);
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  const catalog = JSON.parse(decoder.decode(readBlob('catalog.json')));
  const ids = new Set(catalog.skills.map(skill => skill.id));
  if (catalog.schemaVersion !== pin.schemaVersion || `v${catalog.version}` !== pin.tag ||
      catalog.categories.length !== 4 || catalog.skills.length !== pin.skillsCount ||
      ids.size !== pin.skillsCount || [...ids].some(id => !/^ygg-[a-z-]+$/u.test(id))) {
    throw new Error('锁定 Skills 目录无效');
  }
  const paths = git('ls-tree', '-rz', pin.commit, '--', 'catalog.json', 'skills')
    .toString().split('\0').filter(Boolean).flatMap(record => {
      const [header, name] = record.split('\t', 2);
      const [, id, tail] = /^skills\/([^/]+)\/(.+)$/u.exec(name) ?? [];
      const include = name === 'catalog.json' || (ids.has(id) && (
        tail === 'SKILL.md' || (tail.startsWith('references/') &&
          /\.(?:md|markdown|txt)$/iu.test(tail) &&
          !tail.split('/').some(segment => segment.startsWith('.') || ['test', 'scripts', 'node_modules'].includes(segment)))
      ));
      if (!include) return [];
      if (!header.startsWith('100644 blob ') && !header.startsWith('100755 blob ')) {
        throw new Error(`Skills 资产须为普通文件：${name}`);
      }
      return [name];
    }).sort(codepointCompare);
  for (const id of ids) {
    if (!paths.includes(`skills/${id}/SKILL.md`)) throw new Error(`缺少 Skill：${id}`);
  }
  const files = {};
  const manifest = paths.map(name => {
    const bytes = readBlob(name);
    files[name] = decoder.decode(bytes);
    return {path: name, sha256: hash(bytes)};
  });
  const bundle = gzipSync(Buffer.from(JSON.stringify({files})), {level: 9});
  bundle.fill(0, 4, 8);
  bundle[9] = 3;
  const next = {...pin, fileCount: paths.length, bundleSha256Scope: 'gzip', bundleSha256: hash(bundle), files: manifest};
  const nextLock = Buffer.from(`${JSON.stringify(next, null, 2)}\n`);
  if (!refresh && !lockBytes?.equals(nextLock)) {
    throw new Error('Skills 打包结果与锁定清单不一致，请检查源仓或使用 --refresh');
  }
  if (!lockBytes?.equals(nextLock)) await fs.writeFile(lockPath, nextLock);
  const changed = !existing?.equals(bundle);
  if (changed) {
    await fs.mkdir(path.dirname(bundlePath), {recursive: true});
    await fs.writeFile(bundlePath, bundle);
  }
  console.log(`[prepare-skills] ${bundle.length} bytes files=${paths.length} sha256=${next.bundleSha256} (${changed ? 'updated' : 'up-to-date'})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareSkills().catch(err => {
    console.error('[prepare-skills]', err.message);
    process.exitCode = 1;
  });
}
