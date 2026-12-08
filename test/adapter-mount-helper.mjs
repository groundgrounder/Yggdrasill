import fs from 'node:fs/promises';

let mountCounter = 0;

function createHostStubs(chatId = 'ygg-test-chat') {
  const globals = {};
  const injected = new Map();
  const listeners = new Map();
  const styleElements = new Map();
  const noopNode = () => {
    const self = {
      css: () => self,
      attr: () => self,
      remove: () => self,
      prop: () => self,
      addClass: () => self,
      removeClass: () => self,
      val: () => self,
      on: () => self,
      off: () => self,
      toggle: () => self,
      hide: () => self,
      show: () => self,
      empty: () => self,
      append: () => self,
      prepend: () => self,
      text: () => '',
      html: () => '',
    };
    return self;
  };
  return {
    $: () => noopNode(),
    document: {
      head: {
        appendChild: el => {
          if (el?.id) styleElements.set(el.id, el);
          return el;
        },
        querySelector: () => null,
      },
      body: {appendChild: el => el},
      getElementById: id => styleElements.get(id) ?? null,
      createElement: tag => ({
        tagName: String(tag).toUpperCase(),
        id: '',
        textContent: '',
        style: {},
        setAttribute: () => {},
        appendChild: child => child,
        remove: () => {},
      }),
    },
    SillyTavern: {
      POPUP_TYPE: {TEXT: 1},
      POPUP_RESULT: {AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null},
      getRequestHeaders: () => ({}),
      getContext: () => ({
        chatId,
        characters: [{
          avatar: 'test.png',
          data: {extensions: {tavern_helper: {scripts: []}, regex_scripts: []}},
        }],
        characterId: 0,
        is_send_press: false,
        extensionSettings: {character_allowed_regex: ['test.png']},
      }),
      callGenericPopup: async () => 1,
    },
    tavern_events: {
      GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
      MESSAGE_SENT: 'message_sent',
      MESSAGE_RECEIVED: 'message_received',
      MESSAGE_EDITED: 'message_edited',
      MESSAGE_SWIPED: 'message_swiped',
      MESSAGE_DELETED: 'message_deleted',
      CHAT_CHANGED: 'chat_id_changed',
      CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
      USER_MESSAGE_RENDERED: 'user_message_rendered',
    },
    getChatMessages: () => [],
    getLastMessageId: () => -1,
    getVariables: ({type} = {}) => (type === 'global' ? structuredClone(globals) : {}),
    replaceVariables: (variables, {type} = {}) => {
      if (type === 'global' && variables && typeof variables === 'object') {
        for (const key of Object.keys(globals)) delete globals[key];
        Object.assign(globals, structuredClone(variables));
      }
    },
    injectPrompts: prompts => {
      for (const prompt of Array.isArray(prompts) ? prompts : []) {
        if (prompt?.id) injected.set(prompt.id, prompt);
      }
    },
    uninjectPrompts: ids => {
      for (const id of Array.isArray(ids) ? ids : []) injected.delete(id);
    },
    retrieveDisplayedMessage: () => ({length: 0, after: () => {}}),
    eventOn: (type, fn) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    getButtonEvent: name => `button:${name}`,
    getModelList: async () => ['test-model'],
    getProxyPresetNames: () => ['None'],
    getCurrentChatId: () => chatId,
    toastr: {success() {}, warning() {}, error() {}, info() {}},
    generateRaw: async () => '{}',
  };
}

export async function mountCard(cardPath) {
  const card = JSON.parse(await fs.readFile(cardPath, 'utf8'));
  const scripts = card?.data?.extensions?.tavern_helper?.scripts ?? [];
  const entry = scripts.find(item => item?.name === '世界树' && typeof item.content === 'string') ?? scripts[0];
  if (!entry?.content) throw new Error('角色卡不含世界树内嵌脚本');

  const stubs = createHostStubs();
  const keys = [...Object.keys(stubs), '__YGG_PLAYTEST_HOOK__'];
  const saved = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  };

  let captured = null;
  try {
    for (const [key, value] of Object.entries(stubs)) globalThis[key] = value;
    globalThis.__YGG_PLAYTEST_HOOK__ = api => { captured = api; };
    mountCounter += 1;
    const source = `${entry.content}\n// mount-${mountCounter}\n`;
    const b64 = Buffer.from(source, 'utf8').toString('base64');
    await import(`data:text/javascript;base64,${b64}`);
    if (!captured) throw new Error('打包卡未触发 __YGG_PLAYTEST_HOOK__');
    return {api: captured, cleanup};
  } catch (error) {
    cleanup();
    throw error;
  }
}
