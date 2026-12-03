const WORLDBOOK_ROOT = '/项目/世界书';
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_LITERAL_DEPTH = 64;

export const NON_YGG_HINT = '该文件不是世界树打包角色卡；如需将普通酒馆卡或世界书迁移为世界树，请使用 `世界树·迁移`（`skills/ygg-migrate/`）';

export class UnpackError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'UnpackError';
    this.code = code;
  }
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// ---------- 纯静态递归下降 JS 字面量解析器 ----------

const ID_START_RE = /[\p{ID_Start}$_]/u;
const ID_CONT_RE = /[\p{ID_Continue}$_]/u;
const HEX_RE = /^[0-9a-fA-F]+$/;

function isWhitespaceChar(code) {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d
    || code === 0x0c || code === 0x0b || code === 0xfeff || code === 0xa0
    || code === 0x2028 || code === 0x2029;
}

function isDigitCode(code) {
  return code >= 0x30 && code <= 0x39;
}

function parseStaticObjectLiteral(source, startPos) {
  const len = source.length;
  let pos = startPos;

  function failSyntax(message) {
    throw new UnpackError('unpack.校验失败', `静态解析 bundle 失败（位置 ${pos}）：${message}`);
  }

  function skipIgnored() {
    while (pos < len) {
      const code = source.charCodeAt(pos);
      if (isWhitespaceChar(code)) {
        pos += 1;
        continue;
      }
      if (code === 0x2f /* / */) {
        const next = source.charCodeAt(pos + 1);
        if (next === 0x2f /* / */) {
          pos += 2;
          while (pos < len) {
            const c = source.charCodeAt(pos);
            pos += 1;
            if (c === 0x0a || c === 0x0d || c === 0x2028 || c === 0x2029) break;
          }
          continue;
        }
        if (next === 0x2a /* * */) {
          pos += 2;
          let closed = false;
          while (pos + 1 < len) {
            if (source.charCodeAt(pos) === 0x2a && source.charCodeAt(pos + 1) === 0x2f) {
              pos += 2;
              closed = true;
              break;
            }
            pos += 1;
          }
          if (!closed) failSyntax('块注释未闭合');
          continue;
        }
      }
      break;
    }
  }

  function parseString() {
    const quote = source.charCodeAt(pos);
    pos += 1;
    let out = '';
    let chunkStart = pos;
    while (pos < len) {
      const code = source.charCodeAt(pos);
      if (code === quote) {
        out += source.slice(chunkStart, pos);
        pos += 1;
        return out;
      }
      if (code === 0x0a || code === 0x0d) {
        failSyntax('字符串字面量包含未转义换行');
      }
      if (code === 0x5c /* \ */) {
        out += source.slice(chunkStart, pos);
        pos += 1;
        if (pos >= len) failSyntax('字符串转义截断');
        const esc = source.charCodeAt(pos);
        pos += 1;
        switch (esc) {
          case 0x22: out += '"'; break;
          case 0x27: out += "'"; break;
          case 0x5c: out += '\\'; break;
          case 0x2f: out += '/'; break;
          case 0x6e: out += '\n'; break;
          case 0x72: out += '\r'; break;
          case 0x74: out += '\t'; break;
          case 0x62: out += '\b'; break;
          case 0x66: out += '\f'; break;
          case 0x76: out += '\v'; break;
          case 0x30: {
            if (pos < len && isDigitCode(source.charCodeAt(pos))) {
              failSyntax('不支持旧式八进制转义');
            }
            out += '\0';
            break;
          }
          case 0x78: {
            const hex = source.slice(pos, pos + 2);
            if (hex.length !== 2 || !HEX_RE.test(hex)) failSyntax('非法 \\xHH 转义');
            pos += 2;
            out += String.fromCharCode(parseInt(hex, 16));
            break;
          }
          case 0x75: {
            if (source.charCodeAt(pos) === 0x7b /* { */) {
              const closeIdx = source.indexOf('}', pos + 1);
              if (closeIdx === -1) failSyntax('未闭合的 \\u{...} 转义');
              const hex = source.slice(pos + 1, closeIdx);
              if (!hex.length || !HEX_RE.test(hex)) failSyntax('非法 \\u{...} 转义');
              const cp = parseInt(hex, 16);
              if (!Number.isFinite(cp) || cp > 0x10ffff) failSyntax('超出 Unicode 范围的 \\u{...} 转义');
              pos = closeIdx + 1;
              out += String.fromCodePoint(cp);
            } else {
              const hex = source.slice(pos, pos + 4);
              if (hex.length !== 4 || !HEX_RE.test(hex)) failSyntax('非法 \\uHHHH 转义');
              pos += 4;
              out += String.fromCharCode(parseInt(hex, 16));
            }
            break;
          }
          case 0x0d: {
            if (pos < len && source.charCodeAt(pos) === 0x0a) pos += 1;
            break;
          }
          case 0x0a:
          case 0x2028:
          case 0x2029:
            break;
          default: {
            if (esc >= 0x31 && esc <= 0x39) failSyntax('不支持旧式八进制转义');
            out += String.fromCharCode(esc);
            break;
          }
        }
        chunkStart = pos;
        continue;
      }
      pos += 1;
    }
    failSyntax('字符串字面量未闭合');
  }

  function parseNumber(allowNegative = true) {
    const start = pos;
    if (source.charCodeAt(pos) === 0x2d /* - */) {
      if (!allowNegative) failSyntax('属性键不能为负数');
      pos += 1;
    }
    if (pos >= len) failSyntax('非法数字字面量');
    const c0 = source.charCodeAt(pos);
    if (c0 === 0x2e /* . */) {
      pos += 1;
      const fracStart = pos;
      while (pos < len && isDigitCode(source.charCodeAt(pos))) pos += 1;
      if (pos === fracStart) failSyntax('非法小数');
    } else if (c0 === 0x30 /* 0 */) {
      pos += 1;
      if (pos < len && isDigitCode(source.charCodeAt(pos))) {
        failSyntax('不支持前导零数字');
      }
      if (pos < len && source.charCodeAt(pos) === 0x2e) {
        pos += 1;
        while (pos < len && isDigitCode(source.charCodeAt(pos))) pos += 1;
      }
    } else if (c0 >= 0x31 && c0 <= 0x39) {
      pos += 1;
      while (pos < len && isDigitCode(source.charCodeAt(pos))) pos += 1;
      if (pos < len && source.charCodeAt(pos) === 0x2e) {
        pos += 1;
        while (pos < len && isDigitCode(source.charCodeAt(pos))) pos += 1;
      }
    } else {
      failSyntax('非法数字字面量');
    }

    if (pos < len) {
      const exp = source.charCodeAt(pos);
      if (exp === 0x65 /* e */ || exp === 0x45 /* E */) {
        pos += 1;
        if (pos < len && (source.charCodeAt(pos) === 0x2b || source.charCodeAt(pos) === 0x2d)) {
          pos += 1;
        }
        const expStart = pos;
        while (pos < len && isDigitCode(source.charCodeAt(pos))) pos += 1;
        if (pos === expStart) failSyntax('数字指数缺少数值');
      }
    }

    if (pos < len) {
      const trail = String.fromCodePoint(source.codePointAt(pos));
      if (ID_CONT_RE.test(trail) || trail === '.') {
        failSyntax('数字字面量后存在非法字符');
      }
    }

    const raw = source.slice(start, pos);
    const num = Number(raw);
    if (!Number.isFinite(num)) failSyntax(`数字字面量无效：${raw}`);
    return num;
  }

  function readIdentifier() {
    if (pos >= len) failSyntax('预期属性键或关键字');
    const firstCp = source.codePointAt(pos);
    const firstChar = String.fromCodePoint(firstCp);
    if (!ID_START_RE.test(firstChar)) {
      failSyntax(`非法标识符起点：${firstChar}`);
    }
    const start = pos;
    pos += firstChar.length;
    while (pos < len) {
      const cp = source.codePointAt(pos);
      const ch = String.fromCodePoint(cp);
      if (!ID_CONT_RE.test(ch)) break;
      pos += ch.length;
    }
    return source.slice(start, pos);
  }

  function parseArray(depth) {
    if (depth > MAX_LITERAL_DEPTH) failSyntax('嵌套层级超过安全上限');
    pos += 1; // [
    const result = [];
    for (;;) {
      skipIgnored();
      if (pos >= len) failSyntax('数组字面量未闭合');
      if (source.charCodeAt(pos) === 0x5d /* ] */) {
        pos += 1;
        return result;
      }
      result.push(parseValue(depth + 1));
      skipIgnored();
      if (pos >= len) failSyntax('数组字面量未闭合');
      const sep = source.charCodeAt(pos);
      if (sep === 0x2c /* , */) {
        pos += 1;
        continue;
      }
      if (sep === 0x5d /* ] */) {
        pos += 1;
        return result;
      }
      failSyntax(`数组内出现非法符号“${source[pos]}”`);
    }
  }

  function parseObject(depth) {
    if (depth > MAX_LITERAL_DEPTH) failSyntax('嵌套层级超过安全上限');
    if (source.charCodeAt(pos) !== 0x7b /* { */) failSyntax('预期对象起始符 {');
    pos += 1;
    const obj = {};
    for (;;) {
      skipIgnored();
      if (pos >= len) failSyntax('对象字面量未闭合');
      const code = source.charCodeAt(pos);
      if (code === 0x7d /* } */) {
        pos += 1;
        return obj;
      }
      let key;
      if (code === 0x22 || code === 0x27) {
        key = parseString();
      } else if (isDigitCode(code)) {
        key = String(parseNumber(false));
      } else {
        key = readIdentifier();
      }
      if (DANGEROUS_KEYS.has(key)) {
        throw new UnpackError('unpack.校验失败', `bundle 含危险原型键：${key}`);
      }
      skipIgnored();
      if (pos >= len || source.charCodeAt(pos) !== 0x3a /* : */) {
        failSyntax(`对象属性“${key}”缺少冒号或含非静态写法`);
      }
      pos += 1;
      const value = parseValue(depth + 1);
      Object.defineProperty(obj, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      skipIgnored();
      if (pos >= len) failSyntax('对象字面量未闭合');
      const sep = source.charCodeAt(pos);
      if (sep === 0x2c /* , */) {
        pos += 1;
        continue;
      }
      if (sep === 0x7d /* } */) {
        pos += 1;
        return obj;
      }
      failSyntax(`对象内出现非法符号“${source[pos]}”`);
    }
  }

  function parseValue(depth) {
    if (depth > MAX_LITERAL_DEPTH) failSyntax('嵌套层级超过安全上限');
    skipIgnored();
    if (pos >= len) failSyntax('意外到达脚本末尾');
    const code = source.charCodeAt(pos);
    if (code === 0x7b /* { */) return parseObject(depth);
    if (code === 0x5b /* [ */) return parseArray(depth);
    if (code === 0x22 /* " */ || code === 0x27 /* ' */) return parseString();
    if (code === 0x60 /* ` */) failSyntax('禁止模板字符串');
    if (code === 0x2d /* - */ || code === 0x2e /* . */ || isDigitCode(code)) return parseNumber(true);

    const ident = readIdentifier();
    if (ident === 'true') return true;
    if (ident === 'false') return false;
    if (ident === 'null') return null;
    failSyntax(`禁止未知标识符或表达式“${ident}”`);
  }

  skipIgnored();
  if (pos >= len || source.charCodeAt(pos) !== 0x7b) {
    failSyntax('bundle_generated_default 必须为静态对象字面量，禁止表达式或函数调用');
  }
  const start = pos;
  const value = parseObject(0), end = pos;

  // 源码可用分号或自动插入分号结束声明，跨行表达式仍须拒绝。
  skipIgnored();
  if (pos < len && source[pos] !== ';') {
    const newline = /[\n\r\u2028\u2029]/u.test(source.slice(end, pos));
    const tail = source.slice(pos);
    const continues = /^(?:[.([`*/%<>=&|^?:,]|[+](?![+])|-(?!-)|!(?==)|(?:in|instanceof)\b)/u.test(tail);
    if (!newline || continues) failSyntax(`bundle 对象字面量后存在非法尾随表达式（“${source[pos]}”）`);
  }

  return {start, end, value};
}

/**
 * 纯静态提取卡内脚本的 bundle_generated_default 对象字面量。
 */
export function locateBundleLiteralSpan(scriptContent) {
  if (typeof scriptContent !== 'string' || !scriptContent.trim()) {
    throw new UnpackError('unpack.非世界树卡', NON_YGG_HINT);
  }

  // 优先匹配紧邻 // adapter/bundle.generated.json 的声明，再回退语句起点声明。
  const anchoredPattern = /(?:^|[\r\n])\s*\/\/\s*adapter\/bundle\.generated\.json[^\r\n]*[\r\n]+\s*(?:var|let|const)\s+bundle_generated_default\s*=/gu;
  const fallbackPattern = /(?:^|[\r\n;])\s*(?:var|let|const)\s+bundle_generated_default\s*=/gu;

  const anchoredMatch = anchoredPattern.exec(scriptContent);
  if (anchoredMatch) {
    return parseStaticObjectLiteral(scriptContent, anchoredMatch.index + anchoredMatch[0].length);
  }
  const fallbackMatch = fallbackPattern.exec(scriptContent);
  if (fallbackMatch) {
    return parseStaticObjectLiteral(scriptContent, fallbackMatch.index + fallbackMatch[0].length);
  }

  throw new UnpackError('unpack.非世界树卡', NON_YGG_HINT);
}

export function locateYggScript(card) {
  const scripts = card?.data?.extensions?.tavern_helper?.scripts
    ?? card?.extensions?.tavern_helper?.scripts;
  if (!Array.isArray(scripts) || scripts.length === 0) {
    throw new UnpackError('unpack.非世界树卡', NON_YGG_HINT);
  }
  const byName = scripts.find(
    item => isPlainObject(item) && item.name === '世界树' && typeof item.content === 'string' && item.content.trim(),
  );
  if (byName) return byName;

  const bySignature = scripts.find(
    item => isPlainObject(item)
      && typeof item.content === 'string'
      && item.content.includes('bundle_generated_default')
      && item.content.includes(WORLDBOOK_ROOT),
  );
  if (bySignature) return bySignature;

  throw new UnpackError('unpack.非世界树卡', NON_YGG_HINT);
}
