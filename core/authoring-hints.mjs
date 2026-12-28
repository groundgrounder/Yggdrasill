import {isMap, issue} from './utils.mjs';
import {parseYaml} from './yaml.mjs';

const GUIDELINE_FILE_RE = /(?:主角|角色|人物|玩家)(?:人设|档案|设定|面板)/u;
const GUIDELINE_KEY_RE = /(?:主角|角色|人物)(?:人设|身份|档案|外貌|能力|等级|属性)|种族与外貌|职业与位格|核心能力|(?:开局|开场|开篇|第一幕|初始)(?:起手)?(?:画面|场景|剧情|切口|状态)/u;
const SPOILER_PAREN_RE = /[（(][^）)\n]*(?:未揭露前不|未施展前不|未听过[^）)\n]*前不|不主动(?:编造|揭露|道破|点破|暴露))[^）)\n]*[）)]/u;

const MSG_GUIDELINE = '扮演准则/ 每轮全量常驻，只放全局文风与通用叙事纪律；具名主角与角色设定请建入 世界书/角色/{角色组ID}/，第一幕开场画面与默认扮演角色组请写入项目根 卡面.yaml';
const MSG_EQUIPMENT_OWNER = '装备条目只描述器物本身，不写原主或当前持有者（避免易主后上下文冲突）；初始归属请在 角色组.yaml 的 初始装备 中登记';
const MSG_CORE_IDENTITY = '核心身份只写当期稳定的身份定位，持有物会随剧情易主或损毁，请改在 角色组.yaml 的 初始装备 中登记';
const MSG_NAME_PAREN = '姓名只写当期使用的姓名或化名本身，真名或其他称呼请放入 角色组.yaml 的 别名';
const MSG_SPOILER_PAREN = '基本信息只写世界内客观事实，不借括号塞入给模型的防剧透或叙事禁令；角色言行禁令请移入 角色印象.txt 的 表现禁区';
const MSG_BAN_OPENING = '表现禁区每轮常驻，只写角色言行与性格防写歪边界，不写「不在开局即…」一次性开局状态补丁';
const MSG_RACE_ORIGIN_PAREN = '种族与出身只用无括号的平实单句书写世界内事实，前史留白直接写「来历未明。」，不借括号补充体貌、伪装状态或场外说明';

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const joinRel = (...parts) => parts.join('/');

async function safeReaddir(fs, dir) {
  try {
    const entries = await fs.readdir(dir, {withFileTypes: true});
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

async function safeReadYamlMap(fs, file) {
  try {
    const text = await fs.readFile(file, 'utf8');
    if (typeof text !== 'string') return null;
    const doc = parseYaml(text);
    return isMap(doc) ? doc : null;
  } catch {
    return null;
  }
}

function collectStrings(value, out, seen = new WeakSet()) {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, seen);
    return;
  }
  for (const item of Object.values(value)) collectStrings(item, out, seen);
}

/**
 * 在检查器结果之后追加非阻断的创作防呆提示；不新增错误、不抛异常。
 */
export async function appendAuthoringHints(result, worldbookRoot, {fs, path} = {}) {
  if (!Array.isArray(result?.hints) || !worldbookRoot || !fs || !path) return result;
  const seen = new Set(result.hints.map(item => JSON.stringify(item)));
  const addHint = (rule, relFile, message) => {
    const item = issue(rule, '提示', relFile, message);
    const key = JSON.stringify(item);
    if (seen.has(key)) return;
    seen.add(key);
    result.hints.push(item);
  };

  try {
    // 1. 扮演准则.疑似人设或开局
    const guidelineDir = path.join(worldbookRoot, '扮演准则');
    for (const entry of await safeReaddir(fs, guidelineDir)) {
      if (typeof entry?.isFile !== 'function' || !entry.isFile() || !entry.name.endsWith('.txt')) continue;
      const stem = entry.name.slice(0, -4);
      const fileHit = GUIDELINE_FILE_RE.test(stem);
      let keyHit = false;
      if (!fileHit) {
        const doc = await safeReadYamlMap(fs, path.join(guidelineDir, entry.name));
        if (doc) keyHit = Object.keys(doc).some(key => GUIDELINE_KEY_RE.test(key));
      }
      if (fileHit || keyHit) {
        addHint('扮演准则.疑似人设或开局', joinRel('扮演准则', entry.name), MSG_GUIDELINE);
      }
    }

    // 收集角色名（用于装备持有者扫描）并检查角色基本信息与分期档案
    const rolesDir = path.join(worldbookRoot, '角色');
    const roleNames = new Set();
    const checkBasicInfo = async (absFile, relFile) => {
      const doc = await safeReadYamlMap(fs, absFile);
      if (!doc) return;
      if (typeof doc.姓名 === 'string' && /[（(]/u.test(doc.姓名)) {
        addHint('档案.场外括注与开局补丁', relFile, MSG_NAME_PAREN);
      }
      for (const field of [doc.种族, doc.出身]) {
        if (typeof field === 'string' && /[（(]/u.test(field) && !SPOILER_PAREN_RE.test(field)) {
          addHint('档案.场外括注与开局补丁', relFile, MSG_RACE_ORIGIN_PAREN);
        }
      }
      const strings = [];
      collectStrings(doc, strings);
      if (strings.some(text => SPOILER_PAREN_RE.test(text))) {
        addHint('档案.场外括注与开局补丁', relFile, MSG_SPOILER_PAREN);
      }
    };

    for (const roleEntry of await safeReaddir(fs, rolesDir)) {
      if (typeof roleEntry?.isDirectory !== 'function' || !roleEntry.isDirectory()) continue;
      const roleId = roleEntry.name;
      if (roleId.length >= 2) roleNames.add(roleId);
      const roleDir = path.join(rolesDir, roleId);
      const groupDoc = await safeReadYamlMap(fs, path.join(roleDir, '角色组.yaml'));
      if (typeof groupDoc?.显示名 === 'string') {
        const displayName = groupDoc.显示名.trim();
        if (displayName.length >= 2) roleNames.add(displayName);
      }

      // 4a. 角色组级基本信息
      await checkBasicInfo(
        path.join(roleDir, '基本信息.txt'),
        joinRel('角色', roleId, '基本信息.txt'),
      );

      const profilesDir = path.join(roleDir, '档案');
      for (const profEntry of await safeReaddir(fs, profilesDir)) {
        if (typeof profEntry?.isDirectory !== 'function' || !profEntry.isDirectory()) continue;
        const profId = profEntry.name;
        const profDir = path.join(profilesDir, profId);

        // 4b. 分期基本信息
        await checkBasicInfo(
          path.join(profDir, '基本信息.txt'),
          joinRel('角色', roleId, '档案', profId, '基本信息.txt'),
        );

        // 3 & 4c. 分期角色印象
        const impRel = joinRel('角色', roleId, '档案', profId, '角色印象.txt');
        const impDoc = await safeReadYamlMap(fs, path.join(profDir, '角色印象.txt'));
        if (!impDoc) continue;
        if (Array.isArray(impDoc.核心身份) && impDoc.核心身份.some(item => typeof item === 'string' && item.trim().endsWith('持有者'))) {
          addHint('档案.核心身份越界', impRel, MSG_CORE_IDENTITY);
        }
        if (Array.isArray(impDoc.表现禁区) && impDoc.表现禁区.some(item => typeof item === 'string' && item.trim().startsWith('不在开局即'))) {
          addHint('档案.场外括注与开局补丁', impRel, MSG_BAN_OPENING);
        }
      }
    }

    // 2. 条目.疑似写死持有者
    if (roleNames.size > 0) {
      const escaped = [...roleNames].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|');
      const directRe = new RegExp(`(?:${escaped})(?:随身(?:佩戴|携带|持有)|专属(?:佩刀|佩剑|武器|器物)|常年佩戴)`, 'u');
      const passiveRe = new RegExp(`由[^。；\\n]{0,16}(?:${escaped})(?:随身)?(?:持有|佩戴|执掌|携带)`, 'u');

      const walkEquipment = async (absDir, relDir, parentName) => {
        for (const entry of await safeReaddir(fs, absDir)) {
          if (typeof entry?.isDirectory === 'function' && entry.isDirectory()) {
            await walkEquipment(path.join(absDir, entry.name), joinRel(relDir, entry.name), entry.name);
            continue;
          }
          if (typeof entry?.isFile !== 'function' || !entry.isFile() || !entry.name.endsWith('.txt')) continue;
          const stem = entry.name.slice(0, -4);
          if (stem === parentName) continue;
          const doc = await safeReadYamlMap(fs, path.join(absDir, entry.name));
          if (!doc) continue;
          const texts = [doc.说明, doc.概况].filter(value => typeof value === 'string');
          if (texts.some(text => directRe.test(text) || passiveRe.test(text))) {
            addHint('条目.疑似写死持有者', joinRel(relDir, entry.name), MSG_EQUIPMENT_OWNER);
          }
        }
      };
      await walkEquipment(path.join(worldbookRoot, '装备'), '装备', '装备');
    }
  } catch {
    // 创作防呆提示严禁抛出异常影响主检查流程。
  }

  if (result.summary) result.summary.提示 = result.hints.length;
  return result;
}
