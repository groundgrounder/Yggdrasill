// 酒馆内嵌只读世界树视图 DOM 渲染器与隔离样式。
// 全部类名使用 .ygg-tree-* 前缀并复用 --ygg-* 设计令牌；严格兼容极简 13 方法 jQuery 桩（不调用禁区方法）。
import {FOG_HINT_TEXT, filterTreeSnapshot} from './tree-view.mjs';

export const TREE_CSS = `
/* 世界树只读视图：全部 .ygg-tree-* 隔离命名空间，复用 --ygg-* 令牌 */
.ygg-tree-root {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
}
.ygg-tree-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 9px 12px;
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius);
  background: var(--ygg-bg-surface);
}
.ygg-tree-header-left,
.ygg-tree-header-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.ygg-tree-mode-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: var(--ygg-radius-pill);
  font-size: 0.82em;
  font-weight: 600;
  border: 1px solid var(--ygg-border-strong);
  background: var(--ygg-bg-elevated);
  color: var(--ygg-text);
}
.ygg-tree-mode-pill[data-mode="full"] {
  border-color: color-mix(in srgb, var(--ygg-warn) 48%, transparent);
  background: color-mix(in srgb, var(--ygg-warn) 14%, transparent);
  color: color-mix(in srgb, var(--ygg-warn) 82%, var(--ygg-text));
}
.ygg-tree-stat-pill {
  font-size: 0.8em;
  padding: 2px 8px;
  border-radius: var(--ygg-radius-pill);
  border: 1px solid var(--ygg-border);
  background: var(--ygg-bg-subtle);
  color: var(--ygg-muted);
  white-space: nowrap;
}
.ygg-tree-subtabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius-sub);
  background: var(--ygg-bg-subtle);
}
.ygg-tree-subtab {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ygg-muted);
  font: inherit;
  font-size: 0.88em;
  font-weight: 500;
  padding: 5px 12px;
  border-radius: 5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  transition: background var(--ygg-ease), color var(--ygg-ease), border-color var(--ygg-ease);
}
.ygg-tree-subtab:hover {
  color: var(--ygg-text);
  background: var(--ygg-bg-elevated);
}
.ygg-tree-subtab[aria-selected="true"] {
  background: var(--ygg-bg-elevated);
  color: var(--ygg-text);
  font-weight: 600;
  border-color: var(--ygg-border-strong);
}
.ygg-tree-toolbar {
  display: grid;
  grid-template-columns: minmax(180px, 1.6fr) repeat(auto-fit, minmax(120px, 1fr));
  gap: 8px;
  align-items: center;
  width: 100%;
  min-width: 0;
}
.ygg-tree-toolbar .text_pole {
  width: 100%;
  min-width: 0;
  margin: 0;
}
.ygg-tree-split {
  display: grid;
  grid-template-columns: minmax(280px, 1.15fr) minmax(300px, 1fr);
  gap: 12px;
  align-items: start;
  width: 100%;
  min-width: 0;
}
.ygg-tree-list,
.ygg-tree-detail,
.ygg-tree-pane {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}
.ygg-tree-detail {
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius);
  background: var(--ygg-bg-surface);
  padding: 12px 14px;
}
.ygg-tree-chain,
.ygg-tree-card {
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius);
  background: var(--ygg-bg-surface);
  min-width: 0;
}
.ygg-tree-chain > summary,
.ygg-tree-card > summary {
  cursor: pointer;
  padding: 9px 12px;
  font-weight: 600;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  list-style: none;
  user-select: none;
}
.ygg-tree-chain > summary::-webkit-details-marker,
.ygg-tree-card > summary::-webkit-details-marker {
  display: none;
}
.ygg-tree-chain > summary::before,
.ygg-tree-card > summary::before {
  content: '▸';
  display: inline-block;
  color: var(--ygg-muted);
  font-size: 0.9em;
  transition: transform var(--ygg-ease), color var(--ygg-ease);
}
.ygg-tree-chain[open] > summary::before,
.ygg-tree-card[open] > summary::before {
  transform: rotate(90deg);
  color: var(--ygg-accent);
}
.ygg-tree-chain-body,
.ygg-tree-card-body {
  padding: 6px 12px 11px;
  border-top: 1px solid color-mix(in srgb, var(--ygg-border) 65%, transparent);
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.ygg-tree-chain-desc,
.ygg-tree-muted {
  font-size: 0.86em;
  color: var(--ygg-muted);
  line-height: 1.45;
  overflow-wrap: break-word;
}
.ygg-tree-event-btn {
  appearance: none;
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius-sub);
  background: var(--ygg-bg-elevated);
  color: var(--ygg-text);
  font: inherit;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: border-color var(--ygg-ease), background var(--ygg-ease);
}
.ygg-tree-event-btn:hover {
  border-color: var(--ygg-border-strong);
  background: var(--ygg-bg-subtle);
}
.ygg-tree-event-btn[data-active="true"] {
  border-color: var(--ygg-accent);
  background: color-mix(in srgb, var(--ygg-accent) 11%, var(--ygg-bg-elevated));
}
.ygg-tree-event-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.ygg-tree-event-title {
  font-weight: 600;
  color: var(--ygg-text);
  word-break: break-word;
}
.ygg-tree-event-time {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.8em;
  color: var(--ygg-muted);
  white-space: nowrap;
}
.ygg-tree-event-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  font-size: 0.82em;
  color: var(--ygg-muted);
}
.ygg-tree-badge {
  display: inline-block;
  padding: 1px 7px;
  border-radius: var(--ygg-radius-pill);
  font-size: 0.78em;
  font-weight: 600;
  border: 1px solid var(--ygg-border);
  background: var(--ygg-bg-subtle);
  color: var(--ygg-muted);
  white-space: nowrap;
}
.ygg-tree-badge[data-tone="ok"] {
  background: color-mix(in srgb, var(--ygg-ok) 18%, transparent);
  border-color: color-mix(in srgb, var(--ygg-ok) 44%, transparent);
  color: color-mix(in srgb, var(--ygg-ok) 82%, var(--ygg-text));
}
.ygg-tree-badge[data-tone="hot"] {
  background: color-mix(in srgb, var(--ygg-accent) 18%, transparent);
  border-color: color-mix(in srgb, var(--ygg-accent) 46%, transparent);
  color: color-mix(in srgb, var(--ygg-accent) 84%, var(--ygg-text));
}
.ygg-tree-badge[data-tone="info"] {
  background: color-mix(in srgb, var(--ygg-info) 18%, transparent);
  border-color: color-mix(in srgb, var(--ygg-info) 44%, transparent);
  color: color-mix(in srgb, var(--ygg-info) 82%, var(--ygg-text));
}
.ygg-tree-badge[data-tone="bad"] {
  background: color-mix(in srgb, var(--ygg-bad) 18%, transparent);
  border-color: color-mix(in srgb, var(--ygg-bad) 46%, transparent);
  color: color-mix(in srgb, var(--ygg-bad) 84%, var(--ygg-text));
}
.ygg-tree-badge[data-tone="warn"] {
  background: color-mix(in srgb, var(--ygg-warn) 18%, transparent);
  border-color: color-mix(in srgb, var(--ygg-warn) 46%, transparent);
  color: color-mix(in srgb, var(--ygg-warn) 84%, var(--ygg-text));
}
.ygg-tree-fog-row {
  padding: 7px 10px;
  border: 1px dashed var(--ygg-border);
  border-radius: var(--ygg-radius-sub);
  background: var(--ygg-bg-subtle);
  color: var(--ygg-muted);
  font-size: 0.84em;
  font-style: italic;
}
.ygg-tree-detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--ygg-border);
}
.ygg-tree-detail-title {
  font-size: 1.05em;
  font-weight: 650;
  color: var(--ygg-text);
  word-break: break-word;
}
.ygg-tree-kv {
  display: grid;
  grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
  gap: 5px 12px;
  font-size: 0.9em;
  align-items: baseline;
}
.ygg-tree-k {
  color: var(--ygg-muted);
  white-space: nowrap;
  font-size: 0.9em;
}
.ygg-tree-v {
  color: var(--ygg-text);
  min-width: 0;
  word-break: break-word;
}
.ygg-tree-block {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 8px;
  border-top: 1px dashed var(--ygg-border);
}
.ygg-tree-block-title {
  font-size: 0.86em;
  font-weight: 650;
  color: var(--ygg-muted);
  letter-spacing: 0.02em;
}
.ygg-tree-pre {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 0.82em;
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--ygg-radius-sub);
  border: 1px solid var(--ygg-border);
  background: var(--ygg-bg-subtle);
  max-height: 36vh;
  overflow: auto;
}
.ygg-tree-branch-card,
.ygg-tree-subbox {
  padding: 8px 10px;
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius-sub);
  background: var(--ygg-bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.ygg-tree-branch-card[data-chosen="true"] {
  border-left: 3px solid var(--ygg-ok);
}
.ygg-tree-rel-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ygg-tree-rel-btn {
  appearance: none;
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius-pill);
  background: var(--ygg-bg-elevated);
  color: var(--ygg-text);
  font: inherit;
  font-size: 0.84em;
  padding: 3px 10px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: border-color var(--ygg-ease), background var(--ygg-ease);
}
.ygg-tree-rel-btn:hover {
  border-color: var(--ygg-accent);
  background: color-mix(in srgb, var(--ygg-accent) 12%, var(--ygg-bg-elevated));
}
.ygg-tree-lib-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ygg-tree-lib-btn {
  appearance: none;
  border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius-pill);
  background: var(--ygg-bg-subtle);
  color: var(--ygg-muted);
  font: inherit;
  font-size: 0.84em;
  padding: 4px 10px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.ygg-tree-lib-btn[aria-selected="true"] {
  border-color: var(--ygg-accent);
  background: color-mix(in srgb, var(--ygg-accent) 16%, transparent);
  color: var(--ygg-text);
  font-weight: 600;
}
.ygg-tree-fog-footer {
  margin-top: 4px;
  padding: 6px 8px 2px;
  text-align: center;
  font-size: 0.8em;
  color: var(--ygg-muted);
  opacity: 0.72;
  user-select: none;
}
.ygg-tree-confirm {
  padding: 4px 2px;
}
.ygg-tree-confirm-title {
  font-size: 1.04em;
  font-weight: 650;
  color: var(--ygg-text);
  margin: 0 0 8px;
}
.ygg-tree-confirm-desc {
  font-size: 0.9em;
  color: var(--ygg-muted);
  line-height: 1.55;
  margin: 0;
}
@container (max-width: 720px) {
  .ygg-tree-split { grid-template-columns: 1fr; }
  .ygg-tree-toolbar { grid-template-columns: 1fr; }
  .ygg-tree-kv { grid-template-columns: 1fr; gap: 2px; }
}
@media (max-width: 640px) {
  .ygg-tree-split { grid-template-columns: 1fr; }
  .ygg-tree-toolbar { grid-template-columns: 1fr; }
  .ygg-tree-kv { grid-template-columns: 1fr; gap: 2px; }
}
`;

const STATUS_TONE = {
  已发生: 'ok',
  进行中: 'hot',
  已结束: 'ok',
  未开始: 'dim',
  待登记: 'info',
  候选: 'hot',
  已排除: 'bad',
  未触达: 'dim',
  不可达: 'warn',
  本局启用: 'ok',
  在场: 'hot',
  扮演中: 'info',
  未启用: 'dim',
  当前生效: 'ok',
  默认: 'dim',
  前史: 'dim',
  已探索: 'ok',
};

function makeBadge(text, tone = null) {
  const resolvedTone = tone ?? STATUS_TONE[text] ?? 'dim';
  return $('<span>').addClass('ygg-tree-badge').attr('data-tone', resolvedTone).text(text);
}

function makeChips(items) {
  if (!Array.isArray(items) || !items.length) return $('<span>').addClass('ygg-tree-v').text('无');
  return $('<span>').addClass('ygg-tree-v').append(
    items.map(item => $('<span>').addClass('ygg-chip').text(String(item))),
  );
}

function formatAbilitySummary(ability) {
  if (!ability || typeof ability !== 'object') return [];
  const rows = [];
  for (const [k, v] of Object.entries(ability)) {
    if (Array.isArray(v)) {
      if (v.length) rows.push(`${k}：${v.join('、')}`);
    } else if (v && typeof v === 'object') {
      const parts = Object.entries(v).map(([sk, sv]) => `${sk} ${sv}`);
      if (parts.length) rows.push(`${k}：${parts.join('，')}`);
    } else if (v !== null && v !== undefined && v !== '') {
      rows.push(`${k}：${v}`);
    }
  }
  return rows;
}

function formatEquipSummary(equipList) {
  if (!Array.isArray(equipList) || !equipList.length) return [];
  return equipList.map(item => {
    const id = item.装备ID ?? item.名称 ?? '';
    const extra = [item.状态, item.位置].filter(Boolean).join('，');
    return extra ? `${id}（${extra}）` : id;
  });
}

export function renderWorldTree({treeView, state = null, revealAll = false} = {}) {
  if (!treeView || typeof treeView.snapshot !== 'function') {
    return $('<div>').addClass('ygg-tree-root').append(
      $('<div>').addClass('ygg-tree-muted').text('世界树视图不可用'),
    );
  }

  const snap = treeView.snapshot(state, {revealAll});
  const full = snap.全貌 === true;

  const ui = {
    subtab: 'tree',
    selectedEventId: null,
    filters: {query: '', chain: '', participant: '', mainType: '', status: ''},
    roleFilters: {query: '', category: '', pack: '', scope: 'all'},
    entryFilters: {library: 'all', query: ''},
  };

  // 默认选中第一个可见事件
  const allInitialEvents = [
    ...snap.主树.事件串.flatMap(ch => ch.事件),
    ...snap.主树.独立事件,
    ...snap.主树.动态事件,
  ];
  if (allInitialEvents.length) ui.selectedEventId = allInitialEvents[0].事件ID;

  const root = $('<div>').addClass('ygg-tree-root').attr('data-tree-mode', full ? 'full' : 'fog');

  // ---------- 顶部模式与统计摘要 ----------
  const statsPills = [
    $('<span>').addClass('ygg-tree-stat-pill').text(
      full
        ? `事件 ${snap.摘要.已发生数}/${snap.摘要.事件总数}`
        : `已确认事件 ${snap.摘要.已发生数}（共 ${snap.摘要.事件总数}）`,
    ),
    $('<span>').addClass('ygg-tree-stat-pill').text(`角色 ${snap.摘要.已登场角色数}/${snap.摘要.角色总数}`),
    $('<span>').addClass('ygg-tree-stat-pill').text(`条目 ${snap.摘要.已探索条目数}/${snap.摘要.条目总数}`),
  ];
  if (snap.世界线) {
    statsPills.unshift($('<span>').addClass('ygg-tree-stat-pill').text(`世界线：${snap.世界线}`));
  }

  const header = $('<div>').addClass('ygg-tree-header').append(
    $('<div>').addClass('ygg-tree-header-left').append(
      $('<span>').addClass('ygg-tree-mode-pill').attr('data-mode', full ? 'full' : 'fog')
        .text(full ? '命运全貌' : '迷雾模式'),
      ...(snap.当前时间 ? [$('<span>').addClass('ygg-tree-stat-pill').text(snap.当前时间)] : []),
    ),
    $('<div>').addClass('ygg-tree-header-stats').append(statsPills),
  );

  // ---------- 三大子视图切换 ----------
  const subtabDefs = [
    {id: 'tree', label: '世界主树'},
    {id: 'roles', label: '角色图鉴'},
    {id: 'entries', label: '条目图鉴'},
  ];
  const subtabButtons = new Map();
  const treePane = $('<div>').addClass('ygg-tree-pane').attr('data-tree-pane', 'tree');
  const rolesPane = $('<div>').addClass('ygg-tree-pane').attr('data-tree-pane', 'roles');
  const entriesPane = $('<div>').addClass('ygg-tree-pane').attr('data-tree-pane', 'entries');
  const paneMap = new Map([['tree', treePane], ['roles', rolesPane], ['entries', entriesPane]]);

  function activateSubtab(nextId) {
    ui.subtab = nextId;
    for (const [id, btn] of subtabButtons) {
      const selected = id === nextId;
      btn.attr('aria-selected', selected ? 'true' : 'false').attr('data-active', selected ? 'true' : 'false');
    }
    for (const [id, pane] of paneMap) {
      const visible = id === nextId;
      pane.toggle(visible).attr('data-hidden', visible ? 'false' : 'true').prop('hidden', !visible);
    }
  }

  const subtabBar = $('<div>').addClass('ygg-tree-subtabs').attr('role', 'tablist').append(
    subtabDefs.map(def => {
      const btn = $('<button>').attr('type', 'button').attr('role', 'tab').attr('data-tree-tab', def.id)
        .addClass('ygg-tree-subtab').text(def.label)
        .on('click', event => { event?.preventDefault?.(); activateSubtab(def.id); });
      subtabButtons.set(def.id, btn);
      return btn;
    }),
  );

  // ---------- 子视图 1：世界主树 + 节点详情与局部关系 ----------
  const treeListBox = $('<div>').addClass('ygg-tree-list');
  const detailBox = $('<div>').addClass('ygg-tree-detail');

  const searchInput = $('<input>').addClass('text_pole ygg-tree-search')
    .attr({type: 'search', 'data-tree-filter': 'query', placeholder: '搜索事件标题、ID、概要、参与者或标签…'})
    .val('')
    .on('input', event => { ui.filters.query = String(event?.target?.value ?? ''); renderTreeContent(); })
    .on('change', event => { ui.filters.query = String(event?.target?.value ?? ''); renderTreeContent(); });

  const chainOptions = [
    ['', '全部事件脉络'],
    ...snap.筛选项.事件串.map(id => [id, id.startsWith('进行中脉络') ? id : `事件串：${id}`]),
    ['__independent__', '仅看独立事件'],
    ...(snap.主树.动态事件.length ? [['__dynamic__', '仅看动态事件']] : []),
  ];
  const chainSelect = $('<select>').addClass('text_pole ygg-tree-select').attr('data-tree-filter', 'chain')
    .append(chainOptions.map(([v, l]) => $('<option>').val(v).text(l)))
    .val('')
    .on('change', event => { ui.filters.chain = String(event?.target?.value ?? ''); renderTreeContent(); });

  const participantOptions = [
    ['', '全部参与者'],
    ...snap.筛选项.参与者.map(item => [item.id, item.显示名 !== item.id ? `${item.显示名}（${item.id}）` : item.id]),
  ];
  const participantSelect = $('<select>').addClass('text_pole ygg-tree-select').attr('data-tree-filter', 'participant')
    .append(participantOptions.map(([v, l]) => $('<option>').val(v).text(l)))
    .val('')
    .on('change', event => { ui.filters.participant = String(event?.target?.value ?? ''); renderTreeContent(); });

  const typeOptions = [
    ['', '全部主类型'],
    ...snap.筛选项.主类型.map(t => [t, t]),
  ];
  const typeSelect = $('<select>').addClass('text_pole ygg-tree-select').attr('data-tree-filter', 'mainType')
    .append(typeOptions.map(([v, l]) => $('<option>').val(v).text(l)))
    .val('')
    .on('change', event => { ui.filters.mainType = String(event?.target?.value ?? ''); renderTreeContent(); });

  let statusSelect = null;
  if (full) {
    statusSelect = $('<select>').addClass('text_pole ygg-tree-select').attr('data-tree-filter', 'status')
      .append([
        ['', '全部状态'],
        ...snap.筛选项.状态.map(st => [st, st]),
      ].map(([v, l]) => $('<option>').val(v).text(l)))
      .val('')
      .on('change', event => { ui.filters.status = String(event?.target?.value ?? ''); renderTreeContent(); });
  }

  const treeToolbar = $('<div>').addClass('ygg-tree-toolbar').append(
    searchInput,
    chainSelect,
    participantSelect,
    typeSelect,
    ...(statusSelect ? [statusSelect] : []),
  );

  function resetTreeFilters() {
    ui.filters = {query: '', chain: '', participant: '', mainType: '', status: ''};
    searchInput.val('');
    chainSelect.val('');
    participantSelect.val('');
    typeSelect.val('');
    if (statusSelect) statusSelect.val('');
  }

  function focusEvent(eventID) {
    ui.selectedEventId = eventID;
    const currentFiltered = filterTreeSnapshot(snap, ui.filters);
    const visibleIds = new Set([
      ...currentFiltered.事件串.flatMap(ch => ch.事件.map(e => e.事件ID)),
      ...currentFiltered.独立事件.map(e => e.事件ID),
      ...currentFiltered.动态事件.map(e => e.事件ID),
    ]);
    if (!visibleIds.has(eventID) && currentFiltered.已筛选) {
      resetTreeFilters();
    }
    renderTreeContent();
  }

  function makeEventButton(ev) {
    const selected = ui.selectedEventId === ev.事件ID;
    const timeLabel = ev.本局状态 === '已发生' && ev.实际时间简写
      ? ev.实际时间简写
      : (ev.触发时间 ? `${ev.触发时间.最早简写 || ev.触发时间.最早 || '?'} — ${ev.触发时间.最晚简写 || ev.触发时间.最晚 || '?'}` : '');
    const titleLabel = full && ev.事件标题 !== ev.事件ID
      ? `${ev.事件标题}〔${ev.事件ID}〕`
      : ev.事件标题;

    const topBadges = [makeBadge(ev.本局状态)];
    if (ev.前史 === true) topBadges.push(makeBadge('前史'));
    if (full && ev.动态 !== true && ev.静态可达 === false) topBadges.push(makeBadge('不可达', 'warn'));
    if (ev.动态 === true) topBadges.push(makeBadge('动态', 'info'));
    if (ev.所走分支) topBadges.push($('<span>').addClass('ygg-tag').text(`分支：${ev.所走分支}`));

    const metaParts = [];
    if (ev.核心参与者名?.length) metaParts.push(`参与者：${ev.核心参与者名.join('、')}`);
    else if (ev.实际参与者?.length) metaParts.push(`参与者：${ev.实际参与者.join('、')}`);
    if (ev.地点?.length) metaParts.push(`地点：${ev.地点.join('、')}`);

    return $('<button>').attr('type', 'button').attr('data-event-id', ev.事件ID)
      .attr('data-active', selected ? 'true' : 'false')
      .addClass('ygg-tree-event-btn')
      .append(
        $('<div>').addClass('ygg-tree-event-top').append(
          ...(timeLabel ? [$('<span>').addClass('ygg-tree-event-time').text(timeLabel)] : []),
          $('<span>').addClass('ygg-tree-event-title').text(titleLabel),
          ...topBadges,
        ),
        ...(metaParts.length ? [$('<div>').addClass('ygg-tree-event-meta').text(metaParts.join(' · '))] : []),
      )
      .on('click', event => {
        event?.preventDefault?.();
        ui.selectedEventId = ev.事件ID;
        renderTreeContent();
      });
  }

  function renderRelationsSection(detail) {
    const rel = detail.局部关系;
    if (!rel) return null;
    const block = $('<div>').addClass('ygg-tree-block');
    block.append($('<div>').addClass('ygg-tree-block-title').text('局部上下游关系'));

    const groups = [
      ['上游前置', rel.上游前置 ?? []],
      ['排斥关系', rel.排斥关系 ?? []],
      ['普通关联', rel.普通关联 ?? []],
      ['下游事件', rel.下游事件 ?? []],
    ];
    let hasVisibleRel = false;
    for (const [label, items] of groups) {
      if (!items.length) continue;
      hasVisibleRel = true;
      block.append($('<div>').addClass('ygg-tree-muted').text(label));
      block.append($('<div>').addClass('ygg-tree-rel-list').append(
        items.map(item => {
          const btnText = full && item.事件标题 !== item.事件ID
            ? `${item.事件标题}〔${item.事件ID}〕`
            : item.事件标题;
          return $('<button>').attr('type', 'button').attr('data-jump-event', item.事件ID)
            .addClass('ygg-tree-rel-btn')
            .append(
              $('<span>').text(btnText),
              ...(full ? [makeBadge(item.本局状态)] : []),
            )
            .on('click', event => {
              event?.preventDefault?.();
              focusEvent(item.事件ID);
            });
        }),
      ));
    }

    if (full && Array.isArray(rel.影响下游) && rel.影响下游.length) {
      hasVisibleRel = true;
      block.append($('<div>').addClass('ygg-tree-muted').text(`若本事件缺失将波及（${rel.影响下游.length} 件）`));
      block.append($('<div>').addClass('ygg-tree-rel-list').append(
        rel.影响下游.map(item => $('<button>').attr('type', 'button').attr('data-jump-event', item.事件ID)
          .addClass('ygg-tree-rel-btn')
          .append($('<span>').text(item.事件标题), makeBadge(item.本局状态))
          .on('click', event => {
            event?.preventDefault?.();
            focusEvent(item.事件ID);
          })),
      ));
    }

    if (!full && rel.迷雾关联数 > 0) {
      hasVisibleRel = true;
      block.append($('<div>').addClass('ygg-tree-fog-row').text(`另有 ${rel.迷雾关联数} 处未至关联隐于迷雾`));
    }
    if (!hasVisibleRel) {
      block.append($('<div>').addClass('ygg-tree-muted').text('暂无关联事件'));
    }
    return block;
  }

  function renderDetailPanel() {
    detailBox.empty();
    if (!ui.selectedEventId) {
      detailBox.append($('<div>').addClass('ygg-tree-muted').text(
        full ? '点击左侧任意事件节点查看详情与局部上下游关系。' : '本局尚无已确认事件；剧情推进后将在此显现。',
      ));
      return;
    }

    const detail = treeView.eventDetail(state, ui.selectedEventId, {revealAll: full});
    if (!detail) {
      detailBox.append($('<div>').addClass('ygg-tree-muted').text('未找到可展示的事件详情。'));
      return;
    }

    // 标题头
    const headBadges = [makeBadge(detail.本局状态)];
    if (detail.前史 === true) headBadges.push(makeBadge('前史'));
    if (detail.动态) headBadges.push(makeBadge('动态事件', 'info'));
    if (full && !detail.动态 && detail.静态可达 === false) headBadges.push(makeBadge('不可达', 'warn'));

    detailBox.append($('<div>').addClass('ygg-tree-detail-head').append(
      $('<span>').addClass('ygg-tree-detail-title').text(detail.事件标题),
      ...headBadges,
    ));

    // 动态事件简化详情
    if (detail.动态) {
      const kv = $('<div>').addClass('ygg-tree-kv').append(
        $('<span>').addClass('ygg-tree-k').text('事件ID'), $('<span>').addClass('ygg-tree-v').text(detail.事件ID),
        $('<span>').addClass('ygg-tree-k').text('实际时间'), $('<span>').addClass('ygg-tree-v').text(detail.实际时间 || '未写'),
        $('<span>').addClass('ygg-tree-k').text('参与者'), makeChips(detail.核心参与者名?.length ? detail.核心参与者名 : detail.实际参与者),
        ...(detail.结束事件串 ? [$('<span>').addClass('ygg-tree-k').text('结束事件串'), $('<span>').addClass('ygg-tree-v').text(detail.结束事件串)] : []),
      );
      detailBox.append(kv);
      if (detail.摘要) {
        detailBox.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text('事件摘要'),
          $('<div>').addClass('ygg-tree-v').text(detail.摘要),
        ));
      }
      return;
    }

    // 预设事件键值网格
    const kvRows = [];
    const addKv = (k, vNode) => {
      kvRows.push($('<span>').addClass('ygg-tree-k').text(k));
      kvRows.push(typeof vNode === 'string' ? $('<span>').addClass('ygg-tree-v').text(vNode) : vNode);
    };

    if (full) {
      addKv('事件ID', detail.事件ID);
      if (detail.显示标题 && detail.显示标题 !== detail.事件标题) {
        addKv('局内显示标题', detail.显示标题);
      }
      if (detail.触发时间?.最早 || detail.触发时间?.最晚) {
        addKv('触发时间', `${detail.触发时间.最早 || '?'} — ${detail.触发时间.最晚 || '?'}`);
      }
      if (detail.实际时间) addKv('实际时间', detail.实际时间);
      if (detail.所走分支) addKv('当前所走分支', detail.所走分支);
      if (detail.待登记分支) addKv('待登记分支', detail.待登记分支);
      if (detail.候选分支?.length) addKv('当前候选分支', makeChips(detail.候选分支));
      if (detail.确认策略) addKv('确认策略', detail.确认策略);
      if (detail.所属事件串?.length) addKv('所属事件串', makeChips(detail.所属事件串));
    } else {
      if (detail.实际时间) addKv('实际时间', detail.实际时间);
      if (detail.所走分支) addKv('所走分支', detail.所走分支);
      if (detail.分支结果) addKv('分支结果', detail.分支结果);
    }
    if (detail.地点?.length) addKv('地点', makeChips(detail.地点));
    if (detail.核心参与者名?.length) addKv('核心参与者', makeChips(detail.核心参与者名));
    if (detail.实际参与者名?.length) addKv('实际参与者', makeChips(detail.实际参与者名));
    if (detail.主类型) addKv('主类型', detail.主类型);
    if (detail.标签?.length) addKv('标签', makeChips(detail.标签));
    if (detail.事件结果?.length) addKv('事件结果', makeChips(detail.事件结果));
    if (detail.影响范围) addKv('影响范围', detail.影响范围);

    detailBox.append($('<div>').addClass('ygg-tree-kv').append(kvRows));

    if (detail.事件概要) {
      detailBox.append($('<div>').addClass('ygg-tree-block').append(
        $('<div>').addClass('ygg-tree-block-title').text('事件概要'),
        $('<div>').addClass('ygg-tree-v').text(detail.事件概要),
      ));
    }

    if (detail.公开信息?.length) {
      detailBox.append($('<div>').addClass('ygg-tree-block').append(
        $('<div>').addClass('ygg-tree-block-title').text('公开信息'),
        ...detail.公开信息.map(line => $('<div>').addClass('ygg-tree-v').text(`• ${line}`)),
      ));
    }

    if (full) {
      if (detail.隐秘信息?.length) {
        detailBox.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text('隐秘信息'),
          ...detail.隐秘信息.map(line => $('<div>').addClass('ygg-tree-v').text(`• ${line}`)),
        ));
      }
      if (detail.叙事条件) {
        detailBox.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text('叙事条件'),
          $('<div>').addClass('ygg-tree-v').text(detail.叙事条件),
        ));
      }
      if (detail.门槛文本) {
        detailBox.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text('门槛'),
          $('<pre>').addClass('ygg-tree-pre').text(detail.门槛文本),
        ));
      }
      if (detail.分支?.length) {
        detailBox.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text(`分支（共 ${detail.分支.length} 条）`),
          ...detail.分支.map(br => {
            const card = $('<div>').addClass('ygg-tree-branch-card')
              .attr('data-chosen', br.是否当前分支 ? 'true' : 'false');
            card.append($('<div>').addClass('ygg-tree-event-top').append(
              $('<span>').addClass('ygg-tree-event-title').text(br.分支ID || '未命名分支'),
              ...(br.是否当前分支 ? [makeBadge('当前所走', 'ok')] : []),
              ...(br.是否默认分支 ? [makeBadge('默认', 'dim')] : []),
              ...(br.分支可达 === false ? [makeBadge('不可达', 'warn')] : []),
            ));
            if (br.分支条件) card.append($('<div>').addClass('ygg-tree-muted').text(`条件：${br.分支条件}`));
            if (br.门槛文本) card.append($('<pre>').addClass('ygg-tree-pre').text(br.门槛文本));
            if (br.分支结果) card.append($('<div>').addClass('ygg-tree-v').text(`结果：${br.分支结果}`));
            if (br.公开信息?.length) card.append($('<div>').addClass('ygg-tree-muted').text(`公开：${br.公开信息.join('；')}`));
            if (br.隐秘信息?.length) card.append($('<div>').addClass('ygg-tree-muted').text(`隐秘：${br.隐秘信息.join('；')}`));
            if (br.变化文本) card.append($('<pre>').addClass('ygg-tree-pre').text(br.变化文本));
            return card;
          }),
        ));
      }
      if (detail.角色位置?.length) {
        detailBox.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text(`角色位置（${detail.角色位置.length} 人）`),
          ...detail.角色位置.map(pos => {
            const box = $('<div>').addClass('ygg-tree-subbox');
            box.append($('<div>').addClass('ygg-tree-event-top').append(
              $('<span>').addClass('ygg-tree-event-title').text(pos.角色名 || pos.角色组ID),
              ...(pos.角色定位 ? [$('<span>').addClass('ygg-tag').text(pos.角色定位)] : []),
              ...(pos.适用分支?.length ? [$('<span>').addClass('ygg-tag').text(`分支：${pos.适用分支.join('/')}`)] : []),
            ));
            if (pos.角色概要) box.append($('<div>').addClass('ygg-tree-v').text(pos.角色概要));
            if (pos.角色知情) box.append($('<div>').addClass('ygg-tree-muted').text(`知情：${pos.角色知情}`));
            if (pos.主观记忆) box.append($('<div>').addClass('ygg-tree-muted').text(`记忆：${pos.主观记忆}`));
            return box;
          }),
        ));
      }
    }

    const relSection = renderRelationsSection(detail);
    if (relSection) detailBox.append(relSection);
  }

  function renderTreeContent() {
    treeListBox.empty();
    const filtered = filterTreeSnapshot(snap, ui.filters);

    let hasAnyGroup = false;
    for (const ch of filtered.事件串) {
      hasAnyGroup = true;
      const body = $('<div>').addClass('ygg-tree-chain-body');
      if (ch.概述) body.append($('<div>').addClass('ygg-tree-chain-desc').text(ch.概述));
      for (const ev of ch.事件) body.append(makeEventButton(ev));
      if (!full && ch.迷雾占位文本) {
        body.append($('<div>').addClass('ygg-tree-fog-row').text(ch.迷雾占位文本));
      }
      treeListBox.append(
        $('<details>').addClass('ygg-tree-chain').attr('data-chain-id', ch.事件串ID).prop('open', true).append(
          $('<summary>').append(
            $('<span>').text(ch.显示标题 ?? ch.事件串ID),
            makeBadge(ch.本局状态),
            $('<span>').addClass('ygg-tag').text(`已发生 ${ch.已发生数} / ${ch.总数}`),
          ),
          body,
        ),
      );
    }

    if (!full && !filtered.已筛选 && snap.主树.隐藏事件串数 > 0) {
      hasAnyGroup = true;
      treeListBox.append($('<div>').addClass('ygg-tree-fog-row')
        .text(`另有 ${snap.主树.隐藏事件串数} 条事件串隐于迷雾`));
    }

    if (filtered.独立事件.length || (!full && !filtered.已筛选 && snap.主树.迷雾独立事件数 > 0)) {
      hasAnyGroup = true;
      const body = $('<div>').addClass('ygg-tree-chain-body');
      for (const ev of filtered.独立事件) body.append(makeEventButton(ev));
      if (!full && !filtered.已筛选 && snap.主树.迷雾独立事件数 > 0) {
        body.append($('<div>').addClass('ygg-tree-fog-row')
          .text(`未至之枝（另有 ${snap.主树.迷雾独立事件数} 件独立事件隐于迷雾）`));
      }
      treeListBox.append(
        $('<details>').addClass('ygg-tree-chain').attr('data-chain-id', '__independent__').prop('open', true).append(
          $('<summary>').append(
            $('<span>').text('独立事件'),
            $('<span>').addClass('ygg-tag').text(`${filtered.独立事件.length} 件`),
          ),
          body,
        ),
      );
    }

    if (filtered.动态事件.length) {
      hasAnyGroup = true;
      const body = $('<div>').addClass('ygg-tree-chain-body');
      for (const ev of filtered.动态事件) body.append(makeEventButton(ev));
      treeListBox.append(
        $('<details>').addClass('ygg-tree-chain').attr('data-chain-id', '__dynamic__').prop('open', true).append(
          $('<summary>').append(
            $('<span>').text('本局动态事件'),
            $('<span>').addClass('ygg-tag').text(`${filtered.动态事件.length} 件`),
          ),
          body,
        ),
      );
    }

    if (!hasAnyGroup) {
      treeListBox.append($('<div>').addClass('ygg-tree-fog-row').text(
        filtered.已筛选 ? '没有符合当前筛选条件的事件。' : '本局暂无已确认事件。',
      ));
    }

    renderDetailPanel();
  }

  treePane.append(
    treeToolbar,
    $('<div>').addClass('ygg-tree-split').append(treeListBox, detailBox),
  );

  // ---------- 子视图 2：角色图鉴 ----------
  const rolesListBox = $('<div>').addClass('ygg-tree-list');
  const roleSearch = $('<input>').addClass('text_pole ygg-tree-search')
    .attr({type: 'search', 'data-role-filter': 'query', placeholder: '搜索角色名、ID、别名或分类…'})
    .val('')
    .on('input', event => { ui.roleFilters.query = String(event?.target?.value ?? ''); renderRolesContent(); })
    .on('change', event => { ui.roleFilters.query = String(event?.target?.value ?? ''); renderRolesContent(); });

  const roleCatSelect = $('<select>').addClass('text_pole ygg-tree-select').attr('data-role-filter', 'category')
    .append([['', '全部分类'], ...snap.角色图鉴.分类列表.map(c => [c, c])].map(([v, l]) => $('<option>').val(v).text(l)))
    .val('')
    .on('change', event => { ui.roleFilters.category = String(event?.target?.value ?? ''); renderRolesContent(); });

  let rolePackSelect = null;
  if (snap.角色图鉴.角色包列表.length > 1) {
    rolePackSelect = $('<select>').addClass('text_pole ygg-tree-select').attr('data-role-filter', 'pack')
      .append([['', '全部角色包'], ...snap.角色图鉴.角色包列表.map(p => [p, p])].map(([v, l]) => $('<option>').val(v).text(l)))
      .val('')
      .on('change', event => { ui.roleFilters.pack = String(event?.target?.value ?? ''); renderRolesContent(); });
  }

  let roleScopeSelect = null;
  if (full) {
    roleScopeSelect = $('<select>').addClass('text_pole ygg-tree-select').attr('data-role-filter', 'scope')
      .append([
        ['all', '全部角色'],
        ['enabled', '仅看本局启用'],
        ['appeared', '仅看已登场'],
      ].map(([v, l]) => $('<option>').val(v).text(l)))
      .val('all')
      .on('change', event => { ui.roleFilters.scope = String(event?.target?.value ?? 'all'); renderRolesContent(); });
  }

  function renderRolesContent() {
    rolesListBox.empty();
    if (!full && snap.角色图鉴.迷雾角色数 > 0) {
      rolesListBox.append($('<div>').addClass('ygg-tree-fog-row')
        .text(`已登场 ${snap.角色图鉴.已登场数} / 共 ${snap.角色图鉴.总数} 名角色（另有 ${snap.角色图鉴.迷雾角色数} 人隐于迷雾）`));
    }

    const q = ui.roleFilters.query.trim().toLowerCase();
    const matched = snap.角色图鉴.角色组.filter(role => {
      if (ui.roleFilters.category && role.分类 !== ui.roleFilters.category) return false;
      if (ui.roleFilters.pack && role.角色包 !== ui.roleFilters.pack) return false;
      if (full && ui.roleFilters.scope === 'enabled' && !role.本局启用) return false;
      if (full && ui.roleFilters.scope === 'appeared' && !role.已登场) return false;
      if (q) {
        const hay = [role.角色组ID, role.显示名, ...(role.别名 ?? []), role.分类, role.角色包]
          .filter(Boolean).join('\n').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!matched.length) {
      rolesListBox.append($('<div>').addClass('ygg-tree-muted').text('暂无可展示的角色。'));
      return;
    }

    for (const role of matched) {
      const badges = [];
      if (full) badges.push(makeBadge(role.本局启用 ? '本局启用' : '未启用'));
      if (role.在场) badges.push(makeBadge('在场'));
      if (role.扮演中) badges.push(makeBadge('扮演中'));
      if (role.当前生效档案ID) badges.push($('<span>').addClass('ygg-tag').text(role.当前生效档案ID));

      const body = $('<div>').addClass('ygg-tree-card-body');
      const kv = [];
      const addKv = (k, v) => {
        kv.push($('<span>').addClass('ygg-tree-k').text(k));
        kv.push(typeof v === 'string' ? $('<span>').addClass('ygg-tree-v').text(v) : v);
      };
      if (role.别名?.length) addKv('别名', makeChips(role.别名));
      if (role.分类) addKv('分类', role.分类);
      if (role.角色包) addKv('角色包', role.角色包);
      if (role.当前所在) addKv('当前所在', role.当前所在);
      else if (full && role.初始所在) addKv('初始所在', role.初始所在);
      if (full && role.当前版本) addKv('当前版本', role.当前版本);
      if (full && role.初始化方式) addKv('初始化方式', role.初始化方式);

      const abRows = formatAbilitySummary(role.当前能力);
      if (abRows.length) addKv('当前能力', makeChips(abRows));
      if (role.可用技能?.length) addKv('可用技能', makeChips(role.可用技能));
      const eqRows = formatEquipSummary(role.当前装备);
      if (eqRows.length) addKv('当前装备', makeChips(eqRows));

      if (kv.length) body.append($('<div>').addClass('ygg-tree-kv').append(kv));

      // 全貌模式：全部版本
      if (full && role.版本?.length > 1) {
        body.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text(`角色版本（${role.版本.length}）`),
          ...role.版本.map(v => $('<div>').addClass('ygg-tree-subbox').append(
            $('<div>').addClass('ygg-tree-event-top').append(
              $('<span>').addClass('ygg-tree-event-title').text(v.显示名),
              $('<span>').addClass('ygg-tag').text(v.版本ID),
              ...(v.版本ID === role.当前版本 ? [makeBadge('当前生效', 'ok')] : []),
            ),
            ...(v.简介 ? [$('<div>').addClass('ygg-tree-muted').text(v.简介)] : []),
          )),
        ));
      }

      // 分期档案（迷雾模式仅含当前单一档案，全貌模式含全部分期）
      if (role.档案?.length) {
        body.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text(full ? `分期档案（${role.档案.length}）` : '当前档案'),
          ...role.档案.map(prof => {
            const pBox = $('<div>').addClass('ygg-tree-subbox');
            pBox.append($('<div>').addClass('ygg-tree-event-top').append(
              $('<span>').addClass('ygg-tree-event-title').text(prof.档案ID),
              ...(prof.当前生效 ? [makeBadge('当前生效', 'ok')] : []),
              ...(full && prof.默认 ? [makeBadge('默认', 'dim')] : []),
              ...(full && prof.前置档案 ? [$('<span>').addClass('ygg-tag').text(`前置：${prof.前置档案}`)] : []),
            ));
            if (full && prof.生效条件文本) {
              pBox.append($('<div>').addClass('ygg-tree-muted').text('生效条件'),
                $('<pre>').addClass('ygg-tree-pre').text(prof.生效条件文本));
            }
            if (full) {
              const initAb = formatAbilitySummary(prof.初始能力);
              const initEq = formatEquipSummary(prof.初始装备);
              if (initAb.length) pBox.append($('<div>').addClass('ygg-tree-muted').text(`初始能力：${initAb.join('；')}`));
              if (initEq.length) pBox.append($('<div>').addClass('ygg-tree-muted').text(`初始装备：${initEq.join('、')}`));
            }
            if (prof.基本信息文本) {
              pBox.append($('<div>').addClass('ygg-tree-muted').text('基本信息'),
                $('<pre>').addClass('ygg-tree-pre').text(prof.基本信息文本));
            }
            if (prof.角色印象文本) {
              pBox.append($('<div>').addClass('ygg-tree-muted').text('角色印象'),
                $('<pre>').addClass('ygg-tree-pre').text(prof.角色印象文本));
            }
            return pBox;
          }),
        ));
      }

      // 全貌模式：涉及事件变化摘要
      if (full && role.事件变化?.length) {
        body.append($('<div>').addClass('ygg-tree-block').append(
          $('<div>').addClass('ygg-tree-block-title').text(`涉及事件变化（${role.事件变化.length} 处）`),
          ...role.事件变化.map(row => $('<div>').addClass('ygg-tree-muted')
            .text(`${row.事件标题}（${row.分支ID}）：${row.路径} ${row.操作 ?? ''} ${row.值 !== null ? JSON.stringify(row.值) : ''}`.trim())),
        ));
      }

      rolesListBox.append(
        $('<details>').addClass('ygg-tree-card').attr('data-role-id', role.角色组ID).append(
          $('<summary>').append(
            $('<span>').text(role.显示名),
            ...(full && role.显示名 !== role.角色组ID ? [$('<span>').addClass('ygg-tag').text(role.角色组ID)] : []),
            ...badges,
          ),
          body,
        ),
      );
    }
  }

  rolesPane.append(
    $('<div>').addClass('ygg-tree-toolbar').append(
      roleSearch,
      roleCatSelect,
      ...(rolePackSelect ? [rolePackSelect] : []),
      ...(roleScopeSelect ? [roleScopeSelect] : []),
    ),
    rolesListBox,
  );

  // ---------- 子视图 3：条目图鉴 ----------
  const entriesListBox = $('<div>').addClass('ygg-tree-list');
  const libButtons = new Map();
  const libTabs = $('<div>').addClass('ygg-tree-lib-tabs').attr('role', 'tablist');

  const libDefs = [
    {id: 'all', label: `全部条目（${full ? snap.条目图鉴.总数 : `${snap.条目图鉴.已探索数}/${snap.条目图鉴.总数}`}）`},
    ...snap.条目图鉴.库.map(lib => ({
      id: lib.库名,
      label: full ? `${lib.库名}（${lib.总数}）` : `${lib.库名}（${lib.已探索}/${lib.总数}）`,
    })),
  ];

  function selectLibrary(libId) {
    ui.entryFilters.library = libId;
    for (const [id, btn] of libButtons) {
      const selected = id === libId;
      btn.attr('aria-selected', selected ? 'true' : 'false').attr('data-active', selected ? 'true' : 'false');
    }
    renderEntriesContent();
  }

  for (const def of libDefs) {
    const btn = $('<button>').attr('type', 'button').attr('role', 'tab').attr('data-entry-lib', def.id)
      .addClass('ygg-tree-lib-btn').text(def.label)
      .on('click', event => { event?.preventDefault?.(); selectLibrary(def.id); });
    libButtons.set(def.id, btn);
    libTabs.append(btn);
  }

  const entrySearch = $('<input>').addClass('text_pole ygg-tree-search')
    .attr({type: 'search', 'data-entry-filter': 'query', placeholder: '搜索条目名称、分类或正文…'})
    .val('')
    .on('input', event => { ui.entryFilters.query = String(event?.target?.value ?? ''); renderEntriesContent(); })
    .on('change', event => { ui.entryFilters.query = String(event?.target?.value ?? ''); renderEntriesContent(); });

  function renderEntriesContent() {
    entriesListBox.empty();
    const q = ui.entryFilters.query.trim().toLowerCase();
    const activeLibs = ui.entryFilters.library === 'all'
      ? snap.条目图鉴.库
      : snap.条目图鉴.库.filter(lib => lib.库名 === ui.entryFilters.library);

    let renderedAny = false;
    for (const lib of activeLibs) {
      const matchedItems = lib.条目.filter(item => {
        if (!q) return true;
        const hay = [item.条目ID, ...(item.层级目录 ?? []), item.上级, item.正文文本]
          .filter(Boolean).join('\n').toLowerCase();
        return hay.includes(q);
      });
      if (q && !matchedItems.length) continue;
      renderedAny = true;

      const body = $('<div>').addClass('ygg-tree-chain-body');
      if (!full) {
        body.append($('<div>').addClass('ygg-tree-fog-row').text(lib.探索进度文本));
      }
      if (!matchedItems.length) {
        body.append($('<div>').addClass('ygg-tree-muted').text('当前库尚无已探索条目。'));
      } else {
        for (const item of matchedItems) {
          const itemBody = $('<div>').addClass('ygg-tree-card-body');
          const meta = [];
          if (item.层级目录?.length) meta.push(`分类：${item.层级目录.join(' / ')}`);
          if (item.上级) meta.push(`上级：${item.上级}`);
          if (meta.length) itemBody.append($('<div>').addClass('ygg-tree-muted').text(meta.join(' · ')));
          if (item.正文文本) itemBody.append($('<pre>').addClass('ygg-tree-pre').text(item.正文文本));

          body.append(
            $('<details>').addClass('ygg-tree-card').attr('data-entry-id', `${lib.库名}:${item.条目ID}`).append(
              $('<summary>').append(
                $('<span>').text(item.条目ID),
                ...(item.同名说明 ? [$('<span>').addClass('ygg-tag').text('同名说明')] : []),
                ...(full && item.已探索 ? [makeBadge('已探索', 'ok')] : []),
              ),
              itemBody,
            ),
          );
        }
      }

      entriesListBox.append(
        $('<details>').addClass('ygg-tree-chain').attr('data-entry-library', lib.库名).prop('open', true).append(
          $('<summary>').append(
            $('<span>').text(lib.库名),
            $('<span>').addClass('ygg-tag').text(full ? `${matchedItems.length} / ${lib.总数}` : lib.探索进度文本),
          ),
          body,
        ),
      );
    }

    if (!renderedAny) {
      entriesListBox.append($('<div>').addClass('ygg-tree-muted').text('没有符合当前条件的条目。'));
    }
  }

  entriesPane.append(
    libTabs,
    $('<div>').addClass('ygg-tree-toolbar').append(entrySearch),
    entriesListBox,
  );

  // 初始化全部子视图内容
  renderTreeContent();
  renderRolesContent();
  selectLibrary('all');
  activateSubtab('tree');

  root.append(header, subtabBar, treePane, rolesPane, entriesPane);

  // 迷雾红线：迷雾模式下严禁放一键剧透按钮，仅底部留一行极淡无按钮提示文案
  if (!full) {
    root.append($('<div>').addClass('ygg-tree-fog-footer').text(FOG_HINT_TEXT));
  }

  return root;
}
