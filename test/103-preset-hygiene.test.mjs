import {test, assert, fs, path, project} from './helpers.mjs';
import {slugifyHeading} from '../scripts/check-docs.mjs';

const PRESET_PATH = path.join(project, 'presets', 'yggdrasill.json');
const PRESET_README_PATH = path.join(project, 'presets', 'README.md');
const PRESET_README_ZH_PATH = path.join(project, 'presets', 'README.zh-CN.md');

const STANDARD_MARKERS = [
  'worldInfoBefore',
  'personaDescription',
  'charDescription',
  'charPersonality',
  'scenario',
  'worldInfoAfter',
  'dialogueExamples',
  'chatHistory',
];

const DEFAULT_ENABLED_CUSTOM = [
  'main',
  'ygg-world-truth',
  'ygg-player-boundary',
  'ygg-npc-agency',
  'ygg-prose-craft',
  'ygg-tail-anchor',
  'ygg-length-auto',
];

const SEPARATORS = [
  'ygg-sep-interact',
  'ygg-sep-anti-cliche',
  'ygg-sep-plot',
  'ygg-sep-pace',
  'ygg-sep-dialogue',
  'ygg-sep-pov',
  'ygg-sep-style',
  'ygg-sep-content',
  'ygg-sep-lang',
  'ygg-sep-tail',
  'ygg-sep-extra',
];

const INTERACT_IDS = [
  'ygg-player-bridge',
  'ygg-no-paraphrase',
  'ygg-no-repeat',
  'ygg-romance-restraint',
  'ygg-ensemble-cast',
];

const ANTI_CLICHE_IDS = [
  'ygg-cliche-syntax',
  'ygg-cliche-reaction',
  'ygg-cliche-ornament',
  'ygg-cliche-ending',
];

const PLOT_IDS = [
  'ygg-plot-guided',
  'ygg-plot-sandbox',
];

const POV_IDS = [
  'ygg-pov-third',
  'ygg-pov-second',
  'ygg-pov-first',
];

const REMOVED_PLACEHOLDER_IDS = [
  'ygg-cliche-custom',
  'ygg-style-custom',
  'ygg-custom-note',
];

const EXPECTED_TAIL_IDS = [
  'ygg-tail-anchor',
  'ygg-sep-tail',
  'ygg-length-auto',
  'ygg-length-short',
  'ygg-length-long',
  'ygg-sep-extra',
  'ygg-thinking-guide',
];

const TAIL_USER_IDS = [
  'ygg-tail-anchor',
  'ygg-length-auto',
  'ygg-length-short',
  'ygg-length-long',
  'ygg-thinking-guide',
];

async function loadPreset() {
  const raw = await fs.readFile(PRESET_PATH, 'utf8');
  return {raw, data: JSON.parse(raw)};
}

function collectMarkdownAnchors(text) {
  const anchors = new Set();
  const seen = new Map();
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.match(/^#{1,6}\s+(.+?)\s*$/);
    if (!match) continue;
    const heading = match[1].replace(/\s+#+\s*$/, '');
    const base = slugifyHeading(heading);
    let count = seen.get(base) ?? 0;
    let slug = count === 0 ? base : `${base}-${count}`;
    while (anchors.has(slug)) {
      count += 1;
      slug = `${base}-${count}`;
    }
    seen.set(base, count + 1);
    anchors.add(slug);
  }
  return anchors;
}

test('YG-PRESET-01-1：JSON 合法性、顶层安全采样参数与零第三方插件扩展', async () => {
  const {data} = await loadPreset();

  const expectedScalars = {
    temperature: 1,
    frequency_penalty: 0,
    presence_penalty: 0,
    top_p: 1,
    top_k: 0,
    min_p: 0,
    repetition_penalty: 1,
    max_context_unlocked: true,
    tool_reasoning_mode: 'disabled',
    openai_max_context: 200000,
    openai_max_tokens: 30000,
    names_behavior: 0,
    stream_openai: true,
    use_sysprompt: false,
    new_chat_prompt: '',
    squash_system_messages: true,
    continue_prefill: false,
    show_thoughts: true,
    reasoning_effort: 'auto',
    verbosity: 'auto',
    function_calling: false,
    enable_web_search: false,
  };
  for (const [key, expected] of Object.entries(expectedScalars)) {
    assert.equal(data[key], expected, `顶层参数 ${key} 应为 ${JSON.stringify(expected)}`);
  }

  assert.ok(data.extensions && typeof data.extensions === 'object', '应包含 extensions 对象');
  assert.deepEqual(data.extensions.regex_scripts, [], 'extensions.regex_scripts 必须为空数组');
  assert.deepEqual(Object.keys(data.extensions), ['regex_scripts'], 'extensions 不得包含第三方插件扩展字段');

  for (const forbidden of ['SPreset', 'tavern_helper', 'TavernHelper']) {
    assert.equal(Object.hasOwn(data, forbidden), false, `顶层不得包含第三方字段 ${forbidden}`);
    assert.equal(Object.hasOwn(data.extensions, forbidden), false, `extensions 不得包含第三方字段 ${forbidden}`);
  }
});

test('YG-PRESET-01-2：prompts 与 prompt_order 严格 1:1 一致且结构合规', async () => {
  const {data} = await loadPreset();
  assert.ok(Array.isArray(data.prompts), 'prompts 应为数组');
  assert.ok(Array.isArray(data.prompt_order), 'prompt_order 应为数组');

  const orderBlock = data.prompt_order.find(entry => entry.character_id === 100001);
  assert.ok(orderBlock, 'prompt_order 应包含 character_id === 100001');
  assert.ok(Array.isArray(orderBlock.order), 'prompt_order[0].order 应为数组');

  const promptIds = data.prompts.map(item => item.identifier);
  const orderIds = orderBlock.order.map(item => item.identifier);

  assert.equal(new Set(promptIds).size, promptIds.length, 'prompts 中 identifier 不得重复');
  assert.equal(new Set(orderIds).size, orderIds.length, 'prompt_order 中 identifier 不得重复');
  assert.deepEqual(orderIds, promptIds, 'prompt_order 与 prompts 必须 1:1 严格对齐');
  assert.equal(promptIds.length, 55, '总条目数应为 55（8 Marker + 1 说明 + 11 分隔条 + 35 模块）');

  const markerSet = new Set(STANDARD_MARKERS);
  for (const item of data.prompts) {
    assert.equal(typeof item.identifier, 'string');
    assert.ok(item.identifier.length > 0);
    assert.equal(typeof item.name, 'string');
    assert.ok(item.name.length > 0);
    if (markerSet.has(item.identifier)) {
      assert.equal(item.marker, true, `标准 Marker ${item.identifier} 必须设置 marker: true`);
      assert.equal(item.system_prompt, true, `标准 Marker ${item.identifier} 必须设置 system_prompt: true`);
    } else {
      assert.notEqual(item.marker, true, `自定义条目 ${item.identifier} 不应为 marker`);
      assert.equal(
        item.role,
        TAIL_USER_IDS.includes(item.identifier) ? 'user' : 'system',
        `自定义条目 ${item.identifier} 的 role 不符合尾部近因分区约定`,
      );
      assert.equal(typeof item.content, 'string', `自定义条目 ${item.identifier} 应含字符串 content`);
      assert.equal(
        item.system_prompt,
        item.identifier === 'main',
        `仅 main 与标准 Marker 为 system_prompt: true（条目 ${item.identifier}）`,
      );
    }
  }

  const promptById = new Map(data.prompts.map(item => [item.identifier, item]));
  const chatHistoryIdx = orderIds.indexOf('chatHistory');
  const tailContentIds = orderIds.filter(
    (id, idx) => !markerSet.has(id) && idx > chatHistoryIdx && !id.startsWith('ygg-sep-'),
  );
  assert.equal(chatHistoryIdx >= 0, true, 'prompt_order 必须包含 chatHistory');
  assert.deepEqual(
    tailContentIds,
    TAIL_USER_IDS,
    'chatHistory 之后的实质内容条目必须恰为 5 条尾部近因模块',
  );
  for (const id of TAIL_USER_IDS) {
    assert.equal(promptById.get(id)?.role, 'user', `尾部近因条目 ${id} 必须为 role: "user"`);
  }
  for (const item of data.prompts) {
    if (markerSet.has(item.identifier) || TAIL_USER_IDS.includes(item.identifier)) continue;
    assert.equal(item.role, 'system', `静态前缀、说明与分隔条 ${item.identifier} 必须为 role: "system"`);
  }
});

test('YG-PRESET-01-3：标准 Marker 完整且缓存静态区/尾部近因区分区准确', async () => {
  const {data} = await loadPreset();
  const order = data.prompt_order.find(entry => entry.character_id === 100001).order;
  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  const orderMap = new Map(order.map(item => [item.identifier, item]));
  const indexMap = new Map(order.map((item, idx) => [item.identifier, idx]));

  for (const id of STANDARD_MARKERS) {
    assert.ok(promptMap.has(id), `缺少标准 Marker：${id}`);
    assert.equal(promptMap.get(id).marker, true, `${id} 必须为 marker: true`);
    assert.equal(orderMap.get(id)?.enabled, true, `标准 Marker ${id} 必须默认 enabled: true`);
  }

  const markerIndices = STANDARD_MARKERS.map(id => indexMap.get(id));
  for (let i = 1; i < markerIndices.length; i++) {
    assert.ok(markerIndices[i - 1] < markerIndices[i], '标准 Marker 顺序应保持稳定递增');
  }

  const chatHistoryIdx = indexMap.get('chatHistory');
  const firstMarkerIdx = indexMap.get('worldInfoBefore');
  const tailSet = new Set(EXPECTED_TAIL_IDS);
  const markerSet = new Set(STANDARD_MARKERS);

  for (const {identifier} of order) {
    const idx = indexMap.get(identifier);
    if (markerSet.has(identifier)) continue;
    if (tailSet.has(identifier)) {
      assert.ok(idx > chatHistoryIdx, `尾部条目 ${identifier} 应位于 chatHistory 之后`);
    } else {
      assert.ok(idx < firstMarkerIdx, `静态/可选前置条目 ${identifier} 应位于标准 Marker 之前以保持缓存友好`);
    }
  }

  const tailAnchorIdx = indexMap.get('ygg-tail-anchor');
  const sepTailIdx = indexMap.get('ygg-sep-tail');
  assert.equal(tailAnchorIdx, chatHistoryIdx + 1, 'ygg-tail-anchor 必须紧跟在 chatHistory 之后');
  assert.ok(tailAnchorIdx < sepTailIdx, 'ygg-tail-anchor 必须位于 ygg-sep-tail 之前');

  const sepInteractIdx = indexMap.get('ygg-sep-interact');
  const sepAntiClicheIdx = indexMap.get('ygg-sep-anti-cliche');
  const sepPlotIdx = indexMap.get('ygg-sep-plot');
  const sepPaceIdx = indexMap.get('ygg-sep-pace');
  assert.ok(
    sepInteractIdx < sepAntiClicheIdx && sepAntiClicheIdx < sepPlotIdx && sepPlotIdx < sepPaceIdx,
    '静态可选分组顺序应为：互动微调 → 去八股 → 剧情导向 → 节奏',
  );

  for (const id of INTERACT_IDS) {
    const idx = indexMap.get(id);
    assert.ok(idx !== undefined, `缺少互动微调条目：${id}`);
    assert.ok(idx > sepInteractIdx && idx < sepAntiClicheIdx && idx < firstMarkerIdx, `互动微调条目 ${id} 应位于互动微调静态分区`);
    assert.equal(orderMap.get(id)?.enabled, false, `互动微调条目 ${id} 必须默认关闭`);
  }

  for (const id of ANTI_CLICHE_IDS) {
    const idx = indexMap.get(id);
    assert.ok(idx !== undefined, `缺少去八股条目：${id}`);
    assert.ok(idx > sepAntiClicheIdx && idx < sepPlotIdx && idx < firstMarkerIdx, `去八股条目 ${id} 应位于去八股静态分区且在剧情导向之前`);
    assert.equal(orderMap.get(id)?.enabled, false, `去八股条目 ${id} 必须默认关闭`);
  }
});

test('YG-PRESET-01-4：默认启用严格限于 7 条核心模块、总字数 280–540、零空占位且说明与分隔条全关', async () => {
  const {data} = await loadPreset();
  const order = data.prompt_order.find(entry => entry.character_id === 100001).order;
  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  const orderMap = new Map(order.map(item => [item.identifier, item]));
  const markerSet = new Set(STANDARD_MARKERS);

  const enabledCustom = order
    .filter(item => !markerSet.has(item.identifier) && item.enabled === true)
    .map(item => item.identifier);

  assert.deepEqual(enabledCustom, DEFAULT_ENABLED_CUSTOM, '默认启用的非 Marker 条目必须严格为 7 条核心模块');

  let totalChars = 0;
  for (const id of enabledCustom) {
    const content = promptMap.get(id).content.trim();
    assert.ok(content.length > 0, `默认启用条目 ${id} 正文不能为空`);
    totalChars += content.length;
  }
  assert.ok(
    totalChars >= 280 && totalChars <= 540,
    `默认启用自定义模块正文总字数应在 280..540 之间，实际为 ${totalChars}`,
  );

  const playerBoundary = promptMap.get('ygg-player-boundary').content;
  assert.match(playerBoundary, /意图、言行、心理与决定完全留给玩家，不代写/u);
  assert.match(playerBoundary, /行动成败、他人回应与阻力代价由世界及人物逻辑客观裁定/u);
  assert.match(playerBoundary, /不无条件顺从或强行救场/u);
  assert.match(playerBoundary, /留出回应空隙[^。]*把下一步交回玩家/u);

  assert.equal(orderMap.get('ygg-readme')?.enabled, false, 'ygg-readme 必须默认关闭');
  const readmeContent = promptMap.get('ygg-readme').content.trim();
  assert.ok(readmeContent.length > 0, 'ygg-readme 应包含说明正文');
  assert.match(readmeContent, /7 条核心提示/u, 'ygg-readme 应写明默认开启 7 条核心提示');
  for (const coreName of ['主提示：叙述者', '事实防剧透', '玩家主权', '角色自主', '自然白描', '尾部稳态锚点', '字数：自适应']) {
    assert.ok(readmeContent.includes(coreName), `ygg-readme 应列出默认核心模块「${coreName}」`);
  }
  assert.match(readmeContent, /顺接玩家动作.*关闭「玩家主权」/u, 'ygg-readme 应提示顺接玩家动作与玩家主权互斥');
  assert.match(readmeContent, /剧情导向.*节奏.*对白.*人称.*文风.*尺度.*语言.*字数/u, 'ygg-readme 应列出全部 8 组单选分组');
  assert.match(readmeContent, /不含空占位/u, 'ygg-readme 应注明不含空占位条目');
  assert.match(readmeContent, /不捆绑正则/u, 'ygg-readme 应注明不捆绑正则');
  assert.match(readmeContent, /提示词后处理/u, 'ygg-readme 应提示反代渠道的提示词后处理设置');
  assert.match(readmeContent, /半严格（无工具）/u, 'ygg-readme 应给出「半严格（无工具）」后处理选项');
  assert.match(readmeContent, /合并连续角色/u, 'ygg-readme 应给出「合并连续角色」后处理选项');
  assert.match(readmeContent, /开始本局[^。]*封卷/u, 'ygg-readme 应提示先在开局面板封卷再对话');

  const actualSeps = data.prompts.filter(item => item.identifier.startsWith('ygg-sep-')).map(item => item.identifier);
  assert.deepEqual(actualSeps, SEPARATORS, '视觉分隔条列表应与规范一致');
  for (const id of actualSeps) {
    assert.equal(orderMap.get(id)?.enabled, false, `分隔条 ${id} 必须默认关闭`);
    assert.equal(promptMap.get(id).content, '', `分隔条 ${id} 正文必须为空字符串`);
  }

  for (const removedId of REMOVED_PLACEHOLDER_IDS) {
    assert.equal(promptMap.has(removedId), false, `空占位条目 ${removedId} 必须从 prompts 彻底移除`);
    assert.equal(orderMap.has(removedId), false, `空占位条目 ${removedId} 必须从 prompt_order 彻底移除`);
  }

  for (const item of data.prompts) {
    if (markerSet.has(item.identifier) || item.identifier.startsWith('ygg-sep-')) continue;
    assert.ok(
      item.content.trim().length > 0,
      `零空占位红线：非分隔条、非 Marker 条目 ${item.identifier} 必须含实质正文内容`,
    );
  }
});

test('YG-PRESET-01-5：单一职责命名（无「与」）、零正文标签污染且不复读世界树协议字段', async () => {
  const {data} = await loadPreset();
  const markerSet = new Set(STANDARD_MARKERS);
  const customPrompts = data.prompts.filter(item => !markerSet.has(item.identifier));

  const forbiddenTagPatterns = [
    /<命令>/u,
    /<\/?think\b/iu,
    /<\/?content\b/iu,
    /<\/?options\b/iu,
    /<\/?summary\b/iu,
    /<\/?(?:div|span|style|script|details)\b/iu,
  ];
  const forbiddenPollutionPatterns = [
    /输出[^。\n]{0,8}(?:状态栏|变量|JSON|补丁)/u,
    /更新[^。\n]{0,8}(?:变量|状态栏)/u,
    /状态栏/u,
    /变量更新/u,
  ];
  const protocolTerms = ['待登记', '表现禁区', '体貌变化', '可用技能'];

  for (const item of customPrompts) {
    assert.equal(item.name.includes('与'), false, `自定义条目 ${item.identifier} 标题「${item.name}」不得含「与」字`);
    for (const pattern of forbiddenTagPatterns) {
      assert.doesNotMatch(item.content, pattern, `条目 ${item.identifier} 正文不得包含禁止标签 ${pattern}`);
    }
    for (const pattern of forbiddenPollutionPatterns) {
      assert.doesNotMatch(item.content, pattern, `条目 ${item.identifier} 正文不得包含状态栏/变量更新指令 ${pattern}`);
    }
    for (const term of protocolTerms) {
      assert.equal(item.content.includes(term), false, `条目 ${item.identifier} 正文不得复读世界树协议字段「${term}」`);
    }
  }

  const reactionItem = data.prompts.find(item => item.identifier === 'ygg-cliche-reaction');
  assert.ok(reactionItem && reactionItem.content.trim().length > 0, 'ygg-cliche-reaction 正文不能为空');
  assert.doesNotMatch(
    reactionItem.content,
    /指节泛白|喉结滚动|空气凝固|瞳孔地震/u,
    'ygg-cliche-reaction 应采用正向引导，严禁枚举具体八股套词以防粉红大象效应',
  );
});

test('YG-PRESET-02-1：人称模块默认关闭、位于静态缓存区且同步 YG-ROUTE-02 玩家身份唯一锚定与非玩家隔离', async () => {
  const {data} = await loadPreset();
  const order = data.prompt_order.find(entry => entry.character_id === 100001).order;
  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  const orderMap = new Map(order.map(item => [item.identifier, item]));
  const indexMap = new Map(order.map((item, idx) => [item.identifier, idx]));

  const firstMarkerIdx = indexMap.get('worldInfoBefore');
  const sepPovIdx = indexMap.get('ygg-sep-pov');
  const sepStyleIdx = indexMap.get('ygg-sep-style');
  assert.ok(
    sepPovIdx !== undefined && sepStyleIdx !== undefined && sepPovIdx < sepStyleIdx && sepStyleIdx < firstMarkerIdx,
    '人称分组应位于 worldInfoBefore 之前的静态缓存区',
  );

  for (const id of POV_IDS) {
    const idx = indexMap.get(id);
    const item = promptMap.get(id);
    assert.ok(idx !== undefined && item, `缺少人称模块：${id}`);
    assert.equal(orderMap.get(id)?.enabled, false, `人称模块 ${id} 必须默认关闭`);
    assert.ok(
      idx > sepPovIdx && idx < sepStyleIdx && idx < firstMarkerIdx,
      `人称模块 ${id} 应位于人称静态缓存区且在 worldInfoBefore 之前`,
    );

    const content = item.content.trim();
    assert.ok(content.length > 0, `人称模块 ${id} 正文不能为空`);
    assert.ok(content.includes('<世界状态>'), `${id} 应显式引用 <世界状态> 区块`);
    assert.ok(content.includes('玩家角色'), `${id} 应显式锚定 <世界状态> 的「玩家角色」`);
    assert.ok(content.includes('<在场角色>'), `${id} 应显式引用 <在场角色> 区块以认领玩家角色`);
    assert.ok(content.includes('玩家扮演: true'), `${id} 应显式锚定「玩家扮演: true」`);
    assert.ok(content.includes('角色组ID: 玩家'), `${id} 应兼容旧卡「角色组ID: 玩家」`);
    assert.match(content, /若无则以用户人设为准/u, `${id} 在无世界树标签时应回退用户人设`);
    assert.match(content, /其余(?:所有)?在场人物/u, `${id} 应显式隔离其余在场人物`);
    assert.match(content, /无论在原作中是否为主角/u, `${id} 应显式排除原著主角先验混淆`);
  }

  const thirdContent = promptMap.get('ygg-pov-third').content;
  assert.match(thirdContent, /第三人称有限视角/u, 'ygg-pov-third 应保持第三人称有限视角');
  assert.match(thirdContent, /按各自独立身份描写，不与玩家角色混淆/u, 'ygg-pov-third 应显式隔离其余人物与玩家角色');

  const secondContent = promptMap.get('ygg-pov-second').content;
  assert.match(secondContent, /仅以「你」唯一指代当前由玩家控制的角色/u, 'ygg-pov-second 应限定「你」唯一指代玩家角色');
  assert.match(secondContent, /一律以姓名或第三人称「他\/她」叙述/u, 'ygg-pov-second 应要求其余人物用姓名或第三人称「他/她」称呼');
  assert.match(secondContent, /严格区分其与「你」的身份、记忆与视角/u, 'ygg-pov-second 应要求严格区分身份、记忆与视角');

  const firstContent = promptMap.get('ygg-pov-first').content;
  assert.match(firstContent, /仅以「我」唯一指代当前由玩家控制的角色/u, 'ygg-pov-first 应限定「我」唯一指代玩家角色');
  assert.match(firstContent, /一律以姓名或第三人称「他\/她」叙述/u, 'ygg-pov-first 应要求其余人物用姓名或第三人称「他/她」称呼');
  assert.match(firstContent, /严格区分其与「我」的身份与记忆/u, 'ygg-pov-first 应要求严格区分身份与记忆');
});

test('YG-PRESET-03-1：稳态双锚定（main、ygg-world-truth 与 ygg-tail-anchor）位置与语义合规', async () => {
  const {data} = await loadPreset();
  const order = data.prompt_order.find(entry => entry.character_id === 100001).order;
  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  const orderMap = new Map(order.map(item => [item.identifier, item]));
  const indexMap = new Map(order.map((item, idx) => [item.identifier, idx]));

  const firstMarkerIdx = indexMap.get('worldInfoBefore');
  const chatHistoryIdx = indexMap.get('chatHistory');
  const sepTailIdx = indexMap.get('ygg-sep-tail');

  const mainItem = promptMap.get('main');
  assert.ok(mainItem && orderMap.get('main')?.enabled === true, 'main 必须存在且默认开启');
  assert.match(mainItem.content, /简体中文.*纯剧情正文/u, 'main 应明确简体中文纯剧情正文');
  assert.match(mainItem.content, /仅输出故事内容/u, 'main 应限定仅输出故事内容');
  assert.match(mainItem.content, /不附带行动选项、章节标题、元数据或额外说明/u, 'main 应收紧纯正文输出硬边界');

  const truthItem = promptMap.get('ygg-world-truth');
  assert.ok(truthItem && orderMap.get('ygg-world-truth')?.enabled === true, 'ygg-world-truth 必须存在且默认开启');
  assert.ok(indexMap.get('ygg-world-truth') < firstMarkerIdx, 'ygg-world-truth 必须位于静态前缀区');
  for (const tag of ['<世界状态>', '<在场角色>', '<事件>', '已确认经历']) {
    assert.ok(truthItem.content.includes(tag), `ygg-world-truth 应显式锚定「${tag}」`);
  }
  assert.match(truthItem.content, /剧透/u, 'ygg-world-truth 应明令禁止提前剧透');
  assert.match(truthItem.content, /不在场人物/u, 'ygg-world-truth 应禁止不在场人物凭空插话');

  const tailAnchor = promptMap.get('ygg-tail-anchor');
  assert.ok(tailAnchor && orderMap.get('ygg-tail-anchor')?.enabled === true, 'ygg-tail-anchor 必须存在且默认开启');
  assert.ok(
    indexMap.get('ygg-tail-anchor') > chatHistoryIdx && indexMap.get('ygg-tail-anchor') < sepTailIdx,
    'ygg-tail-anchor 必须位于 chatHistory 之后、ygg-sep-tail 之前',
  );
  const anchorLen = tailAnchor.content.trim().length;
  assert.ok(anchorLen >= 40 && anchorLen <= 65, `ygg-tail-anchor 应控制在 40..65 字，实际为 ${anchorLen}`);
  assert.ok(tailAnchor.content.includes('<世界状态>'), 'ygg-tail-anchor 应复锚 <世界状态>');
  assert.match(tailAnchor.content, /玩家主权/u, 'ygg-tail-anchor 应复锚玩家主权');
  assert.match(tailAnchor.content, /不代写玩家决定/u, 'ygg-tail-anchor 应禁止代写玩家决定');
});

test('YG-PRESET-03-2：「剧情导向」模块位于静态缓存区、默认关闭且准确锚定世界树事件语义', async () => {
  const {data} = await loadPreset();
  const order = data.prompt_order.find(entry => entry.character_id === 100001).order;
  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  const orderMap = new Map(order.map(item => [item.identifier, item]));
  const indexMap = new Map(order.map((item, idx) => [item.identifier, idx]));

  const firstMarkerIdx = indexMap.get('worldInfoBefore');
  const sepPlotIdx = indexMap.get('ygg-sep-plot');
  const sepPaceIdx = indexMap.get('ygg-sep-pace');

  assert.ok(sepPlotIdx !== undefined && sepPaceIdx !== undefined, '必须包含 ygg-sep-plot 与 ygg-sep-pace');
  assert.ok(sepPlotIdx < sepPaceIdx && sepPaceIdx < firstMarkerIdx, '剧情导向分组应紧邻节奏分组之前且位于静态缓存区');
  assert.equal(promptMap.get('ygg-sep-plot').name, '── 剧情导向（单选，默认平衡）──');
  assert.equal(orderMap.get('ygg-sep-plot')?.enabled, false, 'ygg-sep-plot 必须默认关闭');

  for (const id of PLOT_IDS) {
    const idx = indexMap.get(id);
    assert.ok(idx !== undefined && idx > sepPlotIdx && idx < sepPaceIdx, `${id} 应位于剧情导向分组内`);
    assert.equal(orderMap.get(id)?.enabled, false, `${id} 必须默认关闭`);
  }

  const guided = promptMap.get('ygg-plot-guided').content;
  assert.ok(guided.includes('<事件>'), 'ygg-plot-guided 应锚定 <事件>');
  assert.match(guided, /候选线索.*进行中事件串.*伏笔/u, 'ygg-plot-guided 应衔接候选线索、进行中事件串与未竟伏笔');
  assert.match(guided, /玩家主权/u, 'ygg-plot-guided 应严守玩家主权');
  assert.match(guided, /不在玩家表态前替其选定分支/u, 'ygg-plot-guided 不得替玩家选定分支走向');

  const sandbox = promptMap.get('ygg-plot-sandbox').content;
  assert.ok(sandbox.includes('<事件>'), 'ygg-plot-sandbox 应锚定 <事件>');
  assert.match(sandbox, /远景世界背景/u, 'ygg-plot-sandbox 应将候选线索与主脉仅作远景世界背景');
  assert.match(sandbox, /绝不强行拉回主线/u, 'ygg-plot-sandbox 应明令不强行拉回主线');
  assert.match(sandbox, /偏离原作/u, 'ygg-plot-sandbox 应承接玩家偏离原作的自由演化');
});

test('YG-PRESET-03-3：新增「多人场面调度」「去总结升华」与强化版「原生思考核对」合规', async () => {
  const {data} = await loadPreset();
  const order = data.prompt_order.find(entry => entry.character_id === 100001).order;
  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  const orderMap = new Map(order.map(item => [item.identifier, item]));
  const indexMap = new Map(order.map((item, idx) => [item.identifier, idx]));

  const ensemble = promptMap.get('ygg-ensemble-cast');
  assert.ok(ensemble && orderMap.get('ygg-ensemble-cast')?.enabled === false, 'ygg-ensemble-cast 必须存在且默认关闭');
  assert.ok(
    indexMap.get('ygg-ensemble-cast') > indexMap.get('ygg-sep-interact')
      && indexMap.get('ygg-ensemble-cast') < indexMap.get('ygg-sep-anti-cliche'),
    'ygg-ensemble-cast 应位于互动微调分组',
  );
  assert.match(ensemble.content, /多人同场/u, 'ygg-ensemble-cast 应聚焦多人同场调度');
  assert.match(ensemble.content, /不机械轮流点名/u, 'ygg-ensemble-cast 应避免机械轮流点名');

  const ending = promptMap.get('ygg-cliche-ending');
  assert.ok(ending && orderMap.get('ygg-cliche-ending')?.enabled === false, 'ygg-cliche-ending 必须存在且默认关闭');
  assert.ok(
    indexMap.get('ygg-cliche-ending') > indexMap.get('ygg-sep-anti-cliche')
      && indexMap.get('ygg-cliche-ending') < indexMap.get('ygg-sep-plot'),
    'ygg-cliche-ending 应位于去八股分组',
  );
  assert.match(ending.content, /具体动作、神情、实景或未尽话头/u, 'ygg-cliche-ending 应采用正向收尾引导');
  assert.doesNotMatch(
    ending.content,
    /命运的齿轮|一切才刚刚开始|仿佛预示着/u,
    'ygg-cliche-ending 应避免枚举具体套话以防粉红大象效应',
  );

  const thinking = promptMap.get('ygg-thinking-guide');
  assert.ok(thinking && orderMap.get('ygg-thinking-guide')?.enabled === false, 'ygg-thinking-guide 必须存在且默认关闭');
  assert.ok(indexMap.get('ygg-thinking-guide') > indexMap.get('ygg-sep-extra'), 'ygg-thinking-guide 应位于附加尾部分组');
  assert.match(thinking.content, /当前时间地点与在场人物/u, 'ygg-thinking-guide 应核对当前时间地点与在场人物');
  assert.match(thinking.content, /玩家主权与知情边界/u, 'ygg-thinking-guide 应核对玩家主权与知情边界');
  assert.match(thinking.content, /剧情导向或自由回应的落点/u, 'ygg-thinking-guide 应核对剧情导向或自由回应落点');
  assert.match(thinking.content, /正文只输出纯故事内容/u, 'ygg-thinking-guide 应保证正文只输出纯故事内容');
});

test('YG-PRESET-03-4：presets/README.md 与 presets/README.zh-CN.md 双语零断链、零禁用词/隐私泄露且与 ygg-readme 口径一致', async () => {
  const {raw: presetRaw, data} = await loadPreset();
  const readmeZh = await fs.readFile(PRESET_README_ZH_PATH, 'utf8');
  const readmeEn = await fs.readFile(PRESET_README_PATH, 'utf8');
  const linesZh = readmeZh.split(/\r?\n/);
  const linesEn = readmeEn.split(/\r?\n/);

  assert.ok(linesZh.length >= 40 && linesZh.length <= 120, `presets/README.zh-CN.md 应简明易读，实际 ${linesZh.length} 行`);
  assert.ok(linesEn.length >= 40 && linesEn.length <= 120, `presets/README.md 应简明易读，实际 ${linesEn.length} 行`);
  assert.match(readmeZh, /可选对话补全预设/u, 'presets/README.zh-CN.md 应标明可选对话补全预设定位');
  assert.match(readmeZh, /7 条核心/u, 'presets/README.zh-CN.md 应写明默认 7 条核心模块');
  assert.match(readmeEn, /optional Chat Completion preset/u, 'presets/README.md 应标明 optional Chat Completion preset 定位');
  assert.match(readmeEn, /7 core prompts/u, 'presets/README.md 应写明 7 core prompts');

  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  for (const id of DEFAULT_ENABLED_CUSTOM) {
    const name = promptMap.get(id).name;
    assert.ok(readmeZh.includes(name), `presets/README.zh-CN.md 应包含默认核心模块名「${name}」`);
    assert.ok(readmeEn.includes(name), `presets/README.md 应保留真实核心模块字面量「${name}」`);
  }
  for (const token of ['剧情导向：紧跟剧情', '剧情导向：自由探索', '顺接玩家动作', '纯享主线', '自由沙盒', '群像细写', '后台独立记账']) {
    assert.ok(readmeZh.includes(token), `presets/README.zh-CN.md 应涵盖「${token}」`);
  }
  for (const token of ['squash_system_messages', '提示词后处理', '半严格（无工具）', '合并连续角色', '开始本局', '封卷', '防标记', '越狱混淆']) {
    assert.ok(readmeZh.includes(token), `presets/README.zh-CN.md 应涵盖渠道兼容与排障提示「${token}」`);
  }
  for (const token of ['squash_system_messages', '说明（保持关闭）', '剧情导向：紧跟剧情', '剧情导向：自由探索', '顺接玩家动作', '后台独立记账']) {
    assert.ok(readmeEn.includes(token), `presets/README.md 应涵盖「${token}」`);
  }

  for (const term of ['原著', '完整检查', '孤立事件']) {
    assert.equal(readmeZh.includes(term), false, `presets/README.zh-CN.md 不得包含禁用术语「${term}」`);
  }
  const privacyPatterns = [
    new RegExp(['', 'home', ''].join('/'), 'u'),
    new RegExp(['', 'Users', ''].join('/'), 'u'),
    new RegExp('[A-Za-z]:\\\\' + 'Users', 'iu'),
    new RegExp(['sync', 'L'].join(''), 'u'),
  ];
  for (const [label, content] of [
    ['presets/README.md', readmeEn],
    ['presets/README.zh-CN.md', readmeZh],
    ['presets/yggdrasill.json', presetRaw],
  ]) {
    for (const pattern of privacyPatterns) {
      assert.doesNotMatch(content, pattern, `${label} 不得泄露宿主机或私有路径 ${pattern}`);
    }
  }

  for (const [filePath, label, content] of [
    [PRESET_README_ZH_PATH, 'presets/README.zh-CN.md', readmeZh],
    [PRESET_README_PATH, 'presets/README.md', readmeEn],
  ]) {
    const linkLineText = content.replace(/```[\s\S]*?```/gu, '');
    const relativeLinks = [];
    for (const match of linkLineText.matchAll(/!?\[[^\]]*\]\(([^)\r\n]+)\)/g)) {
      const cleaned = match[1].trim().replace(/^<(.+)>$/, '$1').replace(/\s+(?:"[^"]*"|'[^']*')\s*$/, '').trim();
      if (!cleaned || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(cleaned)) continue;
      relativeLinks.push(cleaned);
      const hashIdx = cleaned.indexOf('#');
      const rawFile = hashIdx === -1 ? cleaned : cleaned.slice(0, hashIdx);
      const rawAnchor = hashIdx === -1 ? '' : cleaned.slice(hashIdx + 1);
      const targetAbs = rawFile ? path.resolve(path.dirname(filePath), decodeURIComponent(rawFile)) : filePath;
      const stat = await fs.stat(targetAbs);
      assert.ok(stat.isFile(), `${label} 相对链接目标不存在：${cleaned}`);
      if (hashIdx !== -1 && targetAbs.toLowerCase().endsWith('.md')) {
        const targetText = await fs.readFile(targetAbs, 'utf8');
        const anchors = collectMarkdownAnchors(targetText);
        const decodedAnchor = decodeURIComponent(rawAnchor);
        assert.ok(anchors.has(decodedAnchor), `${label} 锚点不存在：${cleaned}`);
      }
    }
    assert.ok(relativeLinks.length >= 3, `${label} 应包含标准相对路径链接`);
  }
});
