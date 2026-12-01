import {useEffect, useMemo, useRef, useState} from 'react';
import {FileText, LayoutGrid, X} from 'lucide-react';
import type {FileEntry} from '../bridge/types';
import {BUILTIN_VIEWS, type BuiltinViewId} from '../types/studio';

export interface QuickOpenModalProps {
  files: FileEntry[];
  onSelectFile: (path: string) => void;
  onSelectView: (viewId: BuiltinViewId) => void;
  onClose: () => void;
}

export function QuickOpenModal({
  files,
  onSelectFile,
  onSelectView,
  onClose,
}: QuickOpenModalProps) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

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

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    const viewItems = BUILTIN_VIEWS.filter(v => !q || v.title.toLowerCase().includes(q) || v.id.includes(q))
      .map(v => ({kind: 'view' as const, id: v.id, label: v.title, sub: '内置作者视图'}));
    const fileItems = files
      .filter(f => !q || f.path.toLowerCase().includes(q) || f.name.toLowerCase().includes(q))
      .slice(0, 40)
      .map(f => ({kind: 'file' as const, id: f.path, label: f.name, sub: f.path}));
    return [...viewItems, ...fileItems];
  }, [files, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  const choose = (index: number) => {
    const item = candidates[index];
    if (!item) return;
    if (item.kind === 'view') onSelectView(item.id);
    else onSelectFile(item.id);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{maxWidth: 520, gap: 8}}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setCursor(c => Math.min(candidates.length - 1, c + 1));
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
            placeholder="快速打开文件或切换作者视图（输入关键字，回车打开）…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <button type="button" className="btn icon-btn btn-ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div style={{maxHeight: 340, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 2}}>
          {candidates.length === 0 ? (
            <div className="empty-state">无匹配文件或视图</div>
          ) : (
            candidates.map((item, idx) => (
              <button
                key={`${item.kind}:${item.id}`}
                type="button"
                className={idx === cursor ? 'tree-row selected' : 'tree-row'}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => choose(idx)}
              >
                <span className="tree-row-main">
                  {item.kind === 'view' ? <LayoutGrid size={13} /> : <FileText size={13} />}
                  <span className="tree-label">{item.label}</span>
                </span>
                <span className="muted mono" style={{fontSize: 11, maxWidth: '58%', overflow: 'hidden', textOverflow: 'ellipsis'}}>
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
