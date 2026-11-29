import {test, assert, fs, path, project, example} from './helpers.mjs';
import {stripCommands, extractStoryText, extractUserText} from '../adapter/commands-parser.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';
import {ownershipOf, sha256Utf8} from '../adapter/records.mjs';
import {enhanceProseNode, clearProseEnhancements} from '../adapter/themes.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {applyCommands} from '../core/commands.mjs';
import {loadRouter, route} from '../core/router.mjs';

function createMiniDocument() {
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

  function matchesSelector(el, selector) {
    const s = selector.trim();
    if (s === '.ygg-dialogue') return el.classList.contains('ygg-dialogue');
    if (s === '.ygg-dialogue[data-ygg-enhanced="1"]') {
      return el.classList.contains('ygg-dialogue') && el.getAttribute('data-ygg-enhanced') === '1';
    }
    return false;
  }

  function queryInside(root, selector) {
    const out = [];
    const walk = node => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (matchesSelector(child, selector)) out.push(child);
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
    createElement: tag => new MiniElement(tag, doc),
    createTextNode: text => new MiniText(text, doc),
    createDocumentFragment: () => new MiniFragment(doc),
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
  return doc;
}

test('YG-COMPAT-01-A2：extractStoryText / extractUserText 逐字节保持、思考与辅助块剥离、容器剥壳与非空回退', () => {
  // 1) 纯正文、含 <命令> 正文、中文尖括号与未命中规则时与 stripCommands 逐字节一致
  const plain = '雾气漫过石阶。\n\n\n灯火微微晃动。';
  assert.equal(extractStoryText(plain), stripCommands(plain));
  assert.equal(extractStoryText(''), '');
  assert.equal(extractStoryText(null), '');
  assert.equal(extractStoryText(undefined), '');

  const withCmd = '海风拍打窗框。\n<命令>\n- 写场景:\n    当前地点:\n      地标: 灯塔\n      场景: 值守室\n</命令>';
  assert.equal(extractStoryText(withCmd), stripCommands(withCmd));

  const withCnAngle = '她皱眉说道：<这不对>，随后转身望向灯塔。\n\n\n仍保持原始空行。';
  assert.equal(extractStoryText(withCnAngle), stripCommands(withCnAngle));

  // 2) 成对思维链块（含大小写、属性、自定义前缀与嵌套）以及 prefill 孤立闭合思考块
  const pairedThink = [
    '<think>第一段内部推理</think>',
    '<THINKING mode="deep">第二段推理</THINKING>',
    '<thought>第三段构思</thought>',
    '<cot>链式步骤</cot>',
    '<reasoning>推理过程</reasoning>',
    '<think_custom~>自定义后缀思考</think_custom~>',
    '<report_state~>内部检查报告</report_state~>',
    '<scene_planning~>剧情规划草稿</scene_planning~>',
    '<details><summary>折叠思考</summary><think>嵌套思考</think>说明文字</details>',
    '海面归于平静，灯塔值守室亮起暖光。',
  ].join('\n\n');
  assert.equal(extractStoryText(pairedThink), '海面归于平静，灯塔值守室亮起暖光。');

  const orphanPrefill = '先核对人物心情与动作衔接，准备在结尾给出 <options> 引导。\n</think_custom~>\n\n雾色中传来一声清脆的铃响。\n<options>\n1. 开门查看\n</options>';
  assert.equal(extractStoryText(orphanPrefill), '雾色中传来一声清脆的铃响。');

  const orphanPlanning = '段落规划草稿，尚未闭合前导标签\n</arc_planning~>\n\n灯火映出石墙上的潮痕。';
  assert.equal(extractStoryText(orphanPlanning), '灯火映出石墙上的潮痕。');

  // 闭合标签后无正文时不误删，保持非空回退
  const orphanNoTail = '仅有思考文本而无正文\n</think_custom~>   ';
  assert.equal(extractStoryText(orphanNoTail), stripCommands(orphanNoTail));

  // 3) 各类成对非故事辅助块、HTML 注释与选项型 <small>（同时保留普通正文 <small>）
  const withNoiseBlocks = [
    '<!-- 内部模板注释 -->',
    '<Time>清晨 07:30</Time>',
    '<status>状态：平稳</status>',
    '<progress>章节进度 20%</progress>',
    '<summary>本轮摘要：抵达值守室</summary>',
    '<wlog>世界日志：远方海雾聚集</wlog>',
    '<memory_log>记忆日志：记录线索</memory_log>',
    '<affinity>好感 +1</affinity>',
    '<parallel_line>平行线：港口另一侧正在卸货</parallel_line>',
    '<background>背景补充说明</background>',
    '<tucao>场外吐槽</tucao>',
    '<danmu>弹幕飘过</danmu>',
    '<draft>草稿段落</draft>',
    '<current_event>当前事件栏</current_event>',
    '<htmlcontent><div>装饰面板</div></htmlcontent>',
    '<disclaimer>免责声明</disclaimer>',
    '<style>.card{color:red}</style>',
    '<script>console.log(1)</script>',
    '<guifan>规范核对</guifan>',
    '<os>内心旁白块</os>',
    '<fox>插件块</fox>',
    '<fox_panel>扩展卡片</fox_panel>',
    '<advice>行动建议</advice>',
    '<choices>A / B</choices>',
    '<options>1. 向北走\n2. 留在原地</options>',
    '真实故事段落一。<small>（他压低声音补了一句）</small>',
    '<small>1️⃣ 检查油灯\n2️⃣ 推门外出</small>',
    '<small>可选行动：\n1. 翻阅日志\n2. 询问守塔人</small>',
    '真实故事段落二。',
  ].join('\n\n\n');
  assert.equal(
    extractStoryText(withNoiseBlocks),
    '真实故事段落一。<small>（他压低声音补了一句）</small>\n\n真实故事段落二。',
  );

  // 普通 <small> 不触发清洗，原样逐字节返回
  const normalSmallOnly = '廊下风声很轻。<small>（远处传来潮声）</small>\n\n\n未改空行。';
  assert.equal(extractStoryText(normalSmallOnly), stripCommands(normalSmallOnly));

  // 4) 正文容器剥壳（保留内部故事文本）
  const wrappedStory = [
    '<think>构思中</think>',
    '<content class="story">',
    '<game><story_scene id="s1">灯油在玻璃罩内轻轻跳动。\n\n石阶外传来脚步声。</story_scene></game>',
    '</content>',
    '<options>1. 迎上去</options>',
  ].join('\n');
  assert.equal(extractStoryText(wrappedStory), '灯油在玻璃罩内轻轻跳动。\n\n石阶外传来脚步声。');

  // 5) 非空回退守卫：全文都在辅助/思考块内时回退 stripCommands 原文
  const allThink = '<think>如果整段回复误写在思考块里，绝不能洗成空串。</think>';
  assert.equal(extractStoryText(allThink), stripCommands(allThink));
  const allDetails = '<details><summary>正文折叠</summary><p>全部内容在折叠块中。</p></details>';
  assert.equal(extractStoryText(allDetails), stripCommands(allDetails));

  // 6) extractUserText 剥离用户侧包装、纯文本逐字节不变与非空回退
  const plainUser = '我推开木门，走向窗边。\n\n\n<这不算标签>';
  assert.equal(extractUserText(plainUser), stripCommands(plainUser));
  assert.equal(extractUserText(''), '');

  const wrappedUser = [
    '<!-- 用户侧注释 -->',
    '<fox_input>风格微调指令</fox_input>',
    '<fox_tip>提示项</fox_tip>',
    '<preset_input>节奏放缓</preset_input>',
    '<advice>不要替玩家说话</advice>',
    '<style>.u{}</style>',
    '<script>void 0</script>',
    '我把湿透的外套挂在门后，问道：“今晚雾大吗？”',
  ].join('\n\n');
  assert.equal(extractUserText(wrappedUser), '我把湿透的外套挂在门后，问道：“今晚雾大吗？”');

  const allUserNoise = '<preset_input>只写了预设包装指令</preset_input>';
  assert.equal(extractUserText(allUserNoise), stripCommands(allUserNoise));
});

test('YG-COMPAT-01-A3：记账护栏、雾港提及路由隔离、楼层指纹不受清洗影响与 runtime 4 处接入静态校验', async () => {
  const compiled = await compileWorldbook(example, {fs, path});
  const errors = compiled.issues.filter(item => item.级别 === '错误');
  assert.equal(errors.length, 0);
  const {protocol, router} = await loadRouter(example, {fs, path});

  const sealed = protocol.seal({开局时间: '潮历071年04月01日'});
  const opened = applyCommands(protocol, sealed, [
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true, 秦守: true}}},
  ]);
  assert.equal(opened.失败.length, 0);
  const state = opened.state;

  // 1) 记账提示词包含忽略预设杂项的兜底护栏
  const keeper = createBookkeeper({protocol, catalog: compiled.catalog, decl: compiled.compiled.decl});
  const req = keeper.request(state, {input: '查看海面', narration: '灯塔外大雾弥漫。'});
  const sysPrompt = req.prompts[0].content;
  assert.match(sysPrompt, /思考过程、行动选项、场外平行线、吐槽留言、时间或状态装饰栏，一律忽略，只按实际发生的剧情正文记账/u);

  // 2) 雾港提及路由：不在场角色（白棠）与条目（潮汐号）仅出现在预设噪声块中时，不误拉入上下文
  const noisyAssistant = [
    '先在脑内盘点：白棠此时还在上城，潮汐号尚未靠岸。\n</think_custom~>',
    '<think>再核对一次白棠与潮汐号的状态。</think>',
    '东岬灯塔值守室里，秦守拨亮了灯芯，窗外只有细雨落声。',
    '<options>\n1. 去找白棠询问货期\n2. 去打听潮汐号何时进港\n</options>',
    '<wlog>场外记录：白棠正在整理账册，潮汐号停泊湾外。</wlog>',
  ].join('\n\n');
  const noisyUser = '<preset_input>不要提前触发白棠与潮汐号</preset_input>\n我靠在窗边听雨。';

  // 未清洗原文确实会被路由扫描到白棠与潮汐号（证明测试有效）
  const uncleanedRouted = route(router, state, [noisyUser, noisyAssistant]);
  assert.ok(uncleanedRouted.context.被提及角色?.some(item => item.角色组ID === '白棠'));
  assert.ok(uncleanedRouted.context.条目?.船只?.some(item => item.ID === '潮汐号' || item.船只ID === '潮汐号'));

  // 经 extractUserText / extractStoryText 清洗后，不误拉入不在场角色与无关条目
  const cleanedTexts = [extractUserText(noisyUser), extractStoryText(noisyAssistant)];
  const cleanedRouted = route(router, state, cleanedTexts);
  assert.equal(cleanedRouted.context.被提及角色?.some(item => item.角色组ID === '白棠') ?? false, false);
  assert.equal(cleanedRouted.context.条目?.船只?.some(item => item.ID === '潮汐号' || item.船只ID === '潮汐号') ?? false, false);

  // 正文（含 <content> 容器内）的真实提及仍正常命中
  const genuineAssistant = '<think>构思过渡</think>\n<content>秦守忽然提起，白棠托人捎来口信，说潮汐号明晨靠岸。</content>\n<options>1. 追问详情</options>';
  const genuineRouted = route(router, state, [extractStoryText(genuineAssistant)]);
  assert.ok(genuineRouted.context.被提及角色?.some(item => item.角色组ID === '白棠'));
  assert.ok(genuineRouted.context.条目?.船只?.some(item => item.ID === '潮汐号' || item.船只ID === '潮汐号'));

  // 3) ownershipOf() 仍对原始消息文本计算指纹，不受清洗器影响
  const msg = {message_id: 2, role: 'assistant', swipe_id: 0, message: noisyAssistant};
  const owner = ownershipOf(msg);
  assert.equal(owner.正文指纹, sha256Utf8(noisyAssistant));
  assert.notEqual(owner.正文指纹, sha256Utf8(extractStoryText(noisyAssistant)));

  // 4) 静态校验 adapter/runtime.mjs 四处读取点全部接入清洗器，且 fromText 与 ownershipOf 保持读原文
  const runtimeSrc = await fs.readFile(path.join(project, 'adapter', 'runtime.mjs'), 'utf8');
  assert.match(runtimeSrc, /import\s*\{[^}]*\bextractStoryText\b[^}]*\bextractUserText\b[^}]*\}\s*from\s*'\.\/commands-parser\.mjs'/u);
  assert.match(runtimeSrc, /async function bookkeepOpening[\s\S]*?narration:\s*extractStoryText\(greeting \?\? ''\)/u);
  assert.match(runtimeSrc, /async function bookkeep\([\s\S]*?const input = extractUserText\([\s\S]*?const narration = extractStoryText\(list\[id\]\.message \?\? ''\)/u);
  assert.match(runtimeSrc, /function refresh\([\s\S]*?message\.role === 'user' \? extractUserText\(message\.message \?\? ''\) : extractStoryText\(message\.message \?\? ''\)/u);
  assert.match(runtimeSrc, /async function openRepair\([\s\S]*?input:\s*extractUserText\(nowTarget\.input\)[\s\S]*?narration:\s*extractStoryText\(nowMsg\.message \?\? ''\)/u);
  assert.match(runtimeSrc, /fromText\(protocol,\s*baseState,\s*message\.message \?\? ''\)/u);
  assert.match(runtimeSrc, /fromText\(protocol,\s*state,\s*message\.message \?\? ''\)/u);
});

test('YG-COMPAT-01-A4：无损正文对白高亮仅包裹正文段落，严格跳过折叠块、按钮、SVG 与标记属性子树', () => {
  const doc = createMiniDocument();
  const root = doc.createElement('div');
  root.className = 'mes_text';

  const storyP = doc.createElement('p');
  storyP.appendChild(doc.createTextNode('夜色沉沉，守望者开口道：「灯火照亮石阶。」接着又补了一句：“海风渐起。”'));
  root.appendChild(storyP);

  const details = doc.createElement('details');
  const summary = doc.createElement('summary');
  summary.appendChild(doc.createTextNode('「思考摘要」'));
  const detailsP = doc.createElement('p');
  detailsP.appendChild(doc.createTextNode('「思考内对白」'));
  details.appendChild(summary);
  details.appendChild(detailsP);
  root.appendChild(details);

  const button = doc.createElement('button');
  button.appendChild(doc.createTextNode('「选这个」'));
  root.appendChild(button);

  const select = doc.createElement('select');
  const option = doc.createElement('option');
  option.appendChild(doc.createTextNode('「下拉选项」'));
  select.appendChild(option);
  root.appendChild(select);

  const svg = doc.createElement('svg');
  const svgText = doc.createElement('text');
  svgText.appendChild(doc.createTextNode('「图标」'));
  svg.appendChild(svgText);
  root.appendChild(svg);

  const noscript = doc.createElement('noscript');
  noscript.appendChild(doc.createTextNode('「无脚本提示」'));
  root.appendChild(noscript);

  const iframe = doc.createElement('iframe');
  iframe.appendChild(doc.createTextNode('「内嵌框架」'));
  root.appendChild(iframe);

  const roleBtn = doc.createElement('div');
  roleBtn.setAttribute('role', 'button');
  roleBtn.appendChild(doc.createTextNode('「动作」'));
  root.appendChild(roleBtn);

  const roleBtnUpper = doc.createElement('div');
  roleBtnUpper.setAttribute('role', 'BUTTON');
  roleBtnUpper.appendChild(doc.createTextNode('「大写按钮角色」'));
  root.appendChild(roleBtnUpper);

  const editable = doc.createElement('div');
  editable.setAttribute('contenteditable', 'true');
  editable.appendChild(doc.createTextNode('「可编辑」'));
  root.appendChild(editable);

  const ignored = doc.createElement('div');
  ignored.setAttribute('data-ygg-ignore', '1');
  ignored.appendChild(doc.createTextNode('「忽略」'));
  root.appendChild(ignored);

  const ignoredEmpty = doc.createElement('div');
  ignoredEmpty.setAttribute('data-ygg-ignore', '');
  ignoredEmpty.appendChild(doc.createTextNode('「空属性忽略」'));
  root.appendChild(ignoredEmpty);

  const originalText = root.textContent;
  const res = enhanceProseNode(root, {dialogue: true});

  assert.equal(res.wrapped, 2, '仅故事正文段落内的 2 处对白应被包裹');
  const storySpans = storyP.querySelectorAll('.ygg-dialogue[data-ygg-enhanced="1"]');
  assert.equal(storySpans.length, 2);
  assert.equal(storySpans[0].textContent, '「灯火照亮石阶。」');
  assert.equal(storySpans[1].textContent, '“海风渐起。”');

  for (const [label, el] of [
    ['details', details],
    ['button', button],
    ['select', select],
    ['svg', svg],
    ['noscript', noscript],
    ['iframe', iframe],
    ['role=button', roleBtn],
    ['role=BUTTON', roleBtnUpper],
    ['contenteditable=true', editable],
    ['data-ygg-ignore=1', ignored],
    ['data-ygg-ignore=""', ignoredEmpty],
  ]) {
    assert.equal(el.querySelectorAll('.ygg-dialogue').length, 0, `${label} 子树内不得被包裹 .ygg-dialogue`);
  }
  assert.equal(root.textContent, originalText, '无损增强后全文 textContent 必须逐字不变');

  const cleared = clearProseEnhancements(root);
  assert.equal(cleared.unwrapped, 2);
  assert.equal(root.querySelectorAll('.ygg-dialogue').length, 0);
  assert.equal(root.textContent, originalText, '清理增强后全文 textContent 必须逐字不变');
});
