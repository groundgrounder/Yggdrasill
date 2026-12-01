import os from 'node:os';
import {test, assert, fs, path, project, createTempPackRepo} from './helpers.mjs';
import {extractStoryText, stripCommands} from '../adapter/commands-parser.mjs';
import {registerAdapterEvents} from '../adapter/events.mjs';
import {HOST_FUNCTIONS, hostMissing, permissionFailure} from '../adapter/settings.mjs';
import {packCard} from '../adapter/pack.mjs';
import {mountCard} from '../skills/ygg-playtest/scripts/mount-card.mjs';

const wugangDir = path.join(project, 'test', 'fixtures', '雾港');
const wugangFace = path.join(wugangDir, '卡面.yaml');
const quiet = {write: () => {}};

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return {promise, resolve, reject};
}

function saveGlobals(t, keys) {
  const saved = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });
}

async function mountFixtureRuntime(t) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-fix-13-'));
  t.after(() => fs.rm(tmpDir, {recursive: true, force: true}));
  const tmpRepo = await createTempPackRepo(t, 'ygg-fix-13-repo-');
  const packed = await packCard({
    projectDir: wugangDir,
    faceFile: wugangFace,
    adapterDir: path.join(tmpRepo, 'adapter'),
    repo: tmpRepo,
    stdout: quiet,
    stderr: quiet,
  });
  const cardPath = path.join(tmpDir, path.basename(packed.cardFile));
  await fs.copyFile(packed.cardFile, cardPath);
  const mounted = await mountCard(cardPath);
  t.after(() => mounted.cleanup());
  return mounted;
}

test('YG-FIX-13-A4：extractStoryText 默认保持非空回退，{fallbackToBase: false} 精准判空纯思考与噪声块', () => {
  const cases = [
    '<think>仅有思考无正文</think>',
    '<THINKING mode="deep">内部推理</THINKING>',
    '<thought>纯构思</thought>\n<options>\n1. 向北\n2. 停留\n</options>',
    '<details><summary>折叠推理</summary><p>纯折叠杂项</p></details>',
    '<!-- 仅 HTML 注释 -->',
    '<status>状态栏</status>\n<small>1️⃣ 行动一\n2️⃣ 行动二</small>',
    '<content>   \n\t  </content>',
    '只有前导思考段落，闭合后无正文\n</think_custom~>   ',
  ];

  for (const sample of cases) {
    assert.equal(extractStoryText(sample), stripCommands(sample), `默认模式必须回退原文：${sample}`);
    assert.equal(extractStoryText(sample, {fallbackToBase: true}), stripCommands(sample), `显式 true 必须回退原文：${sample}`);
    assert.equal(extractStoryText(sample, {fallbackToBase: false}), '', `fallbackToBase: false 应返回空串：${sample}`);
  }

  // 仅命令块或空白串在两种模式下均为空串
  assert.equal(extractStoryText('<命令>\n- 写场景: {当前时间: 潮历071年04月02日}\n</命令>', {fallbackToBase: false}), '');
  assert.equal(extractStoryText('   \n\t  ', {fallbackToBase: false}), '');

  // 无标签纯正文、未命中尖括号与普通正文 <small> 保持非空且原样返回
  const plain = '雾气在石阶上缓慢流动。';
  assert.equal(extractStoryText(plain, {fallbackToBase: false}), plain);
  const cnAngle = '她低声道：<这不对>，随即转身望向海面。';
  assert.equal(extractStoryText(cnAngle, {fallbackToBase: false}), cnAngle);
  const normalSmall = '走廊里回荡着钟声。<small>（他轻轻合上木门）</small>';
  assert.equal(extractStoryText(normalSmall, {fallbackToBase: false}), normalSmall);

  // 含思考/选项装饰但存在实质正文时，返回清洗后的实质正文
  const mixed = '<think>内部推理</think>\n\n海风吹过东岬灯塔，铜灯在雾中亮起。\n\n<options>1. 推门而出</options>';
  assert.equal(extractStoryText(mixed, {fallbackToBase: false}), '海风吹过东岬灯塔，铜灯在雾中亮起。');
  const orphanWithStory = '前导推理草稿\n</think_custom~>\n\n潮声从堤岸下方涌来。';
  assert.equal(extractStoryText(orphanWithStory, {fallbackToBase: false}), '潮声从堤岸下方涌来。');
});

test('YG-FIX-13-A2：HOST_FUNCTIONS 不含 generate，缺少 generate 不触发权限失败', t => {
  assert.equal(HOST_FUNCTIONS.includes('generate'), false, '严禁把 generate 加入 HOST_FUNCTIONS 强制门禁');

  saveGlobals(t, [...HOST_FUNCTIONS, 'generate', 'generateRaw', 'tavern_events', '$', 'toastr', 'SillyTavern']);
  const ids = {脚本ID: '11111111-1111-4111-8111-111111111111', 正则ID: '22222222-2222-4222-8222-222222222222'};
  for (const name of HOST_FUNCTIONS) globalThis[name] = () => {};
  globalThis.generateRaw = async () => '';
  delete globalThis.generate;
  globalThis.tavern_events = {};
  globalThis.$ = () => ({});
  globalThis.toastr = {};
  globalThis.SillyTavern = {
    getContext: () => ({
      characterId: 0,
      characters: [{
        avatar: 'test.png',
        data: {
          extensions: {
            tavern_helper: {scripts: [{id: ids.脚本ID, enabled: true}]},
            regex_scripts: [{id: ids.正则ID, disabled: false, placement: [2]}],
          },
        },
      }],
      extensionSettings: {character_allowed_regex: ['test.png']},
    }),
  };

  assert.deepEqual(hostMissing({bookkeeping: true}), []);
  assert.deepEqual(hostMissing({bookkeeping: false}), []);
  assert.equal(permissionFailure({permissionIds: ids, bookkeeping: true}), null);
  assert.equal(permissionFailure({permissionIds: ids, bookkeeping: false}), null);
});

test('YG-FIX-13-A2/A4：resolveOpeningStream 优先级、generate() 预设路径、无 generate 降级、纯思考块拒收与 callKeeper 保持非流式', async t => {
  saveGlobals(t, ['generate', 'oai_settings']);
  const mounted = await mountFixtureRuntime(t);
  const {api} = mounted;
  const origGetContext = globalThis.SillyTavern.getContext;
  const origGenerateRaw = globalThis.generateRaw;
  let mockCtx = {};
  let throwCtx = false;
  globalThis.SillyTavern.getContext = () => {
    if (throwCtx) throw new Error('模拟 getContext 异常');
    return {...origGetContext(), ...mockCtx};
  };

  // 1) resolveOpeningStream 四级优先级核验 + 不改写宿主配置
  delete globalThis.oai_settings;
  mockCtx = {};
  assert.equal(api.resolveOpeningStream(), true, '全部缺失时默认兜底 true');

  globalThis.oai_settings = {stream_openai: false};
  assert.equal(api.resolveOpeningStream(), false, '第 3 级：读取 globalThis.oai_settings.stream_openai');

  mockCtx = {oai_settings: {stream_openai: true}};
  assert.equal(api.resolveOpeningStream(), true, '第 2 级：ctx.oai_settings 优先于 globalThis.oai_settings');

  mockCtx = {chatCompletionSettings: {stream_openai: false}, oai_settings: {stream_openai: true}};
  assert.equal(api.resolveOpeningStream(), false, '第 1 级：ctx.chatCompletionSettings 优先于 ctx.oai_settings');

  mockCtx = {chatCompletionSettings: {stream_openai: true}, oai_settings: {stream_openai: false}};
  assert.equal(api.resolveOpeningStream(), true, '第 1 级 true 优先于第 2 级 false');

  // 非布尔值跳过并继续向下解析
  mockCtx = {chatCompletionSettings: {stream_openai: 'false'}, oai_settings: {stream_openai: 0}};
  globalThis.oai_settings = {stream_openai: false};
  assert.equal(api.resolveOpeningStream(), false, '非布尔值应跳过并继续解析下一级');
  globalThis.oai_settings = {stream_openai: 'invalid'};
  assert.equal(api.resolveOpeningStream(), true, '全为非布尔值时兜底 true');

  // getContext 抛错时安全降级读 globalThis.oai_settings
  throwCtx = true;
  globalThis.oai_settings = {stream_openai: false};
  assert.equal(api.resolveOpeningStream(), false, 'getContext 抛错时应安全回退读取 globalThis.oai_settings');
  throwCtx = false;

  // 2) generate() 存在时走预设路径，不调用 generateRaw
  const state = api.seal(api.protocol, api.bundle.opening);
  const presetCalls = [];
  const rawCalls = [];
  let nextPresetReply = '';
  let nextRawReply = '';
  globalThis.generate = async cfg => {
    presetCalls.push(cfg);
    return nextPresetReply;
  };
  globalThis.generateRaw = async cfg => {
    rawCalls.push(cfg);
    return nextRawReply;
  };

  mockCtx = {chatCompletionSettings: {stream_openai: true}};
  nextPresetReply = '  <think>开篇构思</think>\n\n清晨的雾港静默无声，灯塔石阶尚带露水。\n\n<options>1. 推门</options>  ';
  const wrappedOut = await api.generateOpening({state, mode: '自动生成', hint: ''});
  assert.equal(wrappedOut, nextPresetReply.trim(), '有效正文必须原样返回（仅 trim），不剥离预设装饰块');
  assert.equal(rawCalls.length, 0, '存在 generate 时不得调用 generateRaw');
  assert.equal(presetCalls.length, 1);
  assert.equal(presetCalls[0].user_input, '请以当前开局的时间、地点与主角身份直接开启本局第一幕正文。');
  assert.equal(presetCalls[0].should_stream, true);
  assert.deepEqual(presetCalls[0].overrides, {chat_history: {prompts: []}});
  assert.equal(presetCalls[0].injects.length, 1);
  assert.deepEqual(
    {
      id: presetCalls[0].injects[0].id,
      position: presetCalls[0].injects[0].position,
      depth: presetCalls[0].injects[0].depth,
      role: presetCalls[0].injects[0].role,
      should_scan: presetCalls[0].injects[0].should_scan,
    },
    {id: 'yggdrasill-context', position: 'in_chat', depth: 1, role: 'system', should_scan: false},
  );
  assert.match(presetCalls[0].injects[0].content, /雾港|灯塔/);

  // 提示扩写与 stream_openai=false
  mockCtx = {chatCompletionSettings: {stream_openai: false}};
  nextPresetReply = '潮水拍打着栈桥，远处雾笛低鸣。';
  await api.generateOpening({state, mode: '提示扩写', hint: '栈桥听雾笛'});
  assert.equal(presetCalls[1].user_input, '请将以下开场提示自然融入本局第一幕开篇正文：栈桥听雾笛');
  assert.equal(presetCalls[1].should_stream, false);

  // 纯思考块、纯噪声、空串与非字符串均抛 开局.生成失败
  for (const badReply of [
    '',
    '   \n  ',
    null,
    '<think>仅有思考无正文</think>',
    '<think>思考</think>\n<options>1. 走</options>',
    '只有前导思考\n</think_custom~>',
  ]) {
    nextPresetReply = badReply;
    await assert.rejects(
      () => api.generateOpening({state, mode: '自动生成', hint: ''}),
      err => err?.code === '开局.生成失败' && /叙事模型未返回有效开场白/.test(err.message),
      `无效输出必须判 开局.生成失败：${String(badReply)}`,
    );
  }

  // 3) 即使宿主 stream_openai=true 且存在 generate，callKeeper() 仍保持走 generateRaw + should_stream: false
  mockCtx = {chatCompletionSettings: {stream_openai: true}};
  nextRawReply = '{"时间":{"方式":"不变","日期":"","事件ID":""}}';
  await api.callKeeper(
    {
      prompts: [{role: 'system', content: 'sys'}, {role: 'user', content: 'usr'}],
      schema: {name: 'test', strict: true, value: {type: 'object', properties: {}, required: [], additionalProperties: false}},
    },
    {方式: '同一模型', 应答格式: '提示词', 温度: 0.2, 最大长度: 0},
  );
  assert.equal(rawCalls.length, 1);
  assert.equal(rawCalls[0].should_stream, false, 'callKeeper() 必须保持 should_stream: false');

  // 4) 卸载 generate 后优雅降级 generateRaw，并跟随宿主 stream_openai
  delete globalThis.generate;
  mockCtx = {chatCompletionSettings: {stream_openai: true}};
  nextRawReply = '降级裸请求返回的第一幕正文。';
  const fallbackTrue = await api.generateOpening({state, mode: '自动生成', hint: ''});
  assert.equal(fallbackTrue, '降级裸请求返回的第一幕正文。');
  assert.equal(rawCalls.at(-1).should_stream, true);
  assert.equal(rawCalls.at(-1).ordered_prompts[1].content, '请以当前开局的时间、地点与主角身份直接开启本局第一幕正文。');

  mockCtx = {chatCompletionSettings: {stream_openai: false}};
  nextRawReply = '关闭流式下的降级开篇正文。';
  await api.generateOpening({state, mode: '提示扩写', hint: '灯塔夜班'});
  assert.equal(rawCalls.at(-1).should_stream, false);
  assert.equal(rawCalls.at(-1).ordered_prompts[1].content, '请将以下开场提示自然融入本局第一幕开篇正文：灯塔夜班');

  nextRawReply = '<think>降级路径下的纯思考块</think>';
  await assert.rejects(
    () => api.generateOpening({state, mode: '自动生成', hint: ''}),
    err => err?.code === '开局.生成失败',
    '降级路径同样必须拦截纯思考块',
  );

  globalThis.generateRaw = origGenerateRaw;
});

test('YG-FIX-13-A3：GENERATION_AFTER_COMMANDS 放行内部 quiet/quiet_prompt/空 options，同时继续拦截玩家抢发与等待记账队列', async t => {
  saveGlobals(t, ['eventOn', 'getButtonEvent', 'tavern_events', 'uninjectPrompts', 'toastr']);
  const listeners = new Map();
  const uninjected = [];
  globalThis.eventOn = (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]);
  globalThis.getButtonEvent = name => `button:${name}`;
  globalThis.tavern_events = {
    GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_EDITED: 'message_edited',
    MESSAGE_SWIPED: 'message_swiped',
    MESSAGE_DELETED: 'message_deleted',
    CHAT_CHANGED: 'chat_id_changed',
  };
  globalThis.uninjectPrompts = ids => uninjected.push(...ids);
  globalThis.toastr = {success() {}, warning() {}, error() {}, info() {}};

  const emit = async (type, ...args) => {
    for (const fn of listeners.get(type) ?? []) await fn(...args);
  };

  let keeping = false;
  let refreshCount = 0;
  let renderCount = 0;
  const stoppedReasons = [];
  let queue = Promise.resolve();
  const enqueue = job => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };
  const session = {
    integrity: null,
    upgrade: null,
    permission: null,
    openingPending: false,
    openingSubmitting: null,
    openingSubmitToken: 0,
    dynamicOpening0: null,
    last: null,
  };

  registerAdapterEvents({
    INJECT_ID: 'yggdrasill-context',
    manifest: {},
    bundle: {opening: {}},
    protocol: {},
    view: {},
    history: {clearCache() {}, invalidateFrom() {}, audit: () => ({ok: true}), checkRecords: () => ({ok: true}), checkChangedAssistant: () => ({ok: true})},
    session,
    messages: () => [{message_id: 0, role: 'assistant', message: '开场白。', swipe_id: 0, data: {}}],
    invalidateTasks() {},
    enqueue,
    checkPermission: () => true,
    isGeneratingOrEmptyTail: () => null,
    stopHostGeneration: async reason => { stoppedReasons.push(reason); return true; },
    isKeeping: () => keeping,
    bookkeeping: () => true,
    debugging: () => false,
    refresh: () => { refreshCount += 1; return true; },
    refreshOpening0: () => true,
    isDynamicOpening: () => false,
    replayFrom: async () => true,
    rekeepFloor: async () => {},
    openRepair: async () => {},
    init: async () => {},
    checkCompatRecord: () => ({ok: true}),
    openingFlow: {open() {}},
    status: {renderFloors() { renderCount += 1; }, show() {}, showBlocked() {}, showUpgrade() {}, showSections() {}},
    recordOf: () => undefined,
    emptyTailAssistant: () => null,
    callKeeper: async () => '',
    parseJson: () => ({}),
    showSettings: async () => {},
    stringifyYaml: () => '',
    seal: () => ({}),
    ownershipOf: () => ({正文指纹: 'stub'}),
  });

  const playerOptions = {
    automatic_trigger: false,
    force_name2: false,
    quiet_prompt: undefined,
    quietToLoud: false,
  };

  // 1) 开局提交 + isKeeping() === true：内部静默生成（quiet / 非空 quiet_prompt / 空 options / null / undefined）立即放行不自杀
  session.openingSubmitting = {phase: 'generating'};
  keeping = true;
  await emit('GENERATION_AFTER_COMMANDS', 'quiet', {automatic_trigger: false, quiet_prompt: 'opening'}, false);
  await emit('GENERATION_AFTER_COMMANDS', 'quiet', {automatic_trigger: false}, false);
  await emit('GENERATION_AFTER_COMMANDS', 'normal', {automatic_trigger: false, quiet_prompt: 'internal'}, false);
  await emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  await emit('GENERATION_AFTER_COMMANDS', 'normal', undefined, false);
  await emit('GENERATION_AFTER_COMMANDS', 'normal', null, false);
  assert.equal(stoppedReasons.length, 0, 'isKeeping() 期间内部静默生成事件绝不得触发 stopHostGeneration 自杀');
  assert.equal(refreshCount, 0);

  // dryRun === true 始终直接放行
  await emit('GENERATION_AFTER_COMMANDS', 'normal', playerOptions, true);
  assert.equal(stoppedReasons.length, 0, 'dryRun 必须直接返回');

  // 2) 同一期间玩家抢发 normal / regenerate / swipe / continue（含 quiet_prompt: ''）必须命中拦截
  for (const [type, opts] of [
    ['normal', playerOptions],
    ['normal', {automatic_trigger: false, quiet_prompt: ''}],
    ['regenerate', playerOptions],
    ['swipe', playerOptions],
    ['continue', playerOptions],
  ]) {
    const before = stoppedReasons.length;
    await emit('GENERATION_AFTER_COMMANDS', type, opts, false);
    assert.equal(stoppedReasons.length, before + 1, `开局生成期间玩家 ${type} 抢发必须被拦截`);
    assert.equal(stoppedReasons.at(-1), '正在生成开场白，请稍候完成后再发送');
  }
  assert.ok(uninjected.length >= 5);
  assert.ok(renderCount >= 5);

  // 3) 非 keeping 状态下开局提交（如阶段间隙），即使传入 quiet 或空 options 也不误放行
  keeping = false;
  session.openingSubmitting = {phase: 'bookkeeping'};
  const beforeNonKeep = stoppedReasons.length;
  await emit('GENERATION_AFTER_COMMANDS', 'quiet', {quiet_prompt: 'opening'}, false);
  await emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  assert.equal(stoppedReasons.length, beforeNonKeep + 2, '非 keeping 状态不得按内部静默生成放行');
  assert.equal(stoppedReasons.at(-1), '正在开局记账，请稍候完成后再发送');

  // 4) 常规记账期间（session.openingSubmitting = null, isKeeping() = true）：
  //    内部静默生成不阻塞；玩家 normal 必须等待记账队列完成后再 refresh，不误拦截
  session.openingSubmitting = null;
  keeping = true;
  const gate = deferred();
  const queuedWork = enqueue(() => gate.promise);

  // 内部静默生成立即返回，不死锁队列
  await emit('GENERATION_AFTER_COMMANDS', 'quiet', {quiet_prompt: 'keeper'}, false);
  await emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);

  let playerDone = false;
  const stopsBeforeNormal = stoppedReasons.length;
  const refreshBeforeNormal = refreshCount;
  const pendingPlayer = emit('GENERATION_AFTER_COMMANDS', 'normal', playerOptions, false).then(() => { playerDone = true; });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(playerDone, false, '常规记账队列未完成时玩家 normal 生成必须等待');
  assert.equal(refreshCount, refreshBeforeNormal);

  keeping = false;
  gate.resolve();
  await Promise.all([queuedWork, pendingPlayer]);
  assert.equal(playerDone, true, '记账队列释放后玩家 normal 生成应恢复完成');
  assert.equal(refreshCount, refreshBeforeNormal + 1, '队列完成后应正常执行一次 refresh');
  assert.equal(stoppedReasons.length, stopsBeforeNormal, '常规记账等待队列不得触发 stopHostGeneration');
});
