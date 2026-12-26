import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');

const APP_ID = 'dev.groundgrounder.yggdrasill_client';
const DESKTOP_PATH = path.join(REPO_ROOT, 'client', 'linux', 'packaging', `${APP_ID}.desktop`);
const SCRIPT_PATH = path.join(REPO_ROOT, 'client', 'linux', 'packaging', 'package-linux.sh');
const RELEASE_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'release.yml');
const CLIENT_CI_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'client-ci.yml');

function hasCommand(name) {
  const res = spawnSync('bash', ['-c', `command -v "${name}" >/dev/null 2>&1`], {
    encoding: 'utf8',
  });
  return res.status === 0;
}

function lintBashScript(scriptText, label) {
  // Replace GitHub Actions template expressions so bash -n can validate shell syntax.
  const sanitized = scriptText.replace(/\$\{\{[\s\S]*?\}\}/g, 'GHA_EXPR');
  const res = spawnSync('bash', ['-n'], {
    input: sanitized,
    encoding: 'utf8',
  });
  assert.equal(
    res.status,
    0,
    `bash -n failed for ${label}:\n${res.stderr || res.stdout}`,
  );
}

test('desktop entry template contains required fields consistent with Linux CMake metadata', () => {
  assert.ok(fs.existsSync(DESKTOP_PATH), 'missing desktop entry template');
  const content = fs.readFileSync(DESKTOP_PATH, 'utf8');
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  assert.equal(lines[0], '[Desktop Entry]');

  const fields = new Map();
  for (const line of lines.slice(1)) {
    const idx = line.indexOf('=');
    assert.ok(idx > 0, `invalid desktop entry line: ${line}`);
    fields.set(line.slice(0, idx), line.slice(idx + 1));
  }

  assert.equal(fields.get('Type'), 'Application');
  assert.equal(fields.get('Name'), 'Yggdrasill');
  assert.equal(fields.get('Comment'), 'AI writing and roleplay workbench');
  assert.equal(fields.get('Exec'), '/usr/bin/yggdrasill %U');
  assert.equal(fields.get('Icon'), APP_ID);
  assert.equal(fields.get('Terminal'), 'false');
  assert.equal(fields.get('Categories'), 'Office;');
  assert.equal(fields.get('StartupWMClass'), APP_ID);
  assert.equal(fields.get('StartupNotify'), 'true');

  const cmake = fs.readFileSync(path.join(REPO_ROOT, 'client', 'linux', 'CMakeLists.txt'), 'utf8');
  assert.match(cmake, new RegExp(`APPLICATION_ID\\s+"${APP_ID.replace(/\./g, '\\.')}"`));
});

test('package-linux.sh is executable and passes bash -n syntax check', () => {
  assert.ok(fs.existsSync(SCRIPT_PATH), 'missing package-linux.sh');
  const stat = fs.statSync(SCRIPT_PATH);
  assert.notEqual(stat.mode & 0o111, 0, 'package-linux.sh must have executable permission (0755)');

  const res = spawnSync('bash', ['-n', SCRIPT_PATH], {encoding: 'utf8'});
  assert.equal(res.status, 0, `bash -n failed:\n${res.stderr}`);
});

test('release.yml and client-ci.yml parse with 0 YAML errors, configure ubuntu-22.04 DEB/RPM packaging, and pass bash -n on all bash steps', () => {
  const releaseRaw = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
  const clientCiRaw = fs.readFileSync(CLIENT_CI_WORKFLOW_PATH, 'utf8');

  const releaseDoc = YAML.parseDocument(releaseRaw);
  assert.deepEqual(releaseDoc.errors, [], `release.yml YAML errors: ${releaseDoc.errors}`);
  const release = releaseDoc.toJS();

  const clientCiDoc = YAML.parseDocument(clientCiRaw);
  assert.deepEqual(clientCiDoc.errors, [], `client-ci.yml YAML errors: ${clientCiDoc.errors}`);
  const clientCi = clientCiDoc.toJS();

  // Verify release.yml jobs and runner baselines
  assert.equal(release.jobs.verify['runs-on'], 'ubuntu-24.04');
  assert.equal(release.jobs['build-android']['runs-on'], 'ubuntu-24.04');
  assert.equal(release.jobs['publish-release']['runs-on'], 'ubuntu-24.04');

  const relLinuxMatrix = release.jobs['build-desktop'].strategy.matrix.include.find(
    (entry) => entry.platform === 'linux',
  );
  assert.ok(relLinuxMatrix, 'release.yml missing Linux desktop matrix entry');
  assert.equal(relLinuxMatrix.os, 'ubuntu-22.04');

  const relDesktopSteps = release.jobs['build-desktop'].steps;
  const relAptStep = relDesktopSteps.find((s) =>
    typeof s.run === 'string' && s.run.includes('libgtk-3-dev'),
  );
  assert.ok(relAptStep, 'release.yml missing Linux apt dependency step');
  assert.match(relAptStep.run, /\brpm\b/);

  const relPkgStep = relDesktopSteps.find((s) =>
    typeof s.run === 'string' && s.run.includes('package-linux.sh'),
  );
  assert.ok(relPkgStep, 'release.yml missing package-linux.sh step');
  assert.match(relPkgStep.run, /bash client\/linux\/packaging\/package-linux\.sh/);

  const relDebUpload = relDesktopSteps.find((s) => s.with?.name === 'release-linux-x64-deb');
  assert.ok(relDebUpload, 'release.yml missing release-linux-x64-deb upload step');
  assert.equal(relDebUpload.with.path, 'dist/Yggdrasill-${{ env.VERSION }}-linux-x64.deb');

  const relRpmUpload = relDesktopSteps.find((s) => s.with?.name === 'release-linux-x64-rpm');
  assert.ok(relRpmUpload, 'release.yml missing release-linux-x64-rpm upload step');
  assert.equal(relRpmUpload.with.path, 'dist/Yggdrasill-${{ env.VERSION }}-linux-x64.rpm');

  const relPublishSteps = release.jobs['publish-release'].steps;
  const shaStep = relPublishSteps.find((s) =>
    typeof s.run === 'string' && s.run.includes('SHA256SUMS.txt') && s.run.includes('files=('),
  );
  assert.ok(shaStep, 'release.yml missing SHA256SUMS.txt step');
  const filesBlockMatch = shaStep.run.match(/files=\(([\s\S]*?)\)/);
  assert.ok(filesBlockMatch, 'SHA256SUMS.txt files array not found');
  const assetEntries = filesBlockMatch[1]
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  assert.equal(assetEntries.length, 9, `expected 9 release assets in SHA256SUMS.txt, got ${assetEntries.length}`);
  assert.ok(assetEntries.some((a) => a.includes('linux-x64.deb')));
  assert.ok(assetEntries.some((a) => a.includes('linux-x64.rpm')));

  const publishStep = relPublishSteps.find((s) =>
    typeof s.run === 'string' && s.run.includes('gh release create'),
  );
  assert.ok(publishStep, 'release.yml missing Publish GitHub Release step');
  assert.match(publishStep.run, /test "\$\{#files\[@\]\}" -eq 9/);

  // Verify client-ci.yml jobs and runner baselines
  assert.equal(clientCi.jobs['rust-and-engine']['runs-on'], 'ubuntu-24.04');
  assert.equal(clientCi.jobs['flutter-static-and-test']['runs-on'], 'ubuntu-24.04');
  assert.equal(clientCi.jobs['android-apk']['runs-on'], 'ubuntu-24.04');

  const ciLinuxMatrix = clientCi.jobs['desktop-build'].strategy.matrix.include.find(
    (entry) => entry.platform === 'linux',
  );
  assert.ok(ciLinuxMatrix, 'client-ci.yml missing Linux desktop matrix entry');
  assert.equal(ciLinuxMatrix.os, 'ubuntu-22.04');

  const ciDesktopSteps = clientCi.jobs['desktop-build'].steps;
  const ciAptStep = ciDesktopSteps.find((s) =>
    typeof s.run === 'string' && s.run.includes('libgtk-3-dev'),
  );
  assert.ok(ciAptStep, 'client-ci.yml missing Linux apt dependency step');
  assert.match(ciAptStep.run, /\brpm\b/);

  const ciPkgStep = ciDesktopSteps.find((s) =>
    typeof s.run === 'string' && s.run.includes('package-linux.sh'),
  );
  assert.ok(ciPkgStep, 'client-ci.yml missing package-linux.sh step');
  assert.match(ciPkgStep.run, /bash client\/linux\/packaging\/package-linux\.sh/);

  const ciDebUpload = ciDesktopSteps.find((s) => s.with?.name === 'yggdrasill-linux-x64-deb');
  assert.ok(ciDebUpload, 'client-ci.yml missing yggdrasill-linux-x64-deb upload step');
  assert.equal(ciDebUpload.with.path, 'dist/yggdrasill-linux-x64.deb');

  const ciRpmUpload = ciDesktopSteps.find((s) => s.with?.name === 'yggdrasill-linux-x64-rpm');
  assert.ok(ciRpmUpload, 'client-ci.yml missing yggdrasill-linux-x64-rpm upload step');
  assert.equal(ciRpmUpload.with.path, 'dist/yggdrasill-linux-x64.rpm');

  // Lint every bash step across both workflows with bash -n
  for (const [wfName, wf] of [
    ['release.yml', release],
    ['client-ci.yml', clientCi],
  ]) {
    const defaultShell = wf.defaults?.run?.shell ?? 'bash';
    for (const [jobId, job] of Object.entries(wf.jobs)) {
      const jobDefaultShell = job.defaults?.run?.shell ?? defaultShell;
      for (const step of job.steps ?? []) {
        if (typeof step.run !== 'string') continue;
        const shell = step.shell ?? jobDefaultShell;
        if (shell === 'bash') {
          lintBashScript(step.run, `${wfName}:${jobId}:${step.name ?? '<unnamed>'}`);
        }
      }
    }
  }
});

test('package-linux.sh stages complete Linux install layout, Debian/RPM metadata, and builds tarball (plus DEB/RPM when tools are present)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ygg-linux-pkg-test-'));
  try {
    const bundleDir = path.join(tmpDir, 'synthetic-bundle');
    const outDir = path.join(tmpDir, 'dist');
    const stageDir = path.join(tmpDir, 'stage');
    fs.mkdirSync(path.join(bundleDir, 'lib'), {recursive: true});
    fs.mkdirSync(path.join(bundleDir, 'data', 'flutter_assets'), {recursive: true});

    const binPath = path.join(bundleDir, 'yggdrasill_client');
    fs.writeFileSync(binPath, '#!/bin/sh\necho "ygg-stub:$LD_LIBRARY_PATH"\n', 'utf8');
    fs.chmodSync(binPath, 0o755);
    fs.writeFileSync(path.join(bundleDir, 'lib', 'libygg_rust_core.so'), 'synthetic-so-payload');
    fs.writeFileSync(path.join(bundleDir, 'data', 'flutter_assets', 'AssetManifest.json'), '{}');

    const hasDpkgDeb = hasCommand('dpkg-deb');
    const hasRpmBuild = hasCommand('rpmbuild') && hasCommand('rpm');
    const formats = ['tar'];
    if (hasDpkgDeb) formats.push('deb');
    if (hasRpmBuild) formats.push('rpm');

    const version = '1.0.1-rc.1';
    const prefix = `Yggdrasill-${version}-linux-x64`;

    const run = spawnSync(
      'bash',
      [
        SCRIPT_PATH,
        '--version',
        version,
        '--bundle-dir',
        bundleDir,
        '--out-dir',
        outDir,
        '--name-prefix',
        prefix,
        '--formats',
        formats.join(','),
        '--stage-dir',
        stageDir,
        '--repo-root',
        REPO_ROOT,
      ],
      {encoding: 'utf8'},
    );
    assert.equal(
      run.status,
      0,
      `package-linux.sh failed (exit ${run.status}):\nSTDOUT:\n${run.stdout}\nSTDERR:\n${run.stderr}`,
    );

    // 1. Verify .tar.gz preserves top-level bundle/ layout
    const tarPath = path.join(outDir, `${prefix}.tar.gz`);
    assert.ok(fs.existsSync(tarPath), 'tarball was not produced');
    assert.ok(fs.statSync(tarPath).size > 0, 'tarball is empty');
    const tarList = spawnSync('tar', ['-tzf', tarPath], {encoding: 'utf8'});
    assert.equal(tarList.status, 0, `tar -tzf failed: ${tarList.stderr}`);
    const tarEntries = tarList.stdout.split(/\r?\n/).filter(Boolean);
    assert.ok(tarEntries.includes('bundle/yggdrasill_client'));
    assert.ok(tarEntries.includes('bundle/lib/libygg_rust_core.so'));
    assert.ok(tarEntries.includes('bundle/data/flutter_assets/AssetManifest.json'));

    // 2. Verify staged common install root tree
    const rootDir = path.join(stageDir, 'root');
    const stagedBin = path.join(rootDir, 'opt', 'yggdrasill', 'yggdrasill_client');
    assert.ok(fs.existsSync(stagedBin));
    assert.notEqual(fs.statSync(stagedBin).mode & 0o111, 0);
    assert.ok(fs.existsSync(path.join(rootDir, 'opt', 'yggdrasill', 'lib', 'libygg_rust_core.so')));
    assert.ok(
      fs.existsSync(
        path.join(rootDir, 'opt', 'yggdrasill', 'data', 'flutter_assets', 'AssetManifest.json'),
      ),
    );

    const wrapperPath = path.join(rootDir, 'usr', 'bin', 'yggdrasill');
    assert.ok(fs.existsSync(wrapperPath));
    assert.notEqual(fs.statSync(wrapperPath).mode & 0o111, 0);
    const wrapperContent = fs.readFileSync(wrapperPath, 'utf8');
    assert.ok(
      wrapperContent.includes('export LD_LIBRARY_PATH="/opt/yggdrasill/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"'),
    );
    assert.ok(wrapperContent.includes('exec /opt/yggdrasill/yggdrasill_client "$@"'));
    const wrapperLint = spawnSync('sh', ['-n', wrapperPath], {encoding: 'utf8'});
    assert.equal(wrapperLint.status, 0, `wrapper sh -n failed: ${wrapperLint.stderr}`);

    const stagedDesktop = path.join(rootDir, 'usr', 'share', 'applications', `${APP_ID}.desktop`);
    assert.equal(
      fs.readFileSync(stagedDesktop, 'utf8'),
      fs.readFileSync(DESKTOP_PATH, 'utf8'),
    );

    for (const size of [128, 256, 512]) {
      const stagedIcon = path.join(
        rootDir,
        'usr',
        'share',
        'icons',
        'hicolor',
        `${size}x${size}`,
        'apps',
        `${APP_ID}.png`,
      );
      const srcIcon = path.join(
        REPO_ROOT,
        'client',
        'linux',
        'packaging',
        'icons',
        `app_icon_${size}.png`,
      );
      assert.ok(fs.existsSync(stagedIcon), `missing staged ${size}x${size} icon`);
      assert.ok(
        fs.readFileSync(stagedIcon).equals(fs.readFileSync(srcIcon)),
        `staged ${size}x${size} icon does not match source asset`,
      );
    }

    assert.ok(
      fs.readFileSync(path.join(rootDir, 'usr', 'share', 'doc', 'yggdrasill', 'LICENSE')).equals(
        fs.readFileSync(path.join(REPO_ROOT, 'LICENSE')),
      ),
    );
    assert.ok(
      fs.readFileSync(path.join(rootDir, 'usr', 'share', 'doc', 'yggdrasill', 'NOTICE')).equals(
        fs.readFileSync(path.join(REPO_ROOT, 'NOTICE')),
      ),
    );

    // 3. Verify Debian control & maintainer scripts
    const debMetaDir = path.join(stageDir, 'deb', 'DEBIAN');
    const control = fs.readFileSync(path.join(debMetaDir, 'control'), 'utf8');
    assert.match(control, /^Package: yggdrasill$/m);
    assert.match(control, /^Version: 1\.0\.1~rc\.1$/m);
    assert.match(control, /^Architecture: amd64$/m);
    assert.match(control, /^Section: editors$/m);
    assert.match(control, /^Priority: optional$/m);
    assert.match(control, /^Homepage: https:\/\/github\.com\/groundgrounder\/Yggdrasill$/m);
    assert.match(control, /^Depends: libgtk-3-0t64 \| libgtk-3-0, liblzma5$/m);
    assert.match(control, /^Recommends: zenity \| kdialog, xdg-utils$/m);
    assert.match(control, /^Installed-Size: [1-9]\d*$/m);

    for (const hook of ['postinst', 'postrm']) {
      const hookPath = path.join(debMetaDir, hook);
      assert.ok(fs.existsSync(hookPath), `missing DEBIAN/${hook}`);
      assert.notEqual(fs.statSync(hookPath).mode & 0o111, 0, `DEBIAN/${hook} must be executable`);
      const hookText = fs.readFileSync(hookPath, 'utf8');
      assert.ok(hookText.includes('update-desktop-database'));
      assert.ok(hookText.includes('gtk-update-icon-cache'));
      assert.ok(hookText.includes('|| true'));
      const hookLint = spawnSync('sh', ['-n', hookPath], {encoding: 'utf8'});
      assert.equal(hookLint.status, 0, `DEBIAN/${hook} sh -n failed: ${hookLint.stderr}`);
    }

    // 4. Verify RPM spec directives, pre-release version mapping, cross-distro Requires, and %license
    const specPath = path.join(stageDir, 'rpm', 'SPECS', 'yggdrasill.spec');
    assert.ok(fs.existsSync(specPath), 'missing staged yggdrasill.spec');
    const spec = fs.readFileSync(specPath, 'utf8');
    assert.match(spec, /^Version:\s+1\.0\.1~rc\.1$/m);
    assert.match(spec, /^AutoReqProv:\s+no$/m);
    assert.ok(spec.includes('%global debug_package %{nil}'));
    assert.ok(spec.includes('%global _build_id_links none'));
    assert.ok(spec.includes('%define __strip /bin/true'));
    assert.ok(spec.includes('%define __os_install_post %{nil}'));
    for (const req of [
      'libgtk-3.so.0()(64bit)',
      'liblzma.so.5()(64bit)',
      'libstdc++.so.6()(64bit)',
      'libgcc_s.so.1()(64bit)',
      'libglib-2.0.so.0()(64bit)',
    ]) {
      assert.ok(spec.includes(`Requires:       ${req}`), `spec missing Requires ${req}`);
    }
    assert.ok(spec.includes('%license /usr/share/doc/yggdrasill/LICENSE'));
    assert.ok(spec.includes('%license /usr/share/doc/yggdrasill/NOTICE'));
    assert.ok(spec.includes('%post'));
    assert.ok(spec.includes('%postun'));

    // 5. If dpkg-deb / rpmbuild are installed on host, verify real .deb / .rpm artifacts
    if (hasDpkgDeb) {
      const debPath = path.join(outDir, `${prefix}.deb`);
      assert.ok(fs.existsSync(debPath), 'real .deb artifact was not created');
      const info = spawnSync('dpkg-deb', ['--info', debPath], {encoding: 'utf8'});
      assert.equal(info.status, 0, info.stderr);
      assert.ok(info.stdout.includes('Package: yggdrasill'));
      assert.ok(info.stdout.includes('Depends: libgtk-3-0t64 | libgtk-3-0, liblzma5'));
    }

    if (hasRpmBuild) {
      const rpmPath = path.join(outDir, `${prefix}.rpm`);
      assert.ok(fs.existsSync(rpmPath), 'real .rpm artifact was not created');
      const reqs = spawnSync('rpm', ['-qp', '--requires', rpmPath], {encoding: 'utf8'});
      assert.equal(reqs.status, 0, reqs.stderr);
      assert.ok(reqs.stdout.includes('libgtk-3.so.0()(64bit)'));
      assert.ok(!reqs.stdout.includes('libflutter_linux_gtk.so'));
      assert.ok(!reqs.stdout.includes('libygg_rust_core.so'));
    }
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('package-linux.sh preserves executable bit on bundled yggdrasill-mcp when present', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ygg-linux-pkg-mcp-'));
  try {
    const bundleDir = path.join(tmpDir, 'mcp-bundle');
    const outDir = path.join(tmpDir, 'dist');
    const stageDir = path.join(tmpDir, 'stage');
    fs.mkdirSync(path.join(bundleDir, 'lib'), {recursive: true});
    fs.mkdirSync(path.join(bundleDir, 'data', 'flutter_assets'), {recursive: true});

    const binPath = path.join(bundleDir, 'yggdrasill_client');
    fs.writeFileSync(binPath, '#!/bin/sh\nexit 0\n', 'utf8');
    fs.chmodSync(binPath, 0o755);
    const mcpPath = path.join(bundleDir, 'yggdrasill-mcp');
    fs.writeFileSync(mcpPath, '#!/bin/sh\necho "yggdrasill-mcp 1.3.1"\n', 'utf8');
    fs.chmodSync(mcpPath, 0o644);
    fs.writeFileSync(path.join(bundleDir, 'lib', 'libygg_rust_core.so'), 'synthetic-so-payload');
    fs.writeFileSync(path.join(bundleDir, 'data', 'flutter_assets', 'AssetManifest.json'), '{}');

    const run = spawnSync(
      'bash',
      [
        SCRIPT_PATH,
        '--version',
        '1.3.1',
        '--bundle-dir',
        bundleDir,
        '--out-dir',
        outDir,
        '--name-prefix',
        'ygg-mcp-test',
        '--formats',
        'tar',
        '--stage-dir',
        stageDir,
        '--repo-root',
        REPO_ROOT,
      ],
      {encoding: 'utf8'},
    );
    assert.equal(run.status, 0, run.stderr);
    const stagedMcp = path.join(stageDir, 'root', 'opt', 'yggdrasill', 'yggdrasill-mcp');
    assert.ok(fs.existsSync(stagedMcp), 'missing staged yggdrasill-mcp');
    assert.equal(fs.statSync(stagedMcp).mode & 0o755, 0o755, 'yggdrasill-mcp must be chmod 0755');
    const tarList = spawnSync('tar', ['-tzf', path.join(outDir, 'ygg-mcp-test.tar.gz')], {encoding: 'utf8'});
    assert.equal(tarList.status, 0, tarList.stderr);
    assert.ok(tarList.stdout.split(/\r?\n/).includes('bundle/yggdrasill-mcp'));
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('package-linux.sh fails fast when required bundle files are missing', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ygg-linux-pkg-invalid-'));
  try {
    const badBundle = path.join(tmpDir, 'bad-bundle');
    fs.mkdirSync(path.join(badBundle, 'data', 'flutter_assets'), {recursive: true});
    fs.writeFileSync(path.join(badBundle, 'yggdrasill_client'), '#!/bin/sh\n');

    const run = spawnSync(
      'bash',
      [
        SCRIPT_PATH,
        '--version',
        '1.0.0',
        '--bundle-dir',
        badBundle,
        '--out-dir',
        path.join(tmpDir, 'dist'),
        '--name-prefix',
        'ygg-bad',
        '--formats',
        'tar',
      ],
      {encoding: 'utf8'},
    );
    assert.notEqual(run.status, 0, 'expected non-zero exit when libygg_rust_core.so is missing');
    assert.match(run.stderr, /libygg_rust_core\.so/);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
