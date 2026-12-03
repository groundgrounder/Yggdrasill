import {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  GitCompare,
  RotateCcw,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {
  CheckIssue,
  CheckResult,
  FileDiffChange,
  HostCapabilities,
  SessionDiffResult,
  SnapshotMeta,
} from '../bridge/types';
import type {DockRegionId, RightTabId} from '../types/studio';
import {
  formatDiagnosticsForAgent,
  groupDiagnostics,
  resolveIssueTargetPath,
  type DiagnosticsViewMode,
} from '../utils/diagnosticsTools';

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
  onSendToTerminal?: (text: string, label?: string) => void;
}

export interface DiagnosticsPanelProps {
  check: CheckResult | null;
  region?: DockRegionId;
  canTerminal?: boolean;
  onOpenFile: (path: string, line?: number) => void;
  onNotify?: (msg: string, tone?: 'ok' | 'err') => void;
  onSendToTerminal?: (text: string, label?: string) => void;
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
  canTerminal = false,
  onOpenFile,
  onNotify,
  onSendToTerminal,
}: DiagnosticsPanelProps) {
  const [diagLevel, setDiagLevel] = useState<'all' | 'error' | 'hint'>('all');
  const [diagQuery, setDiagQuery] = useState('');
  const [viewMode, setViewMode] = useState<DiagnosticsViewMode>('list');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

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

  const groupedIssues = useMemo(() => {
    if (viewMode === 'list') return [];
    return groupDiagnostics(filteredIssues, viewMode);
  }, [filteredIssues, viewMode]);

  const scopeLabel = useMemo(() => {
    const parts: string[] = [];
    if (diagLevel === 'error') parts.push('仅错误');
    else if (diagLevel === 'hint') parts.push('仅提示');
    else parts.push('全部');
    if (diagQuery.trim()) parts.push(`关键词:${diagQuery.trim()}`);
    return parts.join(' · ');
  }, [diagLevel, diagQuery]);

  const toggleGroupCollapsed = useCallback((groupKey: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);

  const copyIssuesText = useCallback(async (issuesToCopy: ReadonlyArray<CheckIssue>, label?: string) => {
    const formatted = formatDiagnosticsForAgent(issuesToCopy, label);
    try {
      await navigator.clipboard.writeText(formatted);
      onNotify?.(`已复制 ${issuesToCopy.length} 条诊断摘要`, 'ok');
    } catch {
      onNotify?.('复制诊断摘要失败，请检查剪贴板权限', 'err');
    }
  }, [onNotify]);

  const sendIssuesToTerminal = useCallback((issuesToSend: ReadonlyArray<CheckIssue>, label?: string) => {
    if (!onSendToTerminal || issuesToSend.length === 0) return;
    const formatted = formatDiagnosticsForAgent(issuesToSend, label);
    onSendToTerminal(formatted, label);
  }, [onSendToTerminal]);

  const renderIssueCard = (item: CheckIssue, key: string) => {
    const targetPath = resolveIssueTargetPath(item);
    const isErr = item.级别 === '错误';
    const openTarget = () => {
      if (targetPath) onOpenFile(targetPath, item.行号 ?? undefined);
    };
    return (
      <div
        key={key}
        role="button"
        tabIndex={targetPath ? 0 : -1}
        className="card dock-diagnostics-item"
        style={{
          cursor: targetPath ? 'pointer' : 'default',
          borderLeftWidth: 3,
          borderLeftColor: isErr ? 'var(--err)' : 'var(--warn)',
        }}
        onClick={openTarget}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openTarget();
          }
        }}
      >
        <div className="dock-diagnostics-item-head">
          <div style={{display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, minWidth: 0}}>
            {isErr
              ? <AlertCircle size={13} style={{color: 'var(--err)', flexShrink: 0}} />
              : <AlertTriangle size={13} style={{color: 'var(--warn)', flexShrink: 0}} />}
            <span className="dock-diagnostics-rule">{item.规则}</span>
          </div>
          <div className="dock-diagnostics-item-actions">
            <button
              type="button"
              className="btn icon-btn btn-ghost dock-diag-mini-btn"
              title="复制此条诊断"
              aria-label={`复制诊断 ${item.规则}`}
              onClick={e => {
                e.stopPropagation();
                void copyIssuesText([item], item.规则);
              }}
            >
              <Copy size={12} />
            </button>
            {canTerminal && onSendToTerminal && (
              <button
                type="button"
                className="btn icon-btn btn-ghost dock-diag-mini-btn"
                title="将此条诊断发往活跃终端"
                aria-label={`发往终端 ${item.规则}`}
                onClick={e => {
                  e.stopPropagation();
                  sendIssuesToTerminal([item], item.规则);
                }}
              >
                <Terminal size={12} />
              </button>
            )}
          </div>
        </div>
        <div className="mono muted" style={{fontSize: 11, marginTop: 2}}>
          {item.文件}{item.行号 ? `:${item.行号}` : ''}
        </div>
        <div style={{fontSize: 12, marginTop: 4}}>{item.说明}</div>
      </div>
    );
  };

  const isBottom = region === 'bottom';

  return (
    <div
      className={isBottom ? 'panel-scroll dock-diagnostics-panel dock-diagnostics-bottom' : 'panel-scroll dock-diagnostics-panel'}
      data-tool-panel="diagnostics"
      data-dock-region={region}
      data-diag-view-mode={viewMode}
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

        <div className="dock-diagnostics-controls-row">
          <div className="segmented-control" role="tablist" aria-label="诊断分组模式">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              className={viewMode === 'list' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setViewMode('list')}
            >
              列表
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'file'}
              className={viewMode === 'file' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setViewMode('file')}
            >
              按文件
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'rule'}
              className={viewMode === 'rule' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => setViewMode('rule')}
            >
              按规则
            </button>
          </div>

          <div className="dock-diagnostics-export-actions">
            <button
              type="button"
              className="btn"
              disabled={filteredIssues.length === 0}
              onClick={() => { void copyIssuesText(filteredIssues, scopeLabel); }}
              title="复制当前筛选结果的结构化诊断摘要"
              data-diag-action="copy"
            >
              <Copy size={12} />
              <span>复制诊断</span>
            </button>
            {canTerminal && onSendToTerminal && (
              <button
                type="button"
                className="btn"
                disabled={filteredIssues.length === 0}
                onClick={() => sendIssuesToTerminal(filteredIssues, scopeLabel)}
                title="将当前筛选诊断发送至活跃终端（不自动执行）"
                data-diag-action="send-terminal"
              >
                <Terminal size={12} />
                <span>发往终端</span>
              </button>
            )}
          </div>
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
      ) : viewMode === 'list' ? (
        <div className="dock-diagnostics-list">
          {filteredIssues.map((item, idx) => renderIssueCard(item, `${item.规则}:${item.文件}:${idx}`))}
        </div>
      ) : (
        <div className="dock-diagnostics-groups" data-diag-groups="true">
          {groupedIssues.map(group => {
            const collapsed = collapsedGroups.has(group.key);
            return (
              <div key={group.key} className="dock-diagnostics-group">
                <button
                  type="button"
                  className="dock-diagnostics-group-head"
                  aria-expanded={!collapsed}
                  onClick={() => toggleGroupCollapsed(group.key)}
                >
                  <span className="dock-diagnostics-group-title">
                    {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    <span className={viewMode === 'file' ? 'mono' : undefined} title={group.label}>
                      {group.label}
                    </span>
                  </span>
                  <span className="dock-diagnostics-group-badges">
                    {group.errorCount > 0 && (
                      <span className="badge badge-err">错 {group.errorCount}</span>
                    )}
                    {group.hintCount > 0 && (
                      <span className="badge badge-warn">提 {group.hintCount}</span>
                    )}
                  </span>
                </button>
                {!collapsed && (
                  <div className="dock-diagnostics-group-body">
                    {group.issues.map((item, idx) =>
                      renderIssueCard(item, `${group.key}:${item.规则}:${item.文件}:${idx}`),
                    )}
                  </div>
                )}
              </div>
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
  onSendToTerminal,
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
          canTerminal={Boolean(capabilities?.canTerminal)}
          onOpenFile={onOpenFile}
          onNotify={onNotify}
          onSendToTerminal={onSendToTerminal}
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
