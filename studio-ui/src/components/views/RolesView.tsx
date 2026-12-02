import {useMemo, useState} from 'react';
import {FileCode2} from 'lucide-react';
import type {ViewSnapshot} from '../../bridge/types';
import {safeDisplayText, safeStringList} from '../../utils/worldTreeLayout';

export interface RolesViewProps {
  snapshot: ViewSnapshot | null;
  onOpenFile: (path: string) => void;
}

function toProjectPath(file: string): string {
  return file.startsWith('世界书/') ? file : `世界书/${file}`;
}

export function RolesView({snapshot, onOpenFile}: RolesViewProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const quoteByGroup = useMemo(() => {
    const map = new Map<string, ViewSnapshot['台词统计']['按角色组'][number]>();
    for (const item of snapshot?.台词统计.按角色组 ?? []) map.set(item.角色组ID, item);
    return map;
  }, [snapshot]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (snapshot?.角色组 ?? []).filter(g => {
      if (!q) return true;
      return (
        safeDisplayText(g.角色组ID).toLowerCase().includes(q)
        || safeDisplayText(g.显示名).toLowerCase().includes(q)
        || safeStringList(g.别名).some(a => a.toLowerCase().includes(q))
        || safeDisplayText(g.分类).toLowerCase().includes(q)
      );
    });
  }, [snapshot, query]);

  if (!snapshot) return <div className="empty-state">正在加载角色汇总…</div>;

  const selected = filtered.find(g => g.角色组ID === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h2 className="view-title">角色汇总</h2>
          <div className="muted" style={{fontSize: 12}}>
            共 {snapshot.角色组.length} 个角色组 · {snapshot.元数据.计数.档案} 份分期档案
          </div>
        </div>
        <input
          type="search"
          className="input"
          style={{maxWidth: 260}}
          placeholder="搜索角色名 / ID / 别名 / 分类…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">没有匹配的角色组</div>
      ) : (
        <div style={{display: 'grid', gridTemplateColumns: 'minmax(220px, 280px) 1fr', gap: 12, minHeight: 0}}>
          <div style={{display: 'flex', flexDirection: 'column', gap: 6}}>
            {filtered.map(group => {
              const qStats = quoteByGroup.get(group.角色组ID);
              const isSelected = selected?.角色组ID === group.角色组ID;
              const gid = safeDisplayText(group.角色组ID);
              const gname = safeDisplayText(group.显示名, gid);
              return (
                <button
                  key={gid}
                  type="button"
                  className="card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    padding: '9px 10px',
                    borderColor: isSelected ? 'var(--accent)' : undefined,
                  }}
                  onClick={() => setSelectedId(group.角色组ID)}
                >
                  <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6}}>
                    <strong>{gname}</strong>
                    <span className={group.默认启用 ? 'badge badge-accent' : 'badge'}>
                      {group.默认启用 ? '默认启用' : '默认停用'}
                    </span>
                  </div>
                  <div className="muted" style={{fontSize: 11.5, marginTop: 3}}>
                    ID：{gid} · 档案 {group.档案.length} · 变化 {group.事件变化.length}
                    {qStats ? ` · 台词 ${qStats.候选台词总数}` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (() => {
            const selectedGid = safeDisplayText(selected.角色组ID);
            const selectedName = safeDisplayText(selected.显示名, selectedGid);
            const selectedAliases = safeStringList(selected.别名);
            return (
            <div style={{display: 'flex', flexDirection: 'column', gap: 12}}>
              <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
                  <div style={{display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6}}>
                    <strong style={{fontSize: 15}}>{selectedName}</strong>
                    <span className="muted mono">{selectedGid}</span>
                    {selected.组级模式 && <span className="badge badge-info">两层档案</span>}
                  </div>
                  <div style={{display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap'}}>
                    {selected.组级基本信息?.文件 && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => onOpenFile(toProjectPath(selected.组级基本信息!.文件))}
                      >
                        <FileCode2 size={13} />
                        <span>打开 组级基本信息</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onOpenFile(toProjectPath(selected.文件))}
                    >
                      <FileCode2 size={13} />
                      <span>打开 角色组.yaml</span>
                    </button>
                  </div>
                </div>
                <div className="muted" style={{fontSize: 12}}>
                  分类：{safeDisplayText(selected.分类, '未分类')} · 初始所在：{safeDisplayText(selected.初始所在, '未设')} ·
                  初始化：{safeDisplayText(selected.初始化方式, '默认')} · 默认版本：{safeDisplayText(selected.默认版本)}
                  {selectedAliases.length ? ` · 别名：${selectedAliases.join('、')}` : ''}
                </div>

                {selected.版本.length > 0 && (
                  <div style={{display: 'flex', flexWrap: 'wrap', gap: 6}}>
                    {selected.版本.map(ver => {
                      const vid = safeDisplayText(ver.版本ID);
                      return (
                        <span key={vid} className="badge">
                          版本：{safeDisplayText(ver.显示名, vid)}（{vid}）
                        </span>
                      );
                    })}
                  </div>
                )}

                {(() => {
                  const qStats = quoteByGroup.get(selected.角色组ID);
                  if (!qStats) return null;
                  return (
                    <div className="stat-row">
                      <div className="stat-card">
                        <div className="stat-label">角色位置</div>
                        <div className="stat-value">{qStats.角色位置数}</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-label">候选台词</div>
                        <div className="stat-value">{qStats.候选台词总数}</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-label">原台词</div>
                        <div className="stat-value">
                          {qStats.原台词数}（{(qStats.原台词占比 * 100).toFixed(1)}%）
                        </div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-label">作者台词</div>
                        <div className="stat-value">{qStats.作者台词数}</div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 10}}>
                <strong>分期档案（{selected.档案.length}）</strong>
                {selected.档案.map(profile => {
                  const isTwoLayer = Boolean(selected.组级模式);
                  const hasDeltaBasic = Boolean(profile.基本信息增量);
                  const effectiveAbility = profile.有效初始能力 ?? profile.初始能力;
                  return (
                    <div
                      key={profile.档案ID}
                      style={{
                        padding: 10,
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        background: 'var(--bg-surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap'}}>
                        <div style={{display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6}}>
                          <strong>{safeDisplayText(profile.档案ID)}</strong>
                          {profile.默认 && <span className="badge badge-accent">默认档案</span>}
                          {isTwoLayer && (
                            <span className={hasDeltaBasic ? 'badge badge-warn' : 'badge badge-info'}>
                              {hasDeltaBasic ? '覆写增量' : '继承组级'}
                            </span>
                          )}
                          {safeDisplayText(profile.前置档案) && <span className="badge">前置：{safeDisplayText(profile.前置档案)}</span>}
                        </div>
                        <div style={{display: 'flex', gap: 4, flexWrap: 'wrap'}}>
                          {Object.entries(profile.文档).map(([docName, docInfo]) => (
                            <button
                              key={docName}
                              type="button"
                              className="btn"
                              onClick={() => onOpenFile(toProjectPath(docInfo.文件))}
                            >
                              <FileCode2 size={12} />
                              <span>{isTwoLayer && docName === '基本信息' ? '基本信息（增量）' : docName}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                      {profile.继承初始能力 && profile.有效初始能力 ? (
                        <div style={{display: 'flex', flexDirection: 'column', gap: 2}}>
                          <div className="muted mono" style={{fontSize: 11.5}}>
                            有效初始能力（含前置继承）：{JSON.stringify(profile.有效初始能力)}
                          </div>
                          <div className="muted" style={{fontSize: 11.5}}>
                            {profile.初始能力
                              ? <>本分期增量：<span className="mono">{JSON.stringify(profile.初始能力)}</span></>
                              : '本分期无额外覆写，全量沿用前置档案'}
                          </div>
                        </div>
                      ) : (
                        effectiveAbility && (
                          <div className="muted mono" style={{fontSize: 11.5}}>
                            初始能力：{JSON.stringify(effectiveAbility)}
                          </div>
                        )
                      )}
                      {profile.初始装备 && profile.初始装备.length > 0 && (
                        <div className="muted mono" style={{fontSize: 11.5}}>
                          初始装备：{profile.初始装备.map(eq => String(eq.装备ID ?? JSON.stringify(eq))).join('、')}
                        </div>
                      )}
                      {isTwoLayer && profile.有效基本信息文本 && (
                        <details className="role-merged-preview">
                          <summary className="role-merged-summary">
                            合并态基本信息预览（{hasDeltaBasic ? '组级 + 分期增量' : '沿用组级'}）
                          </summary>
                          <pre className="role-merged-code">{profile.有效基本信息文本}</pre>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
                <strong>事件驱动变化（{selected.事件变化.length}）</strong>
                {selected.事件变化.length === 0 ? (
                  <div className="muted" style={{fontSize: 12}}>暂无事件写入此角色的变化</div>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th>事件</th>
                        <th>分支</th>
                        <th>路径</th>
                        <th>操作</th>
                        <th>值</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.事件变化.map((row, idx) => (
                        <tr key={`${row.事件ID}:${row.分支ID}:${row.序号}:${idx}`}>
                          <td>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{padding: '1px 4px'}}
                              onClick={() => onOpenFile(toProjectPath(row.文件))}
                            >
                              {safeDisplayText(row.事件标题, safeDisplayText(row.事件ID))}
                            </button>
                          </td>
                          <td className="mono">{safeDisplayText(row.分支ID)}</td>
                          <td className="mono">{safeDisplayText(row.路径)}</td>
                          <td>{safeDisplayText(row.操作, '—')}</td>
                          <td className="mono">{JSON.stringify(row.值)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
