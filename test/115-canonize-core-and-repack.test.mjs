import {createHash} from 'node:crypto';
import zlib from 'node:zlib';
import {build} from 'esbuild';
import {assert, createTempPackRepo, example, fs, path, project, test} from './helpers.mjs';
import {locateBundleLiteralSpan} from '../adapter/bundle-locator.mjs';
import {collectProgram, collectWorldbook, digestEntries, importSpecifiers} from '../adapter/manifest.mjs';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {adaptOpeningCommands} from '../adapter/opening.mjs';
import {packCard} from '../adapter/pack.mjs';
import {ownershipOf, storedManifest} from '../adapter/records.mjs';
import {repackCardInMemory} from '../adapter/repack.mjs';
import {mountCardFromBuffer, parsePngCard, unpackCardFromBuffer} from '../adapter/unpack.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {createCalendar} from '../core/calendar.mjs';
import {buildContinuationPatch, compileCanonizeProposal, extractChatSession, validateCanonizedWorldbook} from '../core/canonize.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {applyCommands} from '../core/commands.mjs';
import {dimensionKeys} from '../core/fields.mjs';
import {formatAsYaml, formatYamlText, detectKind} from '../core/format-text.mjs';
import * as diskFormatter from '../core/format.mjs';
import {createProtocol, playerID} from '../core/protocol.mjs';
import {
  normalizeBasicInfo,
  normalizeCard,
  normalizeChain,
  normalizeDeclaration,
  normalizeEntry,
  normalizeEvent,
  normalizeGroup,
  normalizeOpeningOptions,
  normalizeOpeningPlan,
  normalizePersona,
  normalizePosition,
  normalizeWorldbookPath,
  normalizeWorldline,
} from '../core/schema-i18n.mjs';
import {stringifyYaml} from '../core/yaml.mjs';
import {base64ToUtf8, crc32, digestWorldbookEntries, embedCardInPng, sha256Hex, utf8ToBase64} from '../core/sha256.mjs';
import {parseYaml} from '../core/yaml.mjs';

const root = '/项目/世界书';
const programFingerprint = digestEntries(await collectProgram(project));
const baselineHashes = [
  '31745ccbec62ec3a775c33ff64cff7f72030aa3b0bd6325072a8cca8dba5988e',
  '84c829065f8ce797aa58704abd79977e43d6fa138eaeea19a5e985b161df5fef',
];
const encoder = new TextEncoder();
const quiet = {write() {}};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const yggScript = card => card.data.extensions.tavern_helper.scripts.find(script => script.name === '世界树');
const own = (value, key) => Object.hasOwn(value, key);

async function publishedExample() {
  const entries = await fs.readdir(path.join(project, 'examples'), {withFileTypes: true});
  const directories = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.ok(directories.includes('three-kingdoms'), '应包含公开示例 examples/three-kingdoms');
  return path.join(project, 'examples', 'three-kingdoms');
}

async function readFace(folder) {
  let raw;
  try {
    raw = await fs.readFile(path.join(folder, 'card.yaml'), 'utf8');
  } catch {
    raw = await fs.readFile(path.join(folder, '卡面.yaml'), 'utf8');
  }
  return normalizeCard(parseYaml(raw)).value;
}

function normalizeToLegacyZhFiles(entries) {
  const out = {};
  for (const entry of entries) {
    if (!entry.路径.startsWith('/项目/worldbook/')) {
      out[entry.路径] = entry.text;
      continue;
    }
    const rel = entry.路径.slice('/项目/worldbook/'.length);
    const {internalPath} = normalizeWorldbookPath(rel);
    const parts = internalPath.split('/');
    const fileName = parts.at(-1);
    const dot = fileName.lastIndexOf('.');
    const stem = dot >= 0 ? fileName.slice(0, dot) : fileName;
    const ext = dot >= 0 ? fileName.slice(dot) : '';
    let nextText = entry.text;
    if (ext === '.yaml' || ext === '.txt') {
      const top = parts[0];
      const raw = parseYaml(entry.text);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        let converted = null;
        if (top === '设定' && parts.length === 2 && ext === '.yaml') converted = normalizeDeclaration(stem, raw).value;
        else if (top === '角色' && parts.length === 3 && stem === '角色组') converted = normalizeGroup(raw).value;
        else if (top === '角色' && parts.length === 3 && stem === '基本信息') converted = normalizeBasicInfo(raw).value;
        else if (top === '角色' && parts.length === 5 && parts[2] === '档案' && stem === '基本信息') converted = normalizeBasicInfo(raw).value;
        else if (top === '角色' && parts.length === 5 && parts[2] === '档案' && stem === '角色印象') converted = normalizePersona(raw).value;
        else if (top === '历史' && parts[1] === '事件' && parts.length === 4 && stem === '事件') converted = normalizeEvent(raw).value;
        else if (top === '历史' && parts[1] === '事件' && parts.length === 5 && parts[3] === '角色') converted = normalizePosition(raw).value;
        else if (top === '历史' && parts[1] === '事件串' && parts.length === 3) converted = normalizeChain(raw).value;
        else if (top === '历史' && parts[1] === '世界线' && parts.length === 3) converted = normalizeWorldline(raw).value;
        else if (top === '历史' && parts.length === 2 && fileName === '开局选项.yaml') converted = normalizeOpeningOptions(raw).value;
        else if (top === '历史' && parts[1] === '开局方案' && parts.length === 3) converted = normalizeOpeningPlan(raw).value;
        else if (['地点', '装备', '技能'].includes(top) && ext === '.txt' && !(parts.length === 2 && (stem === top || stem === rel.split('/')[0]))) {
          converted = normalizeEntry(raw, top).value;
        }
        if (converted) nextText = stringifyYaml(converted);
      }
    }
    out[`${root}/${internalPath}`] = nextText;
  }
  return out;
}

async function readProject(folder) {
  const entries = await collectWorldbook(folder);
  const hasEnWb = entries.some(entry => entry.路径.startsWith('/项目/worldbook/'));
  // core/canonize.mjs is frozen inside the 67-file tavern fingerprint and targets legacy /项目/世界书/ paths.
  const files = hasEnWb
    ? normalizeToLegacyZhFiles(entries)
    : Object.fromEntries(entries.map(entry => [entry.路径, entry.text]));
  const {catalog, decl} = await compileWorldbook(root, {fs: createMemFs(files), path: memPath});
  const face = await readFace(folder);
  const bundle = {
    root, files, opening: face.开局, openingGreeting: face.开场白, openingCommands: face.开场命令,
    planOpenings: face.按方案 ?? {},
  };
  return {catalog, decl, bundle, entries};
}

function recordOf(message, state, manifest) {
  return {
    记录格式: 1, 运行清单: storedManifest(manifest), 归属: ownershipOf(message),
    本局: state, 命令: null, 失败: [], 已写入: [],
    记账: {方式: '手动', 应答格式: '结构化', 状态: '完成', 尝试次数: 1},
  };
}

const sampleManifest = {
  卡ID: '示例', 卡版本: '0.1.0', 程序版本: '0.7.1', 记录格式: 1, 程序指纹: programFingerprint,
  世界书哈希: baselineHashes[0], 兼容程序: [],
};

function pngChunk(type, data) {
  const header = Buffer.alloc(8), checksum = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  header.write(type, 4, 'ascii');
  checksum.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])));
  return Buffer.concat([header, data, checksum]);
}

function avatar() {
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const stale = Buffer.from(utf8ToBase64(JSON.stringify({name: '过期卡面'})));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header), pngChunk('tEXt', Buffer.from('Note\0keep')),
    pngChunk('tEXt', Buffer.concat([Buffer.from('chara\0'), stale])),
    pngChunk('zTXt', Buffer.concat([Buffer.from('CCV3\0\0'), zlib.deflateSync(stale)])),
    pngChunk('iTXt', Buffer.concat([Buffer.from('chara\0\0\0\0\0'), stale])),
    pngChunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0, 0, 0]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngChunkList(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), result = [];
  for (let offset = 8; offset < bytes.length;) {
    const length = view.getUint32(offset), end = offset + length + 12;
    const type = Buffer.from(bytes.subarray(offset + 4, offset + 8)).toString('ascii');
    const data = Buffer.from(bytes.subarray(offset + 8, end - 4));
    assert.equal(view.getUint32(end - 4), crc32(bytes.subarray(offset + 4, end - 4)));
    result.push([type, data]);
    offset = end;
  }
  return result;
}

test('A1 浏览器依赖闭包可打包，且没有宿主内置模块或安全上下文依赖', async () => {
  const rules = (await fs.readdir(path.join(project, 'checker/rules')))
    .filter(file => file.endsWith('.mjs')).map(file => `checker/rules/${file}`);
  const entryPoints = [
    'checker/core.mjs', 'core/format-text.mjs', 'core/sha256.mjs', 'core/canonize.mjs',
    'adapter/bundle-locator.mjs', 'adapter/repack.mjs', ...rules,
  ];
  const built = await build({entryPoints, bundle: true, platform: 'browser', format: 'esm', outdir: 'browser', write: false, metafile: true});
  for (const file of Object.keys(built.metafile.inputs)) {
    if (file.startsWith('node_modules/')) continue;
    const source = await fs.readFile(path.join(project, file), 'utf8');
    assert.ok(importSpecifiers(source).every(value => !value.startsWith('node:')), file);
    assert.doesNotMatch(source, /\bcrypto\s*\.\s*subtle/u, file);
  }
});

test('A2 纯内存检查器与文本格式化保留原入口行为', async () => {
  const {bundle, entries} = await readProject(path.dirname(example));
  const vfs = {fs: createMemFs(bundle.files), path: memPath};
  const result = await checkWorldbookCore(root, vfs);
  assert.equal(result.errors.length, 0);
  assert.deepEqual(result, await checkWorldbook(root, vfs));
  const source = entries.find(entry => entry.路径.endsWith('/角色组.yaml'));
  const kind = detectKind(source.路径.slice(root.length + 1));
  assert.deepEqual(kind, diskFormatter.recognizeWorldbookFile(source.路径.slice(root.length + 1)));
  assert.deepEqual(formatYamlText(source.text, {kind}), diskFormatter.formatYamlText(source.text, {kind}));
  const content = {概述: '渡船启程', 开局时间: bundle.opening.开局时间};
  assert.deepEqual(parseYaml(formatAsYaml(content, {kind: {种类: '开局方案'}})), content);
  const tagged = '日期: !!timestamp 2000-01-01\n集合: !!set { 甲: null }\n';
  assert.deepEqual(parseYaml(formatYamlText(tagged).text), parseYaml(tagged));
});

test('A2 SHA-256、清单摘要、CRC32 与大卡 Base64 逐字节等价', async () => {
  for (const input of ['', 'abc', '双字😀\u2028', '\ud800', ...[1, 55, 56, 63, 64, 65, 1024, 4097]
    .map(length => Uint8Array.from({length}, (_, index) => index % 256))]) {
    assert.equal(sha256Hex(input), digest(input));
  }
  assert.equal(crc32(encoder.encode('123456789')), 0xcbf43926);
  const entries = [{路径: '/项目/例子/𠀀', SHA256: sha256Hex('甲')}, {路径: '/项目/例子/中', SHA256: sha256Hex('乙')},
    {路径: '相对路径', SHA256: sha256Hex('丙')}];
  assert.equal(digestWorldbookEntries(entries), digestEntries(entries));
  assert.throws(() => digestWorldbookEntries([entries[0], entries[0]]), /重复/u);
  assert.throws(() => digestWorldbookEntries([{...entries[0], 路径: '/项目/../逃逸'}]), /路径/u);
  for (const value of ['甲', '🚲', '多字节\u0000', '\ufeff正文', 'x'.repeat(10 * 1024 ** 2)]) {
    assert.equal(utf8ToBase64(value), Buffer.from(value, 'utf8').toString('base64'));
    assert.equal(base64ToUtf8(utf8ToBase64(value)), value);
  }
});

test('A3 JSONL 与选中 swipe 支持楼层截断、去噪与正式记录校验', async () => {
  const {bundle, catalog, decl} = await readProject(path.dirname(example));
  const state = createProtocol({catalog, decl}).seal(bundle.opening);
  const raw = '<think>一</think><thinking>二</thinking><thought>三</thought><reasoning>四</reasoning>'
    + '水面\n  泛起波纹。<comment>略</comment><命令>略</命令><style>略</style><script>略</script>';
  const assistant = {message_id: 1, role: 'assistant', message: raw, swipe_id: 1};
  const record = recordOf(assistant, state, sampleManifest);
  const messages = [
    {is_user: true, mes: ' 启程。 '},
    {...assistant, message: '过期正文', swipes: ['过期正文', raw], variables: [{世界树: {}}, {世界树: record}]},
    {role: 'assistant', message: '<think>尚在构思', extra: {世界树: {...record, 本局: {}}}},
    {role: 'assistant', message: '后来的楼层'},
  ];
  const jsonl = [JSON.stringify({chat_metadata: {}}), '', ...messages.map(row => JSON.stringify(row))].join('\n');
  const session = extractChatSession(jsonl, {toFloor: 2});
  assert.deepEqual(session, extractChatSession(messages, {toFloor: 2}));
  assert.deepEqual(session, {
    isYggdrasillChat: true, floorCount: 3, yggFloorCount: 1, latestRecord: record,
    turns: [
      {floor: 0, role: 'user', text: '启程。', hasRecord: false, summary: ''},
      {floor: 1, role: 'assistant', text: '水面 泛起波纹。', hasRecord: true, summary: ''},
    ],
  });
  assert.equal(extractChatSession(messages, {fromFloor: 2, toFloor: 2}).latestRecord, record);
  assert.equal(extractChatSession([messages[0]]).isYggdrasillChat, false);
  assert.equal(extractChatSession([messages[0], {...assistant, extra: {世界树: record}}]).yggFloorCount, 1);
  assert.throws(() => extractChatSession('{}\n{错误行}'), /第 2 行/u);
});

function runCommands(protocol, state, commands) {
  const result = applyCommands(protocol, state, commands);
  assert.deepEqual(result.失败, []);
  return result.state;
}

function abilityChange(decl) {
  const [name, dimension] = Object.entries(decl.ability.维度)[0];
  const ranks = decl.ladders[dimension.等级], key = dimensionKeys(dimension)[0];
  return dimension.类型 === '等级映射'
    ? {initial: {[name]: {[key]: ranks[0]}}, field: `${name}.${key}`, rank: ranks.at(-1)}
    : {initial: {[name]: ranks[0]}, field: name, rank: ranks.at(-1)};
}

function beginEpisode({catalog, decl, bundle}) {
  const protocol = createProtocol({catalog, decl}), calendar = createCalendar(decl.calendar);
  const ability = abilityChange(decl);
  const player = {模式: '自建', 档案: {姓名: catalog.groups[0].id}, 初始能力: ability.initial};
  let state = protocol.seal({...bundle.opening, 玩家: player});
  const startingTime = calendar.time(state.世界.当前时间)[0], day = number => calendar.formatDay(startingTime + number);
  const eligible = catalog.groups.filter(group => state.开局.角色组[group.id].启用
    && protocol.resolveProfile(state, group.id).结果 === '成立' && !['已故', '退场'].includes(state.角色[group.id]?.存亡));
  assert.ok(eligible.length >= 2);
  const [present, departing] = eligible.map(group => group.id);
  const [where, elsewhere] = catalog.entries.地点.map(entry => entry.id);
  state = runCommands(protocol, state, [
    {确认初始化: {角色组ID: present}}, {确认初始化: {角色组ID: departing}},
    {写场景: {当前时间: day(1), 当前地点: {地标: where, 场景: '渡口'}, 在场: {[present]: true, [departing]: true}}},
  ]);
  const swapRank = {路径: `角色.玩家.${ability.field}`, 操作: '设定', 值: ability.rank};
  const equipment = catalog.entries.装备[0].id, equipStatus = decl.variables.词表.装备状态[0];
  const world = Object.entries(decl.variables.世界).find(([, schema]) => schema.取值);
  const mark = Object.entries(decl.marks).find(([, values]) => values.length > 1);
  const affection = own(decl.variables.角色, '好感度')
    ? [{路径: `角色.${present}.好感度.玩家`, 操作: '增加', 值: 29}] : [];
  const worldChanges = world
    ? [{路径: `世界.${world[0]}`, 操作: '设定', 值: decl.variables.词表[world[1].取值.split('.').at(-1)].at(-1)}] : [];
  const changes = [
    swapRank,
    {路径: `角色.玩家.装备.${equipment}`, 操作: '设定', 值: {状态: equipStatus, 位置: '随身'}},
    {路径: '角色.玩家.知识', 操作: '新增', 值: '渡口约定'},
    {路径: `角色.${present}.关系.玩家`, 操作: '设定', 值: decl.variables.词表.关系阶段.at(-1)},
    {路径: `角色.${departing}.存亡`, 操作: '设定', 值: '退场'},
    {路径: `角色.${present}.体貌变化`, 操作: '新增', 值: '袖口留有水渍'},
    {路径: `世界.剧情标记.${mark[0]}`, 操作: '设定', 值: mark[1].at(-1)},
    ...worldChanges, ...affection,
  ];
  const events = ['渡口相约', '岸边寻迹', '山道留痕', '客舍停步'];
  state = runCommands(protocol, state, [
    {动态事件: {事件ID: events[0], 摘要: '行旅中订下约定', 实际参与者: ['玩家', present],
      地点: where, 关键词: ['舟船'], 变化: changes}},
    {动态伏笔: {操作: '新增', 伏笔ID: '远方来信', 内容: '渡口还有一封未取的信', 相关角色: ['玩家', present],
      相关地点: [where], 预计时间: day(7)}},
    {动态事件: {事件ID: events[1], 摘要: '沿岸寻到旧痕', 实际参与者: [present], 地点: where,
      关键词: ['旧痕'], 变化: []}},
    {写场景: {当前时间: day(2), 当前地点: {地标: elsewhere, 场景: '岸边'}}},
    {动态事件: {事件ID: events[2], 摘要: '山道留下行踪', 实际参与者: [present], 地点: elsewhere,
      关键词: ['山道'], 变化: []}},
    {写场景: {当前时间: day(3)}},
    {动态事件: {事件ID: events[3], 摘要: '行旅停在客舍', 实际参与者: [present], 地点: elsewhere, 变化: []}},
  ]);
  return {state, day, events};
}

async function playContinuation(input, files, patch) {
  const checked = await validateCanonizedWorldbook({
    files, planOpenings: {[patch.planID]: patch.planOpening}, openingSpec: input.bundle.opening,
    defaults: {开场命令: input.bundle.openingCommands},
  });
  assert.ok(checked.ok, checked.repairPromptSummary);
  const {catalog, decl} = await compileWorldbook(root, {fs: createMemFs(files), path: memPath});
  const protocol = createProtocol({catalog, decl});
  const state = protocol.seal({方案: patch.planID, 玩家: patch.planOpening.玩家});
  const final = runCommands(protocol, state, adaptOpeningCommands(patch.planOpening.开场命令, state.开局.玩家));
  return {catalog, decl, final, protocol};
}

for (const [fixtureIndex, fixture] of [async () => path.dirname(example), publishedExample].entries()) {
  test(`A3 样本 ${fixtureIndex + 1} 的续章复原覆盖动态事件重放与转正`, async () => {
    const input = await readProject(await fixture());
    assert.equal(digestEntries(input.entries), baselineHashes[fixtureIndex]);
    if (fixtureIndex === 1) assert.ok(input.catalog.groups.every(group => group.基本信息文件));
    const {state, day, events} = beginEpisode(input);
    const original = structuredClone(input.bundle);
    for (const promoteDynamicEvents of [false, true]) {
      const patch = await buildContinuationPatch({...input, state, options: {playAdoptedPlayer: true, promoteDynamicEvents}});
      assert.ok(patch.ok, JSON.stringify(patch.warnings));
      const files = {...input.bundle.files, ...patch.filesPatch};
      const plan = parseYaml(files[`${root}/历史/开局方案/${patch.planID}.yaml`]);
      assert.equal(own(plan, '玩家'), false);
      assert.equal(plan.开局时间, day(3));
      assert.ok(Object.keys(plan.历史选择).length > 0);
      for (const [event, branch] of Object.entries(plan.历史选择)) {
        const option = input.catalog.openingOptions.内容.选项.find(item => item.事件ID === event);
        assert.ok(own(option.选项, branch));
        assert.equal(branch, state.事件[event].分支);
      }
      const result = await playContinuation(input, files, patch);
      const {final, catalog} = result;
      assert.equal(playerID(final), patch.adoptedGroupID);
      assert.deepEqual(final.世界, state.世界);
      assert.deepEqual(final.开局.角色组, {...state.开局.角色组, [patch.adoptedGroupID]: {启用: true, 版本ID: patch.adoptedGroupID}});
      const expectedRoles = structuredClone(state.角色);
      expectedRoles[patch.adoptedGroupID] = expectedRoles.玩家;
      delete expectedRoles.玩家;
      for (const role of Object.values(expectedRoles)) for (const field of ['关系', '好感度']) {
        if (!role[field] || !own(role[field], '玩家')) continue;
        role[field][patch.adoptedGroupID] = role[field].玩家;
        delete role[field].玩家;
      }
      assert.deepEqual(final.角色, expectedRoles);
      assert.deepEqual(final.动态伏笔, state.动态伏笔.map(item => ({
        ...item, 创建时间: day(3), 更新时间: day(3),
        相关角色: item.相关角色.map(id => id === '玩家' ? patch.adoptedGroupID : id),
      })));
      const presetIDs = new Set(input.catalog.eventIds);
      const confirmedPreset = snapshot => Object.entries(snapshot.事件).filter(([id, item]) => presetIDs.has(id) && item.状态 === 1);
      assert.deepEqual(confirmedPreset(final), confirmedPreset(state));
      assert.deepEqual(Object.keys(final.事件).filter(id => events.includes(id)), events);
      for (const id of events) {
        const original = state.事件[id];
        const actors = original.实际参与者.map(role => role === '玩家' ? patch.adoptedGroupID : role);
        if (promoteDynamicEvents) {
          const event = catalog.events.find(value => value.id === id).内容;
          assert.equal(event.触发时间.最晚, original.实际时间);
          assert.equal(event.确认策略, '自动确认');
          assert.deepEqual(event.公开信息, [original.摘要]);
          assert.deepEqual(event.地点, [original.地点]);
          assert.deepEqual(event.核心参与者, actors);
          assert.deepEqual(final.事件[id], {
            状态: 1, 分支: original.分支, 实际时间: original.实际时间, 实际参与者: actors,
          });
        } else assert.deepEqual(final.事件[id], {...original, 实际时间: day(3), 实际参与者: actors});
      }
      assert.ok(patch.stateCarryoverEventID);
      const dynamic = patch.planOpening.开场命令.flatMap(command => command.动态事件 ?? []);
      assert.equal(dynamic.filter(command => command.变化.length).length, 1);
      assert.equal(final.事件[patch.stateCarryoverEventID].实际时间, day(3));
      const whitelist = {
        确认初始化: ['角色组ID'], 写场景: ['当前地点', '在场', '所在'],
        确认事件: ['事件ID', '分支ID', '实际参与者', '显示标题'],
        动态事件: ['事件ID', '摘要', '实际参与者', '变化', '结束事件串', '地点', '关键词'],
        动态伏笔: ['操作', '伏笔ID', '内容', '相关角色', '相关地点', '预计时间'],
      };
      for (const command of patch.planOpening.开场命令) {
        const [[name, params]] = Object.entries(command);
        assert.ok(Object.keys(params).every(field => whitelist[name].includes(field)));
      }
      if (promoteDynamicEvents) assert.ok(patch.planOpening.开场命令.some(command => command.确认事件?.事件ID === events.at(-1)));
      assert.equal(Object.keys(patch.filesPatch).filter(file => file.startsWith(`${root}/角色/${patch.adoptedGroupID}/`)).length, 3);
    }
    assert.deepEqual(input.bundle, original);
  });
}

test('A3 净差量为空时没有承接事件', async () => {
  const input = await readProject(path.dirname(example));
  const state = createProtocol(input).seal(input.bundle.opening);
  const messages = [{message_id: 0, role: 'assistant', message: '前一楼。'},
    {message_id: 1, role: 'assistant', message: '<think>未显示</think>'}];
  const patch = await buildContinuationPatch({...input, state, messages, options: {adoptCustomPlayer: false, toFloor: 1}});
  assert.ok(patch.ok, JSON.stringify(patch.warnings));
  assert.equal(patch.stateCarryoverEventID, null);
  assert.equal(patch.planOpening.开场白, input.bundle.openingGreeting);
  assert.ok(patch.planOpening.开场命令.every(command => !own(command, '动态事件')));
  const {final} = await playContinuation(input, {...input.bundle.files, ...patch.filesPatch}, patch);
  assert.deepEqual(final.世界, state.世界);
  assert.deepEqual(final.角色, state.角色);
  assert.deepEqual(final.事件, state.事件);
});

function canonProposal({catalog, decl, bundle}) {
  const layered = catalog.groups.find(group => group.基本信息文件 && group.档案.length === 1);
  const group = layered ?? catalog.groups.find(group => group.档案.length === 1);
  const baseEvent = catalog.events.find(event => event.角色位置.length && event.内容.分支.length);
  const time = createCalendar(decl.calendar);
  const lastDay = Math.max(...catalog.events.map(event => time.time(event.内容.触发时间.最晚)[1]));
  const timeText = time.formatDay(lastDay + 1);
  const position = baseEvent.角色位置[0], branch = baseEvent.内容.默认分支;
  const proposal = {
    新增角色组: [{角色组ID: group.id, 显示名: '渡口客人', 别名: ['远路客', '玩家'], 基本信息: {姓名: '渡口客人', 无关键: '删去'}}],
    新增事件: [{
      事件ID: baseEvent.id, 事件概要: '见证船只靠岸', 触发时间: {最早: timeText, 最晚: timeText},
      核心参与者: [group.id],
      分支: [{分支ID: '落脚', 分支条件: '有人前来', 分支结果: '船只靠岸'}],
      角色位置: [{角色组ID: group.id, 角色概要: '等候渡船', 角色定位: ['候船人'],
        事件触发语料: [{触发情境: '靠岸时', 候选台词: ['把缆绳递给我。'], 多余字段: true}]}],
    }],
    角色档案更新: [{角色组ID: group.id, 档案ID: group.档案[0].id, 事件ID: baseEvent.id, 分支ID: '落脚',
      基本信息: {穿着习惯: ['衣襟别一枚木扣']}, 角色印象: {价值优先: ['互相信任', '信守约定']}}],
    事件新增分支: [{事件ID: baseEvent.id,
      分支: [{分支ID: branch, 分支条件: '时机有变', 分支结果: '暂缓行动'}],
      角色位置: [{角色组ID: position.角色组ID, 按分支: {[branch]: {角色定位: ['出面协调']}}}],
    }],
    新增开局方案: {
      方案ID: catalog.openingPlans[0].id, 概述: '出发坐船', 开局时间: bundle.opening.开局时间,
      ...(catalog.worldlines.length ? {世界线: bundle.opening.世界线 ?? catalog.worldlines[0].id} : {}),
      角色组: {[group.id]: {启用: true}}, 开场白: '船来了。', 开场命令: [],
    },
  };
  return {proposal, group, baseEvent, position, branch};
}

test('A4 分层档案、带台词事件、追加分支及碰撞引用经提案编译闭环', async () => {
  const input = await readProject(await publishedExample());
  const {proposal, group, baseEvent, position, branch} = canonProposal(input);
  const result = await compileCanonizeProposal({...input, proposal, baseFiles: input.bundle.files,
    options: {openingSpec: input.bundle.opening}});
  assert.ok(result.ok, result.repairPromptSummary);
  assert.equal(result.conflicts.length, 5);
  const {filesPatch, planID} = result;
  const read = file => parseYaml(filesPatch[`${root}/${file}`]);
  const newGroup = result.conflicts[0].新ID, newEvent = result.conflicts[1].新ID;
  assert.deepEqual(read(`角色/${newGroup}/角色组.yaml`).别名, ['远路客']);
  assert.equal(own(read(`角色/${newGroup}/基本信息.txt`), '无关键'), false);
  assert.ok(read(`角色/${newGroup}/档案/初始/角色印象.txt`));
  const profile = read(`角色/${group.id}/角色组.yaml`).档案.at(-1);
  assert.equal(profile.前置档案, group.档案[0].id);
  assert.deepEqual(profile.生效条件, {事件确认: {事件ID: newEvent, 分支ID: '落脚'}});
  assert.deepEqual(read(`角色/${group.id}/档案/${profile.档案ID}/基本信息.txt`), {穿着习惯: ['衣襟别一枚木扣']});
  assert.deepEqual(read(`历史/事件/${newEvent}/事件.txt`).核心参与者, [newGroup]);
  assert.deepEqual(read(`历史/事件/${newEvent}/角色/${newGroup}.txt`).事件触发语料,
    [{触发情境: '靠岸时', 候选台词: ['把缆绳递给我。']}]);
  const added = read(`历史/事件/${baseEvent.id}/事件.txt`).分支.at(-1).分支ID;
  assert.notEqual(added, branch);
  assert.deepEqual(read(`历史/事件/${baseEvent.id}/角色/${position.角色组ID}.txt`).按分支[added].角色定位, ['出面协调']);
  assert.deepEqual(read(`历史/开局方案/${planID}.yaml`).角色组, {[newGroup]: {启用: true}});

  const invalid = await compileCanonizeProposal({...input, baseFiles: input.bundle.files, proposal: {
    新增事件: [{事件ID: '时间缺失', 事件概要: '渡船来了', 分支: [{分支ID: '靠岸', 分支条件: '顺风', 分支结果: '船靠岸'}]}],
  }});
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.length);
  assert.match(invalid.repairPromptSummary, /时间缺失.*触发时间/u);
  const invalidPlan = await validateCanonizedWorldbook({
    files: {...input.bundle.files, ...filesPatch}, openingSpec: input.bundle.opening,
    planOpenings: {[planID]: {...result.planOpening, 开场命令: [{动态伏笔: {
      操作: '新增', 伏笔ID: '时刻失配', 内容: '一封信', 创建时间: input.bundle.opening.开局时间,
    }}]}},
  });
  assert.equal(invalidPlan.errors.length, 0);
  assert.equal(invalidPlan.dryRunErrors.length, 1);
  assert.match(invalidPlan.repairPromptSummary, /协议\.参数/u);
  const malformed = await validateCanonizedWorldbook({
    files: {...input.bundle.files, ...filesPatch}, openingSpec: input.bundle.opening, skipSampling: true,
    planOpenings: {[planID]: {...result.planOpening, 开场命令: null}},
  });
  assert.equal(malformed.ok, false);
  assert.match(malformed.repairPromptSummary, /开场命令须为列表/u);
});

test('A5 静态字面量范围保留外围程序并拒绝不可静态解析的内容', () => {
  const prefix = 'var bundle_generated_default = /* 引导注释 */ ';
  const suffix = ' /* 尾注 */;\nconst extra = true;';
  const literal = '{a: [null, true, "正文"], 主题: "夜色"}';
  const span = locateBundleLiteralSpan(prefix + literal + suffix);
  assert.deepEqual(span, {start: prefix.length, end: prefix.length + literal.length, value: {a: [null, true, '正文'], 主题: '夜色'}});
  for (const value of ['{} + other', '{}.x', '{}\n+ other', '{} // 注释\n[0]', '{a: call()}', '{a: `正文`}', '{a:{constructor:{}}}'])
    assert.throws(() => locateBundleLiteralSpan(prefix + value), {code: 'unpack.校验失败'});
});

test('A5 真实打包卡叠加双模式补丁，原地替换后 JSON 与大卡 PNG 无损挂载', async t => {
  const directory = path.dirname(example);
  const input = await readProject(directory);
  const repo = await createTempPackRepo(t);
  const originalFace = parseYaml(await fs.readFile(path.join(directory, '卡面.yaml'), 'utf8'));
  originalFace.开局.玩家 = {模式: '自建', 档案: {姓名: '前章旅人'}};
  originalFace.按方案 = {[input.catalog.openingPlans[0].id]: {开场白: '此前的开场。', 开场命令: []}};
  const faceFile = path.join(repo, '原卡.yaml');
  await fs.writeFile(faceFile, formatAsYaml(originalFace));
  const packed = await packCard({
    projectDir: directory, faceFile, repo, adapterDir: path.join(repo, 'adapter'),
    stdout: quiet, stderr: quiet, compatible: ['a'.repeat(64)],
  });
  const original = unpackCardFromBuffer(await fs.readFile(packed.cardFile));
  const card = original.card;
  card.data.creator_notes = '渡'.repeat(700_000);
  assert.ok(Buffer.byteLength(JSON.stringify(card)) > 2 * 1024 ** 2);

  const episode = beginEpisode({...input, bundle: original.bundle});
  const continuation = await buildContinuationPatch({...input, bundle: original.bundle, state: episode.state,
    options: {playAdoptedPlayer: true, greeting: '继续行路 </SCRIPT>\u2028\u2029'}});
  assert.ok(continuation.ok, JSON.stringify(continuation.warnings));
  const {proposal} = canonProposal(input);
  delete proposal.新增开局方案;
  const compiled = await compileCanonizeProposal({...input, proposal, baseFiles: original.bundle.files});
  assert.ok(compiled.ok, compiled.repairPromptSummary);
  const files = {...original.bundle.files, ...compiled.filesPatch, ...continuation.filesPatch};
  const oldAvatar = avatar(), before = structuredClone(card);
  const repacked = await repackCardInMemory({
    card, files, planOpenings: {[continuation.planID]: continuation.planOpening}, avatarPngBytes: oldAvatar,
    faceOverrides: {名称: '续章新卡', 卡版本: '0.2.0', 描述: '行船故事', 开场白: '再度登船。'},
  });
  assert.ok(repacked.ok, JSON.stringify(repacked.errors ?? repacked.dryRunErrors));
  assert.deepEqual(card, before);
  const originalChunks = pngChunkList(oldAvatar).filter(([type, data]) =>
    !['tEXt', 'zTXt', 'iTXt'].includes(type) || data.subarray(0, 4).toString() === 'Note');
  const newChunks = pngChunkList(repacked.pngBytes);
  assert.equal(newChunks.at(-2)[0], 'tEXt');
  assert.ok(newChunks.at(-2)[1].subarray(0, 6).equals(Buffer.from('chara\0')));
  assert.deepEqual(newChunks.filter((_, index) => index !== newChunks.length - 2), originalChunks);
  assert.equal(parsePngCard(Buffer.from(repacked.pngBytes)).chunk, 'chara');

  for (const bytes of [encoder.encode(repacked.cardJsonText), repacked.pngBytes]) {
    const unpacked = unpackCardFromBuffer(bytes), mounted = mountCardFromBuffer(bytes);
    assert.deepEqual(unpacked.card, repacked.card);
    assert.deepEqual(unpacked.bundle.files, files);
    assert.deepEqual(unpacked.bundle.planOpenings[continuation.planID], continuation.planOpening);
    assert.deepEqual(unpacked.bundle.opening.玩家, original.bundle.opening.玩家);
    for (const [id, entry] of Object.entries(original.bundle.planOpenings)) assert.deepEqual(unpacked.bundle.planOpenings[id], entry);
    for (const key of ['程序文件', '程序指纹', '程序版本', '记录格式', '兼容程序'])
      assert.deepEqual(unpacked.manifest[key], original.manifest[key]);
    for (const key of ['权限', 'templates', 'themes']) assert.deepEqual(unpacked.bundle[key], original.bundle[key]);
    assert.equal(unpacked.manifest.程序文件.length, 67);
    assert.equal(unpacked.manifest.程序指纹, programFingerprint);
    assert.equal(original.manifest.世界书哈希, baselineHashes[0]);
    const entries = Object.entries(files).map(([路径, text]) => ({路径, SHA256: digest(text), 长度: Buffer.byteLength(text)}));
    assert.equal(unpacked.manifest.世界书哈希, digestEntries(entries));
    assert.notEqual(unpacked.manifest.世界书哈希, original.manifest.世界书哈希);
    for (const item of unpacked.manifest.世界书文件) assert.deepEqual(item, entries.find(entry => entry.路径 === item.路径));
    const oldScript = yggScript(card).content, newScript = yggScript(repacked.card).content;
    const oldSpan = locateBundleLiteralSpan(oldScript), newSpan = locateBundleLiteralSpan(newScript);
    assert.equal(oldScript.slice(0, oldSpan.start), newScript.slice(0, newSpan.start));
    assert.equal(oldScript.slice(oldSpan.end), newScript.slice(newSpan.end));
    assert.doesNotMatch(newScript.slice(newSpan.start, newSpan.end), /<\/script|[\u2028\u2029]/iu);
    const file = Object.keys(continuation.filesPatch)[0];
    assert.equal(await mounted.fs.readFile(file, 'utf8'), files[file]);
    assert.equal(unpacked.card.data.name, '续章新卡');
    assert.equal(unpacked.card.data.description, '行船故事');
    assert.equal(unpacked.card.data.first_mes, '再度登船。');
    assert.ok(unpacked.card.data.alternate_greetings.includes(continuation.planOpening.开场白));
  }
  for (const path of ['/项目/作者资料/草稿.txt', `${root}/../作者资料/草稿.txt`, `${root}/作者资料/草稿.txt`]) {
    const rejected = await repackCardInMemory({card, files: {...files, [path]: '秘密'}, skipSampling: true});
    assert.equal(rejected.code, 'repack.路径');
  }
  const invalid = await repackCardInMemory({card, files: {...files, [`${root}/设定/纪年.yaml`]: '错: true'}, skipSampling: true});
  assert.equal(invalid.code, 'repack.校验');
  assert.ok(invalid.errors.length);
  const overridden = await repackCardInMemory({
    card, files, planOpenings: {[continuation.planID]: continuation.planOpening}, skipSampling: true,
    faceOverrides: {默认方案: continuation.planID, 玩家: {模式: '自建', 档案: {姓名: '另一个旅人'}}},
  });
  assert.ok(overridden.ok, JSON.stringify(overridden.dryRunErrors ?? overridden.errors));
  const overriddenBundle = unpackCardFromBuffer(encoder.encode(overridden.cardJsonText)).bundle;
  assert.equal(overriddenBundle.opening.方案, continuation.planID);
  assert.equal(overriddenBundle.opening.开局时间, episode.state.世界.当前时间);
  assert.equal(overriddenBundle.opening.玩家.档案.姓名, '另一个旅人');
  assert.equal(overriddenBundle.openingGreeting, continuation.planOpening.开场白);
  assert.equal(overridden.pngBytes, null);
  const invalidOpening = await repackCardInMemory({card, files,
    planOpenings: {[continuation.planID]: {开场命令: [{写场景: {写回过去: true}}]}}, skipSampling: true});
  assert.equal(invalidOpening.code, 'repack.校验');
  assert.ok(invalidOpening.dryRunErrors.length);
});

test('A1 宿主角色对象经 repackCardInMemory 净化后仅含 chara_card_v2 顶层字段', async t => {
  const directory = path.dirname(example);
  const input = await readProject(directory);
  const repo = await createTempPackRepo(t);
  const packed = await packCard({
    projectDir: directory, faceFile: path.join(directory, '卡面.yaml'), repo,
    adapterDir: path.join(repo, 'adapter'), stdout: quiet, stderr: quiet, compatible: ['b'.repeat(64)],
  });
  const clean = unpackCardFromBuffer(await fs.readFile(packed.cardFile)).card;
  const hostCard = {
    ...structuredClone(clean),
    json_data: `${JSON.stringify(clean)}${'旧'.repeat(1_000_000)}`,
    avatar: 'fixture.png', chat: '旧聊天', chat_size: 42, date_added: '2025-01-01', create_date: '2025-01-01',
    date_last_chat: '2025-01-02', data_size: 1024, talkativeness: '0.5', fav: true, tags: ['酒馆'],
    shallow_newest_message: 9,
  };
  const hostBefore = structuredClone(hostCard), sampleAvatar = avatar();
  const repacked = await repackCardInMemory({
    card: hostCard, files: input.bundle.files, avatarPngBytes: sampleAvatar, skipSampling: true,
  });
  assert.ok(repacked.ok, JSON.stringify([...(repacked.errors ?? []), ...(repacked.dryRunErrors ?? [])]));
  assert.deepEqual(hostCard, hostBefore, '原宿主对象不得被修改');
  const allowed = new Set(['spec', 'spec_version', 'name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example', 'data']);
  const forbidden = ['json_data', 'avatar', 'chat', 'chat_size', 'date_added', 'create_date', 'date_last_chat',
    'data_size', 'talkativeness', 'fav', 'tags', 'shallow_newest_message'];
  const assertClean = (card, label) => {
    for (const key of Object.keys(card)) assert.ok(allowed.has(key), `${label} 顶层字段 ${key}`);
    for (const key of forbidden) assert.equal(Object.hasOwn(card, key), false, `${label} 不得含 ${key}`);
    assert.equal(Object.hasOwn(card.data ?? {}, 'json_data'), false, `${label} data 不得含 json_data`);
  };
  assertClean(repacked.card, '内存卡');
  assertClean(JSON.parse(repacked.cardJsonText), 'JSON');
  const unpacked = unpackCardFromBuffer(Buffer.from(repacked.pngBytes));
  assertClean(unpacked.card, 'PNG');
  assert.deepEqual(unpacked.card, repacked.card);
  assert.deepEqual(unpacked.bundle.files, input.bundle.files);

  const cleanRepacked = await repackCardInMemory({
    card: clean, files: input.bundle.files, avatarPngBytes: sampleAvatar, skipSampling: true,
  });
  assert.ok(cleanRepacked.ok);
  assert.equal(repacked.cardJsonText, cleanRepacked.cardJsonText, '净化后输出应与干净卡完全一致');
  assert.deepEqual(repacked.pngBytes, cleanRepacked.pngBytes, 'PNG 不得携带 json_data 冗余');
  const mounted = mountCardFromBuffer(repacked.pngBytes);
  assert.equal(await mounted.fs.readFile(`${root}/设定/纪年.yaml`, 'utf8'), input.bundle.files[`${root}/设定/纪年.yaml`]);
});

test('A2 模式 B 新增角色组叠加续章保留初始能力装备且旧局状态完整承接', async () => {
  const input = await readProject(path.dirname(example));
  const episode = beginEpisode(input);
  const [abilityName, dimension] = Object.entries(input.decl.ability.维度)[0];
  const ranks = input.decl.ladders[dimension.等级], key = dimensionKeys(dimension)[0];
  const initialAbility = dimension.类型 === '等级映射'
    ? {[abilityName]: {[key]: ranks[0]}} : {[abilityName]: ranks[0]};
  const initialLocation = input.catalog.entries.地点[0].id;
  const equipmentID = input.catalog.entries.装备[0].id, equipStatus = input.decl.variables.词表.装备状态[0];
  const newGroupID = '续章新旅人', newEventID = '续章新约';
  const proposal = {
    新增角色组: [{
      角色组ID: newGroupID, 显示名: '新旅人', 初始所在: initialLocation, 基本信息: {姓名: '新旅人'},
      初始能力: initialAbility, 初始装备: [{装备ID: equipmentID, 状态: equipStatus, 位置: '随身'}],
    }],
    新增事件: [{
      事件ID: newEventID, 事件概要: '新旅人与旧识在渡口立约。',
      触发时间: {最早: episode.state.世界.当前时间, 最晚: episode.state.世界.当前时间},
      地点: [episode.state.世界.当前地点?.地标 ?? initialLocation],
      核心参与者: [input.catalog.groups[0].id],
      分支: [{分支ID: '立约', 分支条件: '双方同意', 分支结果: '约定成立'}],
    }],
  };
  const compiled = await compileCanonizeProposal({...input, proposal, baseFiles: input.bundle.files});
  assert.ok(compiled.ok, compiled.repairPromptSummary);
  const mergedFiles = {...input.bundle.files, ...compiled.filesPatch};
  const merged = await compileWorldbook(root, {fs: createMemFs(mergedFiles), path: memPath});
  assert.ok(merged.catalog.groups.some(group => group.id === newGroupID));
  const patch = await buildContinuationPatch({
    catalog: merged.catalog, decl: merged.decl, bundle: {...input.bundle, files: mergedFiles},
    state: episode.state, options: {baseCatalog: input.catalog, baseDecl: input.decl, adoptCustomPlayer: false},
  });
  assert.ok(patch.ok, JSON.stringify(patch.warnings));
  assert.equal(patch.warnings.some(message => message.includes('开局须记录全部角色组')), false);
  const plan = parseYaml(patch.filesPatch[`${root}/历史/开局方案/${patch.planID}.yaml`]);
  assert.deepEqual(plan.角色组[newGroupID], {启用: true, 版本ID: newGroupID});
  assert.equal(Object.keys(plan.角色组).length, Object.keys(episode.state.开局.角色组).length + 1);
  const carryover = patch.planOpening.开场命令.flatMap(command => command.动态事件?.变化 ?? []);
  assert.equal(carryover.some(change => change.路径.startsWith(`角色.${newGroupID}.`)), false,
    '新增角色组不得生成任何移除/覆写命令');
  const files = {...mergedFiles, ...patch.filesPatch};
  const checked = await validateCanonizedWorldbook({
    files, root, planOpenings: {[patch.planID]: patch.planOpening},
    openingSpec: input.bundle.opening, defaults: {开场命令: input.bundle.openingCommands},
  });
  assert.ok(checked.ok, checked.repairPromptSummary);
  const next = await compileWorldbook(root, {fs: createMemFs(files), path: memPath});
  const protocol = createProtocol(next);
  const sealed = protocol.seal({方案: patch.planID, 玩家: patch.planOpening.玩家});
  const opening = runCommands(protocol, sealed, adaptOpeningCommands(patch.planOpening.开场命令, sealed.开局.玩家));
  for (const [id, run] of Object.entries(episode.state.角色)) assert.deepEqual(opening.角色[id], run, id);
  const initialized = runCommands(protocol, opening, [{确认初始化: {角色组ID: newGroupID}}]);
  const run = initialized.角色[newGroupID];
  for (const [name, value] of Object.entries(initialAbility)) assert.deepEqual(run[name], value);
  assert.deepEqual(run.装备, {[equipmentID]: {状态: equipStatus, 位置: '随身'}});
  assert.equal(protocol.roleplayBaseline(initialized, newGroupID).所在, initialLocation);

  const strict = await buildContinuationPatch({
    catalog: merged.catalog, decl: merged.decl, bundle: {...input.bundle, files: mergedFiles},
    state: episode.state, options: {adoptCustomPlayer: false},
  });
  assert.equal(strict.ok, false, '未提供 baseCatalog 时旧局缺组必须继续拦截');
  assert.match(strict.warnings.join('；'), /开局须记录全部角色组/u);
});

test('A4 模式 A 默认续章概述只取本局新事件并过滤前史', async () => {
  const input = await readProject(path.dirname(example));
  const protocol = createProtocol(input);
  const state = protocol.seal(input.bundle.opening);
  const openingMessage = {message_id: 0, role: 'assistant', message: input.bundle.openingGreeting};
  const opening = {...openingMessage, variables: {世界树: recordOf(openingMessage, state, sampleManifest)}};
  const messages = [
    opening,
    {message_id: 1, role: 'user', message: '今日只在灯塔闲谈。'},
    {message_id: 2, role: 'assistant', message: '潮声比昨天轻。'},
  ];
  const patch = await buildContinuationPatch({...input, state, messages, options: {adoptCustomPlayer: false}});
  assert.ok(patch.ok, JSON.stringify(patch.warnings));
  const plan = parseYaml(patch.filesPatch[`${root}/历史/开局方案/${patch.planID}.yaml`]);
  assert.equal(plan.概述, `从${state.世界.当前时间}继续`);
  const summaries = Object.entries(state.事件).filter(([, record]) => record.状态 === 1)
    .map(([id]) => input.catalog.events.find(event => event.id === id)?.内容?.事件概要).filter(Boolean);
  assert.ok(summaries.length);
  for (const text of summaries) assert.equal(plan.概述.includes(text), false, '不得拼接旧前史事件概要');
  assert.deepEqual(Object.keys(extractChatSession(messages)),
    ['isYggdrasillChat', 'floorCount', 'yggFloorCount', 'latestRecord', 'turns']);

  const event = applyCommands(protocol, state, [{动态事件: {
    事件ID: '本局来信', 摘要: '本局收到远方来信，约定明日再议。', 变化: [],
  }}]);
  assert.deepEqual(event.失败, []);
  const laterMessage = {message_id: 1, role: 'assistant', message: '信已收下。'};
  const later = {...laterMessage, variables: {世界树: recordOf(laterMessage, event.state, sampleManifest)}};
  const patch2 = await buildContinuationPatch({
    ...input, state: event.state, messages: [opening, later], options: {adoptCustomPlayer: false},
  });
  assert.ok(patch2.ok, JSON.stringify(patch2.warnings));
  const plan2 = parseYaml(patch2.filesPatch[`${root}/历史/开局方案/${patch2.planID}.yaml`]);
  assert.ok(plan2.概述.startsWith(`从${event.state.世界.当前时间}继续`));
  assert.ok(plan2.概述.includes('本局收到远方来信，约定明日再议。'));

  // v2：不传 messages 的单快照调用以开局时间为基准判定本局新事件，前史事件不得混入。
  const advanced = applyCommands(protocol, state, [{写场景: {当前时间: '潮历072年02月01日'}}]);
  assert.deepEqual(advanced.失败, []);
  const confirmed = applyCommands(protocol, advanced.state, [{确认事件: {事件ID: '出师考核', 分支ID: '通过'}}]);
  assert.deepEqual(confirmed.失败, []);
  const noMessages = await buildContinuationPatch({...input, state: confirmed.state, options: {adoptCustomPlayer: false}});
  assert.ok(noMessages.ok, JSON.stringify(noMessages.warnings));
  const noMessagesPlan = parseYaml(noMessages.filesPatch[`${root}/历史/开局方案/${noMessages.planID}.yaml`]);
  const summaryOf = id => input.catalog.events.find(item => item.id === id)?.内容?.事件概要;
  const examSummary = summaryOf('出师考核');
  assert.ok(examSummary);
  assert.ok(noMessagesPlan.概述.startsWith(`从${confirmed.state.世界.当前时间}继续`));
  assert.ok(noMessagesPlan.概述.includes(examSummary), '开局后本局新确认的预设事件概要必须保留');
  for (const [id, record] of Object.entries(state.事件)) {
    if (record.状态 !== 1) continue;
    const summary = summaryOf(id);
    if (summary) assert.equal(noMessagesPlan.概述.includes(summary), false, `不得拼接开局前史事件概要：${id}`);
  }
});
