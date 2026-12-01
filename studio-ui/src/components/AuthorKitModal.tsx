import {useCallback, useEffect, useState} from 'react';
import {AlertTriangle, BookDown, CheckCircle2, CloudDownload, HardDriveDownload, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {AuthorKitStatus, SyncAuthorKitResult, WorkspaceInfo} from '../bridge/types';
import {loadSyncClaudeSkillsPref, saveSyncClaudeSkillsPref} from './NewProjectModal';

export interface AuthorKitModalProps {
  workspace: WorkspaceInfo | null;
  onClose: () => void;
  onSynced: () => Promise<void> | void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

function formatSyncTime(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString();
  } catch {
    return iso;
  }
}

export function AuthorKitModal({
  workspace,
  onClose,
  onSynced,
  onNotify,
}: AuthorKitModalProps) {
  const bridge = useStudioBridge();
  const [status, setStatus] = useState<AuthorKitStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [syncClaudeSkills, setSyncClaudeSkills] = useState(() => loadSyncClaudeSkillsPref());
  const [runningMode, setRunningMode] = useState<'online' | 'bundled' | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SyncAuthorKitResult | null>(null);

  const loadStatus = useCallback(async () => {
    if (!bridge.getAuthorKitStatus) {
      setLoadingStatus(false);
      return;
    }
    setLoadingStatus(true);
    try {
      const next = await bridge.getAuthorKitStatus();
      setStatus(next);
      if (next.installed?.syncClaudeSkills) {
        setSyncClaudeSkills(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取当前项目同步状态失败');
    } finally {
      setLoadingStatus(false);
    }
  }, [bridge]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleToggleClaude = (checked: boolean) => {
    setSyncClaudeSkills(checked);
    saveSyncClaudeSkillsPref(checked);
  };

  const runSync = async (mode: 'online' | 'bundled') => {
    if (!bridge.syncAuthorKit) {
      setError('当前宿主不支持同步 Skill 与作者指南');
      return;
    }
    setRunningMode(mode);
    setError(null);
    setOnlineError(null);
    setResult(null);
    saveSyncClaudeSkillsPref(syncClaudeSkills);

    try {
      const res = await bridge.syncAuthorKit({
        mode,
        syncClaudeSkills,
      });
      setResult(res);
      await loadStatus();
      await onSynced();
      const sourceLabel = res.source === 'online' ? 'GitHub 最新版' : `内置离线版 v${res.version}`;
      onNotify(
        `已同步 ${res.skillCount} 个 Skill 与 ${res.docCount} 份作者指南（来源：${sourceLabel}）`,
        'ok',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '同步失败';
      if (mode === 'online') {
        setOnlineError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setRunningMode(null);
    }
  };

  const running = runningMode !== null;
  const installed = status?.installed ?? null;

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

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <BookDown size={16} />
            <span>同步官方 Skill 与作者指南</span>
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

        <div className="card kit-status-card">
          <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
            <strong>当前项目：{workspace?.projectName ?? '未打开'}</strong>
            {installed ? (
              <span className="badge badge-accent">
                已同步 · {installed.source === 'online' ? 'GitHub 在线' : `内置 v${installed.version}`}
              </span>
            ) : (
              <span className="badge">尚未同步</span>
            )}
          </div>
          {loadingStatus ? (
            <div className="muted" style={{fontSize: 12}}>正在读取当前同步状态…</div>
          ) : installed ? (
            <div className="muted" style={{fontSize: 12}}>
              上次同步：{formatSyncTime(installed.syncedAt)} · 版本 <span className="mono">{installed.version}</span> ·
              Skill {installed.skillCount} 个 · 文档 {installed.docCount} 份
              {installed.syncClaudeSkills ? '（含 .claude/skills/）' : ''}
            </div>
          ) : (
            <div className="muted" style={{fontSize: 12}}>
              当前项目尚未写入官方作者 Skill 与《作者指南》文档，点击下方按钮即可一键同步。
            </div>
          )}
        </div>

        <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12}}>
          <div style={{fontWeight: 600}}>写入位置与安全隔离说明</div>
          <div className="muted">
            • <span className="mono">.agents/skills/</span>：仅更新官方 <span className="mono">ygg-*</span>、<span className="mono">shared/</span> 与 <span className="mono">README.md</span>，严格保留你的其他自定义 Skill。
          </div>
          <div className="muted">
            • <span className="mono">世界树文档/</span>：完整镜像官方《作者指南》《写作规范》与参考手册，可在左侧树只读查阅。
          </div>
          <div className="muted">
            • 绝不触碰 <span className="mono">世界书/</span>、<span className="mono">外观/</span>、<span className="mono">卡面.yaml</span>，且绝不计入世界书检查、哈希或角色卡打包产物。
          </div>
        </div>

        <label className="modal-checkbox-row">
          <input
            type="checkbox"
            checked={syncClaudeSkills}
            disabled={running}
            onChange={e => handleToggleClaude(e.target.checked)}
          />
          <span>同时同步到 .claude/skills/（适配 Claude Code，同样保留自定义 Skill）</span>
        </label>

        {running && (
          <div className="card" style={{borderColor: 'var(--accent)', fontSize: 12.5}}>
            {runningMode === 'online'
              ? '正在通过 Rust 安全链路拉取 GitHub 官方主干归档并校验解压…'
              : '正在解压内置离线快照并原子写入项目目录…'}
          </div>
        )}

        {onlineError && (
          <div className="card kit-fallback-box">
            <div style={{display: 'flex', alignItems: 'flex-start', gap: 6, color: 'var(--err)'}}>
              <AlertTriangle size={15} style={{flexShrink: 0, marginTop: 2}} />
              <div style={{display: 'flex', flexDirection: 'column', gap: 4}}>
                <strong>在线拉取失败</strong>
                <div style={{fontSize: 12, color: 'var(--text)'}}>{onlineError}</div>
              </div>
            </div>
            <div style={{display: 'flex', justifyContent: 'flex-end'}}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={running}
                onClick={() => { void runSync('bundled'); }}
              >
                <HardDriveDownload size={13} />
                <span>
                  改用内置离线版本写入
                  {status ? `（v${status.bundledVersion}）` : ''}
                </span>
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>
            {error}
          </div>
        )}

        {result && (
          <div className="card" style={{borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 5}}>
            <div style={{display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-text)', fontWeight: 600}}>
              <CheckCircle2 size={15} />
              <span>
                同步完成（{result.source === 'online' ? 'GitHub 最新版' : `内置离线版 v${result.version}`}）
              </span>
            </div>
            <div className="muted" style={{fontSize: 12}}>
              官方 Skill {result.skillCount} 个（共 {result.skillFileCount} 个文件） · 作者文档 {result.docCount} 份
            </div>
            <div className="mono muted" style={{fontSize: 11.5}}>
              写入目录：{result.targetPaths.join(' 、 ')}
            </div>
          </div>
        )}

        <div className="kit-actions-row">
          <button
            type="button"
            className="btn"
            disabled={running}
            onClick={() => { void runSync('bundled'); }}
            title={
              status
                ? `使用随应用内置的离线版本 v${status.bundledVersion}（${status.bundledSkillCount} 个 Skill · ${status.bundledDocCount} 份文档，构建于 ${status.bundledBuiltDate}）`
                : '使用应用内置的离线版本'
            }
          >
            <HardDriveDownload size={13} />
            <span>
              使用内置离线版本
              {status ? `（v${status.bundledVersion} · ${status.bundledSkillCount} Skill / ${status.bundledDocCount} 文档）` : ''}
            </span>
          </button>
          <div style={{display: 'flex', gap: 8}}>
            <button type="button" className="btn" disabled={running} onClick={onClose}>
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={running}
              onClick={() => { void runSync('online'); }}
            >
              <CloudDownload size={13} />
              <span>{runningMode === 'online' ? '拉取中…' : '拉取最新版本（GitHub）'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
