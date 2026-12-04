import {useEffect, useMemo, useState} from 'react';
import {FilePlus, Plus, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {FileEntry, ViewSnapshot} from '../bridge/types';
import {
  buildEntityTemplateFiles,
  deriveEntityTemplateContext,
  validateEntityId,
  validateManagedTargetPath,
  type EntityTemplateKind,
  type EntityTemplateParams,
} from '../utils/entityTemplates';

export interface NewEntityModalProps {
  snapshot: ViewSnapshot | null;
  files: ReadonlyArray<FileEntry>;
  initialKind?: EntityTemplateKind;
  initialDirPath?: string | null;
  onClose: () => void;
  onCreated: (primaryFile: string, writtenFiles: string[]) => Promise<void> | void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const KIND_TABS: Array<{id: EntityTemplateKind; label: string}> = [
  {id: 'event', label: '事件'},
  {id: 'group', label: '角色组'},
  {id: 'entry', label: '条目'},
  {id: 'chain', label: '事件串'},
  {id: 'blank', label: '空白文件'},
];

export function NewEntityModal({
  snapshot,
  files,
  initialKind = 'event',
  initialDirPath = null,
  onClose,
  onCreated,
  onNotify,
}: NewEntityModalProps) {
  const bridge = useStudioBridge();
  const ctx = useMemo(() => deriveEntityTemplateContext(snapshot), [snapshot]);
  const existingPaths = useMemo(() => new Set(files.map(f => f.path)), [files]);

  const [kind, setKind] = useState<EntityTemplateKind>(initialDirPath ? 'blank' : initialKind);
  const [entityId, setEntityId] = useState('');

  // 事件字段
  const [eventTitle, setEventTitle] = useState('');
  const [eventSummary, setEventSummary] = useState('');
  const [eventMainType, setEventMainType] = useState(ctx.mainTypes[0] ?? '');
  const [eventPolicy, setEventPolicy] = useState(
    ctx.confirmationPolicies.includes('条件确认') ? '条件确认' : (ctx.confirmationPolicies[0] ?? '条件确认'),
  );
  const [eventEarliest, setEventEarliest] = useState(ctx.defaultTime.earliest);
  const [eventLatest, setEventLatest] = useState(ctx.defaultTime.latest);

  // 角色组字段
  const [groupDisplayName, setGroupDisplayName] = useState('');
  const [groupPack, setGroupPack] = useState(ctx.rolePacks[0] ?? '');
  const [groupCategory, setGroupCategory] = useState(ctx.roleCategories[0] ?? '');
  const [groupStage, setGroupStage] = useState('初期');
  const [groupLocation, setGroupLocation] = useState('');

  // 条目字段
  const [entryLibrary, setEntryLibrary] = useState(ctx.libraries[0]?.name ?? '');
  const [entryFields, setEntryFields] = useState<Record<string, string>>({});

  // 事件串字段
  const [chainSummary, setChainSummary] = useState('');
  const [chainEventId, setChainEventId] = useState(ctx.unassignedEvents[0]?.id ?? '');

  // 空白文件字段
  const [blankRelPath, setBlankRelPath] = useState(() =>
    initialDirPath ? `${initialDirPath.replace(/\/+$/, '')}/新文件.txt` : '世界书/世界概况/新篇章.txt',
  );

  const [creating, setCreating] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const activeLibMeta = useMemo(
    () => ctx.libraries.find(lib => lib.name === entryLibrary) ?? null,
    [ctx.libraries, entryLibrary],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !creating) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [creating, onClose]);

  const previewResult = useMemo(() => {
    try {
      let params: EntityTemplateParams;
      if (kind === 'event') {
        const idCheck = validateEntityId(entityId, ctx.existingEventIds, '事件');
        if (!idCheck.ok) return {ok: false as const, error: idCheck.error};
        params = {
          kind: 'event',
          id: idCheck.id,
          title: eventTitle,
          summary: eventSummary,
          mainType: eventMainType,
          confirmationPolicy: eventPolicy,
          earliest: eventEarliest,
          latest: eventLatest,
        };
      } else if (kind === 'group') {
        const idCheck = validateEntityId(entityId, ctx.existingGroupIds, '角色组');
        if (!idCheck.ok) return {ok: false as const, error: idCheck.error};
        params = {
          kind: 'group',
          id: idCheck.id,
          displayName: groupDisplayName,
          rolePack: groupPack,
          roleCategory: groupCategory,
          stageName: groupStage,
          initialLocation: groupLocation || undefined,
        };
      } else if (kind === 'entry') {
        if (!entryLibrary) return {ok: false as const, error: '当前项目未声明任何条目库'};
        const idCheck = validateEntityId(
          entityId,
          ctx.existingEntryIdsByLibrary[entryLibrary] ?? new Set<string>(),
          entryLibrary,
        );
        if (!idCheck.ok) return {ok: false as const, error: idCheck.error};
        params = {
          kind: 'entry',
          id: idCheck.id,
          library: entryLibrary,
          fieldValues: entryFields,
        };
      } else if (kind === 'chain') {
        const idCheck = validateEntityId(entityId, ctx.existingChainIds, '事件串');
        if (!idCheck.ok) return {ok: false as const, error: idCheck.error};
        params = {
          kind: 'chain',
          id: idCheck.id,
          summary: chainSummary,
          eventIds: chainEventId ? [chainEventId] : [],
        };
      } else {
        const pathCheck = validateManagedTargetPath(blankRelPath, existingPaths);
        if (!pathCheck.ok) return {ok: false as const, error: pathCheck.error};
        params = {
          kind: 'blank',
          relPath: pathCheck.path,
          content: '',
        };
      }
      const built = buildEntityTemplateFiles(params, snapshot, existingPaths);
      for (const f of built.files) {
        if (existingPaths.has(f.path)) {
          return {ok: false as const, error: `目标文件已存在：${f.path}`};
        }
      }
      return {ok: true as const, built};
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : '模板参数校验失败',
      };
    }
  }, [
    blankRelPath,
    chainEventId,
    chainSummary,
    ctx,
    entityId,
    entryFields,
    entryLibrary,
    eventEarliest,
    eventLatest,
    eventMainType,
    eventPolicy,
    eventSummary,
    eventTitle,
    existingPaths,
    groupCategory,
    groupDisplayName,
    groupLocation,
    groupPack,
    groupStage,
    kind,
    snapshot,
  ]);

  const handleSubmit = async () => {
    if (!previewResult.ok || creating) return;
    setCreating(true);
    setSubmitError(null);
    try {
      const {files: toCreate, primaryFile} = previewResult.built;
      let written: string[];
      if (toCreate.length > 1 && bridge.createFiles) {
        const res = await bridge.createFiles(toCreate);
        written = res.written;
      } else if (bridge.createFile) {
        written = [];
        for (const item of toCreate) {
          const res = await bridge.createFile(item.path, item.content);
          written.push(res.path);
        }
      } else {
        throw new Error('当前宿主不支持新建文件');
      }
      await onCreated(primaryFile, written);
      onNotify(`已新建 ${written.length} 份文件：${primaryFile}`, 'ok');
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '新建文件失败');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="按规范模板新建实体"
      onClick={creating ? undefined : onClose}
    >
      <div
        className="modal-card"
        style={{maxWidth: 600}}
        data-new-entity-modal="true"
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <FilePlus size={16} />
            <span>新建实体 / 文件</span>
          </h3>
          <button
            type="button"
            className="btn icon-btn btn-ghost"
            disabled={creating}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        <div className="modal-tab-strip" role="tablist" aria-label="新建类型">
          {KIND_TABS.map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={kind === tab.id}
              className={kind === tab.id ? 'modal-tab-btn active' : 'modal-tab-btn'}
              disabled={creating}
              onClick={() => {
                setKind(tab.id);
                setSubmitError(null);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {kind !== 'blank' && (
          <div className="form-field">
            <label className="form-label">
              {kind === 'event'
                ? '事件 ID（目录名与 事件ID）'
                : kind === 'group'
                  ? '角色组 ID'
                  : kind === 'entry'
                    ? `${entryLibrary || '条目'} ID`
                    : '事件串 ID'}
            </label>
            <input
              type="text"
              className="input"
              autoFocus
              placeholder="输入唯一中文/字母 ID（禁止空白、点号、斜杠与「玩家」）"
              value={entityId}
              disabled={creating}
              onChange={e => {
                setEntityId(e.target.value);
                setSubmitError(null);
              }}
            />
          </div>
        )}

        {kind === 'event' && (
          <>
            <div className="modal-form-grid">
              <div className="form-field">
                <label className="form-label">事件标题（可选，默认同 ID）</label>
                <input
                  type="text"
                  className="input"
                  placeholder="留空默认使用事件 ID"
                  value={eventTitle}
                  disabled={creating}
                  onChange={e => setEventTitle(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">主类型</label>
                <select
                  className="select"
                  value={eventMainType}
                  disabled={creating}
                  onChange={e => setEventMainType(e.target.value)}
                >
                  {ctx.mainTypes.map(item => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="modal-form-grid">
              <div className="form-field">
                <label className="form-label">最早触发时间（{ctx.defaultTime.pattern}）</label>
                <input
                  type="text"
                  className="input mono"
                  value={eventEarliest}
                  disabled={creating}
                  onChange={e => setEventEarliest(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">最晚触发时间</label>
                <input
                  type="text"
                  className="input mono"
                  value={eventLatest}
                  disabled={creating}
                  onChange={e => setEventLatest(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-form-grid">
              <div className="form-field">
                <label className="form-label">确认策略</label>
                <select
                  className="select"
                  value={eventPolicy}
                  disabled={creating}
                  onChange={e => setEventPolicy(e.target.value)}
                >
                  {ctx.confirmationPolicies.map(item => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">事件概要（可选）</label>
                <input
                  type="text"
                  className="input"
                  placeholder="一句话概括事件起因与核心"
                  value={eventSummary}
                  disabled={creating}
                  onChange={e => setEventSummary(e.target.value)}
                />
              </div>
            </div>
          </>
        )}

        {kind === 'group' && (
          <>
            <div className="modal-form-grid">
              <div className="form-field">
                <label className="form-label">显示名（可选，默认同 ID）</label>
                <input
                  type="text"
                  className="input"
                  placeholder="留空默认使用角色组 ID"
                  value={groupDisplayName}
                  disabled={creating}
                  onChange={e => setGroupDisplayName(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">首份时期档案阶段名</label>
                <input
                  type="text"
                  className="input"
                  placeholder="默认：初期"
                  value={groupStage}
                  disabled={creating}
                  onChange={e => setGroupStage(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-form-grid">
              <div className="form-field">
                <label className="form-label">角色包</label>
                <select
                  className="select"
                  value={groupPack}
                  disabled={creating}
                  onChange={e => setGroupPack(e.target.value)}
                >
                  {ctx.rolePacks.map(item => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label className="form-label">分类</label>
                <select
                  className="select"
                  value={groupCategory}
                  disabled={creating}
                  onChange={e => setGroupCategory(e.target.value)}
                >
                  {ctx.roleCategories.map(item => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {ctx.locations.length > 0 && (
              <div className="form-field">
                <label className="form-label">初始所在（可选）</label>
                <select
                  className="select"
                  value={groupLocation}
                  disabled={creating}
                  onChange={e => setGroupLocation(e.target.value)}
                >
                  <option value="">暂不指定</option>
                  {ctx.locations.map(loc => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        {kind === 'entry' && (
          <>
            <div className="form-field">
              <label className="form-label">目标条目库</label>
              <select
                className="select"
                value={entryLibrary}
                disabled={creating || ctx.libraries.length === 0}
                onChange={e => {
                  setEntryLibrary(e.target.value);
                  setEntryFields({});
                }}
              >
                {ctx.libraries.length === 0 && <option value="">（无已声明条目库）</option>}
                {ctx.libraries.map(lib => (
                  <option key={lib.name} value={lib.name}>
                    {lib.name}（{lib.splitMode}）
                  </option>
                ))}
              </select>
            </div>
            {activeLibMeta && activeLibMeta.hierarchyFields.length > 0 && (
              <div className="modal-form-grid">
                {activeLibMeta.hierarchyFields.map(hf => (
                  <div key={hf.field} className="form-field">
                    <label className="form-label">分级字段：{hf.field}</label>
                    <select
                      className="select"
                      value={entryFields[hf.field] ?? hf.options[0] ?? ''}
                      disabled={creating}
                      onChange={e =>
                        setEntryFields(prev => ({...prev, [hf.field]: e.target.value}))
                      }
                    >
                      {hf.options.map(opt => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
            {activeLibMeta &&
              activeLibMeta.hierarchyFields.length === 0 &&
              activeLibMeta.typeFieldOptions.length > 0 && (
                <div className="form-field">
                  <label className="form-label">类型</label>
                  <select
                    className="select"
                    value={
                      entryFields.类型 ??
                      activeLibMeta.rootAllowedTypes[0] ??
                      activeLibMeta.typeFieldOptions[0] ??
                      ''
                    }
                    disabled={creating}
                    onChange={e => setEntryFields(prev => ({...prev, 类型: e.target.value}))}
                  >
                    {(activeLibMeta.rootAllowedTypes.length > 0
                      ? activeLibMeta.rootAllowedTypes
                      : activeLibMeta.typeFieldOptions
                    ).map(opt => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              )}
          </>
        )}

        {kind === 'chain' && (
          <>
            <div className="form-field">
              <label className="form-label">起始关联事件（须为尚未归属其他事件串的事件）</label>
              <select
                className="select"
                value={chainEventId}
                disabled={creating || ctx.unassignedEvents.length === 0}
                onChange={e => setChainEventId(e.target.value)}
              >
                {ctx.unassignedEvents.length === 0 ? (
                  <option value="">暂无未归属事件，请先新建事件</option>
                ) : (
                  ctx.unassignedEvents.map(ev => (
                    <option key={ev.id} value={ev.id}>
                      {ev.id}（{ev.title}）
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label">事件串概述（可选）</label>
              <input
                type="text"
                className="input"
                placeholder="简述该事件串贯穿的主线脉络"
                value={chainSummary}
                disabled={creating}
                onChange={e => setChainSummary(e.target.value)}
              />
            </div>
          </>
        )}

        {kind === 'blank' && (
          <div className="form-field">
            <label className="form-label">相对路径（自动规范到当前工作区受管目录）</label>
            <input
              type="text"
              className="input mono"
              autoFocus
              placeholder="例如：世界书/世界概况/新篇章.txt"
              value={blankRelPath}
              disabled={creating}
              onChange={e => {
                setBlankRelPath(e.target.value);
                setSubmitError(null);
              }}
            />
          </div>
        )}

        {previewResult.ok ? (
          <div className="card" style={{padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4}}>
            <div className="muted" style={{fontSize: 11.5}}>
              将生成 {previewResult.built.files.length} 份规范文件：
            </div>
            {previewResult.built.files.map(item => (
              <div key={item.path} className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>
                {item.path}
              </div>
            ))}
          </div>
        ) : (
          (entityId.length > 0 || kind === 'blank' || kind === 'chain') && (
            <div className="card" style={{borderColor: 'var(--warn)', color: 'var(--warn)', fontSize: 12}}>
              {previewResult.error}
            </div>
          )
        )}

        {submitError && (
          <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)', fontSize: 12}}>
            {submitError}
          </div>
        )}

        <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
          <button type="button" className="btn" disabled={creating} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={creating || !previewResult.ok}
            onClick={() => {
              void handleSubmit();
            }}
          >
            <Plus size={13} />
            <span>{creating ? '创建中…' : '创建并打开'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
