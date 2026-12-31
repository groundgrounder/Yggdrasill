import {spawn} from 'node:child_process';
import os from 'node:os';
import {PassThrough} from 'node:stream';
import {test, assert, fs, path, project} from './helpers.mjs';
import {runCli} from '../cli/ygg.mjs';

const cliEntry = path.join(project, 'cli', 'ygg.mjs');
const fogFixture = path.join(project, 'test', 'fixtures', '雾港');

const READ_ONLY_TOOLS = [
  'ygg_check', 'ygg_status', 'ygg_context', 'ygg_what_if', 'ygg_tree',
  'ygg_map_tree', 'ygg_map_distance', 'ygg_map_slice', 'ygg_map_canvas', 'ygg_map_validate_svg',
  'ygg_play_status', 'ygg_play_context', 'ygg_play_bookkeeper_prompt',
  'ygg_novel_list', 'ygg_novel_context', 'ygg_novel_check', 'ygg_novel_review_prompt', 'ygg_novel_sync_prompt',
  'ygg_norms_list', 'ygg_norms_show', 'ygg_norms_parse_st_preset', 'ygg_pack_preview',
  'ygg_skills_list', 'load_skill',
];

const WRITE_TOOLS = [
  'ygg_init', 'ygg_format', 'ygg_migrate', 'ygg_map_save_svg_basemap',
  'ygg_play_init_sandbox', 'ygg_play_init_card', 'ygg_play_commit', 'ygg_play_rollback', 'ygg_play_export', 'ygg_play_config',
  'ygg_novel_sync_apply', 'ygg_novel_export', 'ygg_novel_config',
  'ygg_norms_save', 'ygg_norms_delete', 'ygg_norms_use', 'ygg_pack',
];

async function makeTempDir(t, prefix = 'ygg-mcp-test-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function copyDir(src, dst) {
  await fs.mkdir(dst, {recursive: true});
  for (const entry of await fs.readdir(src, {withFileTypes: true})) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else if (entry.isFile()) await fs.copyFile(s, d);
  }
}

async function runMcpSession(args, requests, options = {}) {
  const stdin = new PassThrough();
  let stdout = '';
  let stderr = '';
  const task = runCli(['mcp', ...args], {
    ...options,
    stdin,
    stdout: {write: chunk => { stdout += String(chunk); return true; }},
    stderr: {write: chunk => { stderr += String(chunk); return true; }},
  });
  for (const req of requests) {
    stdin.write(typeof req === 'string' ? req : `${JSON.stringify(req)}\n`);
  }
  stdin.end();
  const code = await task;
  return {code, stdout, stderr};
}

function parseJsonlResponses(stdout) {
  const lines = stdout.split(/\r?\n/u).filter(line => line.length > 0);
  return lines.map((line, index) => {
    try { return JSON.parse(line); }
    catch (error) { throw new Error(`第 ${index + 1} 行不是合法 JSON：${line}（${error.message}）`); }
  });
}

function parseToolPayload(response) {
  assert.ok(response.result?.content?.[0]?.type === 'text', JSON.stringify(response));
  return JSON.parse(response.result.content[0].text);
}

test('MCP-1：--help/-h/--version/-v 与非法参数返回码正确且 --help 零文件系统访问', async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(project, 'package.json'), 'utf8'));
  const forbiddenFs = new Proxy({}, {
    get(_target, prop) {
      return () => { throw new Error(`help 不应访问文件系统：${String(prop)}`); };
    },
  });

  for (const flag of ['--help', '-h']) {
    let stdout = '';
    let stderr = '';
    const code = await runCli(['mcp', flag], {
      fs: forbiddenFs,
      stdout: {write: v => { stdout += String(v); }},
      stderr: {write: v => { stderr += String(v); }},
    });
    assert.equal(code, 0, flag);
    assert.equal(stderr, '', flag);
    assert.match(stdout, /^用法：ygg mcp \[--project <项目目录>\] \[--skills-dir <技能目录>\] \[--read-only\] \[--help\]/u, flag);
  }

  for (const flag of ['--version', '-v']) {
    let stdout = '';
    let stderr = '';
    const code = await runCli(['mcp', flag], {
      stdout: {write: v => { stdout += String(v); }},
      stderr: {write: v => { stderr += String(v); }},
    });
    assert.equal(code, 0, flag);
    assert.equal(stderr, '', flag);
    assert.equal(stdout.trim(), `yggdrasill ${pkg.version}`, flag);
  }

  for (const badArgs of [['--unknown'], ['--project'], ['--skills-dir'], ['--project', 'a', '--project', 'b'], ['extra']]) {
    let stdout = '';
    let stderr = '';
    const code = await runCli(['mcp', ...badArgs], {
      stdout: {write: v => { stdout += String(v); }},
      stderr: {write: v => { stderr += String(v); }},
    });
    assert.equal(code, 1, JSON.stringify(badArgs));
    assert.equal(stdout, '', JSON.stringify(badArgs));
    assert.match(stderr, /用法：ygg mcp/u, JSON.stringify(badArgs));
  }
});

test('MCP-2：非作品空目录下延迟绑定握手、工具/资源列表、错误码与 Content-Length 头帧', async t => {
  const emptyDir = await makeTempDir(t, 'ygg-mcp-empty-');
  const pkg = JSON.parse(await fs.readFile(path.join(project, 'package.json'), 'utf8'));
  const session = await runMcpSession([], [
    {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2024-11-05', capabilities: {}, clientInfo: {name: 'test', version: '1.0'}}},
    {jsonrpc: '2.0', method: 'notifications/initialized'},
    {jsonrpc: '2.0', id: 2, method: 'ping'},
    {jsonrpc: '2.0', id: 3, method: 'tools/list'},
    {jsonrpc: '2.0', id: 4, method: 'resources/list'},
    {jsonrpc: '2.0', id: 5, method: 'resources/read', params: {uri: 'yggdrasill://guide'}},
    {jsonrpc: '2.0', id: 6, method: 'resources/read', params: {uri: 'yggdrasill://skills/catalog'}},
    {jsonrpc: '2.0', id: 7, method: 'resources/read', params: {uri: 'yggdrasill://instructions'}},
    {jsonrpc: '2.0', id: 8, method: 'unknown/method'},
    {jsonrpc: '2.0', id: 9, method: 'tools/call', params: {}},
    '{bad json',
  ], {cwd: emptyDir, env: {HOME: emptyDir}});

  assert.equal(session.code, 0, session.stderr);
  const responses = parseJsonlResponses(session.stdout);
  assert.equal(responses.length, 10, 'notification 不应输出响应');

  assert.equal(responses[0].id, 1);
  assert.equal(responses[0].result.protocolVersion, '2024-11-05');
  assert.deepEqual(responses[0].result.capabilities, {tools: {}, resources: {}});
  assert.deepEqual(responses[0].result.serverInfo, {name: 'yggdrasill-mcp', version: pkg.version});

  assert.deepEqual(responses[1], {jsonrpc: '2.0', id: 2, result: {}});

  const toolNames = responses[2].result.tools.map(tool => tool.name);
  for (const name of [...READ_ONLY_TOOLS, ...WRITE_TOOLS]) {
    assert.ok(toolNames.includes(name), `tools/list 缺少工具：${name}`);
  }
  assert.equal(toolNames.length, READ_ONLY_TOOLS.length + WRITE_TOOLS.length);

  const resourceUris = responses[3].result.resources.map(r => r.uri);
  assert.deepEqual(resourceUris, ['yggdrasill://guide', 'yggdrasill://instructions', 'yggdrasill://skills/catalog']);

  assert.equal(responses[4].result.contents[0].mimeType, 'text/markdown');
  assert.match(responses[4].result.contents[0].text, /Yggdrasill MCP 使用指南/u);
  assert.match(responses[4].result.contents[0].text, /具名主角必须建在 `worldbook\/characters\/\{character_group_id\}\/`/u);
  assert.match(responses[4].result.contents[0].text, /`roleplay-rules\/`（兼容 `扮演准则\/`）只放全局文风与通用叙事纪律/u);

  const skillsCatalog = JSON.parse(responses[5].result.contents[0].text);
  assert.equal(skillsCatalog.ok, true);
  assert.ok(Array.isArray(skillsCatalog.skills));

  assert.match(responses[6].result.contents[0].text, /AGENTS\.md/u);
  assert.equal(responses[7].error.code, -32601);
  assert.equal(responses[8].error.code, -32602);
  assert.equal(responses[9].error.code, -32700);

  // 验证可选 Content-Length 头帧读写（含多字节中文字符）
  const reqBody = JSON.stringify({jsonrpc: '2.0', id: 42, method: 'ping'});
  const framed = `Content-Length: ${Buffer.byteLength(reqBody, 'utf8')}\r\n\r\n${reqBody}`;
  const framedRes = await runMcpSession([], [framed], {cwd: emptyDir});
  assert.equal(framedRes.code, 0, framedRes.stderr);
  assert.match(framedRes.stdout, /^Content-Length: \d+\r\n\r\n\{/u);
  const splitIdx = framedRes.stdout.indexOf('\r\n\r\n');
  const headerLen = Number(/Content-Length:\s*(\d+)/u.exec(framedRes.stdout.slice(0, splitIdx))[1]);
  const body = framedRes.stdout.slice(splitIdx + 4);
  assert.equal(Buffer.byteLength(body, 'utf8'), headerLen);
  assert.deepEqual(JSON.parse(body), {jsonrpc: '2.0', id: 42, result: {}});
});

test('MCP-3：基于雾港副本验证读写工具真实调用与子目录自动识别', async t => {
  const workDir = await makeTempDir(t, 'ygg-mcp-fog-');
  const fogCopy = path.join(workDir, '雾港');
  const initDir = path.join(workDir, '新作品');
  await copyDir(fogFixture, fogCopy);

  const safeSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect x="0" y="0" width="200" height="200" fill="#eee"/></svg>';
  const unsafeSvg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  const sandboxSpec = {
    标题: '雾港试局',
    开局时间: '纪元0001年01月01日',
    开场白: '港边响起铃声。',
    玩家: {模式: '自建', 档案: {姓名: '林舟'}},
  };

  const session = await runMcpSession(['--project', fogCopy], [
    {jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'ygg_check', arguments: {static_only: true}}},
    {jsonrpc: '2.0', id: 2, method: 'tools/call', params: {name: 'ygg_status', arguments: {project_dir: path.join(fogCopy, '世界书')}}},
    {jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'ygg_context', arguments: {}}},
    {jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'ygg_map_tree', arguments: {}}},
    {jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'ygg_map_validate_svg', arguments: {svg: safeSvg}}},
    {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'ygg_map_validate_svg', arguments: {svg: unsafeSvg}}},
    {jsonrpc: '2.0', id: 7, method: 'tools/call', params: {name: 'ygg_norms_list', arguments: {}}},
    {jsonrpc: '2.0', id: 8, method: 'tools/call', params: {name: 'ygg_pack_preview', arguments: {}}},
    {jsonrpc: '2.0', id: 9, method: 'tools/call', params: {name: 'ygg_init', arguments: {project_dir: initDir, era_prefix: '测试'}}},
    {jsonrpc: '2.0', id: 10, method: 'tools/call', params: {name: 'ygg_norms_save', arguments: {category: '文风', name: '克制白描', content: '句式简短，少用形容词。', title: '克制白描', summary: '测试文风'}}},
    {jsonrpc: '2.0', id: 11, method: 'tools/call', params: {name: 'ygg_play_init_sandbox', arguments: {save_id: 'mcp-s1', spec: sandboxSpec}}},
    {jsonrpc: '2.0', id: 12, method: 'tools/call', params: {name: 'ygg_play_status', arguments: {save_id: 'mcp-s1'}}},
    {jsonrpc: '2.0', id: 13, method: 'tools/call', params: {name: 'ygg_map_save_svg_basemap', arguments: {file_name: '天下.svg', svg: safeSvg, bounds: [0, 0, 100, 100]}}},
    {jsonrpc: '2.0', id: 14, method: 'tools/call', params: {name: 'ygg_map_save_svg_basemap', arguments: {file_name: '坏图.svg', svg: unsafeSvg}}},
  ], {cwd: workDir});

  assert.equal(session.code, 0, session.stderr);
  const res = parseJsonlResponses(session.stdout);
  assert.equal(res.length, 14);

  const checkData = parseToolPayload(res[0]);
  assert.equal(checkData.ok, true, JSON.stringify(checkData));
  assert.equal(checkData.errors.length, 0);

  const statusData = parseToolPayload(res[1]);
  assert.equal(statusData.ok, true, JSON.stringify(statusData));
  assert.ok(statusData.当前阶段);

  const ctxData = parseToolPayload(res[2]);
  assert.equal(ctxData.ok, true, JSON.stringify(ctxData));
  assert.ok(ctxData.汇总.总字符 > 0);

  const mapTreeData = parseToolPayload(res[3]);
  assert.equal(mapTreeData.ok, true, JSON.stringify(mapTreeData));

  const svgOk = parseToolPayload(res[4]);
  assert.equal(svgOk.ok, true);
  assert.equal(svgOk.valid, true);

  assert.equal(res[5].result.isError, true);
  assert.equal(parseToolPayload(res[5]).valid, false);

  const normsData = parseToolPayload(res[6]);
  assert.equal(normsData.ok, true);
  assert.ok(Array.isArray(normsData.presets.文风));

  const packPreview = parseToolPayload(res[7]);
  assert.equal(packPreview.ok, true, JSON.stringify(packPreview));
  assert.equal(packPreview.hasFace, true);
  assert.match(packPreview.manifest.程序指纹, /^[0-9a-f]{64}$/u);

  const initData = parseToolPayload(res[8]);
  assert.equal(initData.ok, true, JSON.stringify(initData));
  assert.match(await fs.readFile(path.join(initDir, 'worldbook', 'settings', 'calendar.yaml'), 'utf8'), /prefix: 测试/u);

  const normsSave = parseToolPayload(res[9]);
  assert.equal(normsSave.ok, true, JSON.stringify(normsSave));
  const savedNorm = await fs.readFile(path.join(fogCopy, '规范', '文风', '克制白描.md'), 'utf8');
  assert.match(savedNorm, /句式简短/u);

  const playInit = parseToolPayload(res[10]);
  assert.equal(playInit.ok, true, JSON.stringify(playInit));
  const playStatus = parseToolPayload(res[11]);
  assert.equal(playStatus.ok, true, JSON.stringify(playStatus));
  assert.equal(playStatus.saveId, 'mcp-s1');

  const basemapSave = parseToolPayload(res[12]);
  assert.equal(basemapSave.ok, true, JSON.stringify(basemapSave));
  const savedSvg = await fs.readFile(path.join(fogCopy, '地图', '天下.svg'), 'utf8');
  assert.equal(savedSvg, safeSvg);
  const locText = await fs.readFile(path.join(fogCopy, '世界书', '地点', '地点.txt'), 'utf8');
  assert.match(locText, /文件: 天下\.svg/u);

  assert.equal(res[13].result.isError, true);
  await assert.rejects(fs.access(path.join(fogCopy, '地图', '坏图.svg')));
});

test('MCP-4：--read-only 模式隐藏全部写入工具并拦截写入调用且零落盘改动', async t => {
  const workDir = await makeTempDir(t, 'ygg-mcp-ro-');
  const fogCopy = path.join(workDir, '雾港');
  const targetInit = path.join(workDir, '禁止新建');
  await copyDir(fogFixture, fogCopy);

  const session = await runMcpSession(['--project', fogCopy, '--read-only'], [
    {jsonrpc: '2.0', id: 1, method: 'tools/list'},
    {jsonrpc: '2.0', id: 2, method: 'tools/call', params: {name: 'ygg_init', arguments: {project_dir: targetInit}}},
    {jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'ygg_norms_save', arguments: {category: '文风', name: '禁写', content: '不应写入'}}},
    {jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'ygg_map_save_svg_basemap', arguments: {file_name: 'a.svg', svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'}}},
    {jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'ygg_format', arguments: {}}},
    {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'ygg_check', arguments: {static_only: true}}},
  ], {cwd: workDir});

  assert.equal(session.code, 0, session.stderr);
  const res = parseJsonlResponses(session.stdout);
  const toolNames = res[0].result.tools.map(t => t.name);
  for (const name of READ_ONLY_TOOLS) assert.ok(toolNames.includes(name), `只读模式缺少 ${name}`);
  for (const name of WRITE_TOOLS) assert.equal(toolNames.includes(name), false, `只读模式不应暴露 ${name}`);

  for (const idx of [1, 2, 3, 4]) {
    assert.equal(res[idx].result.isError, true);
    assert.match(parseToolPayload(res[idx]).error, /--read-only/u);
  }
  assert.equal(parseToolPayload(res[5]).ok, true);

  await assert.rejects(fs.access(targetInit));
  await assert.rejects(fs.access(path.join(fogCopy, '规范')));
  await assert.rejects(fs.access(path.join(fogCopy, '地图')));
});

test('MCP-5：--skills-dir 技能发现、参考文档加载与路径越界防护', async t => {
  const skillsDir = await makeTempDir(t, 'ygg-mcp-skills-');
  const guideDir = path.join(skillsDir, 'ygg-guide');
  const refsDir = path.join(guideDir, 'references');
  await fs.mkdir(refsDir, {recursive: true});
  await fs.writeFile(path.join(guideDir, 'SKILL.md'), '---\nname: ygg-guide\ndescription: 创作引导测试技能\n---\n# 引导正文\n示例内容。\n', 'utf8');
  await fs.writeFile(path.join(refsDir, 'checklist.md'), '# 检查清单\n逐项核对。\n', 'utf8');
  await fs.writeFile(path.join(skillsDir, 'secret.txt'), 'TOP_SECRET', 'utf8');

  const session = await runMcpSession(['--skills-dir', skillsDir], [
    {jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'ygg_skills_list', arguments: {}}},
    {jsonrpc: '2.0', id: 2, method: 'tools/call', params: {name: 'load_skill', arguments: {skill_id: 'ygg-guide'}}},
    {jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'load_skill', arguments: {skill_id: 'ygg-guide', reference_path: 'references/checklist.md'}}},
    {jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'load_skill', arguments: {skill_id: 'ygg-guide', reference_path: '../secret.txt'}}},
    {jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'load_skill', arguments: {skill_id: 'ygg-guide', reference_path: '/etc/passwd'}}},
    {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'load_skill', arguments: {skill_id: '../ygg-guide'}}},
    {jsonrpc: '2.0', id: 7, method: 'tools/call', params: {name: 'load_skill', arguments: {skill_id: 'ygg-missing'}}},
  ], {cwd: skillsDir});

  assert.equal(session.code, 0, session.stderr);
  const res = parseJsonlResponses(session.stdout);

  const list = parseToolPayload(res[0]);
  assert.equal(list.ok, true);
  assert.equal(list.count, 1);
  assert.equal(list.skills[0].id, 'ygg-guide');
  assert.deepEqual(list.skills[0].references, ['references/checklist.md']);

  const loaded = parseToolPayload(res[1]);
  assert.equal(loaded.ok, true);
  assert.match(loaded.content, /示例内容/u);

  const refLoaded = parseToolPayload(res[2]);
  assert.equal(refLoaded.ok, true);
  assert.match(refLoaded.content, /逐项核对/u);

  for (const idx of [3, 4, 5, 6]) {
    assert.equal(res[idx].result.isError, true, `idx=${idx}`);
  }
});

test('MCP-6：真实 child_process.spawn stdio 子进程多轮请求零杂散文本污染', async t => {
  const workDir = await makeTempDir(t, 'ygg-mcp-spawn-');
  const fogCopy = path.join(workDir, '雾港');
  await copyDir(fogFixture, fogCopy);

  const child = spawn(process.execPath, [cliEntry, 'mcp', '--project', fogCopy, '--read-only'], {
    cwd: workDir,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });

  const requests = [
    {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2024-11-05', capabilities: {}, clientInfo: {name: 'spawn-test', version: '1.0'}}},
    {jsonrpc: '2.0', method: 'notifications/initialized'},
    {jsonrpc: '2.0', id: 2, method: 'ping'},
    {jsonrpc: '2.0', id: 3, method: 'tools/list'},
    {jsonrpc: '2.0', id: 4, method: 'resources/read', params: {uri: 'yggdrasill://guide'}},
    {jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'ygg_check', arguments: {static_only: true}}},
    {jsonrpc: '2.0', id: 6, method: 'tools/call', params: {name: 'ygg_status', arguments: {}}},
  ];
  for (const req of requests) child.stdin.write(`${JSON.stringify(req)}\n`);
  child.stdin.end();

  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });

  assert.equal(exitCode, 0, stderr);
  assert.equal(stderr, '');
  const responses = parseJsonlResponses(stdout);
  assert.equal(responses.length, 6);
  assert.deepEqual(responses.map(r => r.id), [1, 2, 3, 4, 5, 6]);
  for (const msg of responses) assert.equal(msg.jsonrpc, '2.0');
  assert.equal(responses[2].result.tools.length, READ_ONLY_TOOLS.length);
  assert.equal(parseToolPayload(responses[4]).ok, true);
  assert.equal(parseToolPayload(responses[5]).ok, true);
});

test('MCP-7：ygg_check 包装层返回非阻断创作防呆提示', async t => {
  const workDir = await makeTempDir(t, 'ygg-mcp-hints-');
  const fogCopy = path.join(workDir, '雾港');
  await copyDir(fogFixture, fogCopy);
  const guidelineDir = path.join(fogCopy, '世界书', '扮演准则');
  await fs.mkdir(guidelineDir, {recursive: true});
  await fs.writeFile(path.join(guidelineDir, '主角人设.txt'), '核心设定: 一名年轻水手。\n', 'utf8');

  const session = await runMcpSession(['--project', fogCopy, '--read-only'], [
    {jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'ygg_check', arguments: {static_only: true}}},
  ], {cwd: workDir});

  assert.equal(session.code, 0, session.stderr);
  const res = parseJsonlResponses(session.stdout);
  const payload = parseToolPayload(res[0]);
  assert.equal(payload.ok, true, JSON.stringify(payload));
  assert.equal(payload.errors.length, 0);
  assert.ok(payload.hints.some(h => h.规则 === '扮演准则.疑似人设或开局' && h.文件 === '扮演准则/主角人设.txt'));
  assert.equal(payload.summary.提示, payload.hints.length);
});

test('MCP-8：tools/list 与 resources/list 全部 description 非空且不含中文字符', async t => {
  const workDir = await makeTempDir(t, 'ygg-mcp-i18n-');
  const session = await runMcpSession([], [
    {jsonrpc: '2.0', id: 1, method: 'tools/list'},
    {jsonrpc: '2.0', id: 2, method: 'resources/list'},
  ], {cwd: workDir});

  assert.equal(session.code, 0, session.stderr);
  const responses = parseJsonlResponses(session.stdout);
  assert.equal(responses.length, 2);

  const cjkRe = /[\u4e00-\u9fff]/u;
  const walkDescriptions = (node, loc, out) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walkDescriptions(item, `${loc}[${idx}]`, out));
      return;
    }
    for (const [key, val] of Object.entries(node)) {
      const nextLoc = `${loc}.${key}`;
      if (key === 'description') {
        assert.equal(typeof val, 'string', `${nextLoc} must be a string`);
        assert.ok(val.trim().length > 0, `${nextLoc} must be non-empty`);
        assert.equal(cjkRe.test(val), false, `${nextLoc} contains CJK characters: ${val}`);
        out.push(nextLoc);
      } else {
        walkDescriptions(val, nextLoc, out);
      }
    }
  };

  const checked = [];
  walkDescriptions(responses[0].result.tools, 'tools', checked);
  walkDescriptions(responses[1].result.resources, 'resources', checked);
  assert.ok(checked.length >= responses[0].result.tools.length + responses[1].result.resources.length);
});
