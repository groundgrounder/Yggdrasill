import type {TerminalProfile} from '../bridge/types';
import type {TerminalSessionMeta} from '../types/studio';

export const TERMINAL_PROFILE_STORAGE_KEY = 'ygg-studio:terminal-profile-id';

export const FALLBACK_PROFILES: TerminalProfile[] = [
  {id: 'shell', name: 'Shell', command: '', args: [], env: {}, builtin: true},
];

/**
 * 安全的带引号参数解析器：支持单引号/双引号包裹含空格参数，输出纯 argv 数组，绝不经 shell 拼接。
 */
export function parseArgsInput(raw: string): string[] {
  const args: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const uncPrefix = ch === '\\' && raw[i + 1] === '\\' &&
      (!current || current.endsWith('=')) && /[^\s"'\\]/.test(raw[i + 2] ?? '');
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (quote === '"') {
      if (ch === '"') {
        quote = null;
      } else if (ch === '\\' && i + 1 < raw.length && (raw[i + 1] === '"' || raw[i + 1] === '\\')) {
        // Windows 路径末尾的反斜杠可直接跟闭引号，避免要求手动补写第二个反斜杠。
        const windowsPathEnd = raw[i + 1] === '"' &&
          (i + 2 === raw.length || /\s/.test(raw[i + 2])) &&
          /(?:^|=)(?:[a-z]:\\|\\\\[^\\]+\\)/i.test(current);
        if (windowsPathEnd) {
          current += ch;
        } else {
          current += uncPrefix ? '\\\\' : raw[i + 1];
          i += 1;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        args.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }

    if (
      ch === '\\' &&
      i + 1 < raw.length &&
      (/\s/.test(raw[i + 1]) || raw[i + 1] === '"' || raw[i + 1] === "'" || raw[i + 1] === '\\')
    ) {
      current += uncPrefix ? '\\\\' : raw[i + 1];
      hasToken = true;
      i += 1;
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (quote !== null) {
    throw new Error('启动参数引号未闭合，请检查单引号或双引号');
  }
  if (hasToken) {
    args.push(current);
  }
  return args;
}

/**
 * 将纯 argv 数组反向格式化为可编辑的命令行参数文本。
 */
export function formatArgsInput(args: string[]): string {
  return args
    .map(arg => {
      if (arg === '') return '""';
      if (arg.includes('\\')) return "'" + arg.replace(/'/g, "'\"'\"'") + "'";
      if (/[\s"']/.test(arg)) {
        const escaped = arg.replace(/"/g, '\\"');
        return `"${escaped}"`;
      }
      return arg;
    })
    .join(' ');
}

/**
 * 解析多行 `KEY=VALUE` 自定义环境变量文本，忽略空行与 `#` 注释行并执行格式校验。
 */
export function parseEnvInput(raw: string): {env: Record<string, string>; error?: string} {
  const env: Record<string, string> = {};
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const lineNo = i + 1;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量格式错误，请使用 KEY=VALUE 格式`,
      };
    }
    const key = line.slice(0, eqIdx).trim();
    const value = line.slice(eqIdx + 1);
    if (!key) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量名不能为空`,
      };
    }
    if (/[\s=\0]/.test(key)) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量名「${key}」包含非法空白或字符`,
      };
    }
    if (value.includes('\0')) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量「${key}」的值包含非法空字符`,
      };
    }
    env[key] = value;
  }

  return {env};
}

export function formatEnvInput(env?: Record<string, string>): string {
  if (!env) return '';
  return Object.keys(env)
    .sort()
    .map(key => `${key}=${env[key]}`)
    .join('\n');
}

export function readStoredTerminalProfileId(
  storage: Pick<Storage, 'getItem'> | null | undefined,
): string {
  try {
    const saved = storage?.getItem(TERMINAL_PROFILE_STORAGE_KEY)?.trim();
    return saved || 'shell';
  } catch {
    return 'shell';
  }
}

export function writeStoredTerminalProfileId(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  profileId: string,
): void {
  try {
    storage?.setItem(TERMINAL_PROFILE_STORAGE_KEY, profileId);
  } catch {
    // 忽略受限存储环境
  }
}

/**
 * 为多实例终端生成不冲突的清晰标签名（如 Shell、Shell 2、自定义配置档名 2）。
 */
export function allocateTerminalTitle(
  baseName: string,
  existingSessions: ReadonlyArray<Pick<TerminalSessionMeta, 'title'>>,
): string {
  const clean = baseName.trim() || 'Shell';
  const used = new Set(existingSessions.map(s => s.title));
  if (!used.has(clean)) return clean;
  let index = 2;
  while (used.has(`${clean} ${index}`)) {
    index += 1;
  }
  return `${clean} ${index}`;
}
