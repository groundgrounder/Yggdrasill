import {useEffect, useState} from 'react';
import {AlertTriangle, CheckCircle2, Play, Save, Search, Wrench, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {
  FormatWorldbookSummary,
  HostCapabilities,
  MigrateWorldbookSummary,
  WorkspaceInfo,
} from '../bridge/types';

export interface WorldbookToolsModalProps {
  workspace: WorkspaceInfo | null;
  capabilities?: HostCapabilities | null;
  dirtyFileCount?: number;
  onSaveAllDirty?: () => Promise<boolean>;
  onAfterWrite: (affectedPaths: string[]) => Promise<void> | void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type ToolTabId = 'format' | 'migrate';

export function WorldbookToolsModal({
  workspace,
  capabilities = null,
  dirtyFileCount = 0,
  onSaveAllDirty,
  onAfterWrite,
  onClose,
  onNotify,
}: WorldbookToolsModalProps) {
  const bridge = useStudioBridge();
  const isReadonly = Boolean(workspace?.readonly || !capabilities?.canWrite);
  const canSnapshot = Boolean(capabilities?.canSnapshot);

  const [activeTab, setActiveTab] = useState<ToolTabId>('format');
  const [createSnapshotFirst, setCreateSnapshotFirst] = useState(true);
  const [multiOnly, setMultiOnly] = useState(false);

  const [running, setRunning] = useState(false);
  const [savingDirty, setSavingDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formatResult, setFormatResult] = useState<FormatWorldbookSummary | null>(null);
  const [migrateResult, setMigrateResult] = useState<MigrateWorldbookSummary | null>(null);

  const busy = running || savingDirty;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  const handleSaveAllDirty = async () => {
    if (!onSaveAllDirty || busy) return;
    setSavingDirty(true);
    setError(null);
    try {
      await onSaveAllDirty();
    } finally {
      setSavingDirty(false);
    }
  };

  const handleRunFormat = async (write: boolean) => {
    if (!bridge.runFormatWorldbook || busy) return;
    setRunning(true);
    setError(null);
    try {
      const res = await bridge.runFormatWorldbook({
        write,
        createSnapshotFirst: canSnapshot && createSnapshotFirst,
      });
      setFormatResult(res);
      if (write) {
        await onAfterWrite(res.writtenFiles);
        const msg =
          res.writtenFiles.length > 0
            ? `全库格式化完成：已写入 ${res.writtenFiles.length} 份文件（可在「改动」面板审阅 Diff 或回滚）`
            : '全库 YAML 均已符合规范格式，无需改写';
        onNotify(msg, res.errors.length > 0 ? 'err' : 'ok');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '执行全库格式化失败');
    } finally {
      setRunning(false);
    }
  };

  const handleRunMigrate = async (write: boolean) => {
    if (!bridge.runMigrateWorldbook || busy) return;
    setRunning(true);
    setError(null);
    try {
      const res = await bridge.runMigrateWorldbook({
        write,
        multiOnly,
        createSnapshotFirst: canSnapshot && createSnapshotFirst,
      });
      setMigrateResult(res);
      if (write) {
        const affected = [...new Set(res.changes.map(c => c.file))];
        await onAfterWrite(affected);
        const msg =
          res.changes.length > 0
            ? `角色档案迁移完成：迁移 ${res.migratedGroups} 个角色组、变更 ${res.changes.length} 份文件（可在「改动」面板审阅 Diff 或回滚）`
            : '所有角色组均已是两层规范结构，无需迁移';
        onNotify(msg, 'ok');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '执行角色档案迁移失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="世界书规范工具"
      onClick={busy ? undefined : onClose}
    >
      <div
        className="modal-card"
        style={{maxWidth: 660}}
        data-worldbook-tools-modal="true"
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <Wrench size={16} />
            <span>世界书规范工具</span>
          </h3>
          <button
            type="button"
            className="btn icon-btn btn-ghost"
            disabled={busy}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        <div className="modal-tab-strip" role="tablist" aria-label="规范工具页签">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'format'}
            className={activeTab === 'format' ? 'modal-tab-btn active' : 'modal-tab-btn'}
            disabled={busy}
            onClick={() => {
              setActiveTab('format');
              setError(null);
            }}
          >
            全库 YAML 格式化（ygg format）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'migrate'}
            className={activeTab === 'migrate' ? 'modal-tab-btn active' : 'modal-tab-btn'}
            disabled={busy}
            onClick={() => {
              setActiveTab('migrate');
              setError(null);
            }}
          >
            两层角色档案迁移（ygg migrate）
          </button>
        </div>

        {dirtyFileCount > 0 && (
          <div className="card pack-dirty-banner" role="status">
            <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
              <AlertTriangle size={15} style={{flexShrink: 0}} />
              <span>
                当前有 <strong>{dirtyFileCount}</strong> 个已打开标签尚未保存，执行写入前建议先保存全部以免覆盖未保存编辑。
              </span>
            </div>
            {onSaveAllDirty && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => {
                  void handleSaveAllDirty();
                }}
              >
                <Save size={13} />
                <span>{savingDirty ? '保存中…' : '先保存全部'}</span>
              </button>
            )}
          </div>
        )}

        {activeTab === 'format' && (
          <>
            <div className="muted" style={{fontSize: 12.5}}>
              按世界树官方字段顺序与 YAML 缩进规范统一整理全部受管世界书文件，支持先预演再安全写回。
            </div>

            {canSnapshot && (
              <label className="modal-checkbox-row">
                <input
                  type="checkbox"
                  checked={createSnapshotFirst}
                  disabled={busy}
                  onChange={e => setCreateSnapshotFirst(e.target.checked)}
                />
                <span>执行前自动拍摄全库快照以便一键回滚</span>
              </label>
            )}

            <div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
              <button
                type="button"
                className="btn"
                data-tools-format-check="true"
                disabled={busy || !bridge.runFormatWorldbook}
                onClick={() => {
                  void handleRunFormat(false);
                }}
              >
                <Search size={13} />
                <span>{running ? '处理中…' : '预演检查'}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                data-tools-format-write="true"
                disabled={busy || isReadonly || !bridge.runFormatWorldbook}
                onClick={() => {
                  void handleRunFormat(true);
                }}
              >
                <Play size={13} />
                <span>{running ? '执行中…' : '执行写入'}</span>
              </button>
            </div>

            {formatResult && (
              <div className="card tools-result-card" data-tools-format-result="true">
                <div className="tools-result-summary">
                  <CheckCircle2 size={14} style={{color: formatResult.errors.length ? 'var(--err)' : 'var(--accent-text)'}} />
                  <strong>
                    {formatResult.mode === 'write' ? '格式化写入完成' : '预演检查结果'}
                  </strong>
                  <span className="muted">
                    扫描 {formatResult.totalFiles} 份 · 待改/差异 {formatResult.changedFiles.length} 份 ·
                    已写入 {formatResult.writtenFiles.length} 份 · 异常 {formatResult.errors.length} 份
                  </span>
                </div>
                {formatResult.snapshotId && (
                  <div className="muted" style={{fontSize: 11.5}}>
                    已自动拍摄快照：<code className="mono">{formatResult.snapshotId}</code>
                  </div>
                )}
                {formatResult.changedFiles.length === 0 && formatResult.errors.length === 0 ? (
                  <div className="muted" style={{fontSize: 12}}>
                    全部世界书文件均已符合官方格式规范，0 差异。
                  </div>
                ) : (
                  <div className="tools-result-list">
                    {formatResult.changedFiles.map(file => (
                      <div key={file} className="tools-result-row mono">
                        <span className="badge badge-info">
                          {formatResult.mode === 'write' ? '已格式化' : '待格式化'}
                        </span>
                        <span>{file}</span>
                      </div>
                    ))}
                    {formatResult.errors.map((item, idx) => (
                      <div key={`${item.file}:${idx}`} className="tools-result-row" style={{color: 'var(--err)'}}>
                        <span className="badge badge-err">异常</span>
                        <span className="mono">{item.file}</span>
                        <span>{item.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === 'migrate' && (
          <>
            <div className="muted" style={{fontSize: 12.5}}>
              将旧版单层角色档案无损升级为 v0.7.0 两层结构（公共基本信息上提至组级 <code className="mono">基本信息.txt</code>、初始能力沿前置链去重），落盘前自动逐分期校验 100% 深度等价。
            </div>

            <div style={{display: 'flex', flexDirection: 'column', gap: 6}}>
              <label className="modal-checkbox-row">
                <input
                  type="checkbox"
                  checked={multiOnly}
                  disabled={busy}
                  onChange={e => setMultiOnly(e.target.checked)}
                />
                <span>仅迁移含多份时期档案的角色组（<code className="mono">--multi-only</code>）</span>
              </label>
              {canSnapshot && (
                <label className="modal-checkbox-row">
                  <input
                    type="checkbox"
                    checked={createSnapshotFirst}
                    disabled={busy}
                    onChange={e => setCreateSnapshotFirst(e.target.checked)}
                  />
                  <span>执行前自动拍摄全库快照以便一键回滚</span>
                </label>
              )}
            </div>

            <div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
              <button
                type="button"
                className="btn"
                data-tools-migrate-check="true"
                disabled={busy || !bridge.runMigrateWorldbook}
                onClick={() => {
                  void handleRunMigrate(false);
                }}
              >
                <Search size={13} />
                <span>{running ? '处理中…' : '预演检查'}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                data-tools-migrate-write="true"
                disabled={busy || isReadonly || !bridge.runMigrateWorldbook}
                onClick={() => {
                  void handleRunMigrate(true);
                }}
              >
                <Play size={13} />
                <span>{running ? '执行中…' : '执行写入'}</span>
              </button>
            </div>

            {migrateResult && (
              <div className="card tools-result-card" data-tools-migrate-result="true">
                <div className="tools-result-summary">
                  <CheckCircle2 size={14} style={{color: 'var(--accent-text)'}} />
                  <strong>
                    {migrateResult.mode === 'write' ? '两层角色迁移完成' : '迁移预演结果'}
                  </strong>
                  <span className="muted">
                    总角色组 {migrateResult.totalGroups} · 迁移 {migrateResult.migratedGroups} ·
                    跳过 {migrateResult.skippedGroups} · 文件变更 {migrateResult.changes.length} 项
                  </span>
                </div>
                {migrateResult.snapshotId && (
                  <div className="muted" style={{fontSize: 11.5}}>
                    已自动拍摄快照：<code className="mono">{migrateResult.snapshotId}</code>
                  </div>
                )}
                {migrateResult.changes.length > 0 && (
                  <div className="tools-result-list">
                    {migrateResult.changes.map((c, idx) => (
                      <div key={`${c.op}:${c.file}:${idx}`} className="tools-result-row mono">
                        <span
                          className={
                            c.op === '新增'
                              ? 'badge badge-accent'
                              : c.op === '删除'
                                ? 'badge badge-err'
                                : 'badge badge-warn'
                          }
                        >
                          {c.op}
                        </span>
                        <span>{c.file}</span>
                      </div>
                    ))}
                  </div>
                )}
                {migrateResult.groups.length > 0 && (
                  <div className="tools-result-list" style={{maxHeight: 170}}>
                    {migrateResult.groups.map(g => (
                      <div key={g.groupId} className="tools-result-row">
                        <span
                          className={g.status === '跳过' ? 'badge' : 'badge badge-accent'}
                          style={{flexShrink: 0}}
                        >
                          {g.status}
                        </span>
                        <strong>{g.groupId}</strong>
                        <span className="muted">({g.profileCount} 份档案)</span>
                        <span className="muted">{g.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {error && (
          <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)', fontSize: 12.5}}>
            {error}
          </div>
        )}

        <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
