import {useEffect, useMemo, useRef, useState} from 'react';
import {
  CalendarClock,
  FileText,
  GitBranch,
  LayoutGrid,
  Users,
  X,
} from 'lucide-react';
import type {FileEntry, ViewSnapshot} from '../bridge/types';
import type {BuiltinViewId} from '../types/studio';
import {
  buildQuickOpenCandidates,
  searchQuickOpenCandidates,
  type QuickOpenCandidate,
} from '../utils/quickOpenSearch';

export interface QuickOpenModalProps {
  files: FileEntry[];
  snapshot?: ViewSnapshot | null;
  onSelectFile: (path: string) => void;
  onSelectView: (viewId: BuiltinViewId) => void;
  onClose: () => void;
}

function renderItemIcon(kind: QuickOpenCandidate['kind']) {
  switch (kind) {
    case 'view':
      return <LayoutGrid size={13} />;
    case 'event':
      return <CalendarClock size={13} />;
    case 'group':
      return <Users size={13} />;
    case 'chain':
      return <GitBranch size={13} />;
    default:
      return <FileText size={13} />;
  }
}

export function QuickOpenModal({
  files,
  snapshot = null,
  onSelectFile,
  onSelectView,
  onClose,
}: QuickOpenModalProps) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const allCandidates = useMemo(
    () => buildQuickOpenCandidates(files, snapshot),
    [files, snapshot],
  );

  const candidates = useMemo(
    () => searchQuickOpenCandidates(allCandidates, query, 60),
    [allCandidates, query],
  );

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    const activeEl = itemRefs.current[cursor];
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({block: 'nearest'});
    }
  }, [cursor, candidates]);

  const choose = (index: number) => {
    const item = candidates[index];
    if (!item) return;
    if (item.kind === 'view' && item.viewId) {
      onSelectView(item.viewId);
    } else if (item.targetPath) {
      onSelectFile(item.targetPath);
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card quick-open-card"
        style={{maxWidth: 620, gap: 8}}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setCursor(c => Math.min(Math.max(0, candidates.length - 1), c + 1));
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setCursor(c => Math.max(0, c - 1));
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            choose(cursor);
          }
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
          <input
            ref={inputRef}
            type="text"
            className="input"
            placeholder="快速打开文件、事件、角色组、事件串或视图（支持空格多词，如：桃园 事件）…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <button type="button" className="btn icon-btn btn-ghost" onClick={onClose} aria-label="关闭快速打开">
            <X size={15} />
          </button>
        </div>

        <div className="quick-open-list" data-quick-open-list="true">
          {candidates.length === 0 ? (
            <div className="empty-state">无匹配文件、语义实体或视图</div>
          ) : (
            candidates.map((item, idx) => (
              <button
                key={`${item.kind}:${item.id}`}
                ref={el => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                className={idx === cursor ? 'tree-row selected quick-open-row' : 'tree-row quick-open-row'}
                data-quick-open-kind={item.kind}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => choose(idx)}
              >
                <span className="tree-row-main">
                  {renderItemIcon(item.kind)}
                  <span className={`quick-open-badge kind-${item.kind}`}>{item.badge}</span>
                  <span className="tree-label">{item.label}</span>
                </span>
                <span className="muted mono quick-open-sub" title={item.sub}>
                  {item.sub}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
