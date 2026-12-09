// FRB 2.13 generates Freezed unions for Rust enums with payloads. Keep the
// same constructors and wire codecs while emitting Dart's built-in sealed types.
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const cwd = fileURLToPath(new URL('../..', import.meta.url));
function run(executable, args) {
  const result = spawnSync(executable, args, {cwd, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const frb = spawnSync('flutter_rust_bridge_codegen', [
  'generate', '--rust-input', 'crate::api', '--rust-root', 'rust/',
  '--dart-output', 'lib/bridge/generated', '--stop-on-error',
  '--no-build-runner', '--no-deps-check', '--no-dart-format',
], {cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024});
if (frb.error) throw frb.error;
process.stdout.write(frb.stdout);
const missingFreezed = 'Error: MissingDep: Please add freezed to your dev_dependencies. (version >=1.0.0)';
if (frb.status !== 0 && !frb.stderr.trimEnd().endsWith(missingFreezed)) {
  process.stderr.write(frb.stderr);
  process.exit(frb.status ?? 1);
}
// The pinned generator checks for Freezed after writing its codecs. This
// project completes that final step below without needing a runtime package.

const renames = new Map();
const unions = [
  ['api/agent.dart', 'AgentStreamEvent', 10],
  ['api/agent/snapshot.dart', 'AgentProjectTarget', 2],
];
for (const [filename, name, expected] of unions) {
  const file = new URL(`generated/${filename}`, import.meta.url);
  const original = readFileSync(file, 'utf8');
  const start = original.indexOf('@freezed');
  const firstFactory = original.indexOf(`const factory ${name}.`, start);
  const factory = new RegExp(`const factory ${name}\\.\\w+\\(\\s*(?:\\{([^}]*)\\})?\\s*\\)\\s*=\\s*(\\w+)\\s*;`, 'gu');
  factory.lastIndex = firstFactory;
  const constructors = [];
  const variants = [];
  let end = firstFactory;
  for (const match of original.matchAll(factory)) {
    const [declaration, parameters = '', variant] = match;
    const dartVariant = variant.replace('_', '');
    renames.set(variant, dartVariant);
    constructors.push(declaration.replace(variant, dartVariant));
    end = match.index + declaration.length;
    const fields = parameters.split(',').map(field => field.trim()).filter(Boolean);
    const parsed = fields.map(field => {
      const parameter = /^(required\s+)?(\S+)\s+(\w+)$/u.exec(field);
      if (!parameter) throw new Error(`Unsupported FRB union field: ${field}`);
      const [, required = '', type, key] = parameter;
      return {required, type, key};
    });
    const args = parsed.map(({required, key}) => `${required}this.${key}`).join(', ');
    const members = parsed.map(({type, key}) => `final ${type} ${key};`).join('\n');
    variants.push(`final class ${dartVariant} extends ${name} {
      const ${dartVariant}(${args ? `{${args}}` : ''}) : super._();
      ${members}
    }`);
  }
  if (start < 0 || firstFactory < 0 || constructors.length !== expected) {
    throw new Error(`Unexpected FRB union output for ${name}`);
  }
  const close = original.indexOf('}', end);
  if (close < 0 || original.slice(end, close).trim() !== '') {
    throw new Error(`Unexpected generated members in ${name}`);
  }
  const next = (original.slice(0, start) + `sealed class ${name} {
    const ${name}._();
    ${constructors.join('\n')}
  }
  ${variants.join('\n')}
  ` + original.slice(close + 1))
    .replace(/^import 'package:freezed_annotation\/[^\n]+\n/mu, '')
    .replace(/^part '[^']+\.freezed\.dart';\n/mu, '');
  writeFileSync(file, next);
}
for (const filename of ['frb_generated.dart', 'frb_generated.io.dart', 'frb_generated.web.dart']) {
  const file = new URL(`generated/${filename}`, import.meta.url);
  const source = readFileSync(file, 'utf8');
  const next = source.replace(/\bAgent(?:StreamEvent|ProjectTarget)_\w+\b/gu, name => renames.get(name) ?? name);
  if (next !== source) writeFileSync(file, next);
}
run('dart', ['format', 'lib/bridge/generated']);
run('cargo', ['fmt', '--manifest-path', 'rust/Cargo.toml']);
