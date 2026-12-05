import zlib from 'node:zlib';
import {build} from 'esbuild';
import {assert, example, fs, path, project, test} from './helpers.mjs';
import {parseJson} from '../adapter/bookkeeper.mjs';
import {
  buildCanonizeSchema,
  chunkTurns,
  createCanonizeFlow,
  createDefaultSelection,
  filterProposal,
  isPngBytes,
  normalizeChatMessages,
  sanitizeFilename,
} from '../adapter/canonize-flow.mjs';
import {CANONIZE_CSS, canonizeDialogNode} from '../adapter/canonize-ui.mjs';
import {collectProgram, collectWorldbook, importSpecifiers} from '../adapter/manifest.mjs';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {adaptOpeningCommands, createOpeningDraft, resolvePlanOpening} from '../adapter/opening.mjs';
import {packCard} from '../adapter/pack.mjs';
import {ownershipOf, storedManifest} from '../adapter/records.mjs';
import {panelNode} from '../adapter/ui.mjs';
import {buildFaceYaml, parsePngCard, unpackCardFromBuffer} from '../adapter/unpack.mjs';
import {createCalendar} from '../core/calendar.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {applyCommands} from '../core/commands.mjs';
import {dimensionKeys} from '../core/fields.mjs';
import {formatAsYaml} from '../core/format-text.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {validateCanonizedWorldbook} from '../core/canonize.mjs';
import {crc32, digestWorldbookEntries, sha256Hex} from '../core/sha256.mjs';
import {parseYaml} from '../core/yaml.mjs';

const ROOT = '/项目/世界书';
const QUIET = {write() {}};
const SAMPLE_FP = 'bcd19f81e429687c9af54871b154dc47a034d000e2ec3fbaada0cfcb21fc72ac';

function createDomStub() {
  const makeNode = tag => {
    const self = {tag, children: [], value: '', classes: [], handlers: {}, field: undefined, properties: {}, attrs: {}, shown: true};
    return Object.assign(self, {
      css: () => self,
      attr: (key, val) => {
        if (typeof key === 'object' && key !== null) Object.assign(self.attrs, key);
        else if (val !== undefined) self.attrs[key] = val;
        else return self.attrs[key];
        return self;
      },
      remove: () => self,
      prop: (key, value) => (value === undefined ? self.properties[key] : (self.properties[key] = value, self)),
      addClass: names => { self.classes.push(...String(names).split(/\s+/u).filter(Boolean)); return self; },
      val: value => (value === undefined ? self.field : (self.field = value, self)),
      on: (type, fn) => { self.handlers[type] = fn; return self; },
      toggle: shown => { self.shown = Boolean(shown); return self; },
      hide: () => self.toggle(false),
      show: () => self.toggle(true),
      empty: () => { self.children = []; return self; },
      append: (...children) => { self.children.push(...children.flat(Infinity).filter(Boolean)); return self; },
      text: value => (value === undefined
        ? [self.value, ...self.children.map(child => child.text())].filter(Boolean).join('\n')
        : (self.value = String(value), self)),
    });
  };
  return selector => makeNode(selector);
}

const findNode = (root, predicate) => (predicate(root) ? root : root.children.map(child => findNode(child, predicate)).find(Boolean));

function makeSamplePng() {
  const pngChunk = (type, data) => {
    const header = Buffer.alloc(8), checksum = Buffer.alloc(4);
    header.writeUInt32BE(data.length);
    header.write(type, 4, 'ascii');
    checksum.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])));
    return Buffer.concat([header, data, checksum]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0, 0, 0]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]));
}

async function loadFixtureProject() {
  const folder = path.dirname(example);
  const entries = await collectWorldbook(folder);
  const files = Object.fromEntries(entries.map(item => [item.路径, item.text]));
  const {catalog, decl} = await compileWorldbook(ROOT, {fs: createMemFs(files), path: memPath});
  const protocol = createProtocol({catalog, decl});
  const face = parseYaml(await fs.readFile(path.join(folder, '卡面.yaml'), 'utf8'));
  const worldbookEntries = entries.map(({路径, 长度, SHA256}) => ({路径, 长度, SHA256}));
  const manifest = {
    卡ID: face.卡ID,
    卡版本: face.卡版本,
    程序版本: '0.7.1',
    记录格式: 1,
    程序指纹: SAMPLE_FP,
    世界书哈希: digestWorldbookEntries(worldbookEntries),
    兼容程序: [],
    世界书文件: worldbookEntries,
    程序文件: [{路径: 'adapter/runtime.mjs', 长度: 10, SHA256: sha256Hex('runtime')}],
    哈希算法: 'SHA-256',
  };
  const bundle = {
    root: ROOT,
    files,
    templates: {变量更新规则: '规则', 角色通用约束: '约束', 扮演准则: '准则'},
    themes: [],
    opening: face.开局,
    openingCommands: face.开场命令,
    openingGreeting: face.开场白,
    openingOptionalPresent: [],
    openingRequiredGroups: [],
    planOpenings: face.按方案 ?? {},
    manifest,
    权限: {
      脚本ID: '11111111-1111-4111-8111-111111111111',
      正则ID: '22222222-2222-4222-8222-222222222222',
    },
  };
  const cardScript = `// adapter/bundle.generated.json\nvar bundle_generated_default = ${JSON.stringify(bundle)};\n`;
  const card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    name: face.名称,
    description: face.描述,
    first_mes: face.开场白,
    avatar: 'fixture.png',
    data: {
      name: face.名称,
      description: face.描述,
      first_mes: face.开场白,
      character_version: face.卡版本,
      alternate_greetings: [],
      extensions: {
        tavern_helper: {
          scripts: [{id: bundle.权限.脚本ID, name: '世界树', enabled: true, content: cardScript}],
        },
      },
    },
  };
  return {folder, face, catalog, decl, protocol, manifest, bundle, card};
}

function buildPlayedMessages({protocol, catalog, decl, bundle, manifest}) {
  const calendar = createCalendar(decl.calendar);
  const customPlayer = {模式: '自建', 档案: {姓名: '远航客', 性别: '未详', 出身: '北岸'}};
  let state0 = protocol.seal({...bundle.opening, 玩家: customPlayer});
  const initCmds = adaptOpeningCommands(bundle.openingCommands, state0.开局.玩家);
  const run0 = applyCommands(protocol, state0, initCmds);
  assert.deepEqual(run0.失败, []);
  state0 = run0.state;

  const startDay = calendar.time(state0.世界.当前时间)[0];
  const day1 = calendar.formatDay(startDay + 1);
  const [loc] = catalog.entries.地点.map(item => item.id);
  const presentRole = catalog.groups.find(group => state0.开局.角色组[group.id]?.启用)?.id;
  const run1 = applyCommands(protocol, state0, [
    {写场景: {当前时间: day1, 当前地点: {地标: loc, 场景: '木栈桥'}}},
    {动态事件: {事件ID: '栈桥夜谈', 摘要: '夜色下在木栈桥谈妥次日启航。', 实际参与者: ['玩家', presentRole], 地点: loc, 关键词: ['启航'], 变化: []}},
  ]);
  assert.deepEqual(run1.失败, []);
  const state1 = run1.state;

  const makeMsg = (id, role, text, state, cmds) => {
    const base = {message_id: id, role, message: text, swipe_id: 0};
    if (role !== 'assistant') return base;
    const record = {
      记录格式: 1,
      运行清单: storedManifest(manifest),
      归属: ownershipOf(base),
      本局: state,
      命令: cmds,
      失败: [],
      已写入: [],
      记账: {方式: '开场命令', 应答格式: '无', 状态: '成功', 尝试次数: 1},
    };
    return {...base, data: {世界树: record}};
  };

  return {
    day1,
    loc,
    presentRole,
    messages: [
      makeMsg(0, 'assistant', bundle.openingGreeting, state0, initCmds),
      makeMsg(1, 'user', '我沿着木栈桥走近，打听明早的船期。'),
      makeMsg(2, 'assistant', '<think>构思场景</think>暮色落在栈桥上，双方谈妥了次日启航的安排。', state1, []),
    ],
  };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => { map.set(key, String(val)); },
    removeItem: key => { map.delete(key); },
  };
}

test('A2 方案级默认玩家接线：resolvePlanOpening、createOpeningDraft 切换与无损往返且旧方案 0 污染', async t => {
  const {folder, face, catalog, decl, protocol, bundle, card} = await loadFixtureProject();
  const planWithPlayer = catalog.openingPlans[0].id;
  const planWithoutPlayer = catalog.openingPlans[1].id;
  const customPlanPlayer = {模式: '扮演', 扮演角色组: '白棠'};

  // 1. resolvePlanOpening 仅在声明 玩家 时输出该键，未声明时严格维持既有 5 键
  const withoutPlayer = resolvePlanOpening(planWithoutPlayer, {
    openingGreeting: face.开场白,
    commands: face.开场命令,
    planOpenings: {[planWithoutPlayer]: {开场白: '旧方案开场白。'}},
  });
  assert.equal(Object.hasOwn(withoutPlayer, '玩家'), false);
  assert.deepEqual(Object.keys(withoutPlayer), ['方案', '开场白', '开场命令', '可选在场', '必需角色组']);

  const withPlayer = resolvePlanOpening(planWithPlayer, {
    openingGreeting: face.开场白,
    commands: face.开场命令,
    planOpenings: {[planWithPlayer]: {开场白: '续章开场白。', 玩家: customPlanPlayer}},
  });
  assert.deepEqual(withPlayer.玩家, customPlanPlayer);

  // 2. createOpeningDraft 切到含 玩家 方案自动采纳，切回旧方案恢复原默认玩家（0 污染），手动改动后保活
  const defaultPlayer = {模式: '自建', 档案: {姓名: '原卡旅人'}};
  const draft = createOpeningDraft({
    protocol,
    catalog,
    decl,
    defaults: {...face.开局, 方案: planWithoutPlayer, 玩家: defaultPlayer},
    commands: face.开场命令,
    openingSpec: {
      openingGreeting: face.开场白,
      commands: face.开场命令,
      planOpenings: {
        [planWithPlayer]: {开场白: '续章开场白。', 开场命令: face.开场命令, 玩家: customPlanPlayer},
        [planWithoutPlayer]: {开场白: '旧方案开场白。', 开场命令: face.开场命令},
      },
    },
  });
  assert.deepEqual(draft.snapshot().玩家, defaultPlayer);
  assert.equal(draft.setPlan(planWithPlayer).ok, true);
  assert.deepEqual(draft.snapshot().玩家, customPlanPlayer, '未手动改动时切到含方案玩家的新方案应自动采纳');
  const prepared = draft.prepare();
  assert.equal(prepared.ok, true, prepared.error?.说明);
  assert.deepEqual(prepared.record.本局.开局.玩家, customPlanPlayer);

  assert.equal(draft.setPlan(planWithoutPlayer).ok, true);
  assert.deepEqual(draft.snapshot().玩家, defaultPlayer, '切回不含 玩家 的旧方案应无损恢复原卡默认玩家');

  assert.equal(draft.setProfileField('姓名', '手动改名').ok, true);
  assert.equal(draft.setPlan(planWithPlayer).ok, true);
  assert.equal(draft.snapshot().玩家.模式, '自建', '用户手动改动玩家后切换方案不得覆盖用户编辑');
  assert.equal(draft.snapshot().玩家.档案.姓名, '手动改名');

  draft.resetDefaults();
  assert.deepEqual(draft.snapshot().玩家, defaultPlayer);

  // 3. buildFaceYaml（unpack）保留与顶层不同的 planOpenings[id].玩家，省略相同的，并可重新 packCard(--prepare-only) 往返
  const bundleWithPlanPlayer = {
    ...bundle,
    opening: {...bundle.opening, 玩家: defaultPlayer},
    planOpenings: {
      [planWithPlayer]: {开场白: '续章开场白。', 开场命令: face.开场命令, 可选在场: [], 必需角色组: [], 玩家: customPlanPlayer},
      [planWithoutPlayer]: {开场白: '旧方案开场白。', 开场命令: face.开场命令, 可选在场: [], 必需角色组: [], 玩家: defaultPlayer},
    },
  };
  const faceYamlText = buildFaceYaml(card, bundleWithPlanPlayer);
  const parsedFace = parseYaml(faceYamlText);
  assert.deepEqual(parsedFace.按方案[planWithPlayer].玩家, customPlanPlayer);
  assert.equal(Object.hasOwn(parsedFace.按方案[planWithoutPlayer], '玩家'), false);

  const tmpDir = await fs.mkdtemp(path.join(project, 'adapter', '.tmp-yg-canon-02-'));
  t.after(() => fs.rm(tmpDir, {recursive: true, force: true}));
  const faceFile = path.join(tmpDir, '卡面.yaml');
  await fs.writeFile(faceFile, faceYamlText, 'utf8');
  const preparedPack = await packCard({
    projectDir: folder,
    faceFile,
    prepareOnly: true,
    repo: project,
    adapterDir: tmpDir,
    stdout: QUIET,
    stderr: QUIET,
  });
  const packedBundle = JSON.parse(await fs.readFile(preparedPack.bundleFile, 'utf8'));
  assert.deepEqual(packedBundle.planOpenings[planWithPlayer].玩家, customPlanPlayer);
  assert.equal(Object.hasOwn(packedBundle.planOpenings[planWithoutPlayer], '玩家'), false);

  // 非映射形态的 按方案.<id>.玩家 必须被 packCard 拒绝
  const badFace = structuredClone(parsedFace);
  badFace.按方案[planWithPlayer].玩家 = '非法标量';
  await fs.writeFile(faceFile, formatAsYaml(badFace), 'utf8');
  await assert.rejects(
    packCard({projectDir: folder, faceFile, prepareOnly: true, repo: project, adapterDir: tmpDir, stdout: QUIET, stderr: QUIET}),
    /按方案\..*\.玩家.*须为映射/u,
  );
});

test('A3 模式 A 卡内闭环：本局顶栏入口、预览、PNG 保留头像导出与无头像降级 JSON 及 unpack 无损回读', async () => {
  const savedDollar = globalThis.$;
  globalThis.$ = createDomStub();
  try {
    const {catalog, decl, protocol, manifest, bundle, card} = await loadFixtureProject();
    const played = buildPlayedMessages({protocol, catalog, decl, bundle, manifest});
    const hostCardBefore = JSON.stringify(card);
    const messagesBefore = JSON.stringify(played.messages);
    const downloads = [];
    const storage = createMemoryStorage();
    const popups = [];
    const sampleAvatar = makeSamplePng();
    let avatarMode = 'png';

    const flow = createCanonizeFlow({
      bundle,
      manifest,
      catalog,
      decl,
      protocol,
      messages: () => played.messages,
      chatId: () => 'chat-mode-a',
      keeperSettings: () => ({方式: '同一模型', 应答格式: '提示词'}),
      callKeeper: async () => { throw new Error('模式 A 不得调用模型'); },
      parseJson,
      popup: async node => { popups.push(node); return 1; },
      dialogNode: canonizeDialogNode,
      toastr: {success() {}, warning() {}, error() {}, info() {}},
      readCurrentCard: () => ({ok: true, card, bundle, avatar: card.avatar}),
      fetchAvatarPng: async () => (avatarMode === 'png' ? sampleAvatar : null),
      downloadFile: (filename, payload, mimeType) => { downloads.push({filename, payload, mimeType}); },
      storage,
    });

    // 本局面板顶栏存在「合流导出」按钮且触发弹窗
    const panel = panelNode('本局', [{标题: '此刻', 项: [['时间', played.day1]]}], {canonize: () => flow.open()});
    const headBtn = findNode(panel, n => n.tag === '<button>' && n.attrs?.['data-ygg-action'] === 'canonize-export');
    assert.ok(headBtn);
    assert.match(headBtn.text(), /合流导出/);
    await headBtn.handlers.click();
    assert.equal(popups.length, 1);

    // 通过弹窗控制器驱动预览与 PNG 导出
    const dialog = canonizeDialogNode(flow);
    const preview = await dialog.actions.previewModeA();
    assert.equal(preview.ok, true, preview.message);
    assert.ok(preview.adoptedGroupID, '自建玩家应默认收编为新角色组');
    assert.ok(preview.promotedEventIDs.includes('栈桥夜谈'), '动态事件应转正');

    const pngExport = await dialog.actions.exportModeA();
    assert.equal(pngExport.ok, true, pngExport.message);
    assert.equal(pngExport.format, 'png');
    assert.equal(pngExport.downgradedFromPng, false);
    assert.equal(downloads.length, 1);
    assert.ok(isPngBytes(downloads[0].payload));
    assert.equal(parsePngCard(Buffer.from(downloads[0].payload)).chunk, 'chara');

    const unpackedPng = unpackCardFromBuffer(downloads[0].payload);
    assert.equal(unpackedPng.manifest.程序指纹, manifest.程序指纹, '原程序指纹必须保持不变');
    assert.notEqual(unpackedPng.manifest.世界书哈希, manifest.世界书哈希, '新世界书哈希应更新');
    assert.equal(unpackedPng.bundle.planOpenings[pngExport.planID].玩家.模式, '扮演');
    assert.equal(unpackedPng.bundle.planOpenings[pngExport.planID].玩家.扮演角色组, pngExport.adoptedGroupID);
    assert.deepEqual(unpackedPng.bundle.opening.玩家, bundle.opening.玩家, '不得覆盖原卡顶层默认玩家');

    // 无头像自动降级导出 JSON
    avatarMode = 'none';
    const jsonExport = await flow.exportModeA({format: 'png', cardName: '雾港降级卡'});
    assert.equal(jsonExport.ok, true, jsonExport.message);
    assert.equal(jsonExport.format, 'json');
    assert.equal(jsonExport.downgradedFromPng, true);
    assert.equal(jsonExport.filename, '雾港降级卡.json');
    const unpackedJson = unpackCardFromBuffer(Buffer.from(downloads[1].payload, 'utf8'));
    assert.equal(unpackedJson.card.data.name, '雾港降级卡');
    assert.equal(unpackedJson.manifest.程序指纹, manifest.程序指纹);

    // 原卡与原聊天记录 0 覆盖
    assert.equal(JSON.stringify(card), hostCardBefore);
    assert.equal(JSON.stringify(played.messages), messagesBefore);
  } finally {
    globalThis.$ = savedDollar;
  }
});

test('A4 模式 B 闭环：AI 提炼 + 校验自动补修（最多 2 轮）+ 超限拒出卡 + 勾选裁剪 + 切屏断点续存 + 并发互斥', async () => {
  const savedDollar = globalThis.$;
  globalThis.$ = createDomStub();
  try {
    const {catalog, decl, protocol, manifest, bundle, card} = await loadFixtureProject();
    const played = buildPlayedMessages({protocol, catalog, decl, bundle, manifest});
    const storage = createMemoryStorage();
    const downloads = [];
    const keeperCalls = [];
    const replies = [];
    let busyKeeping = false;
    let busyGenMsg = null;

    const makeFlow = () => createCanonizeFlow({
      bundle,
      manifest,
      catalog,
      decl,
      protocol,
      messages: () => played.messages,
      chatId: () => 'chat-mode-b',
      keeperSettings: () => ({方式: '同一模型', 应答格式: '提示词'}),
      callKeeper: async (req, cfg) => {
        keeperCalls.push({req, cfg});
        return replies.shift();
      },
      parseJson,
      popup: async () => 1,
      dialogNode: canonizeDialogNode,
      toastr: {success() {}, warning() {}, error() {}, info() {}},
      isKeeping: () => busyKeeping,
      isGeneratingOrEmptyTail: () => busyGenMsg,
      readCurrentCard: () => ({ok: true, card, bundle, avatar: ''}),
      fetchAvatarPng: async () => null,
      downloadFile: (filename, payload, mimeType) => { downloads.push({filename, payload, mimeType}); },
      storage,
    });

    const flow = makeFlow();

    // 1. 记账/生成中防重入互斥
    busyKeeping = true;
    const blockedKeep = await flow.runAiExtract({fromFloor: 0, toFloor: 2});
    assert.equal(blockedKeep.ok, false);
    assert.equal(blockedKeep.code, '合流.记账中');
    assert.equal(keeperCalls.length, 0);
    busyKeeping = false;

    busyGenMsg = '当前有回复正在生成';
    const blockedGen = await flow.runAiExtract({fromFloor: 0, toFloor: 2});
    assert.equal(blockedGen.ok, false);
    assert.equal(blockedGen.code, '合流.生成中');
    assert.equal(keeperCalls.length, 0);
    busyGenMsg = null;

    // 2. 第 1 轮返回带校验错误（缺少触发时间 + 非法地点）的提案 → 自动带 repairPromptSummary 触发第 2 轮补修并通过
    const validEvent1 = {
      事件ID: '渡口夜晤',
      事件标题: '渡口夜晤',
      事件概要: '夜里在码头区定下次日出航路线。',
      触发时间: {最早: played.day1, 最晚: played.day1},
      地点: [played.loc],
      核心参与者: [played.presentRole],
      分支: [{分支ID: '成行', 分支条件: '同意出航', 分支结果: '次日清晨启程'}],
    };
    const validEvent2 = {
      事件ID: '灯下留书',
      事件标题: '灯下留书',
      事件概要: '临行前留下手记交给同伴。',
      触发时间: {最早: played.day1, 最晚: played.day1},
      地点: [played.loc],
      核心参与者: [played.presentRole],
      分支: [{分支ID: '留书', 分支条件: '留下手记', 分支结果: '同伴收妥'}],
    };
    const newRole = {
      角色组ID: '渡口船工',
      显示名: '渡口船工',
      基本信息: {姓名: '渡口船工', 性别: '男', 出身: '北岸渡口'},
    };
    replies.push(
      JSON.stringify({
        新增角色组: [newRole],
        角色档案更新: [],
        新增事件: [{事件ID: '缺失时间事件', 事件概要: '缺少触发时间', 地点: ['不存在地点'], 分支: [{分支ID: '落脚', 分支条件: '抵达', 分支结果: '靠岸'}]}],
        事件新增分支: [],
      }),
      JSON.stringify({
        新增角色组: [newRole],
        角色档案更新: [],
        新增事件: [validEvent1, validEvent2],
        事件新增分支: [],
      }),
    );

    const stages = [];
    const extracted = await flow.runAiExtract({fromFloor: 0, toFloor: 2, focusNotes: '重点保留夜晤与船工'}, {
      onProgress: p => stages.push(p.phase),
    });
    assert.equal(extracted.ok, true, extracted.repairPromptSummary);
    assert.equal(extracted.repairRounds, 1);
    assert.equal(extracted.callsUsed, 2);
    assert.ok(stages.includes('repair'), '校验失败应触发自动补修阶段');
    assert.match(keeperCalls[1].req.prompts[1].content, /缺失时间事件|触发时间/u, '补修请求必须携带 repairPromptSummary');
    assert.ok(storage.map.has(flow.draftKey()), '提炼完成后必须持久化草稿到 localStorage');

    // 3. 模拟手机切屏（销毁并重建 canonizeFlow）从 localStorage 恢复未完成草稿
    const rebuiltFlow = makeFlow();
    const restoredDraft = rebuiltFlow.loadDraft();
    assert.ok(restoredDraft);
    assert.equal(restoredDraft.mode, 'B');
    assert.equal(restoredDraft.proposal.新增事件.length, 2);

    // 验证 UI 恢复条可见
    const rebuiltDialog = canonizeDialogNode(rebuiltFlow);
    assert.ok(findNode(rebuiltDialog.node, n => n.attrs?.['data-ygg-canonize'] === 'draft-bar'), '有未完成草稿时弹窗应显示恢复提示条');

    // 4. 玩家取消勾选第 2 个事件（灯下留书）后导出新卡，验证取消项不进入新卡且导出后清理草稿
    const selection = createDefaultSelection(restoredDraft.proposal, {includeContinuation: false});
    selection.新增事件 = [true, false];
    selection.附加续章方案 = false;
    const cropped = filterProposal(restoredDraft.proposal, selection);
    assert.equal(cropped.新增事件.length, 1);
    assert.equal(cropped.新增事件[0].事件ID, '渡口夜晤');

    const exportedB = await rebuiltFlow.exportModeB({
      proposal: restoredDraft.proposal,
      selection,
      config: {includeContinuation: false, cardName: '雾港提炼卡', format: 'json'},
    });
    assert.equal(exportedB.ok, true, exportedB.message);
    assert.equal(downloads.length, 1);
    const unpackedB = unpackCardFromBuffer(Buffer.from(downloads[0].payload, 'utf8'));
    assert.ok(Object.hasOwn(unpackedB.bundle.files, `${ROOT}/历史/事件/渡口夜晤/事件.txt`), '勾选事件应进入新卡');
    assert.equal(Object.hasOwn(unpackedB.bundle.files, `${ROOT}/历史/事件/灯下留书/事件.txt`), false, '取消勾选事件不得进入新卡');
    assert.ok(Object.hasOwn(unpackedB.bundle.files, `${ROOT}/角色/渡口船工/角色组.yaml`), '勾选新角色应进入新卡');
    assert.equal(rebuiltFlow.loadDraft(), null, '导出成功后应清理 localStorage 暂存草稿');

    // 5. 连续 2 轮自动补修（共 3 次调用）仍失败 → 拒绝出卡并展示可读错误
    const badProposal = JSON.stringify({
      新增角色组: [],
      角色档案更新: [],
      新增事件: [{事件ID: '永坏事件', 事件概要: '始终缺少时间', 分支: [{分支ID: '甲', 分支条件: '条件', 分支结果: '结果'}]}],
      事件新增分支: [],
    });
    const callsBeforeFail = keeperCalls.length;
    replies.push(badProposal, badProposal, badProposal);
    const failedExtract = await rebuiltFlow.runAiExtract({fromFloor: 0, toFloor: 2});
    assert.equal(failedExtract.ok, false);
    assert.equal(failedExtract.repairRounds, 2);
    assert.equal(keeperCalls.length - callsBeforeFail, 3, '初始 1 次 + 最多补修 2 轮 = 至多 3 次调用');
    assert.match(failedExtract.repairPromptSummary, /永坏事件/u);

    const refusedExport = await rebuiltFlow.exportModeB({
      proposal: failedExtract.proposal,
      selection: failedExtract.selection,
      config: {includeContinuation: false, format: 'json'},
    });
    assert.equal(refusedExport.ok, false);
    assert.equal(refusedExport.code, '合流.校验失败');
    assert.equal(downloads.length, 1, '校验失败必须拒绝导出坏卡');
  } finally {
    globalThis.$ = savedDollar;
  }
});

test('A6 纯工具函数、脚本零 node:* 与零 crypto.subtle 守卫及响应样式校验', async () => {
  assert.equal(sanitizeFilename('雾港:续章/测试', 'png'), '雾港_续章_测试.png');
  assert.equal(sanitizeFilename('', 'json'), '世界树衍生卡.json');
  assert.equal(chunkTurns([{floor: 0, role: 'assistant', text: '甲'.repeat(6000)}, {floor: 1, role: 'user', text: '乙'.repeat(6000)}], {maxChars: 8000}).length, 2);
  assert.equal(buildCanonizeSchema().value.properties.新增事件.type, 'array');
  assert.equal(normalizeChatMessages([{message_id: 0, role: 'assistant', message: 'a', data: {世界树: {本局: {}}}}])[0].extra.世界树.本局 !== undefined, true);
  assert.match(CANONIZE_CSS, /@container\s*\(max-width:\s*560px\)/u);
  assert.match(CANONIZE_CSS, /@media\s*\(max-width:\s*600px\)/u);

  const built = await build({
    entryPoints: ['adapter/canonize-flow.mjs', 'adapter/canonize-ui.mjs'],
    absWorkingDir: project,
    bundle: true,
    platform: 'browser',
    format: 'esm',
    outdir: 'browser-canonize-check',
    write: false,
    metafile: true,
  });
  for (const file of Object.keys(built.metafile.inputs)) {
    if (file.startsWith('node_modules/')) continue;
    const source = await fs.readFile(path.join(project, file), 'utf8');
    assert.ok(importSpecifiers(source).every(spec => !spec.startsWith('node:')), `不得含 node:* 导入：${file}`);
    assert.doesNotMatch(source, /\bcrypto\s*\.\s*subtle/u, `不得硬依赖 crypto.subtle：${file}`);
  }

  const program = await collectProgram(project);
  assert.ok(program.some(item => item.路径 === 'adapter/canonize-flow.mjs'));
  assert.ok(program.some(item => item.路径 === 'adapter/canonize-ui.mjs'));
});

test('A1 模式 A 导出净化酒馆宿主字段且头像抓取不降级', async () => {
  const savedDollar = globalThis.$;
  globalThis.$ = createDomStub();
  try {
    const {catalog, decl, protocol, manifest, bundle, card} = await loadFixtureProject();
    const played = buildPlayedMessages({protocol, catalog, decl, bundle, manifest});
    const sampleAvatar = makeSamplePng();
    const avatarArgs = [], downloads = [];
    let currentCard = card;
    const flow = createCanonizeFlow({
      bundle,
      manifest,
      catalog,
      decl,
      protocol,
      messages: () => played.messages,
      chatId: () => 'chat-host-clean',
      keeperSettings: () => ({方式: '同一模型', 应答格式: '提示词'}),
      callKeeper: async () => { throw new Error('模式 A 不得调用模型'); },
      parseJson,
      popup: async () => 1,
      dialogNode: canonizeDialogNode,
      toastr: {success() {}, warning() {}, error() {}, info() {}},
      readCurrentCard: () => ({ok: true, card: currentCard, bundle, avatar: currentCard.avatar}),
      fetchAvatarPng: async value => { avatarArgs.push(value); return sampleAvatar; },
      downloadFile: (filename, payload, mimeType) => { downloads.push({filename, payload, mimeType}); },
      storage: createMemoryStorage(),
    });

    const cleanExport = await flow.exportModeA({format: 'png'});
    assert.equal(cleanExport.ok, true, cleanExport.message);
    assert.equal(cleanExport.downgradedFromPng, false);
    const cleanBytes = downloads.at(-1).payload;

    const hostCard = {
      ...structuredClone(card),
      json_data: 'x'.repeat(3 * 1024 * 1024),
      avatar: 'fixture.png',
      chat: '旧聊天正文',
      chat_size: 42,
      date_added: '2025-01-01',
      create_date: '2025-01-01',
      date_last_chat: '2025-01-02',
      data_size: 1024,
      talkativeness: '0.5',
      fav: true,
      tags: ['酒馆'],
      shallow_newest_message: 9,
    };
    const hostBefore = JSON.stringify(hostCard);
    currentCard = hostCard;
    const hostExport = await flow.exportModeA({format: 'png'});
    assert.equal(hostExport.ok, true, hostExport.message);
    assert.equal(hostExport.downgradedFromPng, false, '必须正常抓取头像而非降级 JSON');
    assert.equal(avatarArgs.at(-1), hostCard, '净化前应先以宿主对象抓取头像');
    const hostBytes = downloads.at(-1).payload;
    assert.equal(hostBytes.length, cleanBytes.length, '导出体积不得因 json_data 翻倍');

    const unpacked = unpackCardFromBuffer(hostBytes);
    const allowed = new Set(['spec', 'spec_version', 'name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example', 'data']);
    for (const key of Object.keys(unpacked.card)) assert.ok(allowed.has(key), `顶层字段 ${key}`);
    for (const key of ['json_data', 'avatar', 'chat', 'chat_size', 'date_added', 'create_date',
      'date_last_chat', 'data_size', 'talkativeness', 'fav', 'tags', 'shallow_newest_message'])
      assert.equal(Object.hasOwn(unpacked.card, key), false, `不得含宿主字段 ${key}`);
    assert.equal(Object.hasOwn(unpacked.card.data, 'json_data'), false);
    assert.equal(JSON.stringify(hostCard), hostBefore, '导出不得修改宿主内存对象');
  } finally {
    globalThis.$ = savedDollar;
  }
});

test('A2 模式 B 新增角色组叠加续章闭环并保留初始能力装备', async () => {
  const savedDollar = globalThis.$;
  globalThis.$ = createDomStub();
  try {
    const {catalog, decl, protocol, manifest, bundle, card} = await loadFixtureProject();
    const played = buildPlayedMessages({protocol, catalog, decl, bundle, manifest});
    const [abilityName, dimension] = Object.entries(decl.ability.维度)[0];
    const ranks = decl.ladders[dimension.等级], key = dimensionKeys(dimension)[0];
    const initialAbility = dimension.类型 === '等级映射'
      ? {[abilityName]: {[key]: ranks[0]}} : {[abilityName]: ranks[0]};
    const equipmentID = catalog.entries.装备[0].id, equipStatus = decl.variables.词表.装备状态[0];
    const newGroupID = '栈桥船工', newEventID = '栈桥立约';
    const proposal = {
      新增角色组: [{
        角色组ID: newGroupID, 显示名: '栈桥船工', 初始所在: played.loc, 基本信息: {姓名: '栈桥船工', 出身: '北岸'},
        初始能力: initialAbility, 初始装备: [{装备ID: equipmentID, 状态: equipStatus, 位置: '随身'}],
      }],
      角色档案更新: [],
      新增事件: [{
        事件ID: newEventID, 事件标题: '栈桥立约', 事件概要: '与船工在栈桥约定次日清晨启航。',
        触发时间: {最早: played.day1, 最晚: played.day1}, 地点: [played.loc],
        核心参与者: [played.presentRole], 分支: [{分支ID: '成约', 分支条件: '双方同意', 分支结果: '约定成立'}],
      }],
      事件新增分支: [],
    };
    const downloads = [], replies = [JSON.stringify(proposal)];
    const flow = createCanonizeFlow({
      bundle,
      manifest,
      catalog,
      decl,
      protocol,
      messages: () => played.messages,
      chatId: () => 'chat-b-continuation',
      keeperSettings: () => ({方式: '同一模型', 应答格式: '提示词'}),
      callKeeper: async () => replies.shift(),
      parseJson,
      popup: async () => 1,
      dialogNode: canonizeDialogNode,
      toastr: {success() {}, warning() {}, error() {}, info() {}},
      readCurrentCard: () => ({ok: true, card, bundle, avatar: ''}),
      fetchAvatarPng: async () => null,
      downloadFile: (filename, payload, mimeType) => { downloads.push({filename, payload, mimeType}); },
      storage: createMemoryStorage(),
    });

    const extracted = await flow.runAiExtract({fromFloor: 0, toFloor: 2, includeContinuation: true});
    assert.equal(extracted.ok, true, extracted.repairPromptSummary);
    const exported = await flow.exportModeB({
      proposal: extracted.proposal,
      selection: extracted.selection,
      config: {
        includeContinuation: true, adoptCustomPlayer: true, playAdoptedPlayer: true,
        cardName: '雾港合流卡', format: 'json',
      },
    });
    assert.equal(exported.ok, true, exported.message);
    assert.ok(exported.planID, '必须产出续章方案');
    assert.equal((exported.warnings ?? []).some(message => message.includes('开局须记录全部角色组')), false);
    assert.equal(downloads.length, 1);

    const unpacked = unpackCardFromBuffer(Buffer.from(downloads[0].payload, 'utf8'));
    assert.ok(Object.hasOwn(unpacked.bundle.files, `${ROOT}/角色/${newGroupID}/角色组.yaml`));
    assert.ok(Object.hasOwn(unpacked.bundle.files, `${ROOT}/历史/事件/${newEventID}/事件.txt`));
    assert.deepEqual(Object.keys(unpacked.bundle.planOpenings), [exported.planID]);
    const plan = unpacked.bundle.planOpenings[exported.planID];
    assert.equal(plan.玩家.模式, '扮演');
    const adoptedGroupID = plan.玩家.扮演角色组;
    assert.ok(adoptedGroupID, '自建玩家应被收编');
    assert.ok(Object.hasOwn(unpacked.bundle.files, `${ROOT}/角色/${adoptedGroupID}/角色组.yaml`));
    const checked = await validateCanonizedWorldbook({
      files: unpacked.bundle.files, planOpenings: {[exported.planID]: plan},
      openingSpec: unpacked.bundle.opening, defaults: {开场命令: unpacked.bundle.openingCommands},
    });
    assert.ok(checked.ok, checked.repairPromptSummary);
    assert.equal(checked.dryRunErrors.length, 0);
    const compiled = await compileWorldbook(ROOT, {fs: createMemFs(unpacked.bundle.files), path: memPath});
    const next = createProtocol(compiled);
    const sealed = next.seal({方案: exported.planID, 玩家: plan.玩家});
    const applied = applyCommands(next, sealed, adaptOpeningCommands(plan.开场命令, sealed.开局.玩家));
    assert.deepEqual(applied.失败, []);
    const initialized = applyCommands(next, applied.state, [{确认初始化: {角色组ID: newGroupID}}]);
    assert.deepEqual(initialized.失败, []);
    const run = initialized.state.角色[newGroupID];
    for (const [name, value] of Object.entries(initialAbility)) assert.deepEqual(run[name], value);
    assert.deepEqual(run.装备, {[equipmentID]: {状态: equipStatus, 位置: '随身'}});
    assert.equal(next.roleplayBaseline(initialized.state, newGroupID).所在, played.loc);
  } finally {
    globalThis.$ = savedDollar;
  }
});

test('A3 模式 B 校验未通过与空提案双层拦截及重验恢复', async () => {
  const savedDollar = globalThis.$;
  globalThis.$ = createDomStub();
  try {
    const {catalog, decl, protocol, manifest, bundle, card} = await loadFixtureProject();
    const played = buildPlayedMessages({protocol, catalog, decl, bundle, manifest});
    const goodEvent = {
      事件ID: '灯下留书', 事件标题: '灯下留书', 事件概要: '临行前留下手记交给同伴。',
      触发时间: {最早: played.day1, 最晚: played.day1}, 地点: [played.loc],
      核心参与者: [played.presentRole], 分支: [{分支ID: '留书', 分支条件: '留下手记', 分支结果: '同伴收妥'}],
    };
    const secondEvent = {
      事件ID: '灯下留话', 事件标题: '灯下留话', 事件概要: '临行前把航路叮嘱留给同伴。',
      触发时间: {最早: played.day1, 最晚: played.day1}, 地点: [played.loc],
      核心参与者: [played.presentRole], 分支: [{分支ID: '留话', 分支条件: '留下叮嘱', 分支结果: '同伴记下'}],
    };
    const badEvent = {
      事件ID: '永坏事件', 事件概要: '始终缺少触发时间',
      分支: [{分支ID: '甲', 分支条件: '条件', 分支结果: '结果'}],
    };
    const replies = [], downloads = [];
    const makeFlow = chatId => createCanonizeFlow({
      bundle,
      manifest,
      catalog,
      decl,
      protocol,
      messages: () => played.messages,
      chatId: () => chatId,
      keeperSettings: () => ({方式: '同一模型', 应答格式: '提示词'}),
      callKeeper: async () => replies.shift(),
      parseJson,
      popup: async () => 1,
      dialogNode: canonizeDialogNode,
      toastr: {success() {}, warning() {}, error() {}, info() {}},
      readCurrentCard: () => ({ok: true, card, bundle, avatar: ''}),
      fetchAvatarPng: async () => null,
      downloadFile: (filename, payload, mimeType) => { downloads.push({filename, payload, mimeType}); },
      storage: createMemoryStorage(),
    });

    const flow = makeFlow('chat-guard');
    const dialog = canonizeDialogNode(flow);
    findNode(dialog.node, node => node.attrs?.['data-ygg-mode'] === 'B').handlers.click({preventDefault() {}});
    replies.push(JSON.stringify({
      新增角色组: [], 角色档案更新: [], 新增事件: [goodEvent, secondEvent, badEvent], 事件新增分支: [],
    }));
    replies.push(replies[0], replies[0]);
    const failed = await dialog.actions.extractModeB();
    assert.equal(failed.ok, false);
    assert.equal(dialog.getState().validationB.ok, false);
    let exportBtn = findNode(dialog.node, node => node.attrs?.['data-ygg-action'] === 'export-b');
    assert.equal(exportBtn.properties.disabled, true, '校验未通过时导出按钮必须禁用');
    const refused = await dialog.actions.exportModeB();
    assert.equal(refused.ok, false);
    assert.equal(refused.code, '合流.校验失败');
    assert.equal(downloads.length, 0);

    const empty = await flow.exportModeB({
      proposal: {}, selection: createDefaultSelection({}), config: {includeContinuation: true, format: 'json'},
    });
    assert.equal(empty.ok, false);
    assert.equal(empty.code, '合流.无选中项');
    assert.equal(downloads.length, 0, '空提案不得静默退化出卡');

    let selection = dialog.getState().selection;
    assert.deepEqual(selection.新增事件, [true, true, true]);
    const badBox = findNode(dialog.node, node => node.tag === '<input>'
      && node.attrs?.['data-ygg-proposal-group'] === '新增事件' && node.attrs?.['data-ygg-proposal-index'] === '2');
    badBox.handlers.change({target: {checked: false}});
    selection = dialog.getState().selection;
    assert.deepEqual(selection.新增事件, [true, true, false]);
    assert.equal(dialog.getState().validationB.stale, true);
    exportBtn = findNode(dialog.node, node => node.attrs?.['data-ygg-action'] === 'export-b');
    assert.equal(exportBtn.properties.disabled, true, '改动勾选后必须重新校验');
    const revalidated = await dialog.actions.revalidateModeB();
    assert.equal(revalidated.ok, true, revalidated.repairPromptSummary);
    exportBtn = findNode(dialog.node, node => node.attrs?.['data-ygg-action'] === 'export-b');
    assert.equal(exportBtn.properties.disabled, false);

    // v2：勾选变更后的待重验状态必须随草稿落盘，切屏重建并恢复草稿后仍保持禁用。
    const secondBox = findNode(dialog.node, node => node.tag === '<input>'
      && node.attrs?.['data-ygg-proposal-group'] === '新增事件' && node.attrs?.['data-ygg-proposal-index'] === '1');
    secondBox.handlers.change({target: {checked: false}});
    assert.equal(dialog.getState().validationB.ok, false);
    assert.equal(dialog.getState().validationB.stale, true, '取消勾选必须标记待重验');
    const restored = canonizeDialogNode(flow);
    const restoreButton = findNode(restored.node, node => node.attrs?.['data-ygg-action'] === 'restore-draft');
    assert.ok(restoreButton, '重建弹窗应读取草稿并提供恢复入口');
    restoreButton.handlers.click({preventDefault() {}});
    assert.equal(restored.getState().validationB.ok, false, '恢复草稿不得带回旧的校验通过状态');
    assert.equal(restored.getState().validationB.stale, true);
    let restoredExportBtn = findNode(restored.node, node => node.attrs?.['data-ygg-action'] === 'export-b');
    assert.equal(restoredExportBtn.properties.disabled, true, '仍有勾选条目时也必须因待重验禁用导出');
    const secondBoxAgain = findNode(restored.node, node => node.tag === '<input>'
      && node.attrs?.['data-ygg-proposal-group'] === '新增事件' && node.attrs?.['data-ygg-proposal-index'] === '1');
    secondBoxAgain.handlers.change({target: {checked: true}});
    const restoredValidation = await restored.actions.revalidateModeB();
    assert.equal(restoredValidation.ok, true, restoredValidation.repairPromptSummary);
    const exported = await restored.actions.exportModeB();
    assert.equal(exported.ok, true, exported.message);
    assert.equal(downloads.length, 1);
    const unpacked = unpackCardFromBuffer(Buffer.from(downloads[0].payload, 'utf8'));
    assert.ok(Object.hasOwn(unpacked.bundle.files, `${ROOT}/历史/事件/${goodEvent.事件ID}/事件.txt`));
    assert.equal(Object.hasOwn(unpacked.bundle.files, `${ROOT}/历史/事件/${badEvent.事件ID}/事件.txt`), false);

    const emptyDialog = canonizeDialogNode(makeFlow('chat-empty'));
    findNode(emptyDialog.node, node => node.attrs?.['data-ygg-mode'] === 'B').handlers.click({preventDefault() {}});
    replies.push('{}');
    const emptyExtracted = await emptyDialog.actions.extractModeB();
    assert.equal(emptyExtracted.ok, true);
    exportBtn = findNode(emptyDialog.node, node => node.attrs?.['data-ygg-action'] === 'export-b');
    assert.equal(exportBtn.properties.disabled, true, '无勾选条目时导出按钮必须禁用');
    const emptyRefused = await emptyDialog.actions.exportModeB();
    assert.equal(emptyRefused.ok, false);
    assert.equal(emptyRefused.code, '合流.无选中项');
    assert.equal(downloads.length, 1);
  } finally {
    globalThis.$ = savedDollar;
  }
});
