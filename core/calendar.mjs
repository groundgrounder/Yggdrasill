import {normalizeCalendar} from './schema-i18n.mjs';
import {has, isMap} from './utils.mjs';

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const validPrefix = prefix => typeof prefix === 'string'
  && !/[\r\n\t]/u.test(prefix)
  && !/^\s/u.test(prefix)
  && prefix.replace(/ $/u, '') === prefix.trimEnd();

export function createCalendar(rawDeclaration) {
  const requiredKeys = ['前缀', '年位数', '月数', '每月天数'];
  const allowedKeys = [...requiredKeys, 'format'];
  const fail = message => { throw new Error(message || '纪年声明须有合法的前缀、年位数、月数与每月天数'); };
  if (!isMap(rawDeclaration)) fail();
  const normalized = normalizeCalendar(rawDeclaration);
  if (normalized.issues.length) fail(normalized.issues[0].说明);
  const declaration = normalized.value;
  if (!isMap(declaration) || requiredKeys.some(key => !has(declaration, key))
    || Object.keys(declaration).some(key => !allowedKeys.includes(key))) fail();
  const formatStyle = has(declaration, 'format') ? declaration.format : (normalized.locale === 'en' ? 'iso' : 'cjk');
  if (formatStyle !== 'iso' && formatStyle !== 'cjk') fail('纪年 format 须为 iso 或 cjk');
  const prefix = declaration.前缀;
  const digits = declaration.年位数;
  const monthCount = declaration.月数;
  // 年天数最多 99×99=9801；11 位年乘上去仍在安全整数内，12 位会溢出。
  if (!validPrefix(prefix) || !Number.isSafeInteger(digits) || digits < 1 || digits > 11
    || !Number.isSafeInteger(monthCount) || monthCount < 1 || monthCount > 99) fail();
  const months = Array.isArray(declaration.每月天数) ? [...declaration.每月天数] : Array(monthCount).fill(declaration.每月天数);
  if (months.length !== monthCount || months.some(day => !Number.isSafeInteger(day) || day < 1 || day > 99)) fail();
  const offsets = [0];
  for (const days of months) offsets.push(offsets.at(-1) + days);
  const yearDays = offsets.at(-1);
  const cjkExpression = new RegExp(`^${escape(prefix)}(前)?(\\d{${digits}})年(?:(\\d{2})月(\\d{2})日)?$`);
  const isoExpression = new RegExp(`^${escape(prefix)}(-)?(\\d{${digits}})(?:-(\\d{2})-(\\d{2}))?$`);
  function parseMatch(value, expression) {
    const match = typeof value === 'string' && expression.exec(value);
    if (!match || match[0] !== value) return null;
    const pre = Boolean(match[1]);
    const rawYear = Number(match[2]);
    if (pre && rawYear === 0) return null;
    const yearNum = pre ? -rawYear : rawYear;
    const month = Number(match[3]), day = Number(match[4]);
    if (match[3] && (month < 1 || month > monthCount || day < 1 || day > months[month - 1])) return null;
    const start = yearNum * yearDays + (match[3] ? offsets[month - 1] + day - 1 : 0);
    const end = start + (match[3] ? 1 : yearDays);
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) ? [start, end] : null;
  }
  function time(value) {
    return parseMatch(value, isoExpression) ?? parseMatch(value, cjkExpression);
  }
  function year(value) {
    const interval = time(value);
    return interval ? Math.floor(interval[0] / yearDays) : null;
  }
  function format(value) {
    if (!Number.isSafeInteger(value)) return null;
    const abs = Math.abs(value);
    if (String(abs).length > digits) return null;
    const yearText = String(abs).padStart(digits, '0');
    const result = formatStyle === 'iso'
      ? `${prefix}${value < 0 ? '-' : ''}${yearText}`
      : `${prefix}${value < 0 ? '前' : ''}${yearText}年`;
    return year(result) === value ? result : null;
  }
  function formatDay(value) {
    if (!Number.isSafeInteger(value)) return null;
    const y = Math.floor(value / yearDays);
    const abs = Math.abs(y);
    if (String(abs).length > digits) return null;
    const offset = value - y * yearDays;
    let month = 0;
    while (month < monthCount - 1 && offset >= offsets[month + 1]) month++;
    const yearText = String(abs).padStart(digits, '0');
    const mm = String(month + 1).padStart(2, '0');
    const dd = String(offset - offsets[month] + 1).padStart(2, '0');
    const result = formatStyle === 'iso'
      ? `${prefix}${y < 0 ? '-' : ''}${yearText}-${mm}-${dd}`
      : `${prefix}${y < 0 ? '前' : ''}${yearText}年${mm}月${dd}日`;
    return time(result)?.[0] === value ? result : null;
  }
  const pattern = formatStyle === 'iso'
    ? `${prefix}${'Y'.repeat(digits)}[-MM-DD]`
    : `${prefix}${'Y'.repeat(digits)}年[MM月DD日]`;
  return {time, year, format, formatDay, yearDays, pattern, style: formatStyle};
}
