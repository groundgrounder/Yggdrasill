import {memo, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  GitCompare,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {
  CheckResult,
  FileDiffChange,
  HostCapabilities,
  SessionDiffResult,
  SnapshotMeta,
} from '../bridge/types';
import type {DockRegionId, RightTabId} from '../types/studio';

export interface RightSidebarProps {
  activeTab: RightTabId;
  check: CheckResult | null;
  capabilities: HostCapabilities | null;
  refreshSeq: number;
  workspaceKey?: string;
  onChangeTab: (tab: RightTabId) => void;
  onOpenFile: (path: string, line?: number) => void;
  onAfterRollback: (affectedPaths?: string[]) => Promise<void>;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export interface DiagnosticsPanelProps {
  check: CheckResult | null;
  region?: DockRegionId;
  onOpenFile: (path: string, line?: number) => void;
}

export interface ChangesPanelProps {
  capabilities: HostCapabilities | null;
  refreshSeq: number;
  workspaceKey?: string;
  active?: boolean;
  region?: DockRegionId;
  onOpenFile: (path: string, line?: number) => void;
  onAfterRollback: (affectedPaths?: string[]) => Promise<void>;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export const DiagnosticsPanel = memo(function DiagnosticsPanel({
  check,
  region = 'right',
  onOpenFile,
}: DiagnosticsPanelProps) {
  const [diagLevel, setDiagLevel] = useState<'all' | 'error' | 'hint'>('all');
  const [diagQuery, setDiagQuery] = useState('');

  const filteredIssues = useMemo(() => {
    const q = diagQuery.trim().toLowerCase();
    return (check?.issues ?? []).filter(item => {
      if (diagLevel === 'error' && item.级别 !== '错误') return false;
      if (diagLevel === 'hint' && item.级别 !== '提示') return false;
      if (!q) return true;
      return (
        item.规则.toLowerCase().includes(q)
        || item.文件.toLowerCase().includes(q)
        || item.说明.toLowerCase().includes(q)
      );
    });
  }, [check, diagLevel, diagQuery]);

  const isBottom = region === 'bottom';

  return (
    <div
      className={isBottom ? 'panel-scroll dock-diagnostics-panel dock-diagnostics-bottom' : 'panel-scroll dock-diagnostics-panel'}
      data-tool-panel="diagnostics"
      data-dock-region={region}
    >
      <div className="dock-diagnostics-toolbar">
        <div className="dock-diagnostics-filters">
          <button
            type="button"
            className={diagLevel === 'all' ? 'btn btn-active' : 'btn'}
            onClick={() => setDiagLevel('all')}
          >
            全部 ({(check?.errors ?? 0) + (check?.hints ?? 0)})
          </button>
          <button
            type="button"
            className={diagLevel === 'error' ? 'btn btn-active' : 'btn'}
            onClick={() => setDiagLevel('error')}
          >
            仅错误 ({check?.errors ?? 0})
          </button>
          <button
            type="button"
            className={diagLevel === 'hint' ? 'btn btn-active' : 'btn'}
            onClick={() => setDiagLevel('hint')}
          >
            仅提示 ({check?.hints ?? 0})
          </button>
        </div>

        <input
          type="search"
          className="input dock-diagnostics-query"
          placeholder="按规则 / 文件 / 说明筛选…"
          value={diagQuery}
          onChange={e => setDiagQuery(e.target.value)}
        />
      </div>

      {filteredIssues.length === 0 ? (
        <div className="empty-state">
          <CheckCircle2 size={24} style={{color: 'var(--accent)'}} />
          <span>当前筛选范围内无诊断问题</span>
        </div>
      ) : (
        <div className="dock-diagnostics-list">
          {filteredIssues.map((item, idx) => {
            const targetPath = item.项目路径 || (item.文件 && item.文件 !== '.' ? `世界书/${item.文件}` : null);
            const isErr = item.级别 === '错误';
            return (
              <button
                key={`${item.规则}:${item.文件}:${idx}`}
                type="button"
                className="card dock-diagnostics-item"
                style={{
                  cursor: targetPath ? 'pointer' : 'default',
                  borderLeftWidth: 3,
                  borderLeftColor: isErr ? 'var(--err)' : 'var(--warn)',
                }}
                onClick={() => {
                  if (targetPath) onOpenFile(targetPath, item.行号 ?? undefined);
                }}
              >
                <div style={{display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600}}>
                  {isErr
                    ? <AlertCircle size={13} style={{color: 'var(--err)', flexShrink: 0}} />
                    : <AlertTriangle size={13} style={{color: 'var(--warn)', flexShrink: 0}} />}
                  <span>{item.规则}</span>
                </div>
                <div className="mono muted" style={{fontSize: 11, marginTop: 2}}>
                  {item.文件}{item.行号 ? `:${item.行号}` : ''}
                </div>
                <div style={{fontSize: 12, marginTop: 4}}>{item.说明}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});

export const ChangesPanel = memo(function ChangesPanel({
  capabilities,
  refreshSeq,
  workspaceKey,
  active = true,
  region = 'right',
  onOpenFile,
  onAfterRollback,
  onNotify,
}: ChangesPanelProps) {
  const bridge = useStudioBridge();

  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [selectedSnapId, setSelectedSnapId] = useState<string>('');
  const [diff, setDiff] = useState<SessionDiffResult | null>(null);
  const [selectedDiffPath, setSelectedDiffPath] = useState<string | null>(null);
  const [snapLabel, setSnapLabel] = useState('');
  const [busySnap, setBusySnap] = useState(false);
  const [confirmFile, setConfirmFile] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [wideSplit, setWideSplit] = useState<boolean>(() => (
    typeof window !== 'undefined' ? window.innerWidth >= 760 : true
  ));
  const diffReqSeqRef = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (region !== 'bottom') {
      setWideSplit(false);
      return;
    }
    const updateSplit = () => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
      const cw = containerRef.current?.clientWidth ?? vw;
      setWideSplit(vw >= 760 && cw >= 620);
    };
    updateSplit();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      observer = new ResizeObserver(updateSplit);
      observer.observe(containerRef.current);
    }
    window.addEventListener('resize', updateSplit);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateSplit);
    };
  }, [region]);

  useEffect(() => {
    diffReqSeqRef.current += 1;
    setSnapshots([]);
    setSelectedSnapId('');
    setDiff(null);
    setSelectedDiffPath(null);
    setConfirmFile(null);
    setConfirmAll(false);
  }, [workspaceKey]);

  const loadSnapshotsAndDiff = async (targetId?: string) => {
    const reqSeq = ++diffReqSeqRef.current;
    try {
      const list = await bridge.listSnapshots();
      if (reqSeq !== diffReqSeqRef.current) return;
      setSnapshots(list);
      const effectiveId = targetId || (list.some(s => s.id === selectedSnapId) ? selectedSnapId : (list[0]?.id ?? ''));
      setSelectedSnapId(effectiveId);
      if (effectiveId) {
        const diffRes = await bridge.getSessionDiff(effectiveId);
        if (reqSeq !== diffReqSeqRef.current) return;
        setDiff(diffRes);
      } else {
        setDiff({snapshotId: null, changes: []});
      }
    } catch {
      // 忽略只读模式无快照
    }
  };

  useEffect(() => {
    if (active) {
      void loadSnapshotsAndDiff();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, refreshSeq, bridge, workspaceKey]);

  const handleCreateSnapshot = async () => {
    setBusySnap(true);
    try {
      const meta = await bridge.createSnapshot(snapLabel.trim() || undefined);
      setSnapLabel('');
      setConfirmFile(null);
      setConfirmAll(false);
      await loadSnapshotsAndDiff(meta.id);
      onNotify(`已拍摄全库快照：${meta.label}（${meta.fileCount} 份文件）`, 'ok');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '拍摄快照失败', 'err');
    } finally {
      setBusySnap(false);
    }
  };

  const handleSelectSnapshot = async (id: string) => {
    const reqSeq = ++diffReqSeqRef.current;
    setSelectedSnapId(id);
    setConfirmFile(null);
    setConfirmAll(false);
    if (!id) {
      setDiff({snapshotId: null, changes: []});
      return;
    }
    try {
      const res = await bridge.getSessionDiff(id);
      if (reqSeq !== diffReqSeqRef.current) return;
      setDiff(res);
    } catch (error) {
      if (reqSeq !== diffReqSeqRef.current) return;
      onNotify(error instanceof Error ? error.message : '获取会话改动失败', 'err');
    }
  };

  const handleRollbackFile = async (relPath: string) => {
    if (!selectedSnapId) return;
    if (confirmFile !== relPath) {
      setConfirmFile(relPath);
      return;
    }
    setBusySnap(true);
    try {
      const res = await bridge.rollbackFile(selectedSnapId, relPath);
      setConfirmFile(null);
      await onAfterRollback([relPath]);
      await loadSnapshotsAndDiff(selectedSnapId);
      onNotify(`已回滚文件 ${relPath}（${res.action}）`, 'ok');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '单文件回滚失败', 'err');
    } finally {
      setBusySnap(false);
    }
  };

  const handleRollbackAll = async () => {
    if (!selectedSnapId) return;
    if (!confirmAll) {
      setConfirmAll(true);
      return;
    }
    setBusySnap(true);
    try {
      const res = await bridge.rollbackAll(selectedSnapId);
      setConfirmAll(false);
      await onAfterRollback([...res.restored, ...res.deleted]);
      await loadSnapshotsAndDiff(selectedSnapId);
      onNotify(`整场回滚完成：恢复 ${res.restored.length} 份、清理新增 ${res.deleted.length} 份`, 'ok');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '整场回滚失败', 'err');
    } finally {
      setBusySnap(false);
    }
  };

  const selectedChange: FileDiffChange | null =
    diff?.changes.find(c => c.path === selectedDiffPath) ?? diff?.changes[0] ?? null;

  const isSplit = region === 'bottom' && wideSplit;

  return (
    <div
      ref={containerRef}
      className={isSplit ? 'panel-scroll dock-changes-panel dock-changes-split' : 'panel-scroll dock-changes-panel'}
      data-tool-panel="changes"
      data-dock-region={region}
      data-layout={isSplit ? 'split' : 'stack'}
    >
      {!capabilities?.canSnapshot ? (
        <div className="empty-state">
          <span>当前工作区处于只读模式，不提供快照与回滚功能。</span>
        </div>
      ) : (
        <>
          <div className="dock-changes-controls">
            <div className="dock-changes-create-row">
              <input
                type="text"
                className="input"
                placeholder="可选快照备注（如：重构第一章前）"
                value={snapLabel}
                onChange={e => setSnapLabel(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={busySnap}
                onClick={() => { void handleCreateSnapshot(); }}
              >
                <Camera size={13} />
                <span>拍摄全库快照</span>
              </button>
            </div>

            {!isSplit && (
              <div className="muted" style={{fontSize: 11}}>
                快照保存在系统临时/外部目录，绝不向世界书目录写入任何缓存或隐藏文件。
              </div>
            )}

            {snapshots.length > 0 && (
              <div className="dock-changes-snap-row">
                <select
                  className="select dock-changes-snap-select"
                  value={selectedSnapId}
                  onChange={e => { void handleSelectSnapshot(e.target.value); }}
                >
                  {snapshots.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.label}（{s.fileCount} 文件）
                    </option>
                  ))}
                </select>

                <div className="dock-changes-snap-actions">
                  <span className="muted" style={{fontSize: 12, whiteSpace: 'nowrap'}}>
                    变更文件：{diff?.changes.length ?? 0} 项
                  </span>
                  <div style={{display: 'flex', gap: 4}}>
                    {confirmAll && (
                      <button type="button" className="btn btn-ghost" onClick={() => setConfirmAll(false)}>
                        取消
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busySnap || !diff?.changes.length}
                      onClick={() => { void handleRollbackAll(); }}
                    >
                      <RotateCcw size={12} />
                      <span>{confirmAll ? '确认整场回滚？' : '整场回滚'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {snapshots.length === 0 ? (
            <div className="empty-state">尚未拍摄会话快照，点击上方按钮开始追踪改动。</div>
          ) : !diff?.changes.length ? (
            <div className="empty-state">
              <CheckCircle2 size={22} style={{color: 'var(--accent)'}} />
              <span>当前磁盘与所选快照完全一致</span>
            </div>
          ) : (
            <div className={isSplit ? 'dock-changes-body is-split' : 'dock-changes-body'}>
              <div className="dock-changes-files">
                {diff.changes.map(change => {
                  const activeItem = selectedChange?.path === change.path;
                  const badgeCls = change.status === 'added'
                    ? 'badge badge-accent'
                    : change.status === 'deleted'
                      ? 'badge badge-err'
                      : 'badge badge-warn';
                  const statusText = change.status === 'added'
                    ? '新增'
                    : change.status === 'deleted'
                      ? '删除'
                      : '修改';
                  return (
                    <div
                      key={change.path}
                      className="card"
                      style={{
                        padding: '6px 8px',
                        cursor: 'pointer',
                        borderColor: activeItem ? 'var(--accent)' : undefined,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                      onClick={() => setSelectedDiffPath(change.path)}
                    >
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6}}>
                        <span className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>{change.path}</span>
                        <span className={badgeCls}>{statusText}</span>
                      </div>
                      <div style={{display: 'flex', justifyContent: 'flex-end', gap: 4}}>
                        {change.status !== 'deleted' && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={e => {
                              e.stopPropagation();
                              onOpenFile(change.path);
                            }}
                          >
                            打开
                          </button>
                        )}
                        {confirmFile === change.path && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={e => {
                              e.stopPropagation();
                              setConfirmFile(null);
                            }}
                          >
                            取消
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={busySnap}
                          onClick={e => {
                            e.stopPropagation();
                            void handleRollbackFile(change.path);
                          }}
                        >
                          <RotateCcw size={11} />
                          <span>{confirmFile === change.path ? '确认回滚此文件？' : '回滚此文件'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {selectedChange && (
                <div className="dock-changes-diff-pane">
                  <div className="muted mono" style={{fontSize: 11}}>
                    行级 Diff：{selectedChange.path}
                  </div>
                  <div className="diff-box">
                    {selectedChange.hunks.map((hunk, hIdx) => (
                      <div key={hIdx}>
                        <div className="diff-hunk-head">
                          @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
                        </div>
                        {hunk.lines.map((line, lIdx) => (
                          <div
                            key={lIdx}
                            className={
                              line.type === '+'
                                ? 'diff-line add'
                                : line.type === '-'
                                  ? 'diff-line del'
                                  : 'diff-line'
                            }
                          >
                            <span className="diff-ln">{line.oldLine ?? ''}</span>
                            <span className="diff-ln">{line.newLine ?? ''}</span>
                            <span>{line.type}{line.text}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
});

export const RightSidebar = memo(function RightSidebar({
  activeTab,
  check,
  capabilities,
  refreshSeq,
  workspaceKey,
  onChangeTab,
  onOpenFile,
  onAfterRollback,
  onNotify,
}: RightSidebarProps) {
  return (
    <aside className="studio-sidebar-right">
      <div className="panel-tabs">
        <button
          type="button"
          className={activeTab === 'diagnostics' ? 'panel-tab active' : 'panel-tab'}
          onClick={() => onChangeTab('diagnostics')}
        >
          <ShieldAlert size={13} />
          <span>诊断（{(check?.errors ?? 0) + (check?.hints ?? 0)}）</span>
        </button>
        <button
          type="button"
          className={activeTab === 'changes' ? 'panel-tab active' : 'panel-tab'}
          onClick={() => onChangeTab('changes')}
        >
          <GitCompare size={13} />
          <span>会话改动</span>
        </button>
      </div>

      {activeTab === 'diagnostics' && (
        <DiagnosticsPanel
          check={check}
          region="right"
          onOpenFile={onOpenFile}
        />
      )}

      {activeTab === 'changes' && (
        <ChangesPanel
          capabilities={capabilities}
          refreshSeq={refreshSeq}
          workspaceKey={workspaceKey}
          active={activeTab === 'changes'}
          region="right"
          onOpenFile={onOpenFile}
          onAfterRollback={onAfterRollback}
          onNotify={onNotify}
        />
      )}
    </aside>
  );
});
