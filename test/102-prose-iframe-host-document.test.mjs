import {test, assert} from './helpers.mjs';
import {resolveAppearance} from '../adapter/themes.mjs';
import {
  resolveHostDocument, installStyle, applyProseAppearance, createStatusView,
} from '../adapter/ui.mjs';

function saveGlobals(t, keys) {
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });
}

function createMiniDocument(label = 'doc') {
  class MiniNode {
    constructor(nodeType, ownerDocument) {
      this.nodeType = nodeType;
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.childNodes = [];
    }
    get firstChild() { return this.childNodes[0] ?? null; }
    appendChild(child) {
      if (child.nodeType === 11) {
        while (child.firstChild) this.appendChild(child.firstChild);
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.nodeType === 11) {
        while (child.firstChild) this.insertBefore(child.firstChild, ref);
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      const idx = ref ? this.childNodes.indexOf(ref) : -1;
      child.parentNode = this;
      if (idx === -1) this.childNodes.push(child);
      else this.childNodes.splice(idx, 0, child);
      return child;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) this.childNodes.splice(idx, 1);
      child.parentNode = null;
      return child;
    }
    replaceChild(next, old) {
      this.insertBefore(next, old);
      return this.removeChild(old);
    }
    normalize() {
      for (let i = 0; i < this.childNodes.length; i++) {
        const cur = this.childNodes[i];
        if (cur.nodeType === 3) {
          while (i + 1 < this.childNodes.length && this.childNodes[i + 1].nodeType === 3) {
            cur.nodeValue += this.childNodes[i + 1].nodeValue;
            this.removeChild(this.childNodes[i + 1]);
          }
        } else if (cur.nodeType === 1) {
          cur.normalize();
        }
      }
    }
    get textContent() {
      if (this.nodeType === 3) return this.nodeValue;
      return this.childNodes.map(c => c.textContent).join('');
    }
    set textContent(v) {
      if (this.nodeType === 3) { this.nodeValue = String(v); return; }
      this.childNodes = [];
      if (v) this.appendChild(this.ownerDocument.createTextNode(String(v)));
    }
  }

  class MiniText extends MiniNode {
    constructor(value, doc) { super(3, doc); this.nodeValue = String(value); }
  }

  class MiniFragment extends MiniNode {
    constructor(doc) { super(11, doc); }
  }

  function hasAncestor(el, pred) {
    let cur = el.parentNode;
    while (cur && cur.nodeType === 1) {
      if (pred(cur)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function matchesSingle(el, selector) {
    const s = selector.trim();
    if (s === '.ygg-dialogue[data-ygg-enhanced="1"]') {
      return el.classList.contains('ygg-dialogue') && el.getAttribute('data-ygg-enhanced') === '1';
    }
    if (s === '.ygg-panel[data-ygg-theme]') {
      return el.classList.contains('ygg-panel') && el.getAttribute('data-ygg-theme') !== null;
    }
    if (s === '.ygg-floor[data-ygg-theme]') {
      return el.classList.contains('ygg-floor') && el.getAttribute('data-ygg-theme') !== null;
    }
    if (s === '.ygg-prose-target') {
      return el.classList.contains('ygg-prose-target');
    }
    if (s === '#chat .mes[is_user="false"] .mes_text') {
      if (!el.classList.contains('mes_text')) return false;
      let cur = el.parentNode;
      let mesEl = null;
      while (cur && cur.nodeType === 1) {
        if (cur.classList.contains('mes') && cur.getAttribute('is_user') === 'false') {
          mesEl = cur;
          break;
        }
        cur = cur.parentNode;
      }
      if (!mesEl) return false;
      return hasAncestor(mesEl, anc => anc.getAttribute('id') === 'chat');
    }
    if (s === '#chat') return el.getAttribute('id') === 'chat';
    if (s === 'body') return el.tagName === 'BODY';
    if (s === 'head') return el.tagName === 'HEAD';
    return false;
  }

  function queryInside(root, selector) {
    const parts = selector.split(',').map(p => p.trim()).filter(Boolean);
    const out = [];
    const walk = node => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (parts.some(part => matchesSingle(child, part))) out.push(child);
          walk(child);
        }
      }
    };
    walk(root);
    return out;
  }

  class MiniElement extends MiniNode {
    constructor(tag, doc) {
      super(1, doc);
      this.tagName = tag.toUpperCase();
      this.attrs = {};
      this._classes = new Set();
      this.classList = {
        add: (...names) => names.forEach(n => this._classes.add(n)),
        remove: (...names) => names.forEach(n => this._classes.delete(n)),
        contains: name => this._classes.has(name),
      };
    }
    get className() { return [...this._classes].join(' '); }
    set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    querySelectorAll(selector) { return queryInside(this, selector); }
  }

  const doc = {
    label,
    documentElement: null,
    head: null,
    body: null,
    createElement: tag => new MiniElement(tag, doc),
    createTextNode: text => new MiniText(text, doc),
    createDocumentFragment: () => new MiniFragment(doc),
    querySelectorAll: selector => queryInside(doc.documentElement, selector),
    createTreeWalker(root, whatToShow) {
      const nodes = [];
      const walk = n => {
        for (const child of n.childNodes) {
          if (whatToShow === 4 && child.nodeType === 3) nodes.push(child);
          if (child.childNodes?.length) walk(child);
        }
      };
      walk(root);
      let idx = -1;
      return {nextNode: () => (++idx < nodes.length ? nodes[idx] : null)};
    },
  };
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

function makeHostScene(hostDoc) {
  const chat = hostDoc.createElement('div');
  chat.setAttribute('id', 'chat');
  hostDoc.body.appendChild(chat);

  const assistMes = hostDoc.createElement('div');
  assistMes.className = 'mes';
  assistMes.setAttribute('is_user', 'false');
  const mesText = hostDoc.createElement('div');
  mesText.className = 'mes_text';
  const p = hostDoc.createElement('p');
  p.appendChild(hostDoc.createTextNode('夜风拂过石廊，守望者低声道：「灯火不可熄灭。」'));
  const code = hostDoc.createElement('code');
  code.textContent = '「保留代码内引号」';
  p.appendChild(code);
  mesText.appendChild(p);
  assistMes.appendChild(mesText);
  chat.appendChild(assistMes);

  const userMes = hostDoc.createElement('div');
  userMes.className = 'mes';
  userMes.setAttribute('is_user', 'true');
  const userText = hostDoc.createElement('div');
  userText.className = 'mes_text';
  const up = hostDoc.createElement('p');
  up.appendChild(hostDoc.createTextNode('「用户对白不应被美化。」'));
  userText.appendChild(up);
  userMes.appendChild(userText);
  chat.appendChild(userMes);

  const panel = hostDoc.createElement('div');
  panel.className = 'ygg-panel';
  panel.setAttribute('data-ygg-theme', 'modern');
  hostDoc.body.appendChild(panel);

  const floor = hostDoc.createElement('div');
  floor.className = 'ygg-floor';
  floor.setAttribute('data-ygg-theme', 'modern');
  chat.appendChild(floor);

  return {chat, assistMes, mesText, userText, panel, floor, originalText: mesText.textContent};
}

function makeJqBridge(hostDoc, {
  exposeOwnerDocument = true,
  exposeChat = true,
  exposeBody = true,
  exposeHead = true,
  collectionStyle = 'toArray',
} = {}) {
  const headStyles = [];
  const floorMounts = [];
  const makeNode = tag => {
    const self = {tag, children: [], value: '', classes: [], handlers: {}, field: undefined, properties: {}, attrs: {}, shown: true};
    return Object.assign(self, {
      css: () => self,
      attr: (k, v) => {
        if (typeof k === 'object') Object.assign(self.attrs, k);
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
      text: v => v === undefined
        ? [self.value, ...self.children.map(c => c.text())].filter(Boolean).join('\n')
        : (self.value = v, self),
    });
  };

  const wrapEl = el => {
    if (!el) return {length: 0, append: () => {}, remove: () => {}};
    const base = {
      length: 1,
      append: (...items) => {
        const flat = items.flat(Infinity).filter(Boolean);
        if (el === hostDoc.head) headStyles.push(...flat);
        else floorMounts.push(...flat);
        return base;
      },
      remove: () => base,
    };
    if (exposeOwnerDocument) base[0] = el;
    else base[0] = {tagName: el.tagName};
    return base;
  };

  const $ = selector => {
    if (selector === '#chat') {
      const chatEl = exposeChat ? hostDoc.querySelectorAll('#chat')[0] : null;
      return wrapEl(chatEl);
    }
    if (selector === 'body') {
      return wrapEl(exposeBody ? hostDoc.body : null);
    }
    if (selector === 'head') {
      return wrapEl(exposeHead ? hostDoc.head : null);
    }
    if (selector === '#chat .ygg-floor') {
      return {remove: () => { floorMounts.length = 0; }};
    }
    if (selector === '#chat .mes[is_user="false"] .mes_text, .ygg-prose-target') {
      const found = hostDoc.querySelectorAll(selector);
      if (collectionStyle === 'toArray') {
        return {length: found.length, toArray: () => [...found, {notAnElement: true}]};
      }
      const list = {length: found.length + 1};
      found.forEach((el, i) => { list[i] = el; });
      list[found.length] = {notAnElement: true};
      return list;
    }
    if (typeof selector === 'string' && selector.startsWith('#')) {
      return {
        remove: () => {
          const id = selector.slice(1);
          for (let i = headStyles.length - 1; i >= 0; i--) {
            if (headStyles[i]?.attrs?.id === id) headStyles.splice(i, 1);
          }
        },
      };
    }
    return makeNode(selector);
  };

  return {$, headStyles, floorMounts};
}

test('YG-FIX-12-A2：resolveHostDocument 优先级（#chat/body/head → 同源 parent.document → 回退 document）与跨域/极简桩兜底', t => {
  saveGlobals(t, ['$', 'document', 'parent']);

  const iframeDoc = createMiniDocument('iframe');
  const hostDoc = createMiniDocument('host');
  makeHostScene(hostDoc);

  // 1a) iframe 内 document 为空，且 $ 指向含 #chat 的宿主文档 -> 命中 hostDoc
  globalThis.document = iframeDoc;
  delete globalThis.parent;
  globalThis.$ = makeJqBridge(hostDoc).$;
  assert.equal(resolveHostDocument(), hostDoc, '应经 $("#chat")[0].ownerDocument 精确返回宿主文档');

  // 1b) 启动早期尚无 #chat，仅存在 body -> 命中 hostDoc
  globalThis.$ = makeJqBridge(hostDoc, {exposeChat: false, exposeBody: true, exposeHead: true}).$;
  assert.equal(resolveHostDocument(), hostDoc, '尚无 #chat 时应回落至 $("body")[0].ownerDocument');

  // 1c) 更早启动期尚无 #chat 与 body，仅存在 head -> 命中 hostDoc
  globalThis.$ = makeJqBridge(hostDoc, {exposeChat: false, exposeBody: false, exposeHead: true}).$;
  assert.equal(resolveHostDocument(), hostDoc, '尚无 #chat 与 body 时应回落至 $("head")[0].ownerDocument');

  // 1d) 若 $ 返回非文档桩对象（缺少 querySelectorAll），须过滤并继续向后探测
  const badOwner = {notADocument: true};
  globalThis.$ = sel => sel === '#chat'
    ? [{ownerDocument: badOwner}]
    : (sel === 'head' ? [{ownerDocument: hostDoc}] : []);
  assert.equal(resolveHostDocument(), hostDoc, '缺少 querySelectorAll 的非文档桩对象必须被 isDocLike 过滤');

  // 2) $ 为极简测试桩（无 [0].ownerDocument）且同源 parent.document 可用 -> 返回 parent.document
  const parentDoc = createMiniDocument('parent');
  globalThis.$ = () => ({append: () => {}, remove: () => {}});
  globalThis.parent = {document: parentDoc};
  assert.equal(resolveHostDocument(), parentDoc, '极简 $ 桩下应回退至同源 parent.document');

  // 3) 访问 parent.document 抛出跨域 SecurityError -> 静默吞掉并回退 globalThis.document
  const crossOriginParent = {};
  Object.defineProperty(crossOriginParent, 'document', {
    get() {
      const err = new Error('Blocked a frame from accessing a cross-origin frame.');
      err.name = 'SecurityError';
      throw err;
    },
  });
  globalThis.parent = crossOriginParent;
  assert.equal(resolveHostDocument(), iframeDoc, '跨域 SecurityError 必须静默回退至 globalThis.document');

  // 4) 无 parent（或 parent === globalThis）且 $ 为极简桩 -> 回退 globalThis.document
  delete globalThis.parent;
  assert.equal(resolveHostDocument(), iframeDoc, '无 parent 且极简 $ 桩时应回退 globalThis.document');
  globalThis.parent = globalThis;
  assert.equal(resolveHostDocument(), iframeDoc, 'parent === globalThis 时应回退 globalThis.document');

  // 5) globalThis.document 缺失或无 querySelectorAll 时安全返回 null
  globalThis.document = {documentElement: {}};
  assert.equal(resolveHostDocument(), null);
  delete globalThis.document;
  assert.equal(resolveHostDocument(), null);
});

test('YG-FIX-12-A3：iframe 隔离下 installStyle 与 applyProseAppearance 完整闭环、jQuery 集合兜底与显式 root 隔离', t => {
  saveGlobals(t, ['$', 'document', 'parent']);

  const iframeDoc = createMiniDocument('iframe');
  iframeDoc.documentElement.setAttribute('data-ygg-theme', 'untouched');
  const iframePanel = iframeDoc.createElement('div');
  iframePanel.className = 'ygg-panel';
  iframePanel.setAttribute('data-ygg-theme', 'untouched');
  iframeDoc.body.appendChild(iframePanel);

  const hostDoc = createMiniDocument('host');
  const {mesText, userText, panel, floor, originalText} = makeHostScene(hostDoc);

  globalThis.document = iframeDoc;
  delete globalThis.parent;
  globalThis.$ = makeJqBridge(hostDoc).$;

  // 1) installStyle 更新 hostDoc.documentElement 与 hostDoc 内 .ygg-panel/.ygg-floor，iframeDoc 零触碰
  installStyle({主题: 'classic', 正文美化: true, 对白高亮: true, 首行缩进: true});
  assert.equal(hostDoc.documentElement.getAttribute('data-ygg-theme'), 'classic');
  assert.equal(panel.getAttribute('data-ygg-theme'), 'classic');
  assert.equal(floor.getAttribute('data-ygg-theme'), 'classic');
  assert.equal(iframeDoc.documentElement.getAttribute('data-ygg-theme'), 'untouched', '不得改写空 iframe 的 documentElement');
  assert.equal(iframePanel.getAttribute('data-ygg-theme'), 'untouched', '不得改写空 iframe 内的面板属性');

  // 2) applyProseAppearance（不传 root）命中 hostDoc 助手楼，包裹对白且跳过 <code>，不误伤用户楼
  const onAppearance = resolveAppearance({主题: 'classic', 正文美化: true, 对白高亮: true, 首行缩进: true}, []);
  const onRes = applyProseAppearance(onAppearance);
  assert.equal(onRes.touched, 1);
  assert.equal(mesText.classList.contains('ygg-prose-host'), true);
  assert.equal(mesText.getAttribute('data-ygg-theme'), 'classic');
  assert.equal(mesText.getAttribute('data-ygg-indent'), 'true');
  assert.equal(mesText.getAttribute('data-ygg-dialogue'), 'true');
  const spans = mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]');
  assert.equal(spans.length, 1, '应仅包裹正文中的 1 处对白并跳过 <code>');
  assert.equal(spans[0].ownerDocument, hostDoc, '对白 span 必须由 hostDoc 创建');
  assert.equal(spans[0].textContent, '「灯火不可熄灭。」');
  assert.equal(mesText.textContent, originalText, '无损包裹后原文须逐字不变');
  assert.equal(userText.classList.contains('ygg-prose-host'), false, '不得触碰 is_user="true" 用户楼');

  // 3) 关闭 正文美化: false 后精确剥离 hostDoc 全部 .ygg-dialogue 与 .ygg-prose-host / data-ygg-*
  const offAppearance = resolveAppearance({主题: 'classic', 正文美化: false}, []);
  const offRes = applyProseAppearance(offAppearance);
  assert.equal(offRes.touched, 1);
  assert.equal(mesText.classList.contains('ygg-prose-host'), false);
  assert.equal(mesText.getAttribute('data-ygg-theme'), null);
  assert.equal(mesText.getAttribute('data-ygg-indent'), null);
  assert.equal(mesText.getAttribute('data-ygg-dialogue'), null);
  assert.equal(mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 0);
  assert.equal(mesText.textContent, originalText, '关闭正文美化后原文须逐字不变');

  // 4a) $ 遮蔽 ownerDocument 时（toArray 形态），jQuery 集合兜底仍能命中宿主 .mes_text 并过滤非元素桩
  globalThis.$ = makeJqBridge(hostDoc, {exposeOwnerDocument: false, collectionStyle: 'toArray'}).$;
  assert.equal(resolveHostDocument(), iframeDoc, 'ownerDocument 被遮蔽时 resolveHostDocument 回退空 iframeDoc');
  const fbToArrayOn = applyProseAppearance(onAppearance);
  assert.equal(fbToArrayOn.touched, 1, 'jQuery toArray 兜底应准确命中宿主 .mes_text');
  assert.equal(mesText.classList.contains('ygg-prose-host'), true);
  assert.equal(mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 1);

  // 4b) $ 遮蔽 ownerDocument 且无 toArray（仅 length + 下标形态）时，同样命中并支持关闭卸除
  globalThis.$ = makeJqBridge(hostDoc, {exposeOwnerDocument: false, collectionStyle: 'indexed'}).$;
  const fbIndexedOff = applyProseAppearance(offAppearance);
  assert.equal(fbIndexedOff.touched, 1, 'jQuery 下标兜底应准确卸除宿主 .mes_text 美化');
  assert.equal(mesText.classList.contains('ygg-prose-host'), false);
  assert.equal(mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 0);

  // 4c) 极简 $ 测试桩（无 toArray、无合法 DOM 元素）下安全返回 {touched: 0} 不崩溃
  globalThis.$ = () => ({length: 1, 0: {attr: () => {}}, remove: () => {}});
  assert.deepEqual(applyProseAppearance(onAppearance), {touched: 0});

  // 5) 显式传入 root 参数时仅操作该 root，绝不越界改写 hostDoc
  globalThis.$ = makeJqBridge(hostDoc).$;
  const previewDoc = createMiniDocument('preview');
  const previewRoot = previewDoc.createElement('div');
  const previewTarget = previewDoc.createElement('div');
  previewTarget.className = 'ygg-prose-target';
  previewTarget.appendChild(previewDoc.createTextNode('预览段落：「离线生效。」'));
  previewRoot.appendChild(previewTarget);

  const previewRes = applyProseAppearance(onAppearance, previewRoot);
  assert.equal(previewRes.touched, 1);
  assert.equal(previewTarget.classList.contains('ygg-prose-host'), true);
  assert.equal(previewTarget.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 1);
  assert.equal(mesText.classList.contains('ygg-prose-host'), false, '显式传 root 时不得越界改写 hostDoc');

  // 即使显式传入空 root，也不得回退触发 $ 改写 hostDoc
  const emptyRoot = previewDoc.createElement('div');
  assert.deepEqual(applyProseAppearance(onAppearance, emptyRoot), {touched: 0});
  assert.equal(mesText.classList.contains('ygg-prose-host'), false, '空 root 也不得越界触碰 hostDoc');
});

test('YG-FIX-12-A4：renderFloors 在 openingPending / upgrade / integrity 早退分支补调正文美化，permission 分支不触碰正文', t => {
  saveGlobals(t, ['$', 'document', 'parent', 'retrieveDisplayedMessage']);

  const iframeDoc = createMiniDocument('iframe');
  const hostDoc = createMiniDocument('host');
  const {mesText, originalText} = makeHostScene(hostDoc);
  const {$, floorMounts} = makeJqBridge(hostDoc);

  globalThis.document = iframeDoc;
  delete globalThis.parent;
  globalThis.$ = $;
  globalThis.retrieveDisplayedMessage = () => ({length: 0, after: () => {}});

  const fantasyAppearance = resolveAppearance({主题: 'fantasy', 正文美化: true, 对白高亮: true, 首行缩进: true}, []);
  const resetHostProse = () => {
    const off = resolveAppearance({主题: 'fantasy', 正文美化: false}, []);
    applyProseAppearance(off);
    assert.equal(mesText.classList.contains('ygg-prose-host'), false);
    assert.equal(mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 0);
  };

  const session = {
    permission: null,
    openingPending: false,
    openingSubmitting: null,
    upgrade: null,
    integrity: null,
    last: null,
    keepingFloor: null,
  };
  const status = createStatusView({
    session,
    injectId: 'ygg-test-inject',
    messages: () => [{message_id: 0, role: 'assistant', message: originalText}],
    chatId: () => 'chat-1',
    recordOf: () => null,
    checkRecord: () => false,
    floorOf: () => ({摘要: '', 详情: [], 失败: false, 调试: ''}),
    keeperSettings: () => ({每楼记录: true, 调试: false, 方式: '同一模型'}),
    openOpening: () => {},
    rekeepFor: () => null,
    repairFor: () => null,
    runUpgrade: () => {},
    getAppearance: () => fantasyAppearance,
  });

  // 1) openingPending 早退分支：挂载第 0 楼引导卡并同步应用正文美化与对白高亮
  resetHostProse();
  session.openingPending = true;
  status.renderFloors();
  assert.ok(floorMounts.some(n => n.classes?.includes('ygg-opening-guide')), '应挂载第 0 楼待开局引导卡');
  assert.equal(mesText.classList.contains('ygg-prose-host'), true, '待开局态第 0 楼开场白应已挂载 .ygg-prose-host');
  assert.equal(mesText.getAttribute('data-ygg-theme'), 'fantasy');
  assert.equal(mesText.getAttribute('data-ygg-dialogue'), 'true');
  const openingSpans = mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]');
  assert.equal(openingSpans.length, 1);
  assert.equal(openingSpans[0].ownerDocument, hostDoc);

  // 2) upgrade 早退分支：挂载待升级卡片并同步应用正文美化
  resetHostProse();
  session.openingPending = false;
  session.upgrade = {
    code: '运行清单.世界书哈希',
    说明: '世界书已增补更新',
    楼号: 0,
    新增角色组: ['新角色'],
    新增剧情标记: [],
    待升级楼号: [0],
  };
  status.renderFloors();
  assert.ok(floorMounts.some(n => n.classes?.includes('ygg-upgrade')), '应挂载待升级卡片');
  assert.equal(mesText.classList.contains('ygg-prose-host'), true, '待升级态应同步应用正文美化');
  assert.equal(mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 1);

  // 3) integrity 早退分支：挂载只读卡片并同步应用正文美化
  resetHostProse();
  session.upgrade = null;
  session.integrity = {
    code: '运行清单.版本不兼容',
    说明: '存档只读测试',
    楼号: 0,
    差异: ['示例差异'],
    差异总数: 1,
  };
  status.renderFloors();
  assert.ok(floorMounts.some(n => n.classes?.includes('ygg-blocked')), '应挂载只读卡片');
  assert.equal(mesText.classList.contains('ygg-prose-host'), true, '只读态应同步应用正文美化');
  assert.equal(mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 1);

  // 4) permission 权限不足早退分支：挂载权限卡片且严禁触碰宿主正文
  resetHostProse();
  session.integrity = null;
  session.permission = {code: '权限.脚本未启用', 说明: '脚本尚未获准'};
  status.renderFloors();
  assert.ok(floorMounts.some(n => n.classes?.includes('ygg-blocked')), '应挂载权限不足卡片');
  assert.equal(mesText.classList.contains('ygg-prose-host'), false, '权限不足分支不得挂载 .ygg-prose-host');
  assert.equal(mesText.getAttribute('data-ygg-theme'), null, '权限不足分支不得写入 data-ygg-theme');
  assert.equal(mesText.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]').length, 0, '权限不足分支不得包裹对白');
  assert.equal(mesText.textContent, originalText);
});
