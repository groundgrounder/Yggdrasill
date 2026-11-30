import {useEffect, useMemo, useRef} from 'react';
import {EditorState, Compartment} from '@codemirror/state';
import {EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter} from '@codemirror/view';
import {defaultKeymap, history, historyKeymap} from '@codemirror/commands';
import {searchKeymap, highlightSelectionMatches} from '@codemirror/search';
import {yaml} from '@codemirror/lang-yaml';
import {syntaxHighlighting, defaultHighlightStyle, bracketMatching} from '@codemirror/language';
import {oneDark} from '@codemirror/theme-one-dark';
import {lintGutter, setDiagnostics, type Diagnostic} from '@codemirror/lint';
import {Lock, Save, Sparkles} from 'lucide-react';
import type {CheckIssue} from '../bridge/types';

export interface YamlEditorProps {
  path: string;
  content: string;
  dirty: boolean;
  readonly: boolean;
  readonlyReason?: string | null;
  theme: 'dark' | 'light';
  issues: CheckIssue[];
  jumpToLine?: number;
  jumpSeq?: number;
  saving?: boolean;
  formatting?: boolean;
  onChange: (nextContent: string) => void;
  onSave: () => void;
  onFormat: () => void;
}

const lightEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: '#ffffff',
    color: '#1c2026',
  },
  '.cm-gutters': {
    backgroundColor: '#f6f7f9',
    color: '#848d9b',
    borderRight: '1px solid #dce0e6',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(44, 122, 91, 0.06)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'rgba(44, 122, 91, 0.1)',
  },
});

export function YamlEditor({
  path,
  content,
  dirty,
  readonly,
  readonlyReason,
  theme,
  issues,
  jumpToLine,
  jumpSeq,
  saving,
  formatting,
  onChange,
  onSave,
  onFormat,
}: YamlEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartment = useMemo(() => new Compartment(), []);
  const readonlyCompartment = useMemo(() => new Compartment(), []);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  const isYamlLike = /\.(?:ya?ml|txt)$/i.test(path);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const saveBinding = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          onSaveRef.current();
          return true;
        },
      },
    ]);

    const state = EditorState.create({
      doc: content,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        highlightSelectionMatches(),
        lintGutter(),
        ...(isYamlLike ? [yaml()] : []),
        syntaxHighlighting(defaultHighlightStyle, {fallback: true}),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        saveBinding,
        themeCompartment.of(theme === 'dark' ? oneDark : lightEditorTheme),
        readonlyCompartment.of(EditorState.readOnly.of(readonly)),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({state, parent: container});
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 切换文件时重建编辑器实例以隔离撤销历史
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // 外部内容变更同步（如格式化、回滚或刷新）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== content) {
      view.dispatch({
        changes: {from: 0, to: current.length, insert: content},
      });
    }
  }, [content]);

  // 主题热切换
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartment.reconfigure(theme === 'dark' ? oneDark : lightEditorTheme),
    });
  }, [theme, themeCompartment]);

  // 只读切换
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readonlyCompartment.reconfigure(EditorState.readOnly.of(readonly)),
    });
  }, [readonly, readonlyCompartment]);

  // 将当前文件的 ygg check 诊断映射到 CodeMirror lint 标记
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const doc = view.state.doc;
    const diagnostics: Diagnostic[] = [];
    for (const item of issues) {
      const lineNo = item.行号 && item.行号 >= 1 ? Math.min(item.行号, doc.lines) : 1;
      const lineInfo = doc.line(lineNo);
      diagnostics.push({
        from: lineInfo.from,
        to: Math.max(lineInfo.from, lineInfo.to),
        severity: item.级别 === '错误' ? 'error' : 'warning',
        source: item.规则,
        message: `[${item.规则}] ${item.说明}`,
      });
    }
    view.dispatch(setDiagnostics(view.state, diagnostics));
  }, [issues, content]);

  // 行号跳转
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpToLine || jumpToLine < 1) return;
    const targetLine = Math.min(jumpToLine, view.state.doc.lines);
    const info = view.state.doc.line(targetLine);
    view.dispatch({
      selection: {anchor: info.from},
      effects: EditorView.scrollIntoView(info.from, {y: 'center'}),
    });
    view.focus();
  }, [jumpToLine, jumpSeq]);

  return (
    <div style={{display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0}}>
      <div className="editor-toolbar">
        <div style={{display: 'flex', alignItems: 'center', gap: 8, minWidth: 0}}>
          <span className="editor-path" title={path}>{path}</span>
          {dirty && <span className="badge badge-warn">未保存</span>}
          {issues.length > 0 && (
            <span className={issues.some(i => i.级别 === '错误') ? 'badge badge-err' : 'badge badge-warn'}>
              诊断 {issues.length}
            </span>
          )}
        </div>
        <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
          {isYamlLike && (
            <button
              type="button"
              className="btn"
              disabled={readonly || formatting}
              onClick={onFormat}
              title="使用 core/format.mjs 规范化 YAML 字段顺序与格式"
            >
              <Sparkles size={13} />
              <span>{formatting ? '格式化中…' : '格式化 YAML'}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={readonly || !dirty || saving}
            onClick={onSave}
            title="原子保存并重跑 ygg check（Ctrl/Cmd+S）"
          >
            <Save size={13} />
            <span>{saving ? '保存中…' : '保存'}</span>
          </button>
        </div>
      </div>

      {readonly && (
        <div className="readonly-banner">
          <Lock size={13} />
          <span>{readonlyReason || '当前文件处于只读模式，禁止编辑与保存。'}</span>
        </div>
      )}

      <div ref={hostRef} className="cm-host" />
    </div>
  );
}
