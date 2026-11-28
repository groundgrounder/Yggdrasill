import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {stringify as rawYamlStringify} from 'yaml';
import {test, assert, fs, path, project, fixture, createTempPackRepo} from './helpers.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {stringifyYaml} from '../core/yaml.mjs';
import {createBookkeeper, buildKeepRecord, runKeeperLoop} from '../adapter/bookkeeper.mjs';
import {createOpeningFlow} from '../adapter/opening.mjs';
import {openingNode} from '../adapter/opening-ui.mjs';
import {createStatusView, openingStatusNode} from '../adapter/ui.mjs';
import {registerAdapterEvents} from '../adapter/events.mjs';
import {createOpeningStorage} from '../adapter/settings.mjs';
import {packCard} from '../adapter/pack.mjs';
import {unpackCard} from '../adapter/unpack.mjs';
import {parseThemeYaml, validateThemesDir} from '../skills/ygg-theme/scripts/theme-tool.mjs';

const execFileAsync = promisify(execFile);
const THEME_TOOL = path.join(project, 'skills/ygg-theme/scripts/theme-tool.mjs');

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return {promise, resolve, reject};
}

async function waitUntil(pred, label, tries = 200) {
  for (let i = 0; i < tries; i += 1) {
    if (pred()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`等待超时：${label}`);
}

function setupMockHost(t) {
  const keys = [
    '$', 'toastr', 'SillyTavern', 'uninjectPrompts', 'retrieveDisplayedMessage',
    'getVariables', 'replaceVariables', 'eventOn', 'getButtonEvent', 'tavern_events',
  ];
  const saved = new Map(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  t.after(() => {
    for (const [k, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  });

  const floors = new Map();
  const makeNode = tag => {
    const self = {tag, children: [], value: '', classes: [], handlers: {}, field: undefined, properties: {}, attrs: {}, shown: true};
    return Object.assign(self, {
      css: () => self,
      attr: (k, v) => {
        if (typeof k === 'object' && k !== null) Object.assign(self.attrs, k);
        else if (v !== undefined) self.attrs[k] = v;
        else return self.attrs[k];
        return self;
      },
      remove: () => self,
      prop: (k, v) => v === undefined ? self.properties[k] : (self.properties[k] = v, self),
      addClass: names => { self.classes.push(...String(names).split(' ').filter(Boolean)); return self; },
      val: v => v === undefined ? self.field : (self.field = v, self),
      on: (type, fn) => { self.handlers[type] = fn; return self; },
      toggle: shown => { self.shown = Boolean(shown); return self; },
      hide: () => self.toggle(false),
      show: () => self.toggle(true),
      empty: () => { self.children = []; return self; },
      append: (...children) => { self.children.push(...children.flat(Infinity).filter(Boolean)); return self; },
      text: v => v === undefined ? [self.value, ...self.children.map(c => c.text())].filter(Boolean).join('\n') : (self.value = v, self),
    });
  };
  const findAll = (root, pred, out = []) => {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const child of root.children ?? []) findAll(child, pred, out);
    return out;
  };

  let globalStore = {};
  const toasts = [];
  const listeners = new Map();

  globalThis.$ = selector => {
    if (selector === '#chat .ygg-floor') return {remove: () => floors.clear()};
    if (selector === '#chat') return {append: el => floors.set(-1, el)};
    return makeNode(selector);
  };
  globalThis.retrieveDisplayedMessage = id => ({length: 1, after: el => floors.set(id, el)});
  globalThis.toastr = Object.fromEntries(
    ['success', 'warning', 'error', 'info'].map(level => [level, (body, title) => toasts.push({level, title, body})]),
  );
  globalThis.SillyTavern = {POPUP_TYPE: {TEXT: 1, CONFIRM: 2}, POPUP_RESULT: {AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null}};
  globalThis.uninjectPrompts = () => {};
  globalThis.getVariables = ({type}) => type === 'global' ? structuredClone(globalStore) : {};
  globalThis.replaceVariables = async (next, {type}) => {
    if (type === 'global') globalStore = structuredClone(next);
  };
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

  return {
    floors,
    toasts,
    listeners,
    emit: async (type, ...args) => { for (const fn of listeners.get(type) ?? []) await fn(...args); },
    find: (root, pred) => findAll(root, pred)[0],
    findAll,
    getGlobalStore: () => globalStore,
  };
}

async function createOpeningHarness(t, {
  generateOpeningImpl = async () => '默认生成的开场白。',
  bookkeepOpeningImpl = async (baseState, _greeting, opts) => {
    if (opts?.isCurrent && !opts.isCurrent()) return {stale: true};
    return {
      本局: structuredClone(baseState),
      命令: [],
      失败: [],
      已写入: [],
      记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
    };
  },
  storage = null,
  bookkeepingEnabled = true,
} = {}) {
  const host = setupMockHost(t);
  const wbDir = await fixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const openingStorage = storage ?? createOpeningStorage('test-card-yg-fix-10');

  let currentChatId = 'chat-alpha';
  let chat = [{message_id: 0, role: 'assistant', message: '【封面占位】', swipe_id: 0, data: {}}];
  let storeWrites = 0;
  let refreshCount = 0;
  let stopCalls = [];
  let isKeepingFlag = false;
  let shownModals = [];
  let queue = Promise.resolve();
  const enqueue = job => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };

  const session = {
    integrity: null,
    upgrade: null,
    compatNotified: false,
    permission: null,
    last: null,
    openingPending: true,
    openingOpen: false,
    openingPopup: null,
    repairPopup: null,
    openingClosingForChat: false,
    openingSelfEdit: null,
    openingSubmitting: null,
    openingSubmitToken: 0,
    keepingFloor: null,
    dynamicOpening0: null,
  };

  let openingFlow = null;
  const status = createStatusView({
    session,
    injectId: 'yggdrasill-context',
    messages: () => chat,
    chatId: () => currentChatId,
    recordOf: msg => msg?.data?.世界树,
    checkRecord: () => true,
    floorOf: () => ({摘要: '开局已落盘', 详情: [], 失败: false, 调试: ''}),
    keeperSettings: () => ({每楼记录: true, 调试: false, 方式: bookkeepingEnabled ? '同一模型' : '关闭'}),
    openOpening: () => openingFlow.open(),
    rekeepFor: () => () => {},
    repairFor: () => () => {},
    runUpgrade: () => {},
  });
  const origShow = status.show;
  status.show = (title, text) => { shownModals.push({title, text}); return origShow ? undefined : undefined; };

  let activeModal = null;
  const openedModals = [];
  let generateCalls = 0;
  let bookkeepCalls = 0;

  openingFlow = createOpeningFlow({
    protocol,
    catalog,
    decl,
    defaults: {开局时间: '潮历071年04月01日'},
    commands: [{写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}}],
    openingSpec: {
      openingGreeting: '预设精修开场白。',
      commands: [{写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}}],
      optionalPresent: [],
      requiredGroups: ['秦守'],
      planOpenings: {},
    },
    updateOpeningMessage: async (text, id = 0) => {
      chat[id].message = text;
      return true;
    },
    generateOpening: async args => {
      generateCalls += 1;
      isKeepingFlag = true;
      try { return await generateOpeningImpl(args); }
      finally { isKeepingFlag = false; }
    },
    bookkeepOpening: async (baseState, greeting, opts) => {
      bookkeepCalls += 1;
      isKeepingFlag = true;
      try { return await bookkeepOpeningImpl(baseState, greeting, opts); }
      finally { isKeepingFlag = false; }
    },
    bookkeeping: () => bookkeepingEnabled,
    openingStorage,
    messages: () => chat,
    chatId: () => currentChatId,
    ownershipOf: msg => ({楼号: msg.message_id ?? 0, 角色: msg.role ?? 'assistant', swipe: 0, 正文指纹: msg.message ?? ''}),
    recordOf: msg => msg?.data?.世界树,
    validateRecord: () => ({ok: true}),
    manifest: {卡ID: 'test-card-yg-fix-10'},
    store: async (id, rec) => {
      chat[id].data.世界树 = rec;
      storeWrites += 1;
      return true;
    },
    taskFor: () => ({任务ID: String(storeWrites + 1)}),
    enqueue,
    refresh: () => { refreshCount += 1; status.renderFloors(); return true; },
    audit: () => ({ok: true}),
    session,
    status,
    nodeOf: (draft, opts) => {
      const node = openingNode(draft, opts);
      openedModals.push({draft, node});
      return node;
    },
    popup: (node, opts) => new Promise(resolve => {
      activeModal = {
        node,
        close: async (result = 1) => {
          const ok = await opts.onClosing?.({result});
          if (ok === false) return false;
          activeModal = null;
          opts.onClose?.({result});
          resolve(result);
          return true;
        },
      };
    }),
  });

  registerAdapterEvents({
    INJECT_ID: 'yggdrasill-context',
    manifest: {卡ID: 'test-card-yg-fix-10'},
    bundle: {opening: {开局时间: '潮历071年04月01日'}},
    protocol,
    view: {player: () => [], debug: () => []},
    history: {
      clearCache: () => {},
      invalidateFrom: () => {},
      audit: () => ({ok: true, state: null}),
      checkRecords: () => ({ok: true}),
      checkChangedAssistant: () => ({ok: true}),
    },
    session,
    messages: () => chat,
    invalidateTasks: () => {},
    enqueue,
    checkPermission: () => true,
    isGeneratingOrEmptyTail: () => null,
    stopHostGeneration: async reason => { stopCalls.push(reason); return true; },
    isKeeping: () => isKeepingFlag,
    bookkeeping: () => bookkeepingEnabled,
    debugging: () => false,
    refresh: () => { refreshCount += 1; status.renderFloors(); return true; },
    refreshOpening0: () => true,
    isDynamicOpening: rec => rec?.记账?.方式 === '开场生成' || rec?.记账?.方式 === '开场手写',
    replayFrom: async () => true,
    rekeepFloor: async () => {},
    openRepair: async () => {},
    init: async () => {
      if (!chat.length) { status.pendingOpening('尚未开局：等待开场白'); return; }
      if (chat[0].role === 'assistant' && !chat[0].data?.世界树) {
        session.openingPending = true;
        status.renderFloors();
        return;
      }
      session.openingPending = false;
      status.renderFloors();
    },
    checkCompatRecord: () => ({ok: true}),
    openingFlow,
    status,
    recordOf: msg => msg?.data?.世界树,
    emptyTailAssistant: () => null,
    callKeeper: async () => '',
    parseJson: () => ({}),
    showSettings: async () => {},
    stringifyYaml,
    seal: () => ({}),
    ownershipOf: msg => ({楼号: msg.message_id ?? 0, 角色: msg.role ?? 'assistant', swipe: 0, 正文指纹: msg.message ?? ''}),
  });

  return {
    host,
    protocol,
    catalog,
    decl,
    session,
    status,
    openingFlow,
    openingStorage,
    enqueue,
    getChat: () => chat,
    setChat: next => { chat = next; },
    getChatId: () => currentChatId,
    setChatId: next => { currentChatId = next; },
    getActiveModal: () => activeModal,
    getOpenedModals: () => openedModals,
    getGenerateCalls: () => generateCalls,
    getBookkeepCalls: () => bookkeepCalls,
    getStoreWrites: () => storeWrites,
    getRefreshCount: () => refreshCount,
    getStopCalls: () => stopCalls,
    getShownModals: () => shownModals,
    flushQueue: () => queue,
  };
}

test('YG-FIX-10-A2：本地校验失败原地刷出 .ygg-opening-error（0 模型调用）；预设模式原地提交；动态三模式立关弹窗并驱动第 0 楼进度态', async t => {
  const genDef = deferred();
  const keepDef = deferred();
  const h = await createOpeningHarness(t, {
    generateOpeningImpl: async () => genDef.promise,
    bookkeepOpeningImpl: async (baseState, _greeting, opts) => {
      await keepDef.promise;
      if (opts?.isCurrent && !opts.isCurrent()) return {stale: true};
      return {
        本局: structuredClone(baseState),
        命令: [],
        失败: [],
        已写入: [],
        记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
      };
    },
  });

  // 1) 本地校验失败：提示扩写空提示 / 手写空正文 / 缺必选角色组 -> 同步返回 false、DOM 原地刷出 .ygg-opening-error、0 模型调用
  const open1 = h.openingFlow.open();
  await waitUntil(() => Boolean(h.getActiveModal()), '打开开局弹窗');
  const {draft, node} = h.getOpenedModals().at(-1);

  draft.setGreetingMode('提示扩写');
  draft.setGreetingHint('   ');
  assert.equal(await h.getActiveModal().close(1), false, '提示扩写空提示必须同步拦截');
  assert.equal(h.getGenerateCalls(), 0);
  assert.equal(h.getBookkeepCalls(), 0);
  let errBox = h.host.find(node, el => el.classes.includes('ygg-opening-error'));
  assert.ok(errBox && /开场提示/.test(errBox.text()), '空提示失败后弹窗 DOM 必须原地刷出 .ygg-opening-error');

  draft.setGreetingMode('手写');
  draft.setCustomGreeting('   ');
  assert.equal(await h.getActiveModal().close(1), false, '手写空正文必须同步拦截');
  errBox = h.host.find(node, el => el.classes.includes('ygg-opening-error'));
  assert.ok(errBox && /开场白正文不能为空/.test(errBox.text()), '手写空正文失败后弹窗 DOM 必须原地刷出 .ygg-opening-error');

  draft.setGreetingMode('预设');
  draft.setGroup('秦守', {启用: false});
  assert.equal(await h.getActiveModal().close(1), false, '停用必选角色组必须同步拦截');
  errBox = h.host.find(node, el => el.classes.includes('ygg-opening-error'));
  assert.ok(errBox && /秦守|必需角色/.test(errBox.text()), '停用必选角色组后弹窗 DOM 必须原地刷出 .ygg-opening-error');
  assert.equal(h.getGenerateCalls(), 0);
  assert.equal(h.getBookkeepCalls(), 0);

  // 2) 预设模式原地完成提交（在 onClosing 返回 true 时第 0 楼记录已落盘）
  draft.setGroup('秦守', {启用: true});
  assert.equal(await h.getActiveModal().close(1), true, '预设模式修复后应原地提交成功');
  await open1;
  assert.equal(h.getStoreWrites(), 1, '预设模式 onClosing 返回时第 0 楼必须已完成写入');
  assert.equal(h.getChat()[0].data.世界树.记账.方式, '开场命令');
  assert.equal(h.session.openingSubmitting, null);
  assert.equal(h.session.openingPending, false);

  // 3) 动态模式（提示扩写）：在 generateOpening 完成前立即返回 true 关窗、暂存草稿、立显「正在生成开场白…」、生成完切「正在开局记账…」
  h.setChat([{message_id: 0, role: 'assistant', message: '【动态封面】', swipe_id: 0, data: {}}]);
  h.session.openingPending = true;
  const open2 = h.openingFlow.open();
  await waitUntil(() => Boolean(h.getActiveModal()), '打开动态开局弹窗');
  const modal2 = h.getOpenedModals().at(-1);
  modal2.draft.setGreetingMode('提示扩写');
  modal2.draft.setGreetingHint('雨夜初临北湾灯塔');

  const closed = await h.getActiveModal().close(1);
  await open2;
  assert.equal(closed, true, '动态开局本地校验通过后 onClosing 必须立即返回 true 关窗');
  assert.equal(h.getActiveModal(), null, '弹窗应已关闭');
  assert.equal(h.openingStorage.loadDraft()?.开场提示, '雨夜初临北湾灯塔', '动态提交前应已暂存草稿');
  assert.equal(h.session.openingSubmitting?.phase, 'generating');
  assert.match(h.host.floors.get(0).text(), /正在生成开场白…/);
  assert.ok(h.host.find(h.host.floors.get(0), el => el.classes.includes('ygg-pulse')));
  assert.equal(h.host.find(h.host.floors.get(0), el => el.tag === '<button>' && el.value === '打开开局'), undefined);

  // 放行生成，进入记账阶段
  genDef.resolve('海风卷起细雨，灯塔在雾中亮起微光。');
  await waitUntil(() => h.session.openingSubmitting?.phase === 'bookkeeping', '等待切换到开局记账阶段');
  assert.match(h.host.floors.get(0).text(), /正在开局记账…/);

  // 放行记账，完成落盘并清空草稿
  keepDef.resolve();
  await waitUntil(() => h.session.openingPending === false, '等待动态开局落盘完成');
  assert.equal(h.session.openingSubmitting, null);
  assert.equal(h.openingStorage.loadDraft(), null, '成功后应清除暂存草稿');
  assert.equal(h.getChat()[0].message, '海风卷起细雨，灯塔在雾中亮起微光。');
  assert.equal(h.getChat()[0].data.世界树.记账.方式, '开场生成');

  // 4) 手写模式 + 存储异常容错：跳过生成直接进入「正在开局记账…」，且 saveDraft 抛错不阻断提交
  const keepHandDef = deferred();
  const hHand = await createOpeningHarness(t, {
    storage: {
      loadDraft: () => null,
      saveDraft: async () => { throw new Error('模拟无全局变量存储'); },
      listPresets: () => [],
    },
    bookkeepOpeningImpl: async baseState => {
      await keepHandDef.promise;
      return {
        本局: structuredClone(baseState),
        命令: [],
        失败: [],
        已写入: [],
        记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
      };
    },
  });
  const openHand = hHand.openingFlow.open();
  await waitUntil(() => Boolean(hHand.getActiveModal()), '打开手写开局弹窗');
  const modalHand = hHand.getOpenedModals().at(-1);
  modalHand.draft.setGreetingMode('手写');
  modalHand.draft.setCustomGreeting('玩家手写开场正文。');
  assert.equal(await hHand.getActiveModal().close(1), true, 'saveDraft 异常不得阻断手写提交');
  await openHand;
  assert.equal(hHand.session.openingSubmitting?.phase, 'bookkeeping');
  assert.match(hHand.host.floors.get(0).text(), /正在开局记账…/);
  keepHandDef.resolve();
  await waitUntil(() => hHand.session.openingPending === false, '等待手写开局完成');
  assert.equal(hHand.getChat()[0].data.世界树.记账.方式, '开场手写');
});

test('YG-FIX-10-A3：队前即时拦截提前发言、按钮防重入、生成/记账失败无损回退与草稿恢复', async t => {
  const genDef = deferred();
  const h = await createOpeningHarness(t, {
    generateOpeningImpl: async () => genDef.promise,
  });

  const open1 = h.openingFlow.open();
  await waitUntil(() => Boolean(h.getActiveModal()), '打开开局弹窗');
  const modal1 = h.getOpenedModals().at(-1);
  modal1.draft.setGreetingMode('自动生成');
  modal1.draft.setProfileField('姓名', '林溯');
  assert.equal(await h.getActiveModal().close(1), true);
  await open1;
  await waitUntil(() => h.getGenerateCalls() === 1, '等待生成请求在途');

  // 1) GENERATION_AFTER_COMMANDS 非空 options 不等待队列，立即调用 stopHostGeneration；空 options + isKeeping 正常放行
  await h.host.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
  assert.equal(h.getStopCalls().length, 0, 'generateRaw 自身空 options 事件不得误拦截');

  let returnedBeforeQueue = false;
  await h.host.emit('GENERATION_AFTER_COMMANDS', 'normal', {automatic_trigger: false}, false);
  returnedBeforeQueue = true;
  assert.equal(returnedBeforeQueue, true, '提前发言拦截不得阻塞等待后台队列');
  assert.equal(h.getStopCalls().length, 1);
  assert.match(h.getStopCalls()[0], /正在生成开场白/);

  // 2) 各按钮在提交进行中给出明确提示，button:开局不重开弹窗
  const modalsBefore = h.getOpenedModals().length;
  await h.host.emit('button:开局');
  assert.equal(h.getOpenedModals().length, modalsBefore, '提交进行中 button:开局不得重开弹窗');
  assert.ok(h.host.toasts.some(item => item.level === 'info' && /正在生成开场白/.test(item.body)));

  await h.host.emit('button:本局');
  await h.host.emit('button:本轮上下文');
  assert.equal(h.getShownModals().length, 2);
  assert.match(h.getShownModals()[0].text, /正在生成开场白/);
  assert.match(h.getShownModals()[1].text, /正在生成开场白/);

  await h.host.emit('button:重新记账');
  assert.ok(h.host.toasts.some(item => item.level === 'info' && /正在生成开场白/.test(item.body)));

  // 3) 生成失败 -> 清除进度态、保持 openingPending=true、第 0 楼展示实际失败原因、封面与变量 0 写入、重开自动恢复草稿
  genDef.reject(new Error('上游端点超时 504'));
  await waitUntil(() => h.session.openingSubmitting === null, '等待生成失败回退');
  assert.equal(h.session.openingPending, true);
  assert.equal(h.getStoreWrites(), 0);
  assert.equal(h.getChat()[0].message, '【封面占位】');
  assert.equal(h.getChat()[0].data.世界树, undefined);
  const failFloorText = h.host.floors.get(0).text();
  assert.match(failFloorText, /上游端点超时 504/, '第 0 楼必须完整展示实际失败原因而非通用占位语');
  const retryBtn = h.host.find(h.host.floors.get(0), el => el.tag === '<button>' && el.value === '重新设置开局');
  assert.ok(retryBtn, '失败回退卡必须提供重新设置开局入口');

  // 点击重新设置开局，自动恢复草稿中的自建姓名「林溯」与「自动生成」模式
  const reopen = retryBtn.handlers.click({preventDefault() {}});
  await waitUntil(() => Boolean(h.getActiveModal()), '点击重新设置开局应重新打开弹窗');
  const restoredModal = h.getOpenedModals().at(-1);
  assert.equal(restoredModal.draft.snapshot().自建表单.档案.姓名, '林溯', '重开弹窗应自动恢复 savedDraft');
  assert.equal(restoredModal.draft.snapshot().开场白模式, '自动生成');
  assert.equal(await h.getActiveModal().close(null), true);
  await reopen;

  // 4) 记账失败回退：生成成功但记账返回 命令: null -> 同样保留封面与草稿并展示实际记账失败原因
  const keepFailH = await createOpeningHarness(t, {
    generateOpeningImpl: async () => '一段合法的新开场白正文。',
    bookkeepOpeningImpl: async baseState => ({
      本局: structuredClone(baseState),
      命令: null,
      失败: [{阶段: '记账', 错误码: '记账.JSON', 说明: '找不到 JSON 对象'}],
      已写入: [],
      记账: {方式: '同一模型', 应答格式: '提示词', 状态: 'JSON失败', 尝试次数: 1},
    }),
  });
  const openKeepFail = keepFailH.openingFlow.open();
  await waitUntil(() => Boolean(keepFailH.getActiveModal()), '打开记账失败用例弹窗');
  keepFailH.getOpenedModals().at(-1).draft.setGreetingMode('自动生成');
  assert.equal(await keepFailH.getActiveModal().close(1), true);
  await openKeepFail;
  await waitUntil(() => keepFailH.session.openingSubmitting === null, '等待记账失败回退');
  assert.equal(keepFailH.session.openingPending, true);
  assert.equal(keepFailH.getStoreWrites(), 0);
  assert.equal(keepFailH.getChat()[0].message, '【封面占位】');
  assert.match(keepFailH.host.floors.get(0).text(), /找不到 JSON 对象/, '记账失败应在第 0 楼展示具体失败原因');
  assert.ok(keepFailH.openingStorage.loadDraft(), '记账失败后应保留 savedDraft 供重开恢复');
});

test('YG-FIX-10-A3：切聊/删楼立即清除进度态、中止 runKeeperLoop 重试且旧任务结束零污染新聊天', async t => {
  // 场景 A：bookkeepOpening 在途（runKeeperLoop attempts=3），第 1 次记账挂起期间触发 CHAT_CHANGED -> 立即清进度态、中止第 2/3 次重试、不删新聊天草稿也不覆写新聊天 keepingFloor
  const keeperAttempt1 = deferred();
  let keeperCallCount = 0;
  let h;
  h = await createOpeningHarness(t, {
    generateOpeningImpl: async () => '一段用于测试切聊作废的开场正文。',
    bookkeepOpeningImpl: async (baseState, greeting, {isCurrent} = {}) => {
      const keeper = createBookkeeper({protocol: h.protocol, catalog: h.catalog, decl: h.decl});
      const check = typeof isCurrent === 'function' ? isCurrent : () => true;
      const originChat = h.getChatId();
      h.session.keepingFloor = 0;
      try {
        const loop = await runKeeperLoop({
          keeper,
          base: baseState,
          input: '',
          narration: greeting,
          config: {方式: '同一模型', 应答格式: '提示词'},
          attempts: 3,
          isCurrent: check,
          call: async () => {
            keeperCallCount += 1;
            if (keeperCallCount === 1) {
              await keeperAttempt1.promise;
              return '非 JSON 输出，若未中止则会触发第 2 次重试';
            }
            throw new Error('不应触发第 2 次记账重试');
          },
        });
        if (loop.stale) return {stale: true};
        return buildKeepRecord({base: baseState, loop, config: {方式: '同一模型', 应答格式: '提示词'}, debugging: false});
      } finally {
        if (h.session.keepingFloor === 0 && (check() || h.getChatId() === originChat)) h.session.keepingFloor = null;
      }
    },
  });

  const openA = h.openingFlow.open();
  await waitUntil(() => Boolean(h.getActiveModal()), '打开切聊作废测试弹窗');
  h.getOpenedModals().at(-1).draft.setGreetingMode('自动生成');
  assert.equal(await h.getActiveModal().close(1), true);
  await openA;
  await waitUntil(() => keeperCallCount === 1, '等待开局记账第 1 次调用进入挂起');
  assert.equal(h.session.openingSubmitting?.phase, 'bookkeeping');
  assert.match(h.host.floors.get(0).text(), /正在开局记账…/);

  // 切换到新聊天并保存新聊天的草稿，模拟新聊天正在记账第 4 楼
  h.setChatId('chat-beta');
  h.setChat([{message_id: 0, role: 'assistant', message: '【新聊天封面】', swipe_id: 0, data: {}}]);
  const chatChangedPromise = h.host.emit('chat_id_changed');
  assert.equal(h.session.openingSubmitting, null, 'CHAT_CHANGED 必须同步立即清除 openingSubmitting');
  assert.doesNotMatch(h.host.floors.get(0).text(), /正在开局记账…/, 'CHAT_CHANGED 必须立即清除进度态');

  await h.openingStorage.saveDraft({格式: 1, 开场提示: '新聊天的草稿'});
  h.session.keepingFloor = 4;

  // 放行旧记账调用：runKeeperLoop 应检测到 stale 立即中止，绝不发起第 2 次调用，绝不清空新聊天 keepingFloor 或草稿
  keeperAttempt1.resolve();
  await chatChangedPromise;
  await h.flushQueue();
  assert.equal(keeperCallCount, 1, '切聊作废后必须立即中止 runKeeperLoop 后续重试');
  assert.equal(h.getStoreWrites(), 0, '作废任务不得写入任何楼层记录');
  assert.equal(h.openingStorage.loadDraft()?.开场提示, '新聊天的草稿', '作废任务不得误删新聊天草稿');
  assert.equal(h.getChat()[0].message, '【新聊天封面】', '新聊天封面不得被作废任务覆写');

  // 场景 B：generateOpening 在途时触发 MESSAGE_DELETED -> 立即清进度态，旧生成结束时零写入、零弹错
  const genDelDef = deferred();
  const hDel = await createOpeningHarness(t, {
    generateOpeningImpl: async () => genDelDef.promise,
  });
  const openB = hDel.openingFlow.open();
  await waitUntil(() => Boolean(hDel.getActiveModal()), '打开删楼作废测试弹窗');
  hDel.getOpenedModals().at(-1).draft.setGreetingMode('自动生成');
  assert.equal(await hDel.getActiveModal().close(1), true);
  await openB;
  await waitUntil(() => hDel.getGenerateCalls() === 1, '等待删楼作废用例生成挂起');
  assert.match(hDel.host.floors.get(0).text(), /正在生成开场白…/);

  const errToastsBefore = hDel.host.toasts.filter(item => item.level === 'error').length;
  hDel.setChat([]);
  const delPromise = hDel.host.emit('message_deleted', 0);
  assert.equal(hDel.session.openingSubmitting, null, 'MESSAGE_DELETED 必须同步立即清除 openingSubmitting');
  genDelDef.reject(new Error('旧任务失败不应弹错'));
  await delPromise;
  await hDel.flushQueue();
  assert.equal(hDel.getStoreWrites(), 0);
  assert.equal(hDel.getBookkeepCalls(), 0, '删楼作废后不得再进入记账阶段');
  assert.equal(hDel.host.toasts.filter(item => item.level === 'error').length, errToastsBefore, '作废旧任务失败不得弹错提示');
});

test('YG-FIX-10-A4：stringifyYaml 兼容、pack→unpack 长字体栈主题单行不折行与 theme-tool 跨行单/双引号完整闭环', async t => {
  // 1) stringifyYaml 不传选项时与原版 yaml.stringify 完全一致；传 {lineWidth: 0} 禁用折行
  const longFontStack = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Georgia, serif';
  assert.ok(longFontStack.length > 100, '测试字体栈应超过 100 字符');
  const sampleObj = {
    id: 'test-font-theme',
    tokens: {
      '--ygg-font-prose': longFontStack,
      '--ygg-accent': '#6b4fa3',
    },
  };
  assert.equal(stringifyYaml(sampleObj), rawYamlStringify(sampleObj), 'stringifyYaml 不传选项时必须与原版 100% 等价');
  const unwrapped = stringifyYaml(sampleObj, {lineWidth: 0});
  const proseLine = unwrapped.split('\n').find(line => line.includes('--ygg-font-prose:'));
  assert.ok(proseLine && proseLine.includes('Georgia, serif'), 'lineWidth: 0 时长字体栈必须保持单行不折行');

  // 2) pack → unpack → theme-tool validate 完整闭环（使用 test/fixtures/雾港 内存/临时副本 + 合成主题）
  const tmpRepo = await createTempPackRepo(t, 'ygg-fix10-pack-');
  const srcProj = path.join(tmpRepo, 'proj-long-font');
  await fs.cp(path.join(project, 'test/fixtures/雾港'), srcProj, {recursive: true});
  await fs.mkdir(path.join(srcProj, '外观'), {recursive: true});
  await fs.writeFile(path.join(srcProj, '外观/主题.yaml'), [
    'id: harbor-serif',
    'name: 雾港衬线',
    'description: 含超百字符单引号字体栈的合成验证主题。',
    'default: true',
    'base: classic',
    'tokens:',
    `  --ygg-font-prose: '${longFontStack}'`,
    `  --ygg-font-ui: '${longFontStack}'`,
    '  --ygg-accent: "#3d6b8e"',
    'layout:',
    '  每楼形态: card',
    '  正文美化: true',
    '  对白高亮: true',
    '  首行缩进: true',
    '',
  ].join('\n'), 'utf8');
  await fs.writeFile(path.join(srcProj, '外观/样式.css'),
    '.ygg-prose-host[data-ygg-theme="harbor-serif"] p { font-family: var(--ygg-font-prose); }\n', 'utf8');

  const packed = await packCard({
    projectDir: srcProj,
    faceFile: path.join(srcProj, '卡面.yaml'),
    repo: tmpRepo,
    adapterDir: path.join(tmpRepo, 'adapter'),
    stdout: {write() {}},
    stderr: {write() {}},
  });
  const unpackOut = path.join(tmpRepo, 'unpacked-harbor');
  const unpacked = await unpackCard(packed.cardFile, unpackOut);
  assert.equal(unpacked.主题数, 1);

  const unpackedThemeYaml = await fs.readFile(path.join(unpackOut, '外观/主题.yaml'), 'utf8');
  const unpackedFontLine = unpackedThemeYaml.split('\n').find(line => line.includes('--ygg-font-prose:'));
  assert.ok(unpackedFontLine && unpackedFontLine.includes('Georgia, serif'), 'ygg unpack 还原的 主题.yaml 长字体栈必须保持单行无 80 列折行');

  const valResult = await validateThemesDir(unpackOut);
  assert.equal(valResult.ok, true, valResult.errors.join('\n'));
  assert.equal(valResult.themes[0].tokens['--ygg-font-prose'], longFontStack);

  const cliVal = await execFileAsync(process.execPath, [THEME_TOOL, 'validate', unpackOut, '--json'], {cwd: tmpRepo});
  const cliJson = JSON.parse(cliVal.stdout);
  assert.equal(cliJson.ok, true);
  assert.equal(cliJson.themeCount, 1);

  // 3) 直接构造手工 80 列折行的跨行单引号与跨行双引号 主题.yaml（含 ''、\"、\\ 转义与行尾注释）
  const multilineYaml = [
    'id: wrapped-quotes',
    'name: "折行 \\"引号\\" 测试"',
    'description: \'第一行含 \'\'单引号\'\' 转义',
    '  与第二行拼接说明\' # 闭合后行尾注释',
    'base: modern',
    'tokens:',
    '  --ygg-font-prose: \'"Noto Serif SC", "Source Han Serif SC", "Songti SC",',
    '    "PingFang SC", "Hiragino Sans GB", Georgia, serif\' # 字体栈注释',
    '  --ygg-font-ui: "\\"PingFang SC\\", \\"Microsoft YaHei\\",',
    '    \\"Noto Sans SC\\", sans-serif" # 双引号跨行注释',
    '  --ygg-shadow: "0 1px 2px rgba(0,0,0,0.12),\\',
    '    0 4px 10px rgba(0,0,0,0.18)"',
    '  --ygg-accent: "#5a7ea6"',
    '',
  ].join('\n');

  const parsedMulti = parseThemeYaml(multilineYaml);
  assert.equal(parsedMulti.id, 'wrapped-quotes');
  assert.equal(parsedMulti.name, '折行 "引号" 测试');
  assert.equal(parsedMulti.description, "第一行含 '单引号' 转义 与第二行拼接说明");
  assert.equal(parsedMulti.tokens['--ygg-font-prose'], '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "PingFang SC", "Hiragino Sans GB", Georgia, serif');
  assert.equal(parsedMulti.tokens['--ygg-font-ui'], '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif');
  assert.equal(parsedMulti.tokens['--ygg-shadow'], '0 1px 2px rgba(0,0,0,0.12),0 4px 10px rgba(0,0,0,0.18)');
  assert.equal(parsedMulti.tokens['--ygg-accent'], '#5a7ea6');

  const wrappedProj = path.join(tmpRepo, 'wrapped-proj');
  await fs.mkdir(path.join(wrappedProj, '外观'), {recursive: true});
  await fs.writeFile(path.join(wrappedProj, '外观/主题.yaml'), multilineYaml, 'utf8');
  const wrappedCli = await execFileAsync(process.execPath, [THEME_TOOL, 'validate', wrappedProj, '--json'], {cwd: tmpRepo});
  assert.equal(JSON.parse(wrappedCli.stdout).ok, true);

  // 4) 未闭合跨行单/双引号（EOF 与缩进回退）、制表符与重复键仍明确报错
  assert.throws(() => parseThemeYaml("id: bad-single\nname: '未闭合\n  第二行仍未闭合\n"), /单引号字符串未闭合/u);
  assert.throws(() => parseThemeYaml("id: bad-single-dedent\ntokens:\n  --ygg-font-prose: '未闭合\n    第二行\n  --ygg-accent: '#fff'\n"), /单引号字符串未闭合/u);
  assert.throws(() => parseThemeYaml('id: bad-double\nname: "未闭合\n  第二行 \\"转义\\"\n'), /双引号字符串未闭合/u);
  assert.throws(() => parseThemeYaml('id: bad-double-dedent\ntokens:\n  --ygg-font-ui: "未闭合\n    第二行\n  --ygg-accent: "#fff"\n'), /双引号字符串未闭合/u);
  assert.throws(() => parseThemeYaml("id: bad-tab\nname: '第一行\n\t第二行'\n"), /制表符/u);
  assert.throws(() => parseThemeYaml("id: dup-key\nname: 甲\nname: 乙\n"), /重复键/u);
});

test('YG-FIX-10-A2/A3：openingStatusNode 三态渲染（待开局 / 提交进行中 / 失败回退）极简 DOM 桩兼容', t => {
  const host = setupMockHost(t);

  const pending = openingStatusNode({open: () => {}, reason: '请先打开开局并确认。'});
  assert.match(pending.text(), /尚未开局/);
  assert.ok(host.find(pending, el => el.tag === '<button>' && el.value === '打开开局'));

  const genNode = openingStatusNode({open: () => {}, submitting: {token: 1, phase: 'generating', mode: '自动生成'}});
  assert.match(genNode.text(), /正在生成开场白…/);
  assert.ok(host.find(genNode, el => el.classes.includes('ygg-pulse')));
  assert.equal(host.find(genNode, el => el.tag === '<button>'), undefined, '提交进行中不得渲染按钮');

  const keepNode = openingStatusNode({open: () => {}, submitting: {token: 1, phase: 'bookkeeping', mode: '手写'}});
  assert.match(keepNode.text(), /正在开局记账…/);
  assert.ok(host.find(keepNode, el => el.classes.includes('ygg-pulse')));
  assert.equal(host.find(keepNode, el => el.tag === '<button>'), undefined);

  let clicked = 0;
  const failNode = openingStatusNode({open: () => { clicked += 1; }, reason: '生成开场白失败（模拟 502）', failed: true});
  assert.ok(failNode.classes.includes('ygg-opening-failed'));
  assert.match(failNode.text(), /生成开场白失败（模拟 502）/);
  const btn = host.find(failNode, el => el.tag === '<button>' && el.value === '重新设置开局');
  assert.ok(btn);
  btn.handlers.click({preventDefault() {}});
  assert.equal(clicked, 1);
});

test('YG-FIX-10-v2-A3：同聊记账中止清理 keepingFloor、切聊不误清新聊 keepingFloor 及再次提交清空旧 session.last', async t => {
  // 1) 同聊内封面修改导致 bookkeepOpening 失效中止 -> keepingFloor 归 null，随后改用「预设」开局正常渲染第 0 楼与后续楼层卡（绝不卡「记账中…」）
  const keepCoverDef = deferred();
  let hCover;
  hCover = await createOpeningHarness(t, {
    bookkeepOpeningImpl: async (baseState, _greeting, {isCurrent} = {}) => {
      const check = typeof isCurrent === 'function' ? isCurrent : () => true;
      const originChat = hCover.getChatId();
      hCover.session.keepingFloor = 0;
      hCover.status.renderFloors();
      try {
        await keepCoverDef.promise;
        if (!check()) return {stale: true};
        return {
          本局: structuredClone(baseState),
          命令: [],
          失败: [],
          已写入: [],
          记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
        };
      } finally {
        if (hCover.session.keepingFloor === 0 && (check() || hCover.getChatId() === originChat)) {
          hCover.session.keepingFloor = null;
        }
      }
    },
  });

  const openCover = hCover.openingFlow.open();
  await waitUntil(() => Boolean(hCover.getActiveModal()), '打开同聊封面改动用例弹窗');
  hCover.getOpenedModals().at(-1).draft.setGreetingMode('手写');
  hCover.getOpenedModals().at(-1).draft.setCustomGreeting('即将被封面改动中止的手写正文。');
  assert.equal(await hCover.getActiveModal().close(1), true);
  await openCover;
  await waitUntil(() => hCover.session.keepingFloor === 0, '等待手写开局进入 bookkeepOpening');

  // 同一聊天内修改第 0 楼封面使 checkCurrent() 失效，放行旧记账
  hCover.getChat()[0].message = '【用户手动改动后的新封面】';
  keepCoverDef.resolve();
  await hCover.flushQueue();
  assert.equal(hCover.session.openingSubmitting, null, '封面改动中止后应清除 openingSubmitting');
  assert.equal(hCover.session.keepingFloor, null, '同聊封面改动中止旧记账后 session.keepingFloor 必须归 null');

  // 随后同一聊天改用「预设」开局并追加第 1/2 楼，验证第 0 楼与第 2 楼卡片均正常渲染，不卡「记账中…」
  const openPreset = hCover.openingFlow.open();
  await waitUntil(() => Boolean(hCover.getActiveModal()), '重新打开开局弹窗改用预设');
  hCover.getOpenedModals().at(-1).draft.setGreetingMode('预设');
  assert.equal(await hCover.getActiveModal().close(1), true, '随后改用预设模式开局应原地成功');
  await openPreset;
  assert.equal(hCover.session.keepingFloor, null);
  assert.equal(hCover.session.openingPending, false);
  const floor0Rec = hCover.getChat()[0].data.世界树;
  hCover.getChat().push(
    {message_id: 1, role: 'user', message: '我推门望向海面。', swipe_id: 0, data: {}},
    {message_id: 2, role: 'assistant', message: '远方雾气渐散。', swipe_id: 0, data: {世界树: structuredClone(floor0Rec)}},
  );
  hCover.status.renderFloors();
  assert.ok(hCover.host.floors.get(0), '预设开局后第 0 楼应渲染记录卡');
  assert.doesNotMatch(hCover.host.floors.get(0).text(), /记账中…/, '第 0 楼绝不得卡在记账中');
  assert.match(hCover.host.floors.get(0).text(), /开局已落盘/);
  assert.ok(hCover.host.floors.get(2), '第 0 楼正常后不得遮挡后续第 2 楼记录卡');
  assert.doesNotMatch(hCover.host.floors.get(2).text(), /记账中…/);

  // 2) 同聊内 bookkeepOpening 在途触发 MESSAGE_DELETED -> 同步立清 keepingFloor 且退出后仍为 null
  const keepDelDef = deferred();
  let hDel;
  hDel = await createOpeningHarness(t, {
    bookkeepOpeningImpl: async (baseState, _greeting, {isCurrent} = {}) => {
      const check = typeof isCurrent === 'function' ? isCurrent : () => true;
      const originChat = hDel.getChatId();
      hDel.session.keepingFloor = 0;
      try {
        await keepDelDef.promise;
        if (!check()) return {stale: true};
        return {
          本局: structuredClone(baseState), 命令: [], 失败: [], 已写入: [],
          记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
        };
      } finally {
        if (hDel.session.keepingFloor === 0 && (check() || hDel.getChatId() === originChat)) {
          hDel.session.keepingFloor = null;
        }
      }
    },
  });
  const openDel = hDel.openingFlow.open();
  await waitUntil(() => Boolean(hDel.getActiveModal()), '打开同聊删楼清理 keepingFloor 弹窗');
  hDel.getOpenedModals().at(-1).draft.setGreetingMode('手写');
  hDel.getOpenedModals().at(-1).draft.setCustomGreeting('即将被删楼中止的手写正文。');
  assert.equal(await hDel.getActiveModal().close(1), true);
  await openDel;
  await waitUntil(() => hDel.session.keepingFloor === 0, '等待删楼用例进入 bookkeepOpening');

  hDel.setChat([]);
  const delPromise = hDel.host.emit('message_deleted', 0);
  assert.equal(hDel.session.keepingFloor, null, 'MESSAGE_DELETED 时若原在开局提交中应同步清空 keepingFloor');
  keepDelDef.resolve();
  await delPromise;
  await hDel.flushQueue();
  assert.equal(hDel.session.keepingFloor, null, '旧记账退出后 keepingFloor 应保持 null');

  // 3) 跨聊保护：CHAT_CHANGED 切往新聊天且新聊天 keepingFloor = 4 或 keepingFloor = 0 时，旧聊天 bookkeepOpening 退出绝不误清新聊 keepingFloor
  for (const newChatKeepingFloor of [4, 0]) {
    const keepCrossDef = deferred();
    let hCross;
    hCross = await createOpeningHarness(t, {
      bookkeepOpeningImpl: async (baseState, _greeting, {isCurrent} = {}) => {
        const check = typeof isCurrent === 'function' ? isCurrent : () => true;
        const originChat = hCross.getChatId();
        hCross.session.keepingFloor = 0;
        try {
          await keepCrossDef.promise;
          if (!check()) return {stale: true};
          return {
            本局: structuredClone(baseState), 命令: [], 失败: [], 已写入: [],
            记账: {方式: '同一模型', 应答格式: '提示词', 状态: '成功', 尝试次数: 1},
          };
        } finally {
          if (hCross.session.keepingFloor === 0 && (check() || hCross.getChatId() === originChat)) {
            hCross.session.keepingFloor = null;
          }
        }
      },
    });
    const openCross = hCross.openingFlow.open();
    await waitUntil(() => Boolean(hCross.getActiveModal()), '打开跨聊保护测试弹窗');
    hCross.getOpenedModals().at(-1).draft.setGreetingMode('手写');
    hCross.getOpenedModals().at(-1).draft.setCustomGreeting('旧聊手写正文。');
    assert.equal(await hCross.getActiveModal().close(1), true);
    await openCross;
    await waitUntil(() => hCross.session.keepingFloor === 0, '等待旧聊进入 bookkeepOpening');

    // 直接切换到新聊天，使旧聊天 chatId !== originChat，且新聊天正在记账第 newChatKeepingFloor 楼
    hCross.setChatId(`chat-new-${newChatKeepingFloor}`);
    hCross.session.openingSubmitting = null;
    hCross.session.openingSubmitToken += 1;
    hCross.session.keepingFloor = newChatKeepingFloor;

    keepCrossDef.resolve();
    await hCross.flushQueue();
    assert.equal(
      hCross.session.keepingFloor,
      newChatKeepingFloor,
      `切往新聊天（keepingFloor=${newChatKeepingFloor}）时旧聊天 bookkeepOpening 退出绝不得覆盖新聊天 keepingFloor`,
    );
  }

  // 4) 再次动态提交启动即清空旧 session.last：第 1 次失败写 session.last -> 第 2 次启动即清空 -> 第 2 次因封面变化静默退出后第 0 楼不再回显过期失败红卡
  let attemptIdx = 0;
  const secondGenDef = deferred();
  const hLast = await createOpeningHarness(t, {
    generateOpeningImpl: async () => {
      attemptIdx += 1;
      if (attemptIdx === 1) throw new Error('第一次过期失败原因XYZ');
      return secondGenDef.promise;
    },
  });

  // 第 1 次失败
  const openFirst = hLast.openingFlow.open();
  await waitUntil(() => Boolean(hLast.getActiveModal()), '打开第 1 次动态开局弹窗');
  hLast.getOpenedModals().at(-1).draft.setGreetingMode('自动生成');
  assert.equal(await hLast.getActiveModal().close(1), true);
  await openFirst;
  await waitUntil(() => hLast.session.openingSubmitting === null, '等待第 1 次失败回退');
  assert.match(hLast.session.last?.error ?? '', /第一次过期失败原因XYZ/);
  assert.match(hLast.host.floors.get(0).text(), /第一次过期失败原因XYZ/);

  // 第 2 次启动即清空旧 session.last
  const openSecond = hLast.openingFlow.open();
  await waitUntil(() => Boolean(hLast.getActiveModal()), '打开第 2 次动态开局弹窗');
  assert.equal(await hLast.getActiveModal().close(1), true);
  await openSecond;
  assert.equal(hLast.session.last, null, '第 2 次动态提交启动时必须立即清空旧 session.last');
  await waitUntil(() => attemptIdx === 2, '等待第 2 次生成请求挂起');

  // 封面变化令第 2 次静默退出 -> 第 0 楼不得重新回显第 1 次的过期失败红卡
  hLast.getChat()[0].message = '【被用户改动的封面】';
  secondGenDef.resolve('将因封面变动静默丢弃的文本。');
  await hLast.flushQueue();
  assert.equal(hLast.session.openingSubmitting, null);
  assert.equal(hLast.session.last, null);
  const floorAfterAbort = hLast.host.floors.get(0);
  assert.ok(!floorAfterAbort.classes.includes('ygg-opening-failed'), '静默退出后不得再显示过期失败红卡样式');
  assert.doesNotMatch(floorAfterAbort.text(), /第一次过期失败原因XYZ/, '静默退出后第 0 楼不得回显前一次过期失败原因');
  assert.match(floorAfterAbort.text(), /打开开局/);
});
