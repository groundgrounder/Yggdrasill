import {useCallback, useEffect, useRef, useState, type CSSProperties} from 'react';
import {AlertTriangle, CheckCircle2, FileCode2, Palette, RefreshCw} from 'lucide-react';
import {useStudioBridge} from '../../bridge/context';
import type {InspectedTheme, ThemeInspectionResult} from '../../bridge/types';

export interface ThemePreviewViewProps {
  refreshSeq?: number;
  onOpenFile: (path: string) => void;
}

export function ThemePreviewView({refreshSeq = 0, onOpenFile}: ThemePreviewViewProps) {
  const bridge = useStudioBridge();
  const [data, setData] = useState<ThemeInspectionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [previewHostMode, setPreviewHostMode] = useState<'dark' | 'light'>('dark');
  const reqSeqRef = useRef(0);

  const load = useCallback(async (silent = false) => {
    const seq = ++reqSeqRef.current;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await bridge.inspectThemes();
      if (seq !== reqSeqRef.current) return;
      setData(res);
      setSelectedId(prev => {
        if (res.themes.length && !res.themes.some(t => t.id === prev)) {
          const def = res.themes.find(t => t.default) ?? res.themes[0];
          return def.id;
        }
        return prev;
      });
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : '加载外观主题失败');
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  }, [bridge]);

  useEffect(() => {
    void load(data !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, refreshSeq]);

  if (loading) return <div className="empty-state">正在校验项目外观目录…</div>;
  if (error) return <div className="view-container"><div className="card" style={{color: 'var(--err)'}}>{error}</div></div>;
  if (!data || !data.hasAppearance) {
    return (
      <div className="view-container">
        <div className="view-header">
          <h2 className="view-title">外观预览</h2>
          <button type="button" className="btn" onClick={() => { void load(); }}>
            <RefreshCw size={13} />
            <span>重新检测</span>
          </button>
        </div>
        <div className="card empty-state">
          <Palette size={28} />
          <strong>当前项目未配置卡专属外观目录（外观/）</strong>
          <div className="muted" style={{maxWidth: 460}}>
            可在项目根目录新建 <code>外观/主题.yaml</code> 与可选 <code>外观/样式.css</code> 定制角色卡主题令牌与正文排版，
            随后在此即时校验 CSS 安全红线并预览渲染效果。
          </div>
        </div>
      </div>
    );
  }

  const activeTheme: InspectedTheme | null = data.themes.find(t => t.id === selectedId) ?? data.themes[0] ?? null;

  const previewStyle: CSSProperties = {
    background: previewHostMode === 'dark' ? '#16181d' : '#f7f5f0',
    color: previewHostMode === 'dark' ? '#eef0f4' : '#24272c',
    border: '1px solid var(--border-strong)',
    borderRadius: 8,
    padding: 16,
    ...(activeTheme
      ? Object.fromEntries(Object.entries(activeTheme.tokens).map(([k, v]) => [k, v]))
      : {}),
  } as CSSProperties;

  const fallbackBorderStrong = previewHostMode === 'dark' ? '#646e82' : '#9ca5b5';
  const fallbackBorder = previewHostMode === 'dark' ? '#586275' : '#8d96a6';
  const fallbackAccent = previewHostMode === 'dark' ? '#7dd3ac' : '#2c7a5b';
  const fallbackOk = previewHostMode === 'dark' ? '#7dd3ac' : '#1e6e4e';

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h2 className="view-title">外观预览</h2>
          <div className="muted" style={{fontSize: 12}}>
            校验 <code>外观/主题.yaml</code> 与 CSS 安全红线，展示令牌色板与模拟卡片效果
          </div>
        </div>
        <div style={{display: 'flex', gap: 6, alignItems: 'center'}}>
          <span className={data.ok ? 'badge badge-accent' : 'badge badge-err'}>
            {data.ok ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
            <span>{data.ok ? '校验通过' : `存在 ${data.errors.length} 项错误`}</span>
          </span>
          <button type="button" className="btn" onClick={() => { void load(); }}>
            <RefreshCw size={13} />
            <span>重新校验</span>
          </button>
        </div>
      </div>

      {data.errors.length > 0 && (
        <div className="card" style={{borderColor: 'var(--err)'}}>
          <strong style={{color: 'var(--err)'}}>校验错误（{data.errors.length}）</strong>
          <ul style={{margin: '6px 0 0', paddingLeft: 18}}>
            {data.errors.map((msg, idx) => <li key={idx}>{msg}</li>)}
          </ul>
        </div>
      )}

      {data.warnings.length > 0 && (
        <div className="card" style={{borderColor: 'var(--warn)'}}>
          <strong style={{color: 'var(--warn)'}}>告警（{data.warnings.length}）</strong>
          <ul style={{margin: '6px 0 0', paddingLeft: 18}}>
            {data.warnings.map((msg, idx) => <li key={idx}>{msg}</li>)}
          </ul>
        </div>
      )}

      {data.themes.length > 1 && (
        <div className="filter-bar">
          {data.themes.map(theme => (
            <button
              key={theme.id}
              type="button"
              className={activeTheme?.id === theme.id ? 'btn btn-active' : 'btn'}
              onClick={() => setSelectedId(theme.id)}
            >
              {theme.name}（{theme.id}）{theme.default ? ' · 默认' : ''}
            </button>
          ))}
        </div>
      )}

      {activeTheme && (
        <>
          <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
              <div>
                <strong style={{fontSize: 15}}>{activeTheme.name}</strong>
                <span className="muted mono" style={{marginLeft: 8}}>{activeTheme.id}</span>
                {activeTheme.default && <span className="badge badge-accent" style={{marginLeft: 8}}>默认主题</span>}
                <span className="badge" style={{marginLeft: 6}}>基座：{activeTheme.base}</span>
                <span className="badge" style={{marginLeft: 6}}>CSS：{activeTheme.cssBytes} 字节</span>
              </div>
              <div style={{display: 'flex', gap: 6}}>
                {activeTheme.yamlFile && (
                  <button type="button" className="btn" onClick={() => onOpenFile(activeTheme.yamlFile!)}>
                    <FileCode2 size={12} />
                    <span>打开 {activeTheme.yamlFile}</span>
                  </button>
                )}
                {activeTheme.cssFile && (
                  <button type="button" className="btn" onClick={() => onOpenFile(activeTheme.cssFile!)}>
                    <FileCode2 size={12} />
                    <span>打开 {activeTheme.cssFile}</span>
                  </button>
                )}
              </div>
            </div>
            {activeTheme.description && <div className="muted">{activeTheme.description}</div>}
            {Object.keys(activeTheme.layout).length > 0 && (
              <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
                {Object.entries(activeTheme.layout).map(([k, v]) => (
                  <span key={k} className="badge">{k}：{String(v)}</span>
                ))}
              </div>
            )}
          </div>

          <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 10}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
              <strong>模拟卡片效果预览</strong>
              <div style={{display: 'flex', gap: 6}}>
                <button
                  type="button"
                  className={previewHostMode === 'dark' ? 'btn btn-active' : 'btn'}
                  onClick={() => setPreviewHostMode('dark')}
                >
                  暗色宿主
                </button>
                <button
                  type="button"
                  className={previewHostMode === 'light' ? 'btn btn-active' : 'btn'}
                  onClick={() => setPreviewHostMode('light')}
                >
                  亮色宿主
                </button>
              </div>
            </div>

            <div style={previewStyle} data-ygg-theme={activeTheme.id}>
              <div
                style={{
                  border: `1px solid var(--ygg-border-strong, var(--ygg-border, ${fallbackBorderStrong}))`,
                  borderLeft: `3px solid var(--ygg-accent, ${fallbackAccent})`,
                  borderRadius: 'var(--ygg-radius, 8px)',
                  padding: '10px 12px',
                  marginBottom: 12,
                  background: previewHostMode === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)',
                }}
              >
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
                  <strong style={{color: `var(--ygg-accent, ${fallbackAccent})`}}>世界树 · 本楼场景摘要</strong>
                  <div style={{display: 'flex', gap: 6}}>
                    <span style={{padding: '1px 7px', borderRadius: 'var(--ygg-radius-pill, 999px)', border: `1px solid var(--ygg-border, ${fallbackBorder})`, fontSize: 11.5}}>
                      状态：正常
                    </span>
                    <span style={{padding: '1px 7px', borderRadius: 'var(--ygg-radius-pill, 999px)', border: `1px solid var(--ygg-ok, ${fallbackOk})`, color: `var(--ygg-ok, ${fallbackOk})`, fontSize: 11.5}}>
                      已记账
                    </span>
                  </div>
                </div>
                <div style={{fontSize: 12, opacity: 0.92, marginTop: 6}}>
                  模拟正文段落与对白高亮预览：
                  <span style={{color: `var(--ygg-dialogue-color, var(--ygg-accent, ${fallbackAccent}))`, background: 'var(--ygg-dialogue-bg, transparent)', padding: '0 3px', borderRadius: 3}}>
                    「风起于青萍之末，此局线索皆已落盘。」
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
            <strong>令牌色板（{Object.keys(activeTheme.tokens).length} 项）</strong>
            <div className="swatch-grid">
              {Object.entries(activeTheme.tokens).map(([token, value]) => (
                <div key={token} className="swatch-item">
                  <span className="swatch-chip" style={{background: value}} title={value} />
                  <div style={{minWidth: 0}}>
                    <div className="mono" style={{fontSize: 11.5}}>{token}</div>
                    <div className="muted mono" style={{fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}} title={value}>
                      {value}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {activeTheme.css && (
            <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 6}}>
              <strong>自定义 CSS（{activeTheme.cssBytes} 字节）</strong>
              <pre className="code-block">{activeTheme.css}</pre>
            </div>
          )}
        </>
      )}
    </div>
  );
}
