import {useMemo, useState} from 'react';
import {ChevronDown, ChevronRight, Play} from 'lucide-react';
import {useStudioBridge} from '../../bridge/context';
import type {ContextPreviewResult, ViewSnapshot} from '../../bridge/types';

export interface ContextPreviewViewProps {
  snapshot: ViewSnapshot | null;
}

export function ContextPreviewView({snapshot}: ContextPreviewViewProps) {
  const bridge = useStudioBridge();
  const [planId, setPlanId] = useState('');
  const [openingTime, setOpeningTime] = useState('');
  const [location, setLocation] = useState('');
  const [scene, setScene] = useState('');
  const [present, setPresent] = useState<string[]>([]);
  const [messageText, setMessageText] = useState('');
  const [result, setResult] = useState<ContextPreviewResult | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locations = useMemo(() => snapshot?.条目库?.地点?.标识 ?? [], [snapshot]);

  const togglePresent = (groupId: string) => {
    setPresent(prev => (prev.includes(groupId) ? prev.filter(x => x !== groupId) : [...prev, groupId]));
  };

  const handlePreview = async () => {
    setRunning(true);
    setError(null);
    try {
      const messages = messageText
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
      const res = await bridge.previewContext({
        ...(planId ? {方案: planId} : {}),
        ...(openingTime.trim() ? {开局: openingTime.trim()} : {}),
        ...(location ? {地点: location} : {}),
        ...(scene.trim() ? {场景: scene.trim()} : {}),
        ...(present.length ? {在场: present} : {}),
        ...(messages.length ? {消息: messages} : {}),
        自动初始化: true,
        raw: true,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '上下文预览失败');
    } finally {
      setRunning(false);
    }
  };

  const renderBudgetBar = (label: string, used: number, limit: number, extra?: string) => {
    const ratio = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    const fillClass = ratio >= 95 ? 'progress-fill err' : ratio >= 80 ? 'progress-fill warn' : 'progress-fill';
    return (
      <div className="stat-card">
        <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 11.5}}>
          <span className="muted">{label}</span>
          <span className="mono">{used} / {limit}</span>
        </div>
        {extra && <div className="muted" style={{fontSize: 11, marginTop: 2}}>{extra}</div>}
        <div className="progress-track">
          <div className={fillClass} style={{width: `${ratio}%`}} />
        </div>
      </div>
    );
  };

  if (!snapshot) return <div className="empty-state">正在加载上下文预览配置…</div>;

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h2 className="view-title">上下文预览</h2>
          <div className="muted" style={{fontSize: 12}}>
            模拟指定开局、地点、在场角色与测试消息，实时检查路由预算占用、审计选入/略过原因与完整渲染文本
          </div>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={running}
          onClick={() => { void handlePreview(); }}
        >
          <Play size={13} />
          <span>{running ? '计算中…' : '生成上下文预览'}</span>
        </button>
      </div>

      <div className="card" style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10}}>
        <div className="form-field">
          <label className="form-label">开局方案</label>
          <select className="select" value={planId} onChange={e => setPlanId(e.target.value)}>
            <option value="">（默认时间轴末尾）</option>
            {snapshot.开局.方案.map(p => (
              <option key={p.方案ID} value={p.方案ID}>
                {p.方案ID}{p.开局时间 ? `（${p.开局时间}）` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label className="form-label">自定义开局时间（可选）</label>
          <input
            type="text"
            className="input"
            placeholder="留空则跟随方案或时间轴末尾"
            value={openingTime}
            onChange={e => setOpeningTime(e.target.value)}
          />
        </div>

        <div className="form-field">
          <label className="form-label">当前地标</label>
          <select className="select" value={location} onChange={e => setLocation(e.target.value)}>
            <option value="">（不指定地标）</option>
            {locations.map(loc => (
              <option key={loc} value={loc}>{loc}</option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label className="form-label">子场景（可选）</label>
          <input
            type="text"
            className="input"
            placeholder="如：大厅 / 值守室"
            value={scene}
            onChange={e => setScene(e.target.value)}
          />
        </div>

        <div className="form-field" style={{gridColumn: '1 / -1'}}>
          <label className="form-label">在场角色（点击切换）</label>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: 5}}>
            {snapshot.角色组.map(g => {
              const active = present.includes(g.角色组ID);
              return (
                <button
                  key={g.角色组ID}
                  type="button"
                  className={active ? 'btn btn-active' : 'btn'}
                  onClick={() => togglePresent(g.角色组ID)}
                >
                  {g.显示名}
                </button>
              );
            })}
          </div>
        </div>

        <div className="form-field" style={{gridColumn: '1 / -1'}}>
          <label className="form-label">测试消息（每行一条，用于触发提及/关键词路由）</label>
          <textarea
            className="textarea"
            rows={2}
            placeholder="输入玩家或最近对话消息，测试关键词与角色提及召回…"
            value={messageText}
            onChange={e => setMessageText(e.target.value)}
          />
        </div>
      </div>

      {error && <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>{error}</div>}

      {result && (
        <>
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-label">渲染总字符</div>
              <div className="stat-value">{result.汇总.总字符}</div>
            </div>
            {renderBudgetBar(
              '经历预算',
              result.预算.经历.已用字符,
              result.预算.经历.字符上限,
              `条数 ${result.预算.经历.已用条数} / ${result.预算.经历.条数上限}`,
            )}
            {renderBudgetBar(
              '候选事件预算',
              result.预算.候选.已用字符,
              result.预算.候选.字符上限,
              `条数 ${result.预算.候选.已用条数} / ${result.预算.候选.条数上限}`,
            )}
            {renderBudgetBar(
              '在场角色预算',
              result.预算.在场角色.已用字符,
              result.预算.在场角色.字符上限,
              `在场 ${result.预算.在场角色.已用人数} 人（完整 ${result.预算.在场角色.完整人数}/${result.预算.在场角色.完整人数上限}）`,
            )}
          </div>

          <div className="card">
            <strong>各区块字符分布</strong>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8}}>
              {Object.entries(result.汇总.分块字符).map(([block, chars]) => (
                <span key={block} className="badge">
                  {block}：{chars} 字
                </span>
              ))}
            </div>
          </div>

          <div className="card-grid">
            <div className="card">
              <strong>经历审计（选入 {result.审计.经历.选入.length} / 略过 {result.审计.经历.略过.length}）</strong>
              <pre className="code-block" style={{marginTop: 8, maxHeight: 180}}>
                {JSON.stringify({选入: result.审计.经历.选入, 略过: result.审计.经历.略过}, null, 2)}
              </pre>
            </div>
            <div className="card">
              <strong>候选审计（选入 {result.审计.候选.选入.length} / 略过 {result.审计.候选.略过.length}）</strong>
              <pre className="code-block" style={{marginTop: 8, maxHeight: 180}}>
                {JSON.stringify({选入: result.审计.候选.选入, 略过: result.审计.候选.略过}, null, 2)}
              </pre>
            </div>
            <div className="card">
              <strong>在场角色审计（选入 {result.审计.在场角色.选入.length} / 略过 {result.审计.在场角色.略过.length}）</strong>
              <pre className="code-block" style={{marginTop: 8, maxHeight: 180}}>
                {JSON.stringify({选入: result.审计.在场角色.选入, 略过: result.审计.在场角色.略过}, null, 2)}
              </pre>
            </div>
            <div className="card">
              <strong>条目预算与审计</strong>
              <pre className="code-block" style={{marginTop: 8, maxHeight: 180}}>
                {JSON.stringify(result.预算.条目, null, 2)}
              </pre>
            </div>
          </div>

          <div className="card">
            <button
              type="button"
              className="btn btn-ghost"
              style={{padding: 0, fontWeight: 600}}
              onClick={() => setShowRaw(v => !v)}
            >
              {showRaw ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span>完整渲染提示词（{result.汇总.总字符} 字符）</span>
            </button>
            {showRaw && result.正文 && (
              <pre className="code-block" style={{marginTop: 8, maxHeight: 460}}>
                {result.正文}
              </pre>
            )}
          </div>
        </>
      )}
    </div>
  );
}
