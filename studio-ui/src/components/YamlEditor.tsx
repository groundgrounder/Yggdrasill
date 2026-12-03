import {useCallback, useEffect, useRef, useState} from 'react';
import {Compartment, EditorState, Facet, Prec} from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import {defaultKeymap, history, historyKeymap} from '@codemirror/commands';
import {highlightSelectionMatches, searchKeymap} from '@codemirror/search';
import {yaml} from '@codemirror/lang-yaml';
import {
  bracketMatching,
  defaultHighlightStyle,
  HighlightStyle,
  syntaxHighlighting,
} from '@codemirror/language';
import {tags} from '@lezer/highlight';
import {oneDark} from '@codemirror/theme-one-dark';
import {lintGutter, setDiagnostics, type Diagnostic} from '@codemirror/lint';
import {
  autocompletion,
  completionKeymap,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import {ChevronDown, ChevronUp, Lock, Save, Sparkles, WrapText} from 'lucide-react';
import type {CheckIssue} from '../bridge/types';
import {
  EditorSessionCache,
  readEditorWordWrap,
  resolveNextDiagnosticLine,
  writeEditorWordWrap,
} from '../utils/editorSessionCache';
import {
  computeYamlCompletions,
  parseYamlCompletionContext,
  resolveReferenceAtPosition,
  type StudioSymbolIndex,
} from '../utils/yamlSemantics';

export interface YamlEditorProps {
  workspaceKey?: string;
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
  sessionCache?: EditorSessionCache<EditorState>;
  shouldPersistSession?: (workspaceKey: string, path: string) => boolean;
  symbolIndex?: StudioSymbolIndex | null;
  onChange: (nextContent: string) => void;
  onSave: () => void;
  onFormat: () => void;
  onOpenFile?: (path: string, line?: number) => void;
  onNotify?: (msg: string, tone?: 'ok' | 'err') => void;
}

interface YamlEditorRuntimeHandlers {
  onChange: (nextContent: string) => void;
  onSave: () => void;
  onOpenFile?: (path: string, line?: number) => void;
  onNotify?: (msg: string, tone?: 'ok' | 'err') => void;
  onLastEmitted: (doc: string) => void;
}

// 模块级 Compartment，确保 YamlEditor 卸载/重挂载恢复缓存 EditorState 后仍能准确热切换配置
const themeCompartment = new Compartment();
const readonlyCompartment = new Compartment();
const wrapCompartment = new Compartment();
const completionCompartment = new Compartment();
const symbolIndexCompartment = new Compartment();

const symbolIndexFacet = Facet.define<StudioSymbolIndex | null, StudioSymbolIndex | null>({
  combine: values => values.at(-1) ?? null,
});

const viewHandlersMap = new WeakMap<EditorView, YamlEditorRuntimeHandlers>();
const fallbackSessionCache = new EditorSessionCache<EditorState>();

function yamlCompletionSource(context: CompletionContext): CompletionResult | null {
  const index = context.state.facet(symbolIndexFacet);
  if (!index) return null;

  const line = context.state.doc.lineAt(context.pos);
  const linePrefix = line.text.slice(0, context.pos - line.from);

  const startLineNo = Math.max(1, line.number - 20);
  const contextLines: string[] = [];
  for (let ln = startLineNo; ln < line.number; ln += 1) {
    contextLines.push(context.state.doc.line(ln).text);
  }

  const parsed = parseYamlCompletionContext(linePrefix, contextLines);
  if (!parsed.keyContext) return null;

  const isTriggerPoint =
    context.explicit
    || parsed.typedPrefix.length > 0
    || /[:\[,]\s+$/.test(linePrefix)
    || /^\s*-\s+$/.test(linePrefix);
  if (!isTriggerPoint) return null;

  const items = computeYamlCompletions(linePrefix, index, contextLines);
  if (items.length === 0) return null;

  return {
    from: context.pos - parsed.replaceLength,
    options: items.map(item => ({
      label: item.label,
      detail: item.detail,
      type: item.type,
      boost: item.boost,
    })),
    validFor: /^[^\s[\]{},，'"]*$/,
  };
}

function createYamlAutocompletionExtension(enabled: boolean) {
  if (!enabled) return [];
  return autocompletion({
    override: [yamlCompletionSource],
    activateOnTyping: true,
    closeOnBlur: true,
    maxRenderedOptions: 40,
  });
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
  '&.cm-ref-hover .cm-content': {
    cursor: 'pointer',
  },
  '.cm-tooltip.cm-tooltip-autocomplete': {
    backgroundColor: '#ffffff',
    color: '#1c2026',
    border: '1px solid #cfd6df',
    borderRadius: '6px',
    boxShadow: '0 8px 22px rgba(28, 32, 38, 0.14)',
  },
  '.cm-tooltip-autocomplete > ul': {
    fontFamily: 'var(--font-mono, monospace)',
    fontSize: '12px',
  },
  '.cm-tooltip-autocomplete > ul > li': {
    padding: '4px 8px',
    color: '#1c2026',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: '#e4f2ec',
    color: '#164b36',
  },
  '.cm-completionDetail': {
    color: '#57606a',
    marginLeft: '8px',
    fontStyle: 'normal',
  },
  '.cm-completionMatchedText': {
    color: '#1b6b4a',
    fontWeight: '600',
    textDecoration: 'none',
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
    '&.cm-ref-hover .cm-content': {
      cursor: 'pointer',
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
    '.cm-tooltip.cm-tooltip-autocomplete': {
      backgroundColor: '#1b1e24',
      color: '#eef0f4',
      border: '1px solid #3d4452',
    },
    '.cm-tooltip-autocomplete > ul': {
      fontFamily: 'var(--font-mono, monospace)',
      fontSize: '12px',
    },
    '.cm-tooltip-autocomplete > ul > li': {
      padding: '4px 8px',
      color: '#eef0f4',
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: '#253932',
      color: '#eef0f4',
    },
    '.cm-completionDetail': {
      color: '#b6bfce',
      marginLeft: '8px',
      fontStyle: 'normal',
      opacity: '1',
    },
    '.cm-completionMatchedText': {
      color: '#8ce0ba',
      fontWeight: '600',
      textDecoration: 'none',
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
  workspaceKey = 'default',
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
  sessionCache,
  shouldPersistSession,
  symbolIndex = null,
  onChange,
  onSave,
  onFormat,
  onOpenFile,
  onNotify,
}: YamlEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastEmittedContentRef = useRef<string | null>(null);
  const lastAppliedJumpSeqRef = useRef<number | undefined>(undefined);
  const shouldPersistRef = useRef(shouldPersistSession);
  shouldPersistRef.current = shouldPersistSession;

  const [wordWrap, setWordWrap] = useState<boolean>(() =>
    readEditorWordWrap(typeof window !== 'undefined' ? window.localStorage : null),
  );
  const wordWrapRef = useRef(wordWrap);
  wordWrapRef.current = wordWrap;

  const handlersRef = useRef<YamlEditorRuntimeHandlers>({
    onChange,
    onSave,
    onOpenFile,
    onNotify,
    onLastEmitted: doc => {
      lastEmittedContentRef.current = doc;
    },
  });
  handlersRef.current.onChange = onChange;
  handlersRef.current.onSave = onSave;
  handlersRef.current.onOpenFile = onOpenFile;
  handlersRef.current.onNotify = onNotify;

  const isYamlLike = /\.(?:ya?ml|txt)$/i.test(path);
  const effectiveCache = sessionCache ?? fallbackSessionCache;

  const toggleWordWrap = useCallback(() => {
    setWordWrap(prev => {
      const next = !prev;
      writeEditorWordWrap(typeof window !== 'undefined' ? window.localStorage : null, next);
      return next;
    });
  }, []);

  const stepDiagnostic = useCallback((direction: 'prev' | 'next') => {
    const view = viewRef.current;
    if (!view || issues.length === 0) return;
    const currentLine = view.state.doc.lineAt(view.state.selection.main.head).number;
    const targetLine = resolveNextDiagnosticLine(
      issues.map(item => (item.行号 && item.行号 >= 1 ? item.行号 : 1)),
      currentLine,
      direction,
    );
    if (!targetLine) return;
    const clampedLine = Math.min(targetLine, view.state.doc.lines);
    const info = view.state.doc.line(clampedLine);
    view.dispatch({
      selection: {anchor: info.from},
      effects: EditorView.scrollIntoView(info.from, {y: 'center'}),
    });
    view.focus();
  }, [issues]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const cached = effectiveCache.get(workspaceKey, path);
    let view: EditorView;
    let rafId: number | null = null;

    if (cached) {
      view = new EditorView({state: cached.state, parent: container});
      viewRef.current = view;
      viewHandlersMap.set(view, handlersRef.current);
      lastAppliedJumpSeqRef.current = cached.lastJumpSeq;

      // 恢复后同步主题、只读、软换行、语义索引与补全状态
      view.dispatch({
        effects: [
          themeCompartment.reconfigure(theme === 'dark' ? darkThemeExtensions : lightThemeExtensions),
          readonlyCompartment.reconfigure(EditorState.readOnly.of(readonly)),
          wrapCompartment.reconfigure(wordWrapRef.current ? EditorView.lineWrapping : []),
          symbolIndexCompartment.reconfigure(symbolIndexFacet.of(symbolIndex)),
          completionCompartment.reconfigure(createYamlAutocompletionExtension(isYamlLike && !readonly)),
        ],
      });

      const currentDoc = view.state.doc.toString();
      if (currentDoc !== content) {
        lastEmittedContentRef.current = content;
        view.dispatch({
          changes: {from: 0, to: currentDoc.length, insert: content},
        });
      } else {
        lastEmittedContentRef.current = currentDoc;
      }

      const targetScrollTop = cached.scrollTop;
      const targetScrollLeft = cached.scrollLeft;
      const hasPendingJump = Boolean(jumpToLine && jumpToLine >= 1 && jumpSeq !== cached.lastJumpSeq);
      if (!hasPendingJump) {
        view.scrollDOM.scrollTop = targetScrollTop;
        view.scrollDOM.scrollLeft = targetScrollLeft;
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          if (viewRef.current === view) {
            view.scrollDOM.scrollTop = targetScrollTop;
            view.scrollDOM.scrollLeft = targetScrollLeft;
          }
        });
      }
    } else {
      const saveBinding = keymap.of([
        {
          key: 'Mod-s',
          run: targetView => {
            viewHandlersMap.get(targetView)?.onSave();
            return true;
          },
        },
      ]);

      const refJumpHandlers = EditorView.domEventHandlers({
        click(event, targetView) {
          if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
          const index = targetView.state.facet(symbolIndexFacet);
          if (!index) return false;
          const pos = targetView.posAtCoords({x: event.clientX, y: event.clientY});
          if (pos === null) return false;
          const line = targetView.state.doc.lineAt(pos);
          const ref = resolveReferenceAtPosition(line.text, pos - line.from, index);
          if (!ref) return false;
          const handlers = viewHandlersMap.get(targetView);
          if (!handlers?.onOpenFile) return false;
          event.preventDefault();
          handlers.onOpenFile(ref.targetPath);
          handlers.onNotify?.(`已跳转至「${ref.label}」（${ref.targetPath}）`, 'ok');
          targetView.dom.classList.remove('cm-ref-hover');
          return true;
        },
        mousemove(event, targetView) {
          if (!(event.ctrlKey || event.metaKey) || event.altKey) {
            targetView.dom.classList.remove('cm-ref-hover');
            return false;
          }
          const index = targetView.state.facet(symbolIndexFacet);
          if (!index) {
            targetView.dom.classList.remove('cm-ref-hover');
            return false;
          }
          const pos = targetView.posAtCoords({x: event.clientX, y: event.clientY});
          if (pos === null) {
            targetView.dom.classList.remove('cm-ref-hover');
            return false;
          }
          const line = targetView.state.doc.lineAt(pos);
          const ref = resolveReferenceAtPosition(line.text, pos - line.from, index);
          targetView.dom.classList.toggle('cm-ref-hover', Boolean(ref));
          return false;
        },
        mouseleave(_event, targetView) {
          targetView.dom.classList.remove('cm-ref-hover');
          return false;
        },
      });

      lastEmittedContentRef.current = content;
      lastAppliedJumpSeqRef.current = undefined;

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
          keymap.of([...completionKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
          saveBinding,
          themeCompartment.of(theme === 'dark' ? darkThemeExtensions : lightThemeExtensions),
          readonlyCompartment.of(EditorState.readOnly.of(readonly)),
          wrapCompartment.of(wordWrapRef.current ? EditorView.lineWrapping : []),
          symbolIndexCompartment.of(symbolIndexFacet.of(symbolIndex)),
          completionCompartment.of(createYamlAutocompletionExtension(isYamlLike && !readonly)),
          refJumpHandlers,
          EditorView.updateListener.of(update => {
            if (update.docChanged) {
              const nextDoc = update.state.doc.toString();
              const handlers = viewHandlersMap.get(update.view);
              handlers?.onLastEmitted(nextDoc);
              handlers?.onChange(nextDoc);
            }
          }),
        ],
      });

      view = new EditorView({state, parent: container});
      viewRef.current = view;
      viewHandlersMap.set(view, handlersRef.current);
    }

    const onWindowKeyUp = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        view.dom.classList.remove('cm-ref-hover');
      }
    };
    window.addEventListener('keyup', onWindowKeyUp);

    return () => {
      window.removeEventListener('keyup', onWindowKeyUp);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      const allowPersist = shouldPersistRef.current
        ? shouldPersistRef.current(workspaceKey, path)
        : true;
      if (allowPersist) {
        effectiveCache.set(workspaceKey, path, {
          state: view.state,
          scrollTop: view.scrollDOM.scrollTop,
          scrollLeft: view.scrollDOM.scrollLeft,
          lastJumpSeq: lastAppliedJumpSeqRef.current,
        });
      }
      viewHandlersMap.delete(view);
      view.destroy();
      viewRef.current = null;
      lastEmittedContentRef.current = null;
    };
    // 切换工作区或文件路径时从会话缓存无缝保活或新建实例
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceKey, path, effectiveCache]);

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
  }, [theme]);

  // 只读切换（同步补全开关）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        readonlyCompartment.reconfigure(EditorState.readOnly.of(readonly)),
        completionCompartment.reconfigure(createYamlAutocompletionExtension(isYamlLike && !readonly)),
      ],
    });
  }, [readonly, isYamlLike]);

  // 软换行热切换（不重建编辑器、不丢撤销历史）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapCompartment.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap]);

  // 语义索引热更新（供 Ctrl/Cmd+点击跳转与轻量补全实时读取）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: symbolIndexCompartment.reconfigure(symbolIndexFacet.of(symbolIndex)),
    });
  }, [symbolIndex]);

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
  }, [issues, path]);

  // 行号跳转（仅在 jumpSeq 变化时触发，避免切签回切覆盖用户滚动位）
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpToLine || jumpToLine < 1) return;
    if (jumpSeq !== undefined && lastAppliedJumpSeqRef.current === jumpSeq) return;
    lastAppliedJumpSeqRef.current = jumpSeq;
    const targetLine = Math.min(jumpToLine, view.state.doc.lines);
    const info = view.state.doc.line(targetLine);
    view.dispatch({
      selection: {anchor: info.from},
      effects: EditorView.scrollIntoView(info.from, {y: 'center'}),
    });
    view.focus();
  }, [jumpToLine, jumpSeq, path]);

  return (
    <div style={{display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0}}>
      <div className="editor-toolbar">
        <div style={{display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap'}}>
          <span className="editor-path" title={path}>{path}</span>
          {dirty && <span className="badge badge-warn">未保存</span>}
          {issues.length > 0 && (
            <div className="editor-diag-stepper" data-diag-stepper="true">
              <span className={issues.some(i => i.级别 === '错误') ? 'badge badge-err' : 'badge badge-warn'}>
                诊断 {issues.length}
              </span>
              <button
                type="button"
                className="btn icon-btn editor-stepper-btn"
                onClick={() => stepDiagnostic('prev')}
                title="上一条诊断"
                aria-label="上一条诊断"
              >
                <ChevronUp size={13} />
              </button>
              <button
                type="button"
                className="btn icon-btn editor-stepper-btn"
                onClick={() => stepDiagnostic('next')}
                title="下一条诊断"
                aria-label="下一条诊断"
              >
                <ChevronDown size={13} />
              </button>
            </div>
          )}
        </div>
        <div style={{display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0}}>
          <button
            type="button"
            className={wordWrap ? 'btn btn-active' : 'btn'}
            aria-pressed={wordWrap}
            data-word-wrap-toggle="true"
            onClick={toggleWordWrap}
            title={wordWrap ? '关闭自动换行（当前已开启）' : '开启自动换行（长行折行显示）'}
          >
            <WrapText size={13} />
            <span>自动换行</span>
          </button>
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
