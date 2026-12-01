import {test, assert, fs, path, project} from './helpers.mjs';

const PRESET_PATH = path.join(project, 'presets', 'yggdrasill.json');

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
  'ygg-player-boundary',
  'ygg-npc-agency',
  'ygg-prose-craft',
  'ygg-length-auto',
];

const SEPARATORS = [
  'ygg-sep-interact',
  'ygg-sep-anti-cliche',
  'ygg-sep-pace',
  'ygg-sep-dialogue',
  'ygg-sep-pov',
  'ygg-sep-style',
  'ygg-sep-content',
  'ygg-sep-lang',
  'ygg-sep-tail',
  'ygg-sep-extra',
];

const ANTI_CLICHE_IDS = [
  'ygg-cliche-syntax',
  'ygg-cliche-reaction',
  'ygg-cliche-ornament',
  'ygg-cliche-custom',
];

const POV_IDS = [
  'ygg-pov-third',
  'ygg-pov-second',
  'ygg-pov-first',
];

const EXPECTED_TAIL_IDS = [
  'ygg-sep-tail',
  'ygg-length-auto',
  'ygg-length-short',
  'ygg-length-long',
  'ygg-sep-extra',
  'ygg-thinking-guide',
  'ygg-custom-note',
];

async function loadPreset() {
  const raw = await fs.readFile(PRESET_PATH, 'utf8');
  return {raw, data: JSON.parse(raw)};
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
    squash_system_messages: false,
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
  assert.equal(promptIds.length, 51, '总条目数应为 51（8 Marker + 1 说明 + 10 分隔条 + 32 模块）');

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
      assert.equal(item.role, 'system', `自定义条目 ${item.identifier} 应为 role: "system"`);
      assert.equal(typeof item.content, 'string', `自定义条目 ${item.identifier} 应含字符串 content`);
      assert.equal(
        item.system_prompt,
        item.identifier === 'main',
        `仅 main 与标准 Marker 为 system_prompt: true（条目 ${item.identifier}）`,
      );
    }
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

  const sepAntiClicheIdx = indexMap.get('ygg-sep-anti-cliche');
  const sepPaceIdx = indexMap.get('ygg-sep-pace');
  const romanceIdx = indexMap.get('ygg-romance-restraint');
  assert.ok(romanceIdx < sepAntiClicheIdx && sepAntiClicheIdx < sepPaceIdx, '去八股分组应位于情感克制之后、节奏之前');
  for (const id of ANTI_CLICHE_IDS) {
    const idx = indexMap.get(id);
    assert.ok(idx !== undefined, `缺少去八股条目：${id}`);
    assert.ok(idx > sepAntiClicheIdx && idx < sepPaceIdx && idx < firstMarkerIdx, `去八股条目 ${id} 应位于去八股静态分区且在 worldInfoBefore 之前`);
    assert.equal(orderMap.get(id)?.enabled, false, `去八股条目 ${id} 必须默认关闭`);
  }
});

test('YG-PRESET-01-4：默认启用严格限于 5 条核心模块、总字数 180–360 且说明与分隔条全关', async () => {
  const {data} = await loadPreset();
  const order = data.prompt_order.find(entry => entry.character_id === 100001).order;
  const promptMap = new Map(data.prompts.map(item => [item.identifier, item]));
  const orderMap = new Map(order.map(item => [item.identifier, item]));
  const markerSet = new Set(STANDARD_MARKERS);

  const enabledCustom = order
    .filter(item => !markerSet.has(item.identifier) && item.enabled === true)
    .map(item => item.identifier);

  assert.deepEqual(enabledCustom, DEFAULT_ENABLED_CUSTOM, '默认启用的非 Marker 条目必须严格为 5 条核心模块');

  let totalChars = 0;
  for (const id of enabledCustom) {
    const content = promptMap.get(id).content.trim();
    assert.ok(content.length > 0, `默认启用条目 ${id} 正文不能为空`);
    totalChars += content.length;
  }
  assert.ok(
    totalChars >= 180 && totalChars <= 360,
    `默认启用自定义模块正文总字数应在 180..360 之间，实际为 ${totalChars}`,
  );

  assert.equal(orderMap.get('ygg-readme')?.enabled, false, 'ygg-readme 必须默认关闭');
  assert.ok(promptMap.get('ygg-readme').content.trim().length > 0, 'ygg-readme 应包含说明正文');

  const actualSeps = data.prompts.filter(item => item.identifier.startsWith('ygg-sep-')).map(item => item.identifier);
  assert.deepEqual(actualSeps, SEPARATORS, '视觉分隔条列表应与规范一致');
  for (const id of actualSeps) {
    assert.equal(orderMap.get(id)?.enabled, false, `分隔条 ${id} 必须默认关闭`);
    assert.equal(promptMap.get(id).content, '', `分隔条 ${id} 正文必须为空字符串`);
  }

  for (const blankId of ['ygg-style-custom', 'ygg-cliche-custom', 'ygg-custom-note']) {
    assert.equal(orderMap.get(blankId)?.enabled, false, `留空扩展位 ${blankId} 必须默认关闭`);
    assert.equal(promptMap.get(blankId).content, '', `留空扩展位 ${blankId} 正文应为空字符串`);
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

test('YG-PRESET-02-1：人称模块默认关闭、位于静态缓存区且具备玩家身份唯一锚定与非玩家人物隔离', async () => {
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
    assert.ok(content.includes('<在场角色>'), `${id} 应显式引用 <在场角色> 区块以认领玩家角色`);
    assert.ok(content.includes('角色组ID: 玩家'), `${id} 应显式锚定「角色组ID: 玩家」`);
    assert.ok(content.includes('玩家扮演: true'), `${id} 应显式锚定「玩家扮演: true」`);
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
