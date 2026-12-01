import {useEffect, useMemo, useRef} from 'react';
import {EditorState, Compartment, Prec} from '@codemirror/state';
import {EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter} from '@codemirror/view';
import {defaultKeymap, history, historyKeymap} from '@codemirror/commands';
import {searchKeymap, highlightSelectionMatches} from '@codemirror/search';
import {yaml} from '@codemirror/lang-yaml';
import {HighlightStyle, syntaxHighlighting, defaultHighlightStyle, bracketMatching} from '@codemirror/language';
import {tags} from '@lezer/highlight';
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

const darkEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'var(--bg-input, #121418)',
      color: 'var(--text, #eef0f4)',
    },
    '.cm-content': {
      caretColor: '#8ce0ba',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#8ce0ba',
      borderLeftWidth: '2px',
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgba(125, 184, 240, 0.3)',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--bg-surface, #1b1e24)',
      color: 'var(--text-faint, #929cae)',
      borderRight: '1px solid var(--border, #2c313c)',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(140, 224, 186, 0.08)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#252b35',
      color: 'var(--text, #eef0f4)',
    },
    '&.cm-focused .cm-matchingBracket, &.cm-focused .cm-nonmatchingBracket': {
      backgroundColor: 'rgba(140, 224, 186, 0.24)',
      color: '#eef0f4',
      outline: '1px solid rgba(140, 224, 186, 0.55)',
    },
    '.cm-selectionMatch': {
      backgroundColor: 'rgba(140, 224, 186, 0.18)',
    },
    '.cm-searchMatch': {
      backgroundColor: 'rgba(240, 188, 94, 0.28)',
      outline: '1px solid #f0bc5e',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'rgba(240, 188, 94, 0.48)',
    },
    '.cm-panels': {
      backgroundColor: 'var(--bg-elevated, #232730)',
      color: 'var(--text, #eef0f4)',
    },
    '.cm-panels.cm-panels-top': {
      borderBottom: '1px solid var(--border-strong, #3d4452)',
    },
    '.cm-panels.cm-panels-bottom': {
      borderTop: '1px solid var(--border-strong, #3d4452)',
    },
    '.cm-panel': {
      backgroundColor: 'var(--bg-elevated, #232730)',
      color: 'var(--text, #eef0f4)',
    },
    '.cm-panel.cm-search': {
      padding: '6px 10px',
    },
    '.cm-panel.cm-search label': {
      color: 'var(--text-muted, #b6bfce)',
    },
    '.cm-panel.cm-search .cm-textfield': {
      backgroundColor: 'var(--bg-input, #121418)',
      color: 'var(--text, #eef0f4)',
      border: '1px solid var(--border-strong, #3d4452)',
      borderRadius: '4px',
    },
    '.cm-panel.cm-search .cm-button': {
      backgroundImage: 'none',
      backgroundColor: 'var(--bg-surface, #1b1e24)',
      color: 'var(--text, #eef0f4)',
      border: '1px solid var(--border-strong, #3d4452)',
      borderRadius: '4px',
    },
    '.cm-panel.cm-search .cm-button:hover': {
      backgroundColor: 'var(--bg-hover, #2a2f3a)',
    },
    '.cm-panel.cm-search [name=close]': {
      color: 'var(--text-muted, #b6bfce)',
    },
    '.cm-tooltip': {
      backgroundColor: 'var(--bg-elevated, #232730)',
      color: 'var(--text, #eef0f4)',
      border: '1px solid var(--border-strong, #3d4452)',
      borderRadius: '6px',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.45)',
    },
    '.cm-tooltip-lint': {
      backgroundColor: 'var(--bg-elevated, #232730)',
      color: 'var(--text, #eef0f4)',
    },
    '.cm-diagnostic': {
      padding: '4px 8px',
      color: 'var(--text, #eef0f4)',
    },
    '.cm-diagnostic-error': {
      borderLeft: '3px solid var(--err, #f38282)',
    },
    '.cm-diagnostic-warning': {
      borderLeft: '3px solid var(--warn, #f0bc5e)',
    },
    '.cm-diagnosticSource': {
      color: 'var(--text-muted, #b6bfce)',
      opacity: '1',
    },
  },
  {dark: true},
);

const darkYamlHighlightStyle = HighlightStyle.define([
  {tag: [tags.definition(tags.propertyName), tags.propertyName], color: '#7dc4f7'},
  {tag: tags.content, color: '#eef0f4'},
  {tag: [tags.string, tags.special(tags.string)], color: '#9ce0a8'},
  {tag: [tags.number, tags.integer, tags.float], color: '#f2b872'},
  {tag: [tags.bool, tags.atom, tags.null], color: '#e599f7'},
  {tag: tags.keyword, color: '#d8a6ff'},
  {tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#98a4b8', fontStyle: 'italic'},
  {tag: [tags.meta, tags.attributeValue], color: '#a6b4cc'},
  {tag: [tags.labelName, tags.typeName], color: '#6fd8dc'},
  {tag: [tags.separator, tags.punctuation, tags.squareBracket, tags.brace], color: '#b8c2d4'},
  {tag: tags.invalid, color: '#ff9696'},
]);

const darkThemeExtensions = [
  oneDark,
  Prec.high(darkEditorTheme),
  Prec.high(syntaxHighlighting(darkYamlHighlightStyle)),
];

const lightThemeExtensions = [
  lightEditorTheme,
  syntaxHighlighting(defaultHighlightStyle, {fallback: true}),
];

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
  const lastEmittedContentRef = useRef<string | null>(null);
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

    lastEmittedContentRef.current = content;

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
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        saveBinding,
        themeCompartment.of(theme === 'dark' ? darkThemeExtensions : lightThemeExtensions),
        readonlyCompartment.of(EditorState.readOnly.of(readonly)),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            const nextDoc = update.state.doc.toString();
            lastEmittedContentRef.current = nextDoc;
            onChangeRef.current(nextDoc);
          }
        }),
      ],
    });

    const view = new EditorView({state, parent: container});
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
      lastEmittedContentRef.current = null;
    };
    // 切换文件时重建编辑器实例以隔离撤销历史
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // 外部内容变更同步（如格式化、回滚或刷新）；跳过自身打字回流导致的重复 doc.toString()
  useEffect(() => {
    if (lastEmittedContentRef.current === content) return;
    lastEmittedContentRef.current = null;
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
      effects: themeCompartment.reconfigure(theme === 'dark' ? darkThemeExtensions : lightThemeExtensions),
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

  // 将当前文件的 ygg check 诊断映射到 CodeMirror lint 标记（仅随诊断或切换文件更新）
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
  }, [issues, path]);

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
