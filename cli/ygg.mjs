#!/usr/bin/env node
import {runMap} from './map.mjs';
import defaultFs from 'node:fs/promises';
import {isDirectEntry} from './paths.mjs';
import {runCheck, USAGE} from './check.mjs';
import {runIf} from './if.mjs';
import {runTrace} from './trace.mjs';
import {runFormat} from './format.mjs';
import {runMigrate} from './migrate.mjs';
import {runPreview} from './preview.mjs';
import {runContext} from './context.mjs';
import {runTree} from './tree.mjs';
import {runStatus} from './status.mjs';
import {runInit} from './init.mjs';
import {runPack} from './pack.mjs';
import {runUnpack} from './unpack.mjs';
import {runPlay} from './play.mjs';
import {runNovel} from './novel.mjs';
import {runNorms} from './norms.mjs';
import {runMcp} from './mcp.mjs';

const SUBCOMMANDS = {map: runMap, pack: runPack, unpack: runUnpack, if: runIf, trace: runTrace, preview: runPreview, context: runContext,
  tree: runTree, status: runStatus, init: runInit, format: runFormat, migrate: runMigrate, play: runPlay, novel: runNovel, norms: runNorms,
  mcp: runMcp};

export async function runCli(args, {cwd = process.cwd(), stdin, stdout = process.stdout, stderr = process.stderr, fs, path: injectedPath, env} = {}) {
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    stdout.write(USAGE);
    return 0;
  }
  if (args.length === 1 && (args[0] === '--version' || args[0] === '-v')) {
    const pkg = JSON.parse(await defaultFs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
    stdout.write(`yggdrasill ${pkg.version}\n`);
    return 0;
  }
  const context = {cwd, ...(stdin ? {stdin} : {}), stdout, stderr, ...(fs ? {fs} : {}), ...(injectedPath ? {path: injectedPath} : {}), ...(env ? {env} : {})};
  const command = SUBCOMMANDS[args[0]];
  if (command) return command(args.slice(1), context);
  return runCheck(args, context);
}

if (isDirectEntry(process.argv[1], import.meta.url)) process.exitCode = await runCli(process.argv.slice(2));
