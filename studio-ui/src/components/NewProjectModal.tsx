import {useEffect, useMemo, useState} from 'react';
import {ChevronDown, ChevronRight, FolderOpen, FolderPlus, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {
  CalendarConfig,
  CreateProjectResult,
  HostCapabilities,
  SyncAuthorKitResult,
} from '../bridge/types';
import {cleanDisplayPath} from './PackUnpackModals';

export const CLAUDE_SKILLS_PREF_KEY = 'ygg-studio:sync-claude-skills';

export function loadSyncClaudeSkillsPref(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(CLAUDE_SKILLS_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveSyncClaudeSkillsPref(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CLAUDE_SKILLS_PREF_KEY, enabled ? 'true' : 'false');
    }
  } catch {
    // 忽略受限环境
  }
}

/**
 * 拼接项目目录：支持「父目录 + 项目名」或直接填写目标目录，兼容 POSIX `/` 根与 Windows 盘符根（如 `D:\`）。
 */
export function joinProjectDir(baseDir: string, folderName: string): string {
  const rawBase = cleanDisplayPath(baseDir);
  const cleanName = folderName.trim().replace(/^[\\/]+|[\\/]+$/g, '');
  if (!rawBase) return cleanName;

  // Windows 盘符根（例如 D:\、D:/、D:\\）
  const driveRootMatch = rawBase.match(/^([a-zA-Z]:)([\\/]+)$/);
  if (driveRootMatch) {
    const drive = driveRootMatch[1];
    const sep = driveRootMatch[2].includes('\\') ? '\\' : '/';
    return cleanName ? `${drive}${sep}${cleanName}` : `${drive}${sep}`;
  }

  // POSIX 根目录（例如 /、///）
  if (/^\/+$/.test(rawBase)) {
    return cleanName ? `/${cleanName}` : '/';
  }

  const cleanBase = rawBase.replace(/[\\/]+$/, '');
  if (!cleanName) return cleanBase;
  const sep = cleanBase.includes('\\') && !cleanBase.includes('/') ? '\\' : '/';
  return `${cleanBase}${sep}${cleanName}`;
}

export function validateCalendarDraft(draft: {
  prefix: string;
  yearDigits: string;
  months: string;
  daysPerMonth: string;
}): {ok: true; value: CalendarConfig} | {ok: false; error: string} {
  if (!draft.prefix || draft.prefix.trim() !== draft.prefix) {
    return {ok: false, error: '纪年前缀须为无首尾空白的非空文本'};
  }
  const parseIntStrict = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : null;
  };
  const yearDigits = parseIntStrict(draft.yearDigits);
  if (yearDigits === null || yearDigits < 1 || yearDigits > 11) {
    return {ok: false, error: '年位数须为 1 至 11 之间的整数'};
  }
  const months = parseIntStrict(draft.months);
  if (months === null || months < 1 || months > 99) {
    return {ok: false, error: '月数须为 1 至 99 之间的整数'};
  }
  const daysPerMonth = parseIntStrict(draft.daysPerMonth);
  if (daysPerMonth === null || daysPerMonth < 1 || daysPerMonth > 99) {
    return {ok: false, error: '每月天数须为 1 至 99 之间的整数'};
  }
  return {
    ok: true,
    value: {
      prefix: draft.prefix,
      yearDigits,
      months,
      daysPerMonth,
    },
  };
}

export interface NewProjectModalProps {
  capabilities: HostCapabilities | null;
  onClose: () => void;
  onProjectCreated: (
    created: CreateProjectResult,
    syncResult: SyncAuthorKitResult | null,
    syncError: string | null,
  ) => Promise<void> | void;
}

export function NewProjectModal({
  capabilities,
  onClose,
  onProjectCreated,
}: NewProjectModalProps) {
  const bridge = useStudioBridge();
  const [baseDir, setBaseDir] = useState('');
  const [projectName, setProjectName] = useState('');
  const [showCalendar, setShowCalendar] = useState(false);
  const [prefix, setPrefix] = useState('纪元');
  const [yearDigits, setYearDigits] = useState('4');
  const [months, setMonths] = useState('12');
  const [daysPerMonth, setDaysPerMonth] = useState('30');

  const canSyncKit = Boolean(capabilities?.canSyncAuthorKit && bridge.syncAuthorKit);
  const [syncAuthorKit, setSyncAuthorKit] = useState(canSyncKit);
  const [syncClaudeSkills, setSyncClaudeSkills] = useState(() => loadSyncClaudeSkillsPref());
  const [running, setRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const targetDir = useMemo(() => joinProjectDir(baseDir, projectName), [baseDir, projectName]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !running) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [running, onClose]);

  const calendarPreview = useMemo(() => {
    const digits = Math.max(1, Math.min(11, Number(yearDigits) || 4));
    const p = prefix || '纪元';
    const m = months.trim() || '12';
    const d = daysPerMonth.trim() || '30';
    return `${p} ${'Y'.repeat(digits)}年 · ${m}月 · 每月${d}天`;
  }, [prefix, yearDigits, months, daysPerMonth]);

  const handleCreate = async () => {
    if (!bridge.createProject) {
      setError('当前宿主不支持原生新建项目');
      return;
    }
    if (!baseDir.trim()) {
      setError('请先选择或填写项目父目录');
      return;
    }
    if (!targetDir.trim()) {
      setError('请选择或填写项目目录');
      return;
    }
    const calCheck = validateCalendarDraft({prefix, yearDigits, months, daysPerMonth});
    if (!calCheck.ok) {
      setError(calCheck.error);
      setShowCalendar(true);
      return;
    }

    setRunning(true);
    setError(null);
    setStatusMessage('正在初始化 16 个标准目录与 4 份世界书基础设定…');
    try {
      const created = await bridge.createProject({
        projectDir: targetDir.trim(),
        calendar: calCheck.value,
      });

      if (bridge.openWorkspacePath) {
        setStatusMessage('正在打开新建项目工作区…');
        await bridge.openWorkspacePath(created.projectDir, 'directory');
      }

      let syncResult: SyncAuthorKitResult | null = null;
      let syncErrMsg: string | null = null;
      if (syncAuthorKit && bridge.syncAuthorKit) {
        saveSyncClaudeSkillsPref(syncClaudeSkills);
        setStatusMessage('正在同步最新官方 Skill 与作者指南（离线时自动回退内置版本）…');
        try {
          syncResult = await bridge.syncAuthorKit({
            mode: 'online_with_fallback',
            syncClaudeSkills,
          });
        } catch (err) {
          syncErrMsg = err instanceof Error ? err.message : '同步 Skill 与作者指南失败';
        }
      }

      await onProjectCreated(created, syncResult, syncErrMsg);
      onClose();
    } catch (err) {
      setStatusMessage(null);
      setError(err instanceof Error ? err.message : '新建项目失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <FolderPlus size={16} />
            <span>新建世界书项目</span>
          </h3>
          <button
            type="button"
            className="btn icon-btn btn-ghost"
            disabled={running}
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div className="muted" style={{fontSize: 12}}>
          按 <span className="mono">ygg init</span> 规范生成完整目录结构与最小合法设定，创建后可直接通过诊断检查。
        </div>

        <div className="form-field">
          <label className="form-label">项目位置（选择父目录或直接输入完整目标路径）</label>
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="例如：/home/author/worldbooks"
              value={baseDir}
              disabled={running}
              onChange={e => setBaseDir(e.target.value)}
            />
            {bridge.pickPath && (
              <button
                type="button"
                className="btn"
                disabled={running}
                onClick={() => {
                  void bridge
                    .pickPath?.({
                      kind: 'open-directory',
                      defaultPath: baseDir.trim() || undefined,
                    })
                    .then(picked => {
                      if (picked) setBaseDir(cleanDisplayPath(picked));
                    })
                    .catch(err => {
                      setError(err instanceof Error ? err.message : '选择目录失败');
                    });
                }}
              >
                <FolderOpen size={13} />
                <span>浏览</span>
              </button>
            )}
          </div>
        </div>

        <div className="form-field">
          <label className="form-label">项目子目录名（可选，留空则直接在上方目录中初始化）</label>
          <input
            type="text"
            className="input"
            placeholder="例如：我的世界书"
            value={projectName}
            disabled={running}
            onChange={e => setProjectName(e.target.value)}
          />
          {targetDir && (
            <div className="kit-path-preview mono" title={targetDir}>
              将创建于：{targetDir}
            </div>
          )}
        </div>

        <div className="card" style={{padding: 0, overflow: 'hidden'}}>
          <button
            type="button"
            className="modal-collapsible-toggle"
            disabled={running}
            onClick={() => setShowCalendar(v => !v)}
          >
            <span style={{display: 'inline-flex', alignItems: 'center', gap: 6}}>
              {showCalendar ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span>纪年参数</span>
            </span>
            <span className="muted mono" style={{fontSize: 11.5}}>
              {calendarPreview}
            </span>
          </button>

          {showCalendar && (
            <div className="modal-collapsible-body">
              <div className="modal-grid-2">
                <div className="form-field">
                  <label className="form-label">纪年前缀</label>
                  <input
                    type="text"
                    className="input"
                    value={prefix}
                    disabled={running}
                    onChange={e => setPrefix(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label">年位数（1–11）</label>
                  <input
                    type="number"
                    min={1}
                    max={11}
                    className="input mono"
                    value={yearDigits}
                    disabled={running}
                    onChange={e => setYearDigits(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label">月数（1–99）</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    className="input mono"
                    value={months}
                    disabled={running}
                    onChange={e => setMonths(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label">每月天数（1–99）</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    className="input mono"
                    value={daysPerMonth}
                    disabled={running}
                    onChange={e => setDaysPerMonth(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {canSyncKit && (
          <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
            <label className="modal-checkbox-row">
              <input
                type="checkbox"
                checked={syncAuthorKit}
                disabled={running}
                onChange={e => setSyncAuthorKit(e.target.checked)}
              />
              <span>创建后同步最新 Skill 与作者指南（含离线兜底）</span>
            </label>
            {syncAuthorKit && (
              <div style={{paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4}}>
                <label className="modal-checkbox-row">
                  <input
                    type="checkbox"
                    checked={syncClaudeSkills}
                    disabled={running}
                    onChange={e => setSyncClaudeSkills(e.target.checked)}
                  />
                  <span>同时同步到 .claude/skills/（适配 Claude Code）</span>
                </label>
                <div className="muted" style={{fontSize: 11.5}}>
                  默认写入 <span className="mono">.agents/skills/</span> 与只读参考目录{' '}
                  <span className="mono">世界树文档/</span>，不影响世界书与打包。
                </div>
              </div>
            )}
          </div>
        )}

        {running && statusMessage && (
          <div className="card" style={{borderColor: 'var(--accent)', fontSize: 12.5}}>
            {statusMessage}
          </div>
        )}

        {error && (
          <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>
            {error}
          </div>
        )}

        <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
          <button type="button" className="btn" disabled={running} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running || !baseDir.trim() || !targetDir.trim()}
            onClick={() => { void handleCreate(); }}
          >
            <FolderPlus size={13} />
            <span>{running ? '创建中…' : '创建并打开'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
