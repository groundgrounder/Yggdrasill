// 酒馆事件与按钮监听注册：仅负责把宿主生命周期与按钮动作转发给运行时状态与队列。
import {escapeHtml} from './records.mjs';
import {resolveTimeLoopSubjects} from '../core/protocol.mjs';
import {appendTimeLoopCommand, appendForeshadowCommand} from './opening.mjs';

// 纯本地 0 模型调用的时间回溯动作控制器：负责手动「设立存档点 / 回溯至存档点」弹窗确认、本地校验落盘与本局面板参数组装。
export function createTimeLoopFlow({
  protocol, decl, history, session, messages, recordOf, checkCompatRecord, isGeneratingOrEmptyTail,
  invalidateTasks, taskFor, enqueue, store, refresh, modalPopup, checkpointDialogNode, rollbackDialogNode,
}) {
  const hasTimeLoop = decl?.timeLoop?.启用 === true;

  function latestState(fallback = null) {
    if (session?.last?.state) return session.last.state;
    const list = messages();
    const last = [...list].reverse().find(item => item?.role === 'assistant' && recordOf(item)?.本局);
    return last ? recordOf(last).本局 : fallback;
  }

  async function applyTimeLoopAction(action, params = {}) {
    return enqueue(async () => {
      if (!hasTimeLoop) return {ok: false, code: '协议.参数', 说明: '当前世界书未启用时间回溯'};
      if (session.openingPending || session.openingSubmitting || session.integrity || session.upgrade) {
        return {ok: false, code: '时间回溯.状态不可用', 说明: '当前处于待开局、开局中、待升级或只读状态，无法执行时间回溯操作'};
      }
      const list = messages();
      const busy = isGeneratingOrEmptyTail(list);
      if (busy) return {ok: false, code: '时间回溯.忙碌', 说明: busy};
      const msg = [...list].reverse().find(item => item?.role === 'assistant');
      if (!msg) return {ok: false, code: '记录.缺失', 说明: '没有可写入的助手楼记录'};
      const id = msg.message_id;
      const curRecord = recordOf(msg);
      const checked = checkCompatRecord(curRecord, msg);
      if (!checked.ok) return {ok: false, code: checked.code ?? '记录.缺失', 说明: checked.说明 ?? '最新助手楼记录无效'};
      const audited = history.audit(list);
      if (!audited.ok) return {ok: false, code: audited.code ?? '校验.失败', 说明: audited.说明 ?? '当前存档校验未通过'};
      const applied = appendTimeLoopCommand(protocol, decl, curRecord, action, params);
      if (!applied.ok) return {ok: false, code: applied.code, 说明: applied.说明};
      invalidateTasks();
      const task = taskFor(id, action === '设立存档点' ? '手动存档点' : '手动回溯');
      if (!task) return {ok: false, code: '时间回溯.已过时', 说明: '楼层或聊天已变化，未写入'};
      history.invalidateFrom(id);
      try {
        const written = await store(id, applied.record, task);
        if (!written) return {ok: false, code: '时间回溯.已过时', 说明: '楼层或聊天已变化，未写入'};
      } catch (error) {
        return {ok: false, code: '提交.失败', 说明: String(error?.message ?? error ?? '写入失败')};
      }
      refresh();
      if (typeof globalThis.toastr?.success === 'function') {
        const cp = applied.state.时间回溯?.当前存档点;
        if (action === '设立存档点') {
          globalThis.toastr.success(escapeHtml(`已设立存档点「${cp?.名称 ?? params.名称}」（第 ${id} 楼）。`), '世界树：存档点已更新');
        } else {
          const count = applied.state.时间回溯?.累计回溯次数 ?? 0;
          globalThis.toastr.success(escapeHtml(`已回溯至「${cp?.名称 ?? '存档点'}」（第 ${count} 次）。`), '世界树：时间回溯完成');
        }
      }
      return {ok: true, id, state: applied.state, record: applied.record, command: applied.command};
    });
  }

  const trackPopup = (popupInstance, old) => {
    if (popupInstance) session.timeLoopPopup = popupInstance;
    else if (!old || session.timeLoopPopup === old) session.timeLoopPopup = null;
  };

  async function openSetCheckpoint() {
    if (!hasTimeLoop) return {ok: false, code: '协议.参数', 说明: '当前世界书未启用时间回溯'};
    const state = latestState();
    const dialog = checkpointDialogNode({
      checkpoint: state?.时间回溯?.当前存档点 ?? null,
      strategy: decl.timeLoop?.存档点策略 ?? '',
    });
    const affirmative = globalThis.SillyTavern?.POPUP_RESULT?.AFFIRMATIVE ?? 1;
    let handled = false, lastResult = {ok: false, cancelled: true};
    const popupResult = await modalPopup(dialog.node, {
      wide: false, large: false, okButton: '设立存档点', cancelButton: '取消',
      onClosing: async instance => {
        handled = true;
        if (session.openingClosingForChat) return true;
        if (instance?.result !== affirmative) return true;
        dialog.setError('');
        const res = await applyTimeLoopAction('设立存档点', dialog.getValues());
        lastResult = res;
        if (!res.ok) {
          dialog.setError(res.说明);
          if (typeof globalThis.toastr?.error === 'function') globalThis.toastr.error(escapeHtml(res.说明), '世界树：设立存档点失败');
          return false;
        }
        return true;
      },
    }, trackPopup);
    if (!handled && (popupResult === affirmative || popupResult === true)) {
      lastResult = await applyTimeLoopAction('设立存档点', dialog.getValues());
      if (!lastResult.ok && typeof globalThis.toastr?.error === 'function') {
        globalThis.toastr.error(escapeHtml(lastResult.说明), '世界树：设立存档点失败');
      }
    }
    return lastResult;
  }

  async function openRollback(fallbackState = null) {
    if (!hasTimeLoop) return {ok: false, code: '协议.参数', 说明: '当前世界书未启用时间回溯'};
    const state = latestState(fallbackState);
    const cp = state?.时间回溯?.当前存档点 ?? null;
    const subjects = state ? resolveTimeLoopSubjects(state, decl) : [];
    if (!cp || !subjects.length) {
      const reason = !cp ? '尚未设立存档点，无法回溯' : '当前局没有已启用的有效回溯主体';
      if (typeof globalThis.toastr?.warning === 'function') globalThis.toastr.warning(escapeHtml(reason), '世界树');
      return {ok: false, code: '协议.时间回溯', 说明: reason};
    }
    const dialog = rollbackDialogNode({checkpoint: cp, count: state?.时间回溯?.累计回溯次数 ?? 0});
    const affirmative = globalThis.SillyTavern?.POPUP_RESULT?.AFFIRMATIVE ?? 1;
    let handled = false, lastResult = {ok: false, cancelled: true};
    const popupResult = await modalPopup(dialog.node, {
      wide: false, large: false, okButton: '确认回溯', cancelButton: '取消',
      onClosing: async instance => {
        handled = true;
        if (session.openingClosingForChat) return true;
        if (instance?.result !== affirmative) return true;
        dialog.setError('');
        const res = await applyTimeLoopAction('触发回溯', dialog.getValues());
        lastResult = res;
        if (!res.ok) {
          dialog.setError(res.说明);
          if (typeof globalThis.toastr?.error === 'function') globalThis.toastr.error(escapeHtml(res.说明), '世界树：回溯失败');
          return false;
        }
        return true;
      },
    }, trackPopup);
    if (!handled && (popupResult === affirmative || popupResult === true)) {
      lastResult = await applyTimeLoopAction('触发回溯', dialog.getValues());
      if (!lastResult.ok && typeof globalThis.toastr?.error === 'function') {
        globalThis.toastr.error(escapeHtml(lastResult.说明), '世界树：回溯失败');
      }
    }
    return lastResult;
  }

  function panelProps(state) {
    if (!hasTimeLoop) return null;
    const cp = state?.时间回溯?.当前存档点 ?? null;
    const count = state?.时间回溯?.累计回溯次数 ?? 0;
    const subjects = state ? resolveTimeLoopSubjects(state, decl) : [];
    const canRollback = Boolean(cp && subjects.length > 0);
    return {
      checkpoint: cp,
      count,
      canRollback,
      disabledReason: !cp ? '尚未设立存档点' : (!subjects.length ? '当前局无有效回溯主体' : ''),
      canRollbackFor: nextState => Boolean(nextState?.时间回溯?.当前存档点 && resolveTimeLoopSubjects(nextState, decl).length > 0),
      onSetCheckpoint: () => openSetCheckpoint(),
      onRollback: () => openRollback(state),
    };
  }

  return {applyTimeLoopAction, openSetCheckpoint, openRollback, panelProps};
}

// 纯本地 0 模型调用的动态伏笔完结控制器：负责本局面板「未竟线索」一键完结、本地校验落盘与上下文刷新。
export function createForeshadowFlow({
  protocol, history, session, messages, recordOf, checkCompatRecord, isGeneratingOrEmptyTail,
  invalidateTasks, taskFor, enqueue, store, refresh,
}) {
  async function completeForeshadow(foreshadowId, result = '') {
    return enqueue(async () => {
      if (session.openingPending || session.openingSubmitting || session.integrity || session.upgrade) {
        return {ok: false, code: '伏笔.状态不可用', 说明: '当前处于待开局、开局中、待升级或只读状态，无法完结未竟线索'};
      }
      const list = messages();
      const busy = isGeneratingOrEmptyTail(list);
      if (busy) return {ok: false, code: '伏笔.忙碌', 说明: busy};
      const msg = [...list].reverse().find(item => item?.role === 'assistant');
      if (!msg) return {ok: false, code: '记录.缺失', 说明: '没有可写入的助手楼记录'};
      const floorId = msg.message_id;
      const curRecord = recordOf(msg);
      const checked = checkCompatRecord(curRecord, msg);
      if (!checked.ok) return {ok: false, code: checked.code ?? '记录.缺失', 说明: checked.说明 ?? '最新助手楼记录无效'};
      const audited = history.audit(list);
      if (!audited.ok) return {ok: false, code: audited.code ?? '校验.失败', 说明: audited.说明 ?? '当前存档校验未通过'};
      const applied = appendForeshadowCommand(protocol, curRecord, foreshadowId, result);
      if (!applied.ok) return {ok: false, code: applied.code, 说明: applied.说明};
      invalidateTasks();
      const task = taskFor(floorId, '手动完结伏笔');
      if (!task) return {ok: false, code: '伏笔.已过时', 说明: '楼层或聊天已变化，未写入'};
      history.invalidateFrom(floorId);
      try {
        const written = await store(floorId, applied.record, task);
        if (!written) return {ok: false, code: '伏笔.已过时', 说明: '楼层或聊天已变化，未写入'};
      } catch (error) {
        return {ok: false, code: '提交.失败', 说明: String(error?.message ?? error ?? '写入失败')};
      }
      refresh();
      if (typeof globalThis.toastr?.success === 'function') {
        globalThis.toastr.success(escapeHtml(`已完结未竟线索「${String(foreshadowId).trim()}」（第 ${floorId} 楼）。`), '世界树：线索已完结');
      }
      return {ok: true, id: floorId, state: applied.state, record: applied.record, command: applied.command};
    });
  }

  function panelProps() {
    return {
      onComplete: id => completeForeshadow(id),
    };
  }

  return {completeForeshadow, panelProps};
}

export function registerAdapterEvents({
  INJECT_ID,
  manifest,
  bundle,
  protocol,
  view,
  worldTree = null,
  worldTreeReveal = () => false,
  renderWorldTree = null,
  timeLoopPanel = null,
  foreshadowPanel = null,
  canonizeFlow = null,
  history,
  session,
  messages,
  invalidateTasks,
  enqueue,
  checkPermission,
  isGeneratingOrEmptyTail,
  stopHostGeneration,
  isKeeping,
  bookkeeping,
  debugging,
  refresh,
  refreshOpening0,
  isDynamicOpening,
  replayFrom,
  rekeepFloor,
  openRepair,
  init,
  checkCompatRecord,
  openingFlow,
  status,
  recordOf,
  emptyTailAssistant,
  callKeeper,
  parseJson,
  showSettings,
  cardThemes = [],
  onAppearanceChange = null,
  stringifyYaml,
  seal,
  ownershipOf,
}) {
  eventOn(tavern_events.GENERATION_AFTER_COMMANDS, async (type, options, dryRun) => {
    // 酒馆助手的 generateRaw / generate 在内部记账或动态开场白生成中可能触发 GENERATION_AFTER_COMMANDS
    // （携带 type === 'quiet'、非空 options.quiet_prompt 或空对象 options）；必须立即放行，避免等自己或误杀自身。
    // 酒馆按钮触发的正常生成参数非空且无 quiet_prompt，在开局提交期间拦截抢发，在常规记账期间等待队列完成。
    const hasQuietPrompt = typeof options?.quiet_prompt === 'string' && options.quiet_prompt.length > 0;
    const emptyOptions = !options || (typeof options === 'object' && Object.keys(options).length === 0);
    const internalSilentGen = isKeeping() && (type === 'quiet' || hasQuietPrompt || emptyOptions);
    if (dryRun || internalSilentGen) return;
    if (session.openingSubmitting) {
      uninjectPrompts([INJECT_ID]);
      status.renderFloors();
      const reason = session.openingSubmitting.phase === 'bookkeeping'
        ? '正在开局记账，请稍候完成后再发送'
        : '正在生成开场白，请稍候完成后再发送';
      await stopHostGeneration(reason);
      return;
    }
    await enqueue(() => {});
    const denied = checkPermission();
    if (!denied) {
      await stopHostGeneration('权限不足：' + (session.permission?.说明 ?? '卡内脚本或局部正则未获准'));
      return;
    }
    if (session.openingPending) {
      uninjectPrompts([INJECT_ID]);
      status.renderFloors();
      await stopHostGeneration('尚未开局');
      return;
    }
    if (session.integrity || session.upgrade) {
      uninjectPrompts([INJECT_ID]);
      if (session.upgrade) status.renderFloors();
      await stopHostGeneration(session.upgrade ? '世界书已增补更新，请先确认升级本局存档' : undefined);
      return;
    }
    invalidateTasks();
    const list = messages(), tail = list.at(-1);
    const replacing = ['swipe', 'regenerate', 'continue'].includes(type) && tail?.role === 'assistant';
    if (replacing && tail.message_id === 0) {
      const origin = isDynamicOpening?.(recordOf(tail)) ? recordOf(tail) : session.dynamicOpening0;
      if (origin) {
        session.dynamicOpening0 = structuredClone(origin);
        const ok = refreshOpening0(origin);
        if (!ok || session.integrity || session.upgrade)
          await stopHostGeneration(session.upgrade ? '世界书已增补更新，请先确认升级本局存档' : undefined);
        return;
      }
    }
    const ok = refresh({exclude: replacing ? tail.message_id : null});
    if (!ok || session.integrity || session.upgrade)
      await stopHostGeneration(session.upgrade ? '世界书已增补更新，请先确认升级本局存档' : undefined);
  });

  eventOn(tavern_events.MESSAGE_SENT, () => {
    invalidateTasks();
    if (session.openingPending || session.integrity || session.upgrade) { uninjectPrompts([INJECT_ID]); status.renderFloors(); return; }
    return refresh();
  });

  async function updateAssistant(list, number, message, base, kind, checkOld) {
    if (checkOld) {
      const oldChain = history.audit(list, {ignoreOwnership: number});
      if (!oldChain.ok) return status.blocked(oldChain);
    }
    const downstream = history.checkRecords(list, {from: number + 1, allowWorldbookDiff: true});
    if (!downstream.ok) return status.blocked(downstream);
    const changed = history.checkChangedAssistant(message, {allowWorldbookDiff: true});
    if (!changed.ok) return status.blocked({...changed, 楼号: number});
    if (await replayFrom(number, base, {fresh: true, kind})) refresh();
  }

  eventOn(tavern_events.MESSAGE_RECEIVED, (id, type) => {
    invalidateTasks();
    return enqueue(async () => {
      if (session.integrity || session.upgrade) return status.renderFloors();
      const number = Number(id), list = messages(), message = list[number];
      if (message?.role !== 'assistant') return refresh();
      // 新聊天的开场白也会发 first_message 的“收到消息”事件；它由 init 写入开场命令记录，不是叙事模型新写的助手楼。
      if (number === 0 && type === 'first_message') return init();
      if (session.openingPending) return status.renderFloors();
      if (number > 0 && !(message.message ?? '')) {
        if (list.slice(number + 1).some(item => item.role === 'assistant'))
          return status.blocked({code: '记录.空正文', 说明: '中间助手楼正文为空，后面还有助手楼，不能跳过或忽略', 楼号: number});
        toastr.warning('本楼正文为空，未记账；可重新生成或删除该楼。', '世界树');
        return refresh({exclude: number});
      }
      const prefix = history.audit(list, {end: number});
      if (!prefix.ok) return status.blocked(prefix);
      const stored = recordOf(message);
      if (number === 0 && (isDynamicOpening?.(stored) || session.dynamicOpening0)) {
        await updateAssistant(list, 0, message, null, '开场重生成', false);
        return;
      }
      // 酒馆会给新助手楼继承上一楼的变量；归属仍在旧楼时，它只是副本，不能当作本楼旧记录审计。
      await updateAssistant(list, number, message, prefix.state, '新正文', stored !== undefined && stored?.归属?.楼号 === number);
    });
  });

  eventOn(tavern_events.MESSAGE_EDITED, id => {
    const number = Number(id);
    history.invalidateFrom(number);
    // 开场提交会先写第 0 楼正文，宿主随后发出的编辑事件属于本次写入而非玩家改动。
    // 提交期间不使任务失效；提交完成后按正文指纹识别自己写入的那一版。
    const selfEdit = () => {
      if (number !== 0 || !session.openingSelfEdit) return false;
      const message = messages()[0];
      if (message && ownershipOf(message).正文指纹 === session.openingSelfEdit) return true;
      session.openingSelfEdit = null;
      return false;
    };
    if (selfEdit()) return;
    if (!session.openingPending) invalidateTasks();
    return enqueue(async () => {
      if (selfEdit()) return;
      if (session.integrity || session.upgrade) return status.renderFloors();
      const list = messages(), message = list[number];
      if (!message || message.role === 'system') return refresh();
      if (session.openingPending) return status.renderFloors();
      const prefix = history.audit(list, {end: number});
      if (!prefix.ok) return status.blocked(prefix);
      if (message.role === 'user') {
        const full = history.audit(list);
        if (!full.ok) return status.blocked(full);
        const downstream = history.checkRecords(list, {from: number + 1, allowWorldbookDiff: true});
        if (!downstream.ok) return status.blocked(downstream);
        if (await replayFrom(number + 1, prefix.state, {kind: '编辑玩家楼后重放'})) refresh();
      } else await updateAssistant(list, number, message, prefix.state, '编辑助手楼后记账', recordOf(message) !== undefined);
    });
  });

  eventOn(tavern_events.MESSAGE_SWIPED, id => {
    invalidateTasks();
    history.invalidateFrom(Number(id));
    return enqueue(async () => {
      if (session.integrity || session.upgrade) return status.renderFloors();
      const number = Number(id), list = messages(), message = list[number];
      if (session.openingPending) return status.renderFloors();
      const prefix = history.audit(list, {end: number});
      if (!prefix.ok) return status.blocked(prefix);
      if (message?.role !== 'assistant') return refresh();
      if (!message.message) {
        if (list.slice(number + 1).some(item => item.role === 'assistant'))
          return status.blocked({code: '记录.当前 swipe', 说明: '空 swipe 后面还有助手楼，不能跳过它作答', 楼号: number});
        if (number === 0 && session.dynamicOpening0) refreshOpening0(session.dynamicOpening0);
        else refresh({exclude: number});
        return;
      }
      const checked = checkCompatRecord(recordOf(message), message);
      if (!checked.ok) return status.blocked({...checked, 楼号: number});
      const all = history.checkRecords(list, {allowWorldbookDiff: true});
      if (!all.ok) return status.blocked(all);
      if (await replayFrom(number, prefix.state, {kind: '切换 swipe 重放'})) refresh();
    });
  });

  // 删除事件只带新长度。从第 0 楼起用保留楼层的成功命令重放；只读/待升级态删楼后自动重审，若合法即刻解锁恢复。
  eventOn(tavern_events.MESSAGE_DELETED, () => {
    invalidateTasks();
    const wasSubmitting = Boolean(session.openingSubmitting);
    session.openingSubmitting = null;
    session.openingSubmitToken = (session.openingSubmitToken ?? 0) + 1;
    if (wasSubmitting && session.keepingFloor === 0) session.keepingFloor = null;
    history.clearCache();
    if (wasSubmitting) status.renderFloors();
    return enqueue(async () => {
      const wasBlocked = Boolean(session.integrity || session.upgrade);
      session.integrity = null; session.upgrade = null;
      const list = messages();
      if (!list.length || (list[0]?.role === 'assistant' && !recordOf(list[0]))) {
        if (wasSubmitting) session.last = null;
        await init();
      } else {
        const end = emptyTailAssistant(list)?.message_id ?? list.length, effective = list.slice(0, end);
        const checked = history.checkRecords(effective, {shifted: true, allowWorldbookDiff: true});
        if (!checked.ok) return status.blocked(checked);
        if (effective[0]?.role !== 'assistant') return status.blocked({code: '记录.缺失', 说明: '这里没有可用的世界树记录', 楼号: 0});
        const opening = recordOf(effective[0]);
        const differentWorldbook = effective.some(message => message.role === 'assistant'
          && recordOf(message)?.运行清单?.世界书哈希 !== manifest.世界书哈希);
        const audited = differentWorldbook
          ? history.audit(effective, {shifted: true})
          : history.audit(effective.slice(0, 1));
        if (!audited.ok) {
          if (audited.级别 === 'B' && !history.checkRecords(effective, {allowWorldbookDiff: true}).ok)
            return status.blocked({...audited, 级别: 'C', 说明: '存档需要升级，且删楼后记录归属已变化，已保留原楼层记录。'});
          return status.blocked(audited);
        }
        if (differentWorldbook && audited.worldbook?.级别 !== 'A')
          return status.blocked({code: '运行清单.世界书哈希', 说明: '删楼后未确认整局完全兼容。'});
        if (!(await replayFrom(1, opening.本局, {kind: '删除楼层后传播', shifted: true, end})) || !refresh()) return;
      }
      if (wasBlocked && !session.integrity && !session.upgrade)
        toastr.info('删除问题楼层后校验通过，已恢复正常游玩。', '世界树：已恢复');
    });
  });

  eventOn(tavern_events.CHAT_CHANGED, () => {
    invalidateTasks();
    const wasSubmitting = Boolean(session.openingSubmitting);
    session.openingSubmitting = null;
    session.openingSubmitToken = (session.openingSubmitToken ?? 0) + 1;
    history.clearCache();
    if (wasSubmitting) status.renderFloors();
    return enqueue(async () => {
      for (const key of ['openingPopup', 'repairPopup', 'timeLoopPopup', 'canonizePopup']) {
        if (!session[key]) continue;
        session.openingClosingForChat = true;
        try { await session[key].completeCancelled(); } catch {}
        session.openingClosingForChat = false;
        session[key] = null;
      }
      session.integrity = null; session.upgrade = null; session.compatNotified = false; session.permission = null;
      session.last = null; session.keepingFloor = null; session.openingPending = false; session.openingOpen = false;
      session.openingSelfEdit = null; session.openingSubmitting = null; session.dynamicOpening0 = null;
      await init();
    });
  });

  let redraw = null;
  const scheduleFloors = () => { clearTimeout(redraw); redraw = setTimeout(() => status.renderFloors(), 50); };
  for (const type of ['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_UPDATED', 'MORE_MESSAGES_LOADED'])
    if (tavern_events[type]) eventOn(tavern_events[type], scheduleFloors);

  // ---------- 按钮 ----------
  const submittingHint = (suffix = '请稍候') => session.openingSubmitting?.phase === 'bookkeeping'
    ? `正在开局记账，${suffix}`
    : `正在生成开场白，${suffix}`;

  eventOn(getButtonEvent('开局'), () => openingFlow.open());

  eventOn(getButtonEvent('本轮上下文'), () => {
    if (session.openingSubmitting) return status.show('正在开局', submittingHint('请稍候完成后再查看本轮上下文。'));
    if (session.openingPending) return status.show('尚未开局', '请先完成开局。确认前不会创建本局或注入叙事上下文。');
    if (session.integrity) return status.showBlocked();
    if (session.upgrade) return status.showUpgrade();
    if (!debugging()) return status.show('本轮上下文', '本轮上下文中有尚未发生的事件。要看，先在“设置”中打开调试。');
    if (!session.last || session.last.error) refresh();
    if (session.last?.error) return status.show('本轮上下文', '路由失败：' + session.last.error);
    status.show('本轮上下文（' + [...session.last.content].length + ' 字符，基于' + session.last.基于 + '）',
      session.last.content + '\n\n===== 审计 =====\n' + stringifyYaml(session.last.audit));
  });

  eventOn(getButtonEvent('本局'), () => {
    if (session.openingSubmitting) return status.show('正在开局', submittingHint('请稍候完成后再查看本局状态。'));
    if (session.openingPending) return status.show('尚未开局', '请先完成开局。确认前没有可显示的本局记录。');
    if (session.integrity) return status.showBlocked();
    if (session.upgrade) return status.showUpgrade();
    const state = session.last?.state ?? seal(protocol, bundle.opening);
    const treeRenderer = worldTree && typeof renderWorldTree === 'function'
      ? () => renderWorldTree({treeView: worldTree, state, revealAll: Boolean(worldTreeReveal())})
      : null;
    const timeLoop = typeof timeLoopPanel === 'function' ? timeLoopPanel(state) : null;
    const foreshadow = foreshadowPanel?.panelProps?.() ?? null;
    const canonize = typeof canonizeFlow?.open === 'function' ? () => canonizeFlow.open() : null;
    const panelOptions = {
      worldTree: treeRenderer,
      ...(timeLoop ? {timeLoop} : {}),
      ...(foreshadow ? {foreshadow} : {}),
      ...(canonize ? {canonize} : {}),
    };
    if (!debugging()) return status.showSections('本局', view.player(state), panelOptions);
    const floors = messages().map(message => ({楼号: message.message_id, 角色: message.role, 记录: recordOf(message)}))
      .filter(item => item.角色 === 'assistant' && checkCompatRecord(item.记录, messages()[item.楼号]).ok);
    status.showSections('本局（调试）', view.debug(state, floors), panelOptions);
  });

  eventOn(getButtonEvent('重新记账'), () => {
    if (session.openingSubmitting) {
      toastr.info(escapeHtml(submittingHint('请稍候完成后再操作。')), '世界树');
      return;
    }
    return enqueue(async () => {
      if (session.openingSubmitting) return toastr.info(escapeHtml(submittingHint('请稍候完成后再操作。')), '世界树');
      if (session.openingPending) return toastr.warning('尚未开局，没有可以记账的楼', '世界树');
      if (session.integrity || session.upgrade) return status.renderFloors();
      const list = messages(), busy = isGeneratingOrEmptyTail(list);
      if (busy) return toastr.warning(escapeHtml(busy), '世界树');
      const id = [...list].reverse().find(message => message.role === 'assistant'
        && (message.message_id > 0 || isDynamicOpening?.(recordOf(message))))?.message_id;
      if (id === undefined) return toastr.warning('没有可以记账的楼', '世界树');
      await rekeepFloor(list, id);
    });
  });

  eventOn(getButtonEvent('设置'), () => showSettings({
    call: callKeeper, parse: parseJson, queue: enqueue, refresh, cardThemes, onAppearanceChange,
  }));
}
