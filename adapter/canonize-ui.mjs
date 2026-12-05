// 卡内「合流导出」桌面/手机响应式弹窗 UI。
// 严守 adapter/ui.mjs 的 $ 白名单方法（css/attr/remove/prop/addClass/val/on/toggle/hide/show/empty/append/text），零 node:* 依赖。

export const CANONIZE_CSS = `
/* 顶栏「合流导出」入口按钮 */
.ygg-head-btn {
  display: inline-flex; align-items: center; gap: 5px;
  min-height: 28px; padding: 3px 10px; margin: 0; width: auto;
  font-size: 0.84em; font-weight: 600; border-radius: var(--ygg-radius-pill);
  border: 1px solid color-mix(in srgb, var(--ygg-accent) 48%, var(--ygg-border));
  background: color-mix(in srgb, var(--ygg-accent) 14%, var(--ygg-bg-elevated));
  color: var(--ygg-text); cursor: pointer; white-space: nowrap;
  transition: background var(--ygg-ease), border-color var(--ygg-ease);
}
.ygg-head-btn:hover {
  background: color-mix(in srgb, var(--ygg-accent) 22%, var(--ygg-bg-elevated));
  border-color: var(--ygg-accent);
}
.ygg-head-btn .ygg-ico { color: var(--ygg-accent); }

/* 合流导出弹窗 */
.ygg-canonize { display: flex; flex-direction: column; gap: 10px; }
.ygg-canonize-modes {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
}
.ygg-canonize-mode-card {
  appearance: none; text-align: left; font: inherit; color: var(--ygg-text);
  display: flex; flex-direction: column; gap: 4px; padding: 10px 12px;
  min-height: 54px; border-radius: var(--ygg-radius);
  border: 1px solid var(--ygg-border); background: var(--ygg-bg-surface);
  cursor: pointer; transition: border-color var(--ygg-ease), background var(--ygg-ease);
}
.ygg-canonize-mode-card:hover { border-color: var(--ygg-border-strong); background: var(--ygg-bg-elevated); }
.ygg-canonize-mode-card[data-active="true"] {
  border-color: var(--ygg-accent);
  background: color-mix(in srgb, var(--ygg-accent) 12%, var(--ygg-bg-elevated));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--ygg-accent) 36%, transparent);
}
.ygg-canonize-mode-title { font-weight: 650; font-size: 0.96em; }
.ygg-canonize-mode-desc { font-size: 0.82em; color: var(--ygg-muted); line-height: 1.4; }

.ygg-canonize-draft-bar {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px; border-radius: var(--ygg-radius-sub);
  border: 1px solid color-mix(in srgb, var(--ygg-info) 42%, var(--ygg-border));
  border-left: 3px solid var(--ygg-info);
  background: color-mix(in srgb, var(--ygg-info) 10%, var(--ygg-bg-surface));
}
.ygg-canonize-draft-actions { display: flex; flex-wrap: wrap; gap: 6px; }

.ygg-canonize-card {
  padding: 10px 12px; border: 1px solid var(--ygg-border);
  border-radius: var(--ygg-radius); background: var(--ygg-bg-surface);
}
.ygg-canonize-grid2 {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px;
}
.ygg-canonize-actions {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px;
}
.ygg-canonize-actions .menu_button,
.ygg-canonize-draft-actions .menu_button {
  width: auto; margin: 0; min-height: 36px; padding: 6px 14px; border-radius: 7px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
}
.ygg-canonize-actions .menu_button.ygg-btn-primary {
  background: var(--ygg-accent); color: #ffffff;
  border: 1px solid color-mix(in srgb, var(--ygg-accent) 80%, #000);
  font-weight: 600;
}
.ygg-canonize-actions .menu_button:disabled { opacity: 0.55; cursor: not-allowed; }

.ygg-canonize-stage {
  display: flex; align-items: center; gap: 8px; padding: 8px 11px;
  border-radius: var(--ygg-radius-sub); border: 1px solid var(--ygg-border);
  background: var(--ygg-bg-elevated); font-size: 0.9em;
}
.ygg-canonize-banner {
  padding: 9px 12px; border-radius: var(--ygg-radius-sub);
  white-space: pre-wrap; word-break: break-word; font-size: 0.9em;
}
.ygg-canonize-banner[data-tone="ok"] {
  border: 1px solid color-mix(in srgb, var(--ygg-ok) 44%, transparent);
  border-left: 3px solid var(--ygg-ok);
  background: color-mix(in srgb, var(--ygg-ok) 12%, transparent);
}
.ygg-canonize-banner[data-tone="warn"] {
  border: 1px solid color-mix(in srgb, var(--ygg-warn) 44%, transparent);
  border-left: 3px solid var(--ygg-warn);
  background: color-mix(in srgb, var(--ygg-warn) 12%, transparent);
}
.ygg-canonize-banner[data-tone="bad"] {
  border: 1px solid color-mix(in srgb, var(--ygg-bad) 44%, transparent);
  border-left: 3px solid var(--ygg-bad);
  background: color-mix(in srgb, var(--ygg-bad) 12%, transparent);
}

.ygg-canonize-group { margin: 8px 0; }
.ygg-canonize-group-title {
  font-weight: 600; font-size: 0.9em; color: var(--ygg-muted); margin: 0 0 6px;
}
.ygg-canonize-item {
  display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px; margin: 5px 0;
  border: 1px solid var(--ygg-border); border-radius: var(--ygg-radius-sub);
  background: var(--ygg-bg-elevated); cursor: pointer;
}
.ygg-canonize-item input[type="checkbox"] { margin-top: 3px; flex: 0 0 auto; }
.ygg-canonize-item-body { min-width: 0; flex: 1 1 auto; }
.ygg-canonize-item-head { font-weight: 600; word-break: break-word; }
.ygg-canonize-item-meta { font-size: 0.84em; color: var(--ygg-muted); margin-top: 2px; word-break: break-word; }

@container (max-width: 560px) {
  .ygg-canonize-modes,
  .ygg-canonize-grid2 { grid-template-columns: 1fr; }
  .ygg-canonize-actions .menu_button { width: 100%; min-height: 40px; }
  .ygg-head-btn { min-height: 36px; padding: 5px 12px; }
}
@media (max-width: 600px) {
  .ygg-canonize-modes,
  .ygg-canonize-grid2 { grid-template-columns: 1fr; }
  .ygg-canonize-actions .menu_button { width: 100%; min-height: 40px; }
  .ygg-head-btn { min-height: 36px; padding: 5px 12px; }
}
`;

const PROPOSAL_GROUPS = [
  {
    key: '新增角色组',
    label: '新增角色组',
    titleOf: item => `${item.显示名 || item.角色组ID}${item.显示名 && item.显示名 !== item.角色组ID ? `（${item.角色组ID}）` : ''}`,
    descOf: item => [item.分类, item.初始所在 ? `所在：${item.初始所在}` : '', item.基本信息?.出身 ? `出身：${item.基本信息.出身}` : ''].filter(Boolean).join(' · ') || '新增角色组',
    idOf: item => item.角色组ID,
  },
  {
    key: '角色档案更新',
    label: '角色档案更新',
    titleOf: item => `${item.角色组ID} → ${item.档案ID}`,
    descOf: item => [item.事件ID ? `条件事件：${item.事件ID}` : '', item.分支ID ? `分支：${item.分支ID}` : ''].filter(Boolean).join(' · ') || '新增角色分期档案',
    idOf: item => item.档案ID,
  },
  {
    key: '新增事件',
    label: '新增事件',
    titleOf: item => item.事件标题 ? `${item.事件标题}（${item.事件ID}）` : item.事件ID,
    descOf: item => [item.触发时间?.最早 ? `${item.触发时间.最早}—${item.触发时间.最晚}` : '', item.事件概要 || ''].filter(Boolean).join(' · '),
    idOf: item => item.事件ID,
  },
  {
    key: '事件新增分支',
    label: '已有事件新增分支',
    titleOf: item => `${item.事件ID}（+${Array.isArray(item.分支) ? item.分支.length : 1} 分支）`,
    descOf: item => (Array.isArray(item.分支) ? item.分支.map(b => b.分支ID).join('、') : (item.分支ID || '')),
    idOf: item => item.事件ID,
  },
];

function conflictNoteFor(conflicts, rawId) {
  if (!Array.isArray(conflicts) || !rawId) return '';
  const hit = conflicts.find(item => item.原ID === rawId);
  return hit ? `冲突自动消歧：${hit.原ID} → ${hit.新ID}` : '';
}

export function canonizeDialogNode(controller) {
  const info = controller.inspectFloors();
  const savedDraft = controller.loadDraft();
  const lastFloor = info.latestYggFloor ?? Math.max(0, info.totalFloors - 1);
  const firstFloor = info.floorOptions?.[0]?.floor ?? 0;

  const state = {
    mode: 'A',
    busy: false,
    stageText: '',
    errorText: '',
    repairSummary: '',
    result: null,
    previewA: null,
    draftNotice: savedDraft,
    // 模式 A 参数
    toFloorA: lastFloor,
    planID: '',
    planSummary: '',
    cardName: info.cardName ? `${info.cardName}·续章` : '世界树衍生卡',
    cardVersion: info.cardVersion || '1.0.0',
    adoptCustomPlayer: info.hasCustomPlayer,
    playAdoptedPlayer: info.hasCustomPlayer,
    promoteDynamicEvents: info.dynamicEventCount > 0,
    setAsDefaultPlan: false,
    format: info.hasAvatar ? 'png' : 'json',
    // 模式 B 参数
    fromFloorB: firstFloor,
    toFloorB: lastFloor,
    focusNotes: '',
    includeContinuation: info.isYggdrasillChat,
    proposal: null,
    selection: null,
    validationB: null,
    repairRounds: 0,
  };

  const root = $('<div>').addClass('ygg-panel ygg-form ygg-canonize').attr('data-ygg-canonize', 'root');

  const field = (label, control, note) => $('<div>').addClass('ygg-field').append(
    $('<label>').text(label),
    control,
    ...(note ? [$('<div>').addClass('ygg-hint').text(note)] : []),
  );
  const check = (checked, label, note, onChange, dataAttr) => $('<label>').addClass('ygg-check').append(
    $('<input>').attr({type: 'checkbox', ...(dataAttr ? {'data-ygg-field': dataAttr} : {})})
      .prop('checked', Boolean(checked))
      .prop('disabled', state.busy)
      .on('change', event => { onChange(Boolean(event?.target?.checked)); render(); }),
    $('<span>').append($('<span>').text(label), ...(note ? [$('<div>').addClass('ygg-hint').text(note)] : [])),
  );
  const floorSelect = (selected, onChange, fieldName) => {
    const opts = info.floorOptions.length
      ? info.floorOptions.map(item => [String(item.floor), item.label])
      : [['0', '第 0 楼']];
    return $('<select>').addClass('text_pole').attr('data-ygg-field', fieldName)
      .prop('disabled', state.busy)
      .append(opts.map(([v, label]) => $('<option>').val(v).text(label)))
      .val(String(selected))
      .on('change', event => { onChange(Number(event?.target?.value ?? 0)); render(); });
  };
  const formatSelect = () => $('<select>').addClass('text_pole').attr('data-ygg-field', 'format')
    .prop('disabled', state.busy)
    .append([
      ['png', 'PNG 角色卡（保留当前头像，无头像自动降级 JSON）'],
      ['json', '仅 JSON 角色卡'],
    ].map(([v, label]) => $('<option>').val(v).text(label)))
    .val(state.format)
    .on('change', event => { state.format = String(event?.target?.value ?? 'png'); render(); });

  function applyDraft(draft) {
    if (!draft) return;
    state.mode = draft.mode === 'B' ? 'B' : 'A';
    if (draft.config) {
      if (Number.isSafeInteger(draft.config.fromFloor)) state.fromFloorB = draft.config.fromFloor;
      if (Number.isSafeInteger(draft.config.toFloor)) {
        state.toFloorB = draft.config.toFloor;
        state.toFloorA = draft.config.toFloor;
      }
      if (typeof draft.config.focusNotes === 'string') state.focusNotes = draft.config.focusNotes;
      if (typeof draft.config.includeContinuation === 'boolean') state.includeContinuation = draft.config.includeContinuation;
      if (typeof draft.config.cardName === 'string' && draft.config.cardName) state.cardName = draft.config.cardName;
      if (typeof draft.config.cardVersion === 'string' && draft.config.cardVersion) state.cardVersion = draft.config.cardVersion;
      if (typeof draft.config.format === 'string') state.format = draft.config.format;
    }
    if (draft.proposal) state.proposal = draft.proposal;
    if (draft.selection) state.selection = draft.selection;
    if (draft.validationSummary) {
      state.validationB = draft.validationSummary;
      state.repairSummary = draft.validationSummary.repairPromptSummary || '';
    }
    state.repairRounds = Number(draft.repairRounds) || 0;
    state.draftNotice = null;
    state.errorText = '';
    render();
  }

  async function handlePreviewA() {
    if (state.busy) return;
    state.busy = true;
    state.errorText = '';
    state.repairSummary = '';
    state.result = null;
    state.stageText = '正在本地生成续章预览并校验…';
    render();
    try {
      const res = await controller.previewModeA({
        toFloor: state.toFloorA,
        planID: state.planID,
        planSummary: state.planSummary,
        adoptCustomPlayer: state.adoptCustomPlayer,
        playAdoptedPlayer: state.playAdoptedPlayer,
        promoteDynamicEvents: state.promoteDynamicEvents,
      });
      state.previewA = res;
      if (!res.ok) {
        state.errorText = res.message || '续章预览未通过校验';
        state.repairSummary = res.repairPromptSummary || '';
      }
      return res;
    } finally {
      state.busy = false;
      state.stageText = '';
      render();
    }
  }

  async function handleExportA() {
    if (state.busy) return;
    state.busy = true;
    state.errorText = '';
    state.repairSummary = '';
    state.result = null;
    state.stageText = '正在原地换核打包并触发衍生新卡下载…';
    render();
    try {
      const res = await controller.exportModeA({
        toFloor: state.toFloorA,
        planID: state.planID,
        planSummary: state.planSummary,
        adoptCustomPlayer: state.adoptCustomPlayer,
        playAdoptedPlayer: state.playAdoptedPlayer,
        promoteDynamicEvents: state.promoteDynamicEvents,
        cardName: state.cardName,
        cardVersion: state.cardVersion,
        setAsDefaultPlan: state.setAsDefaultPlan,
        format: state.format,
      });
      if (!res.ok) {
        state.errorText = res.message || '导出失败';
        state.repairSummary = res.repairPromptSummary || '';
        controller.notify('error', state.errorText);
      } else {
        state.result = res;
        state.draftNotice = null;
        controller.notify('success', `已导出衍生新卡：${res.filename}`);
      }
      return res;
    } finally {
      state.busy = false;
      state.stageText = '';
      render();
    }
  }

  async function handleExtractB() {
    if (state.busy) return;
    state.busy = true;
    state.errorText = '';
    state.repairSummary = '';
    state.result = null;
    state.stageText = '正在抽取正文并准备模型提炼…';
    render();
    try {
      const res = await controller.runAiExtract({
        fromFloor: state.fromFloorB,
        toFloor: state.toFloorB,
        focusNotes: state.focusNotes,
        includeContinuation: state.includeContinuation,
        cardName: state.cardName,
        cardVersion: state.cardVersion,
        format: state.format,
      }, {
        onProgress: progress => {
          state.stageText = progress.message || '处理中…';
          render();
        },
      });
      state.proposal = res.proposal ?? null;
      state.selection = res.selection ?? null;
      state.validationB = {
        ok: Boolean(res.ok),
        errors: res.errors ?? [],
        dryRunErrors: res.dryRunErrors ?? [],
        conflicts: res.conflicts ?? [],
        repairPromptSummary: res.repairPromptSummary ?? '',
      };
      state.repairRounds = res.repairRounds ?? 0;
      state.draftNotice = null;
      if (!res.ok) {
        state.errorText = res.message || 'AI 提炼未通过世界书校验';
        state.repairSummary = res.repairPromptSummary || '';
      }
      return res;
    } finally {
      state.busy = false;
      state.stageText = '';
      render();
    }
  }

  async function handleRevalidateB() {
    if (state.busy || !state.proposal) return;
    state.busy = true;
    state.errorText = '';
    state.repairSummary = '';
    state.stageText = '正在按当前勾选重新校验世界书…';
    render();
    try {
      const res = await controller.compileSelection(state.proposal, state.selection, {
        config: {
          fromFloor: state.fromFloorB,
          toFloor: state.toFloorB,
          focusNotes: state.focusNotes,
          includeContinuation: state.includeContinuation,
          cardName: state.cardName,
          cardVersion: state.cardVersion,
          format: state.format,
        },
      });
      state.validationB = {
        ok: Boolean(res.ok),
        errors: res.errors ?? [],
        dryRunErrors: res.dryRunErrors ?? [],
        conflicts: res.conflicts ?? [],
        repairPromptSummary: res.repairPromptSummary ?? '',
      };
      if (!res.ok) {
        state.errorText = '当前勾选组合仍存在校验错误，请调整勾选或重新提炼。';
        state.repairSummary = res.repairPromptSummary || '';
      }
      return res;
    } finally {
      state.busy = false;
      state.stageText = '';
      render();
    }
  }

  async function handleExportB() {
    if (state.busy || state.validationB?.ok !== true) {
      if (!state.busy) controller.notify('error', '请先确保勾选提案校验通过后再导出新卡。');
      return {ok: false, code: '合流.校验失败', message: '请先确保勾选提案校验通过后再导出新卡。'};
    }
    state.busy = true;
    state.errorText = '';
    state.repairSummary = '';
    state.result = null;
    state.stageText = '正在编译勾选提案并生成衍生新卡…';
    render();
    try {
      const res = await controller.exportModeB({
        proposal: state.proposal ?? {},
        selection: state.selection ?? {},
        config: {
          toFloor: state.toFloorB,
          planID: state.planID,
          planSummary: state.planSummary,
          includeContinuation: state.includeContinuation,
          adoptCustomPlayer: state.adoptCustomPlayer,
          playAdoptedPlayer: state.playAdoptedPlayer,
          promoteDynamicEvents: state.promoteDynamicEvents,
          cardName: state.cardName,
          cardVersion: state.cardVersion,
          setAsDefaultPlan: state.setAsDefaultPlan,
          format: state.format,
        },
      });
      if (!res.ok) {
        state.errorText = res.message || '导出失败';
        state.repairSummary = res.repairPromptSummary || '';
        controller.notify('error', state.errorText);
      } else {
        state.result = res;
        state.draftNotice = null;
        controller.notify('success', `已导出衍生新卡：${res.filename}`);
      }
      return res;
    } finally {
      state.busy = false;
      state.stageText = '';
      render();
    }
  }

  function markValidationStale() {
    state.validationB = state.validationB
      ? {...state.validationB, ok: false, stale: true}
      : {ok: false, stale: true};
  }

  function renderProposalSelection() {
    if (!state.proposal) return null;
    const box = $('<div>').addClass('ygg-canonize-card').attr('data-ygg-canonize', 'proposal-box');
    const conflicts = state.validationB?.conflicts ?? [];
    const errorCount = (state.validationB?.errors?.length ?? 0) + (state.validationB?.dryRunErrors?.length ?? 0);
    const statusText = state.validationB?.stale
      ? '勾选已变更，请点击「重新校验勾选」通过后再导出'
      : state.validationB?.ok
        ? `校验通过${state.repairRounds ? `（自动补修 ${state.repairRounds} 轮）` : ''} — 可逐项勾选后导出新卡`
        : `校验未通过（${errorCount} 处错误）— 请取消勾选出错项或重试`;
    box.append($('<div>').addClass('ygg-canonize-banner')
      .attr('data-tone', state.validationB?.ok ? 'ok' : 'warn')
      .text(statusText));

    let hasSelectedItems = false;
    for (const group of PROPOSAL_GROUPS) {
      const items = Array.isArray(state.proposal[group.key]) ? state.proposal[group.key] : [];
      if (!items.length) continue;
      const groupWrap = $('<div>').addClass('ygg-canonize-group').append(
        $('<div>').addClass('ygg-canonize-group-title').text(`${group.label}（${items.length}）`),
      );
      items.forEach((item, index) => {
        const checked = state.selection?.[group.key]?.[index] !== false;
        if (checked) hasSelectedItems = true;
        const conflictText = conflictNoteFor(conflicts, group.idOf(item));
        const input = $('<input>').attr({
          type: 'checkbox',
          'data-ygg-proposal-group': group.key,
          'data-ygg-proposal-index': String(index),
        })
          .prop('checked', checked)
          .prop('disabled', state.busy)
          .on('change', event => {
            if (!state.selection) state.selection = {};
            if (!Array.isArray(state.selection[group.key])) state.selection[group.key] = items.map(() => true);
            state.selection[group.key][index] = Boolean(event?.target?.checked);
            markValidationStale();
            controller.saveDraft({
              mode: 'B', proposal: state.proposal, selection: state.selection,
              validationSummary: state.validationB,
            });
            render();
          });
        const body = $('<div>').addClass('ygg-canonize-item-body').append(
          $('<div>').addClass('ygg-canonize-item-head').text(group.titleOf(item)),
          $('<div>').addClass('ygg-canonize-item-meta').text(group.descOf(item)),
          ...(conflictText ? [$('<div>').addClass('ygg-canonize-item-meta').text(conflictText)] : []),
        );
        groupWrap.append($('<label>').addClass('ygg-canonize-item').append(input, body));
      });
      box.append(groupWrap);
    }

    if (state.proposal.新增开局方案 && typeof state.proposal.新增开局方案 === 'object') {
      const plan = state.proposal.新增开局方案;
      const checked = state.selection?.新增开局方案 !== false;
      if (checked) hasSelectedItems = true;
      const input = $('<input>').attr({type: 'checkbox', 'data-ygg-proposal-group': '新增开局方案'})
        .prop('checked', checked)
        .prop('disabled', state.busy)
        .on('change', event => {
          if (!state.selection) state.selection = {};
          state.selection.新增开局方案 = Boolean(event?.target?.checked);
          markValidationStale();
          controller.saveDraft({
            mode: 'B', proposal: state.proposal, selection: state.selection,
            validationSummary: state.validationB,
          });
          render();
        });
      box.append($('<div>').addClass('ygg-canonize-group').append(
        $('<div>').addClass('ygg-canonize-group-title').text('新增开局方案'),
        $('<label>').addClass('ygg-canonize-item').append(
          input,
          $('<div>').addClass('ygg-canonize-item-body').append(
            $('<div>').addClass('ygg-canonize-item-head').text(plan.方案ID || '合流开局'),
            $('<div>').addClass('ygg-canonize-item-meta').text([plan.开局时间, plan.概述].filter(Boolean).join(' · ')),
          ),
        ),
      ));
    }

    if (!hasSelectedItems) {
      box.append($('<div>').addClass('ygg-hint').attr('data-ygg-canonize', 'no-selection')
        .text('当前未勾选任何 AI 提炼条目；如需仅固化当前进度为续章，请切换到「极速续章（模式 A）」。'));
    }

    if (info.isYggdrasillChat && !state.proposal.新增开局方案) {
      box.append(check(
        state.includeContinuation && state.selection?.附加续章方案 !== false,
        '同时附加一个续章开局方案（承接当前楼层状态）',
        '保留原卡旧方案不变，在衍生新卡中额外新增一个续章开局入口。',
        value => {
          state.includeContinuation = value;
          if (!state.selection) state.selection = {};
          state.selection.附加续章方案 = value;
          controller.saveDraft({mode: 'B', proposal: state.proposal, selection: state.selection});
        },
        'include-continuation-b',
      ));
    }

    const actions = $('<div>').addClass('ygg-canonize-actions').append(
      $('<button>').attr({type: 'button', 'data-ygg-action': 'revalidate-b'})
        .addClass('menu_button').prop('disabled', state.busy).text('重新校验勾选')
        .on('click', event => { event?.preventDefault?.(); return handleRevalidateB(); }),
      $('<button>').attr({type: 'button', 'data-ygg-action': 'export-b'})
        .addClass('menu_button ygg-btn-primary')
        .prop('disabled', state.busy || state.validationB?.ok !== true || !hasSelectedItems).text('生成并下载新卡')
        .on('click', event => { event?.preventDefault?.(); return handleExportB(); }),
    );
    box.append(actions);
    return box;
  }

  function renderResultBanner() {
    if (!state.result?.ok) return null;
    const lines = [
      `已生成并触发下载衍生新卡：${state.result.filename}（${state.result.format.toUpperCase()}）`,
      `新世界书哈希：${state.result.manifest?.世界书哈希?.slice(0, 12) ?? ''}…（原角色卡与当前聊天未被修改）`,
    ];
    if (state.result.downgradedFromPng) {
      lines.push('提示：未获取到有效原卡 PNG 头像，已自动降级导出为 .json 角色卡。');
    }
    if (state.result.planID) lines.push(`新增开局方案：${state.result.planID}`);
    if (state.result.adoptedGroupID) lines.push(`已收编自建玩家为角色组：${state.result.adoptedGroupID}`);
    if (state.result.promotedEventIDs?.length) lines.push(`已转正动态事件：${state.result.promotedEventIDs.join('、')}`);
    if (state.result.warnings?.length) lines.push(`提示：${state.result.warnings.join('；')}`);
    return $('<div>').addClass('ygg-canonize-banner').attr({'data-tone': 'ok', 'data-ygg-canonize': 'result'})
      .text(lines.join('\n'));
  }

  function render() {
    root.empty();

    const head = $('<div>').addClass('ygg-panel-head').append(
      $('<div>').addClass('ygg-panel-brand').append(
        $('<span>').addClass('ygg-ico ygg-ico-upgrade ygg-ico-lg').attr('aria-hidden', 'true'),
        $('<h3>').text('世界树：一键合流导出新卡'),
      ),
      $('<div>').addClass('ygg-head-meta').append(
        $('<span>').addClass('ygg-head-pill').text('仅导出衍生新卡 · 绝不覆写原卡'),
      ),
    );
    root.append(head);

    if (!info.cardReadable && info.cardError) {
      root.append($('<div>').addClass('ygg-canonize-banner').attr('data-tone', 'warn').text(info.cardError));
    }

    // 1. 断点草稿恢复条
    if (state.draftNotice) {
      const draftBar = $('<div>').addClass('ygg-canonize-draft-bar').attr('data-ygg-canonize', 'draft-bar').append(
        $('<span>').text(`检测到未完成的合流草稿（${state.draftNotice.mode === 'B' ? 'AI 提炼模式' : '续章模式'}，保存于 ${String(state.draftNotice.updatedAt ?? '').slice(0, 19).replace('T', ' ')}）`),
        $('<div>').addClass('ygg-canonize-draft-actions').append(
          $('<button>').attr({type: 'button', 'data-ygg-action': 'restore-draft'}).addClass('menu_button')
            .prop('disabled', state.busy).text('恢复上次草稿')
            .on('click', event => { event?.preventDefault?.(); applyDraft(state.draftNotice); }),
          $('<button>').attr({type: 'button', 'data-ygg-action': 'clear-draft'}).addClass('menu_button')
            .prop('disabled', state.busy).text('清空重来')
            .on('click', event => { event?.preventDefault?.(); controller.clearDraft(); state.draftNotice = null; render(); }),
        ),
      );
      root.append(draftBar);
    }

    // 顶部双模式切换卡片
    const modeSwitch = $('<div>').addClass('ygg-canonize-modes').append(
      $('<button>').attr({type: 'button', 'data-ygg-mode': 'A', 'data-active': state.mode === 'A' ? 'true' : 'false'})
        .addClass('ygg-canonize-mode-card').prop('disabled', state.busy)
        .append(
          $('<span>').addClass('ygg-canonize-mode-title').text('极速续章（免模型）'),
          $('<span>').addClass('ygg-canonize-mode-desc').text('纯本地离线毫秒级完成：把当前进度固化为新开局方案，可选收编自建玩家与转正动态事件。'),
        )
        .on('click', event => { event?.preventDefault?.(); state.mode = 'A'; state.errorText = ''; render(); }),
      $('<button>').attr({type: 'button', 'data-ygg-mode': 'B', 'data-active': state.mode === 'B' ? 'true' : 'false'})
        .addClass('ygg-canonize-mode-card').prop('disabled', state.busy)
        .append(
          $('<span>').addClass('ygg-canonize-mode-title').text('AI 提炼合流（炼进事件与档案）'),
          $('<span>').addClass('ygg-canonize-mode-desc').text('复用当前酒馆模型提炼新角色、档案更新与事件分支，经校验自愈与勾选裁剪后出卡。'),
        )
        .on('click', event => { event?.preventDefault?.(); state.mode = 'B'; state.errorText = ''; render(); }),
    );
    root.append(modeSwitch);

    // 2. 参数配置区
    const configCard = $('<div>').addClass('ygg-canonize-card');
    const cardNameInput = $('<input>').addClass('text_pole').attr({type: 'text', 'data-ygg-field': 'card-name'})
      .prop('disabled', state.busy).val(state.cardName)
      .on('input', event => { state.cardName = String(event?.target?.value ?? ''); })
      .on('change', event => { state.cardName = String(event?.target?.value ?? ''); });
    const cardVersionInput = $('<input>').addClass('text_pole').attr({type: 'text', 'data-ygg-field': 'card-version'})
      .prop('disabled', state.busy).val(state.cardVersion)
      .on('input', event => { state.cardVersion = String(event?.target?.value ?? ''); })
      .on('change', event => { state.cardVersion = String(event?.target?.value ?? ''); });
    const planIdInput = $('<input>').addClass('text_pole').attr({type: 'text', 'data-ygg-field': 'plan-id', placeholder: '留空自动按当前纪年命名'})
      .prop('disabled', state.busy).val(state.planID)
      .on('input', event => { state.planID = String(event?.target?.value ?? ''); })
      .on('change', event => { state.planID = String(event?.target?.value ?? ''); });

    if (state.mode === 'A') {
      const planSummaryInput = $('<input>').addClass('text_pole').attr({type: 'text', 'data-ygg-field': 'plan-summary', placeholder: '留空自动概括最新时间、地点与经历'})
        .prop('disabled', state.busy).val(state.planSummary)
        .on('input', event => { state.planSummary = String(event?.target?.value ?? ''); })
        .on('change', event => { state.planSummary = String(event?.target?.value ?? ''); });

      configCard.append(
        $('<div>').addClass('ygg-canonize-grid2').append(
          field('截止楼层', floorSelect(state.toFloorA, value => { state.toFloorA = value; }, 'to-floor-a'), `当前共 ${info.totalFloors} 楼，其中已记账 ${info.yggFloorCount} 楼。`),
          field('新开局方案名（可选）', planIdInput, '留空将按当前时间自动命名，冲突时自动消歧。'),
          field('衍生新卡名称', cardNameInput),
          field('衍生新卡版本', cardVersionInput),
        ),
        field('方案概述（可选）', planSummaryInput),
        ...(info.hasCustomPlayer ? [
          check(state.adoptCustomPlayer, '收编自建玩家为新角色组', '将本局自建主角固化为世界书正式角色组（原卡旧方案不受影响）。', value => {
            state.adoptCustomPlayer = value;
            if (!value) state.playAdoptedPlayer = false;
          }, 'adopt-custom-player'),
          ...(state.adoptCustomPlayer ? [
            check(state.playAdoptedPlayer, '新续章方案默认扮演该收编角色', '仅写入新续章的方案级默认玩家，不覆盖原卡顶层默认玩家。', value => {
              state.playAdoptedPlayer = value;
            }, 'play-adopted-player'),
          ] : []),
        ] : []),
        check(state.promoteDynamicEvents, `将动态事件转正为预设事件（当前 ${info.dynamicEventCount} 件）`, '转正后成为世界书正式事件文件，供后续开局与事件门槛引用。', value => {
          state.promoteDynamicEvents = value;
        }, 'promote-dynamic-events'),
        check(state.setAsDefaultPlan, '将新续章设为衍生卡默认开局方案', '默认关闭：保留原卡主开局方案，新续章作为可选方案加入。', value => {
          state.setAsDefaultPlan = value;
        }, 'set-default-plan'),
        field('导出格式', formatSelect()),
        $('<div>').addClass('ygg-canonize-actions').append(
          $('<button>').attr({type: 'button', 'data-ygg-action': 'preview-a'}).addClass('menu_button')
            .prop('disabled', state.busy).text('预览变更')
            .on('click', event => { event?.preventDefault?.(); return handlePreviewA(); }),
          $('<button>').attr({type: 'button', 'data-ygg-action': 'export-a'}).addClass('menu_button ygg-btn-primary')
            .prop('disabled', state.busy).text('生成并下载新卡')
            .on('click', event => { event?.preventDefault?.(); return handleExportA(); }),
        ),
      );
    } else {
      const focusInput = $('<textarea>').addClass('text_pole').attr({
        rows: 3,
        'data-ygg-field': 'focus-notes',
        placeholder: '可选：告诉模型重点提炼哪些新人物、关系转折、新事件或分支',
      })
        .prop('disabled', state.busy).val(state.focusNotes)
        .on('input', event => { state.focusNotes = String(event?.target?.value ?? ''); })
        .on('change', event => { state.focusNotes = String(event?.target?.value ?? ''); });

      configCard.append(
        $('<div>').addClass('ygg-hint ygg-guide-hint').text('直接复用当前酒馆模型连接（免填 API Key、无跨域）；校验不通过时自动携带报错定向补修（最多 2 轮），草稿自动暂存防手机切屏丢失。'),
        $('<div>').addClass('ygg-canonize-grid2').append(
          field('起始楼层', floorSelect(state.fromFloorB, value => { state.fromFloorB = value; }, 'from-floor-b')),
          field('截止楼层', floorSelect(state.toFloorB, value => { state.toFloorB = value; }, 'to-floor-b')),
          field('衍生新卡名称', cardNameInput),
          field('衍生新卡版本', cardVersionInput),
        ),
        field('补充提炼指令（可选）', focusInput),
        field('导出格式', formatSelect()),
        $('<div>').addClass('ygg-canonize-actions').append(
          $('<button>').attr({type: 'button', 'data-ygg-action': 'extract-b'}).addClass('menu_button ygg-btn-primary')
            .prop('disabled', state.busy).text(state.proposal ? '重新开始 AI 提炼' : '开始 AI 提炼')
            .on('click', event => { event?.preventDefault?.(); return handleExtractB(); }),
          ...(state.proposal ? [
            $('<button>').attr({type: 'button', 'data-ygg-action': 'clear-proposal'}).addClass('menu_button')
              .prop('disabled', state.busy).text('清空当前草稿')
              .on('click', event => {
                event?.preventDefault?.();
                controller.clearDraft();
                state.proposal = null;
                state.selection = null;
                state.validationB = null;
                state.errorText = '';
                state.repairSummary = '';
                render();
              }),
          ] : []),
        ),
      );
    }
    root.append(configCard);

    // 实时阶段状态条
    if (state.stageText) {
      root.append($('<div>').addClass('ygg-canonize-stage').attr('data-ygg-canonize', 'stage').append(
        $('<span>').addClass('ygg-pulse').attr('aria-hidden', 'true'),
        $('<span>').text(state.stageText),
      ));
    }

    // 错误与修补详情
    if (state.errorText) {
      root.append($('<div>').addClass('ygg-canonize-banner').attr({'data-tone': 'bad', 'data-ygg-canonize': 'error'}).text(state.errorText));
    }
    if (state.repairSummary) {
      root.append($('<pre>').addClass('ygg-pre').attr('data-ygg-canonize', 'repair-summary').text(state.repairSummary));
    }

    // 3. 模式 A 预览区 / 模式 B 勾选区 / 导出结果
    if (state.mode === 'A' && state.previewA?.ok) {
      const p = state.previewA;
      const previewBox = $('<div>').addClass('ygg-canonize-card').attr('data-ygg-canonize', 'preview-a').append(
        $('<div>').addClass('ygg-canonize-group-title').text(`续章预览：方案「${p.planID}」`),
        $('<div>').addClass('ygg-items').append(
          $('<span>').addClass('ygg-key').text('新增/变更文件'), $('<span>').text(`${p.filesAdded.length} 个`),
          $('<span>').addClass('ygg-key').text('开场命令数'), $('<span>').text(`${p.planOpening?.开场命令?.length ?? 0} 条`),
          ...(p.adoptedGroupID ? [$('<span>').addClass('ygg-key').text('收编角色组'), $('<span>').text(p.adoptedGroupID)] : []),
          ...(p.promotedEventIDs?.length ? [$('<span>').addClass('ygg-key').text('转正事件'), $('<span>').text(p.promotedEventIDs.join('、'))] : []),
        ),
        $('<pre>').addClass('ygg-pre').text(p.filesAdded.join('\n')),
        ...(p.warnings?.length ? [$('<div>').addClass('ygg-canonize-banner').attr('data-tone', 'warn').text(`注意：${p.warnings.join('；')}`)] : []),
      );
      root.append(previewBox);
    }

    if (state.mode === 'B' && state.proposal) {
      const proposalBox = renderProposalSelection();
      if (proposalBox) root.append(proposalBox);
    }

    const resultBanner = renderResultBanner();
    if (resultBanner) root.append(resultBanner);
  }

  render();
  return {
    node: root,
    getState: () => ({...state}),
    render,
    actions: {
      previewModeA: handlePreviewA,
      exportModeA: handleExportA,
      extractModeB: handleExtractB,
      revalidateModeB: handleRevalidateB,
      exportModeB: handleExportB,
    },
  };
}
