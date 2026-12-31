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

test('release.yml and client-ci.yml configure 6-target native desktop builds, ARM64 Flutter bootstrap, binary arch gates, split Android APKs, 17 release assets, and pass bash -n', () => {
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

  // Verify client-ci.yml jobs and runner baselines
  assert.equal(clientCi.jobs['rust-and-engine']['runs-on'], 'ubuntu-24.04');
  assert.equal(clientCi.jobs['flutter-static-and-test']['runs-on'], 'ubuntu-24.04');
  assert.equal(clientCi.jobs['android-apk']['runs-on'], 'ubuntu-24.04');

  assert.equal(
    release.jobs['build-desktop'].strategy['fail-fast'],
    false,
    'release.yml build-desktop must disable fail-fast',
  );
  assert.equal(
    clientCi.jobs['desktop-build'].strategy['fail-fast'],
    false,
    'client-ci.yml desktop-build must disable fail-fast',
  );

  const expectedDesktopTargets = [
    {
      label: 'Linux x86_64',
      os: 'ubuntu-22.04',
      platform: 'linux',
      arch: 'x64',
      uname_arch: 'x86_64',
      elf_arch: 'x86-64',
    },
    {
      label: 'Linux ARM64',
      os: 'ubuntu-22.04-arm',
      platform: 'linux',
      arch: 'arm64',
      uname_arch: 'aarch64',
      elf_arch: 'ARM aarch64',
    },
    {
      label: 'macOS Apple Silicon',
      os: 'macos-latest',
      platform: 'macos',
      arch: 'arm64',
      uname_arch: 'arm64',
    },
    {
      label: 'macOS Intel',
      os: 'macos-15-intel',
      platform: 'macos',
      arch: 'x64',
      uname_arch: 'x86_64',
    },
    {
      label: 'Windows x64',
      os: 'windows-2025',
      platform: 'windows',
      arch: 'x64',
      pe_machine: '0x8664',
      inno_arch: 'x64compatible',
    },
    {
      label: 'Windows ARM64',
      os: 'windows-11-arm',
      platform: 'windows',
      arch: 'arm64',
      pe_machine: '0xAA64',
      inno_arch: 'arm64',
    },
  ];

  for (const [wfName, matrix, steps, prefix, verPrefix] of [
    [
      'release.yml',
      release.jobs['build-desktop'].strategy.matrix.include,
      release.jobs['build-desktop'].steps,
      'release',
      'Yggdrasill-${{ env.VERSION }}-',
    ],
    [
      'client-ci.yml',
      clientCi.jobs['desktop-build'].strategy.matrix.include,
      clientCi.jobs['desktop-build'].steps,
      'yggdrasill',
      'yggdrasill-',
    ],
  ]) {
    assert.equal(matrix.length, 6, `${wfName} must define exactly 6 desktop matrix entries`);
    for (const expected of expectedDesktopTargets) {
      const entry = matrix.find((item) => item.label === expected.label);
      assert.ok(entry, `${wfName} missing matrix entry ${expected.label}`);
      for (const [k, v] of Object.entries(expected)) {
        assert.equal(entry[k], v, `${wfName} ${expected.label} field ${k}`);
      }
    }

    const aptStep = steps.find((s) => typeof s.run === 'string' && s.run.includes('libgtk-3-dev'));
    assert.ok(aptStep, `${wfName} missing Linux apt dependency step`);
    for (const pkg of ['rpm', 'curl', 'unzip', 'xz-utils', 'file']) {
      assert.match(aptStep.run, new RegExp(`\\b${pkg}\\b`), `${wfName} apt step missing ${pkg}`);
    }

    // Dual-track Flutter 3.44.5 SDK setup
    const flutterActionStep = steps.find(
      (s) => typeof s.uses === 'string' && s.uses.startsWith('subosito/flutter-action@'),
    );
    assert.ok(flutterActionStep, `${wfName} missing subosito/flutter-action step`);
    assert.equal(flutterActionStep.with['flutter-version'], '3.44.5');
    assert.match(String(flutterActionStep.if), /linux.*windows.*arm64/);
    assert.match(String(flutterActionStep.if), /^!/);

    const cacheArmStep = steps.find((s) => s.uses === 'actions/cache@v4' && String(s.with?.key).includes('flutter-sdk-3.44.5'));
    assert.ok(cacheArmStep, `${wfName} missing ARM64 Flutter SDK actions/cache@v4 step`);
    assert.match(String(cacheArmStep.with.key), /runner\.os/);
    assert.match(String(cacheArmStep.with.key), /runner\.arch/);

    const nativeArmStep = steps.find(
      (s) => typeof s.run === 'string' && s.run.includes('git clone --branch 3.44.5 --depth 1 https://github.com/flutter/flutter.git'),
    );
    assert.ok(nativeArmStep, `${wfName} missing native ARM64 Flutter clone step`);
    assert.match(nativeArmStep.run, /flutter config --no-analytics/);
    assert.match(nativeArmStep.run, /flutter --version/);
    assert.match(nativeArmStep.run, /flutter precache --"\$\{MATRIX_PLATFORM\}"/);
    assert.match(nativeArmStep.run, /windows_arm64/);

    // Linux packaging and ELF arch gate
    const pkgStep = steps.find((s) => typeof s.run === 'string' && s.run.includes('package-linux.sh'));
    assert.ok(pkgStep, `${wfName} missing package-linux.sh step`);
    assert.match(pkgStep.run, /bash client\/linux\/packaging\/package-linux\.sh/);
    assert.match(pkgStep.run, /--arch "\$\{MATRIX_ARCH\}"/);
    assert.match(pkgStep.run, /client\/build\/linux\/\$\{MATRIX_ARCH\}\/release\/bundle/);

    const linuxSmokeStep = steps.find((s) => typeof s.run === 'string' && s.run.includes('smoke-packaged-app.mjs') && s.run.includes('--platform linux'));
    assert.ok(linuxSmokeStep, `${wfName} missing Linux smoke step`);
    assert.match(linuxSmokeStep.run, /test "\$\(uname -m\)" = "\$\{MATRIX_UNAME_ARCH\}"/);
    assert.match(linuxSmokeStep.run, /file -b "\$bin"/);
    assert.match(linuxSmokeStep.run, /MATRIX_ELF_ARCH/);

    // macOS lipo arch gate
    const macStep = steps.find((s) => typeof s.run === 'string' && s.run.includes('hdiutil create'));
    assert.ok(macStep, `${wfName} missing macOS DMG step`);
    assert.match(macStep.run, /test "\$\(uname -m\)" = "\$\{MATRIX_UNAME_ARCH\}"/);
    assert.match(macStep.run, /lipo -archs/);
    assert.match(macStep.run, /smoke-packaged-app\.mjs --platform macos --app "\$APP_BUNDLE" --boot-ms 60000 --json/);
    assert.match(macStep.run, /ygg_rust_core\.framework\/ygg_rust_core/);
    assert.match(macStep.run, new RegExp(`dist/${wfName === 'release.yml' ? 'Yggdrasill-\\$\\{VERSION\\}' : 'yggdrasill'}-macos-\\$\\{MATRIX_ARCH\\}\\.dmg`));

    // Windows PE COFF Machine check, ARM64 CRT branch, and Inno Setup ArchAllowed
    const winStep = steps.find((s) => typeof s.run === 'string' && s.run.includes('yggdrasill.iss'));
    assert.ok(winStep, `${wfName} missing Windows packaging step`);
    assert.match(winStep.run, /client\/build\/windows\/\$env:MATRIX_ARCH\/runner\/Release/);
    assert.match(winStep.run, /ToUInt16/);
    assert.match(winStep.run, /\$env:MATRIX_PE_MACHINE/);
    assert.match(winStep.run, /Microsoft\.VisualStudio\.Component\.VC\.Tools\.ARM64/);
    assert.match(winStep.run, /Microsoft\.VisualStudio\.Component\.VC\.Tools\.x86\.x64/);
    assert.match(winStep.run, /"\/DArchAllowed=\$env:MATRIX_INNO_ARCH"/);

    // Parameterized upload steps
    const debUpload = steps.find((s) => s.with?.name === `${prefix}-linux-\${{ matrix.arch }}-deb`);
    assert.ok(debUpload, `${wfName} missing parameterized deb upload step`);
    assert.equal(debUpload.with.path, `dist/${verPrefix}linux-\${{ matrix.arch }}.deb`);

    const rpmUpload = steps.find((s) => s.with?.name === `${prefix}-linux-\${{ matrix.arch }}-rpm`);
    assert.ok(rpmUpload, `${wfName} missing parameterized rpm upload step`);
    assert.equal(rpmUpload.with.path, `dist/${verPrefix}linux-\${{ matrix.arch }}.rpm`);

    const setupUpload = steps.find((s) => s.with?.name === `${prefix}-windows-\${{ matrix.arch }}-setup`);
    assert.ok(setupUpload, `${wfName} missing parameterized setup upload step`);
    assert.equal(setupUpload.with.path, `dist/${verPrefix}windows-\${{ matrix.arch }}-setup.exe`);
  }

  // Verify Android split-per-abi builds, cross-ABI lib/ exclusion, and artifact staging/uploads
  for (const [wfName, androidSteps] of [
    ['client-ci.yml', clientCi.jobs['android-apk'].steps],
    ['release.yml', release.jobs['build-android'].steps],
  ]) {
    const buildStep = androidSteps.find(
      (s) => typeof s.run === 'string' && s.run.includes('flutter build apk'),
    );
    assert.ok(buildStep, `${wfName} missing Android flutter build apk step`);
    assert.match(
      buildStep.run,
      /flutter build apk --release --target-platform android-arm64,android-x64 --split-per-abi\b/,
      `${wfName} Android build must use --split-per-abi for android-arm64,android-x64`,
    );

    const verifyStep = androidSteps.find(
      (s) => typeof s.run === 'string' && s.run.includes('unzip -Z1') && s.run.includes('libygg_rust_core.so'),
    );
    assert.ok(verifyStep, `${wfName} missing Android unzip -Z1 embedded library check step`);
    assert.match(verifyStep.run, /app-arm64-v8a-release\.apk/, `${wfName} verify step missing arm64 APK`);
    assert.match(verifyStep.run, /app-x86_64-release\.apk/, `${wfName} verify step missing x86_64 APK`);
    assert.match(verifyStep.run, /lib\/arm64-v8a\/libygg_rust_core\.so/, `${wfName} verify step missing arm64 .so check`);
    assert.match(verifyStep.run, /lib\/x86_64\/libygg_rust_core\.so/, `${wfName} verify step missing x86_64 .so check`);
    assert.match(
      verifyStep.run,
      /assets\/flutter_assets\/assets\/bundled\/sanguo\.generated\.zip/,
      `${wfName} verify step missing bundled sanguo world check`,
    );
    assert.match(
      verifyStep.run,
      /assets\/flutter_assets\/assets\/bundled\/camelot\.generated\.zip/,
      `${wfName} verify step missing bundled camelot world check`,
    );
    assert.match(
      verifyStep.run,
      /grep -E '\^lib\/\(x86_64\|armeabi-v7a\)\/'/,
      `${wfName} verify step must forbid x86_64 and armeabi-v7a libs in arm64 APK`,
    );
    assert.match(
      verifyStep.run,
      /grep -E '\^lib\/\(arm64-v8a\|armeabi-v7a\)\/'/,
      `${wfName} verify step must forbid arm64-v8a and armeabi-v7a libs in x86_64 APK`,
    );
    assert.doesNotMatch(
      androidSteps.map((s) => String(s.run ?? '') + '\n' + String(s.with?.path ?? '')).join('\n'),
      /app-release\.apk/,
      `${wfName} must not reference legacy universal app-release.apk`,
    );
  }

  const ciAndroidSteps = clientCi.jobs['android-apk'].steps;
  const ciArm64Upload = ciAndroidSteps.find((s) => s.with?.name === 'yggdrasill-android-arm64-apk');
  assert.ok(ciArm64Upload, 'client-ci.yml missing yggdrasill-android-arm64-apk upload step');
  assert.equal(ciArm64Upload.with.path, 'dist/yggdrasill-android-arm64.apk');
  assert.equal(ciArm64Upload.with['if-no-files-found'], 'error');

  const ciX64Upload = ciAndroidSteps.find((s) => s.with?.name === 'yggdrasill-android-x64-apk');
  assert.ok(ciX64Upload, 'client-ci.yml missing yggdrasill-android-x64-apk upload step');
  assert.equal(ciX64Upload.with.path, 'dist/yggdrasill-android-x64.apk');
  assert.equal(ciX64Upload.with['if-no-files-found'], 'error');

  const relAndroidSteps = release.jobs['build-android'].steps;
  const relStageAndroid = relAndroidSteps.find(
    (s) => typeof s.run === 'string' && s.run.includes('android-arm64.apk') && s.run.includes('android-x64.apk'),
  );
  assert.ok(relStageAndroid, 'release.yml missing Android dual APK stage step');
  assert.match(relStageAndroid.run, /app-arm64-v8a-release\.apk "dist\/Yggdrasill-\$\{VERSION\}-android-arm64\.apk"/);
  assert.match(relStageAndroid.run, /app-x86_64-release\.apk "dist\/Yggdrasill-\$\{VERSION\}-android-x64\.apk"/);

  const relAndroidUpload = relAndroidSteps.find((s) => s.with?.name === 'release-android');
  assert.ok(relAndroidUpload, 'release.yml missing release-android upload step');
  assert.equal(relAndroidUpload.with.path, 'dist/Yggdrasill-${{ env.VERSION }}-android-*.apk');
  assert.equal(relAndroidUpload.with['if-no-files-found'], 'error');

  // Verify release.yml publish-release 17 assets and SHA256SUMS.txt
  const relPublishSteps = release.jobs['publish-release'].steps;
  const downloadStep = relPublishSteps.find(
    (s) => typeof s.uses === 'string' && s.uses.startsWith('actions/download-artifact@'),
  );
  assert.equal(downloadStep?.name, 'Download all seventeen release assets');
  const shaStep = relPublishSteps.find(
    (s) => typeof s.run === 'string' && s.run.includes('SHA256SUMS.txt') && s.run.includes('files=('),
  );
  assert.ok(shaStep, 'release.yml missing SHA256SUMS.txt step');
  const filesBlockMatch = shaStep.run.match(/files=\(([\s\S]*?)\)/);
  assert.ok(filesBlockMatch, 'SHA256SUMS.txt files array not found');
  const assetEntries = filesBlockMatch[1]
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const expectedAssets = [
    '"Yggdrasill-${VERSION}-macos-arm64.dmg"',
    '"Yggdrasill-${VERSION}-macos-x64.dmg"',
    '"Yggdrasill-${VERSION}-windows-x64.zip"',
    '"Yggdrasill-${VERSION}-windows-x64-setup.exe"',
    '"Yggdrasill-${VERSION}-windows-arm64.zip"',
    '"Yggdrasill-${VERSION}-windows-arm64-setup.exe"',
    '"Yggdrasill-${VERSION}-linux-x64.tar.gz"',
    '"Yggdrasill-${VERSION}-linux-x64.deb"',
    '"Yggdrasill-${VERSION}-linux-x64.rpm"',
    '"Yggdrasill-${VERSION}-linux-arm64.tar.gz"',
    '"Yggdrasill-${VERSION}-linux-arm64.deb"',
    '"Yggdrasill-${VERSION}-linux-arm64.rpm"',
    '"Yggdrasill-${VERSION}-android-arm64.apk"',
    '"Yggdrasill-${VERSION}-android-x64.apk"',
    'camelot-rise.json',
    'sanguo-yanyi-ch01-03.json',
    'yggdrasill.json',
  ];
  assert.deepEqual(assetEntries, expectedAssets, 'SHA256SUMS.txt asset list must match all 17 release assets');

  const publishStep = relPublishSteps.find(
    (s) => typeof s.run === 'string' && s.run.includes('gh release create'),
  );
  assert.ok(publishStep, 'release.yml missing Publish GitHub Release step');
  assert.match(publishStep.run, /test "\$\{#files\[@\]\}" -eq 17/);

  // Verify Windows and macOS multiarch build configs
  const iss = fs.readFileSync(path.join(REPO_ROOT, 'client', 'windows', 'installer', 'yggdrasill.iss'), 'utf8');
  assert.match(iss, /#ifndef ArchAllowed\s*\n\s*#define ArchAllowed "x64compatible"\s*\n#endif/);
  assert.match(iss, /^ArchitecturesAllowed=\{#ArchAllowed\}$/m);
  assert.match(iss, /^ArchitecturesInstallIn64BitMode=\{#ArchAllowed\}$/m);

  const xcconfig = fs.readFileSync(path.join(REPO_ROOT, 'client', 'macos', 'Flutter', 'Flutter-Release.xcconfig'), 'utf8');
  assert.match(xcconfig, /^YGG_HOST_ARCH_arm64\s*=\s*arm64$/m);
  assert.match(xcconfig, /^YGG_HOST_ARCH_arm64e\s*=\s*arm64$/m);
  assert.match(xcconfig, /^YGG_HOST_ARCH_x86_64\s*=\s*x86_64$/m);
  assert.match(xcconfig, /^ARCHS\s*=\s*\$\(YGG_HOST_ARCH_\$\(NATIVE_ARCH_ACTUAL\)\)$/m);
  assert.doesNotMatch(xcconfig, /^ARCHS\s*=\s*\$\(NATIVE_ARCH_ACTUAL\)$/m);
  assert.doesNotMatch(xcconfig, /ARCHS_STANDARD/);
  assert.doesNotMatch(xcconfig, /^ARCHS\s*=\s*arm64$/m);

  const podfile = fs.readFileSync(path.join(REPO_ROOT, 'client', 'macos', 'Podfile'), 'utf8');
  assert.match(podfile, /build_settings\['YGG_HOST_ARCH_arm64'\]\s*=\s*'arm64'/);
  assert.match(podfile, /build_settings\['YGG_HOST_ARCH_arm64e'\]\s*=\s*'arm64'/);
  assert.match(podfile, /build_settings\['YGG_HOST_ARCH_x86_64'\]\s*=\s*'x86_64'/);
  assert.match(podfile, /build_settings\['ARCHS'\]\s*=\s*'\$\(YGG_HOST_ARCH_\$\(NATIVE_ARCH_ACTUAL\)\)'/);
  assert.doesNotMatch(podfile, /build_settings\['ARCHS'\]\s*=\s*'\$\(NATIVE_ARCH_ACTUAL\)'/);
  assert.doesNotMatch(podfile, /build_settings\['ARCHS'\]\s*=\s*'arm64'/);
  assert.doesNotMatch(podfile, /ARCHS_STANDARD/);

  for (const cmakeRel of [
    'client/windows/flutter/CMakeLists.txt',
    'client/rust_builder/cargokit/cmake/cargokit.cmake',
  ]) {
    const cmakeText = fs.readFileSync(path.join(REPO_ROOT, cmakeRel), 'utf8');
    assert.match(cmakeText, /CMAKE_GENERATOR_PLATFORM/, `${cmakeRel} checks CMAKE_GENERATOR_PLATFORM`);
    assert.match(cmakeText, /CMAKE_VS_PLATFORM_NAME/, `${cmakeRel} checks CMAKE_VS_PLATFORM_NAME`);
    assert.match(cmakeText, /CMAKE_SYSTEM_PROCESSOR/, `${cmakeRel} checks CMAKE_SYSTEM_PROCESSOR`);
    assert.match(cmakeText, /"windows-arm64"/, `${cmakeRel} supports windows-arm64 fallback`);
    assert.match(cmakeText, /"windows-x64"/, `${cmakeRel} keeps windows-x64 fallback`);
  }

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
        '--arch',
        'x64',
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
    fs.writeFileSync(mcpPath, '#!/bin/sh\necho "yggdrasill-mcp 1.4.1"\n', 'utf8');
    fs.chmodSync(mcpPath, 0o644);
    fs.writeFileSync(path.join(bundleDir, 'lib', 'libygg_rust_core.so'), 'synthetic-so-payload');
    fs.writeFileSync(path.join(bundleDir, 'data', 'flutter_assets', 'AssetManifest.json'), '{}');

    const run = spawnSync(
      'bash',
      [
        SCRIPT_PATH,
        '--version',
        '1.4.1',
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

test('package-linux.sh --arch supports x64/arm64 aliases and rejects invalid arch with exit code 2', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ygg-linux-pkg-arch-'));
  try {
    const bundleDir = path.join(tmpDir, 'arch-bundle');
    const outDir = path.join(tmpDir, 'dist');
    fs.mkdirSync(path.join(bundleDir, 'lib'), {recursive: true});
    fs.mkdirSync(path.join(bundleDir, 'data', 'flutter_assets'), {recursive: true});
    const binPath = path.join(bundleDir, 'yggdrasill_client');
    fs.writeFileSync(binPath, '#!/bin/sh\nexit 0\n', 'utf8');
    fs.chmodSync(binPath, 0o755);
    fs.writeFileSync(path.join(bundleDir, 'lib', 'libygg_rust_core.so'), 'synthetic-so');
    fs.writeFileSync(path.join(bundleDir, 'data', 'flutter_assets', 'AssetManifest.json'), '{}');

    for (const [archArg, expectedDebArch, expectedRpmArch] of [
      ['x64', 'amd64', 'x86_64'],
      ['x86_64', 'amd64', 'x86_64'],
      ['amd64', 'amd64', 'x86_64'],
      ['arm64', 'arm64', 'aarch64'],
      ['aarch64', 'arm64', 'aarch64'],
    ]) {
      const stageDir = path.join(tmpDir, `stage-${archArg}`);
      const run = spawnSync(
        'bash',
        [
          SCRIPT_PATH,
          '--version',
          '1.4.1',
          '--arch',
          archArg,
          '--bundle-dir',
          bundleDir,
          '--out-dir',
          outDir,
          '--name-prefix',
          `ygg-arch-${archArg}`,
          '--formats',
          'tar',
          '--stage-dir',
          stageDir,
          '--repo-root',
          REPO_ROOT,
        ],
        {encoding: 'utf8'},
      );
      assert.equal(run.status, 0, `--arch ${archArg} failed:\n${run.stderr}`);
      const control = fs.readFileSync(path.join(stageDir, 'deb', 'DEBIAN', 'control'), 'utf8');
      assert.match(control, new RegExp(`^Architecture: ${expectedDebArch}$`, 'm'));
      const spec = fs.readFileSync(path.join(stageDir, 'rpm', 'SPECS', 'yggdrasill.spec'), 'utf8');
      assert.match(spec, new RegExp(`^ExclusiveArch:\\s+${expectedRpmArch}$`, 'm'));
      for (const req of [
        'libgtk-3.so.0()(64bit)',
        'liblzma.so.5()(64bit)',
        'libstdc++.so.6()(64bit)',
        'libgcc_s.so.1()(64bit)',
        'libglib-2.0.so.0()(64bit)',
      ]) {
        assert.ok(spec.includes(`Requires:       ${req}`), `--arch ${archArg} spec missing ${req}`);
      }
    }

    const bad = spawnSync(
      'bash',
      [
        SCRIPT_PATH,
        '--version',
        '1.4.1',
        '--arch',
        'mips64',
        '--bundle-dir',
        bundleDir,
        '--out-dir',
        outDir,
        '--name-prefix',
        'ygg-arch-bad',
        '--formats',
        'tar',
      ],
      {encoding: 'utf8'},
    );
    assert.equal(bad.status, 2, `invalid --arch must exit 2, got ${bad.status}`);
    assert.match(bad.stderr, /Invalid --arch/);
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
