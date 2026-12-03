import type {
  DockLayoutState,
  DockRegionId,
  DockRegionState,
  DockTabId,
  StaticToolId,
} from '../types/studio';

export const DOCK_LAYOUT_STORAGE_KEY = 'ygg-studio:dock-layout';
export const DOCK_REGIONS: readonly DockRegionId[] = ['left', 'right', 'bottom'];
export const STATIC_TOOL_IDS: readonly StaticToolId[] = [
  'semantic',
  'directory',
  'search',
  'diagnostics',
  'changes',
];

const VALID_REGION_SET = new Set<string>(DOCK_REGIONS);
const VALID_STATIC_TOOL_SET = new Set<string>(STATIC_TOOL_IDS);

export interface PersistedDockRegion {
  tabs: Array<`static:${StaticToolId}`>;
  activeTab: `static:${StaticToolId}` | null;
  visible: boolean;
}

export interface PersistedDockLayout {
  regions: Record<DockRegionId, PersistedDockRegion>;
  preferredTerminalRegion: DockRegionId;
}

export function toStaticDockTabId(toolId: StaticToolId): `static:${StaticToolId}` {
  return `static:${toolId}`;
}

export function toTerminalDockTabId(termId: string): `term:${string}` {
  return `term:${termId}`;
}

export function isStaticDockTab(tabId: DockTabId): tabId is `static:${StaticToolId}` {
  return tabId.startsWith('static:') && VALID_STATIC_TOOL_SET.has(tabId.slice('static:'.length));
}

export function isTerminalDockTab(tabId: DockTabId): tabId is `term:${string}` {
  return tabId.startsWith('term:') && tabId.length > 'term:'.length;
}

export function parseStaticToolId(tabId: DockTabId): StaticToolId | null {
  if (!isStaticDockTab(tabId)) return null;
  return tabId.slice('static:'.length) as StaticToolId;
}

export function parseTerminalSessionId(tabId: DockTabId): string | null {
  if (!isTerminalDockTab(tabId)) return null;
  return tabId.slice('term:'.length);
}

export function createDefaultDockLayout(): DockLayoutState {
  return {
    regions: {
      left: {
        tabs: ['static:semantic', 'static:directory', 'static:search'],
        activeTab: 'static:semantic',
        visible: true,
      },
      right: {
        tabs: ['static:diagnostics', 'static:changes'],
        activeTab: 'static:diagnostics',
        visible: true,
      },
      bottom: {
        tabs: [],
        activeTab: null,
        visible: false,
      },
    },
    preferredTerminalRegion: 'bottom',
  };
}

function cloneRegion(region: DockRegionState): DockRegionState {
  return {
    tabs: [...region.tabs],
    activeTab: region.activeTab,
    visible: region.visible,
  };
}

function cloneLayout(layout: DockLayoutState): DockLayoutState {
  return {
    regions: {
      left: cloneRegion(layout.regions.left),
      right: cloneRegion(layout.regions.right),
      bottom: cloneRegion(layout.regions.bottom),
    },
    preferredTerminalRegion: layout.preferredTerminalRegion,
  };
}

function removeTabFromRegionState(region: DockRegionState, tabId: DockTabId): DockRegionState {
  const idx = region.tabs.indexOf(tabId);
  if (idx === -1) return region;
  const nextTabs = region.tabs.filter(t => t !== tabId);
  if (nextTabs.length === 0) {
    return {tabs: [], activeTab: null, visible: false};
  }
  const nextActive =
    region.activeTab === tabId
      ? (nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0] ?? null)
      : (region.activeTab && nextTabs.includes(region.activeTab) ? region.activeTab : nextTabs[0]);
  return {
    tabs: nextTabs,
    activeTab: nextActive,
    visible: region.visible,
  };
}

function clampInsertIndex(length: number, targetIndex?: number): number {
  if (typeof targetIndex !== 'number' || !Number.isFinite(targetIndex)) return length;
  return Math.max(0, Math.min(length, Math.trunc(targetIndex)));
}

export function findDockTabRegion(layout: DockLayoutState, tabId: DockTabId): DockRegionId | null {
  for (const regionId of DOCK_REGIONS) {
    if (layout.regions[regionId].tabs.includes(tabId)) return regionId;
  }
  return null;
}

export function addOrMoveStaticTool(
  layout: DockLayoutState,
  toolId: StaticToolId,
  targetRegion: DockRegionId,
  opts?: {targetIndex?: number; activate?: boolean},
): DockLayoutState {
  const tabId = toStaticDockTabId(toolId);
  const activate = opts?.activate !== false;
  const existingRegion = findDockTabRegion(layout, tabId);

  if (existingRegion === targetRegion && opts?.targetIndex === undefined) {
    const cur = layout.regions[targetRegion];
    if (cur.visible && (!activate || cur.activeTab === tabId)) return layout;
    const next = cloneLayout(layout);
    next.regions[targetRegion].visible = true;
    if (activate) next.regions[targetRegion].activeTab = tabId;
    return next;
  }

  if (existingRegion === targetRegion) {
    return moveDockTab(layout, tabId, targetRegion, opts?.targetIndex);
  }

  const next = cloneLayout(layout);
  for (const r of DOCK_REGIONS) {
    if (next.regions[r].tabs.includes(tabId)) {
      next.regions[r] = removeTabFromRegionState(next.regions[r], tabId);
    }
  }

  const dest = next.regions[targetRegion];
  const insertAt = clampInsertIndex(dest.tabs.length, opts?.targetIndex);
  dest.tabs.splice(insertAt, 0, tabId);
  dest.visible = true;
  if (activate || !dest.activeTab) {
    dest.activeTab = tabId;
  }
  return next;
}

export function insertTerminalTab(
  layout: DockLayoutState,
  termTabId: `term:${string}`,
  targetRegion: DockRegionId,
  targetIndex?: number,
): DockLayoutState {
  const next = cloneLayout(layout);
  for (const r of DOCK_REGIONS) {
    if (next.regions[r].tabs.includes(termTabId)) {
      next.regions[r] = removeTabFromRegionState(next.regions[r], termTabId);
    }
  }
  const dest = next.regions[targetRegion];
  const insertAt = clampInsertIndex(dest.tabs.length, targetIndex);
  dest.tabs.splice(insertAt, 0, termTabId);
  dest.visible = true;
  dest.activeTab = termTabId;
  next.preferredTerminalRegion = targetRegion;
  return next;
}

export function moveDockTab(
  layout: DockLayoutState,
  tabId: DockTabId,
  targetRegion: DockRegionId,
  targetIndex?: number,
): DockLayoutState {
  const fromRegion = findDockTabRegion(layout, tabId);
  if (!fromRegion) return layout;

  const next = cloneLayout(layout);
  const isTerm = isTerminalDockTab(tabId);

  if (fromRegion === targetRegion) {
    const region = next.regions[targetRegion];
    const oldIndex = region.tabs.indexOf(tabId);
    if (oldIndex === -1) return layout;

    const rawIndex = clampInsertIndex(region.tabs.length, targetIndex);
    const adjustedIndex = oldIndex < rawIndex ? rawIndex - 1 : rawIndex;
    if (adjustedIndex === oldIndex && region.visible && region.activeTab === tabId) {
      return layout;
    }

    region.tabs.splice(oldIndex, 1);
    const finalIndex = Math.max(0, Math.min(region.tabs.length, adjustedIndex));
    region.tabs.splice(finalIndex, 0, tabId);
    region.visible = true;
    region.activeTab = tabId;
    if (isTerm) next.preferredTerminalRegion = targetRegion;
    return next;
  }

  next.regions[fromRegion] = removeTabFromRegionState(next.regions[fromRegion], tabId);
  const dest = next.regions[targetRegion];
  const insertAt = clampInsertIndex(dest.tabs.length, targetIndex);
  dest.tabs.splice(insertAt, 0, tabId);
  dest.visible = true;
  dest.activeTab = tabId;
  if (isTerm) next.preferredTerminalRegion = targetRegion;
  return next;
}

export function closeDockTab(layout: DockLayoutState, tabId: DockTabId): DockLayoutState {
  const fromRegion = findDockTabRegion(layout, tabId);
  if (!fromRegion) return layout;
  const next = cloneLayout(layout);
  next.regions[fromRegion] = removeTabFromRegionState(next.regions[fromRegion], tabId);
  return next;
}

export function setActiveDockTab(
  layout: DockLayoutState,
  region: DockRegionId,
  tabId: DockTabId,
): DockLayoutState {
  const target = layout.regions[region];
  if (!target.tabs.includes(tabId)) return layout;
  if (target.visible && target.activeTab === tabId) return layout;
  const next = cloneLayout(layout);
  next.regions[region].visible = true;
  next.regions[region].activeTab = tabId;
  return next;
}

export function toggleDockRegion(
  layout: DockLayoutState,
  region: DockRegionId,
  forceVisible?: boolean,
): DockLayoutState {
  const cur = layout.regions[region];
  const nextVisible = forceVisible !== undefined ? forceVisible : !cur.visible;
  if (nextVisible === cur.visible) return layout;

  const next = cloneLayout(layout);
  const dest = next.regions[region];
  dest.visible = nextVisible;
  if (nextVisible && dest.tabs.length > 0 && (!dest.activeTab || !dest.tabs.includes(dest.activeTab))) {
    dest.activeTab = dest.tabs[0];
  }
  return next;
}

export function focusStaticTool(
  layout: DockLayoutState,
  toolId: StaticToolId,
  fallbackRegion: DockRegionId,
): DockLayoutState {
  const tabId = toStaticDockTabId(toolId);
  const existing = findDockTabRegion(layout, tabId);
  if (existing) {
    return setActiveDockTab(layout, existing, tabId);
  }
  return addOrMoveStaticTool(layout, toolId, fallbackRegion, {activate: true});
}

export function resetDockLayout(layout: DockLayoutState): DockLayoutState {
  const survivingTerminals: Array<`term:${string}`> = [];
  const seen = new Set<string>();
  const collectOrder: readonly DockRegionId[] = ['bottom', 'left', 'right'];
  for (const r of collectOrder) {
    for (const tabId of layout.regions[r].tabs) {
      if (isTerminalDockTab(tabId) && !seen.has(tabId)) {
        seen.add(tabId);
        survivingTerminals.push(tabId);
      }
    }
  }

  const defaults = createDefaultDockLayout();
  defaults.regions.bottom = {
    tabs: survivingTerminals,
    activeTab: survivingTerminals[0] ?? null,
    visible: survivingTerminals.length > 0,
  };
  defaults.preferredTerminalRegion = 'bottom';
  return defaults;
}

export function serializeDockLayout(layout: DockLayoutState): PersistedDockLayout {
  const regions = {} as Record<DockRegionId, PersistedDockRegion>;
  for (const r of DOCK_REGIONS) {
    const src = layout.regions[r];
    const staticTabs = src.tabs.filter(isStaticDockTab);
    const activeTab =
      src.activeTab && isStaticDockTab(src.activeTab) && staticTabs.includes(src.activeTab)
        ? src.activeTab
        : (staticTabs[0] ?? null);
    regions[r] = {
      tabs: staticTabs,
      activeTab,
      visible: staticTabs.length === 0 ? false : Boolean(src.visible),
    };
  }
  const preferredTerminalRegion = VALID_REGION_SET.has(layout.preferredTerminalRegion)
    ? layout.preferredTerminalRegion
    : 'bottom';
  return {regions, preferredTerminalRegion};
}

export function loadDockLayout(storage: Pick<Storage, 'getItem'>): DockLayoutState {
  try {
    const raw = storage.getItem(DOCK_LAYOUT_STORAGE_KEY);
    if (!raw) return createDefaultDockLayout();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return createDefaultDockLayout();
    const record = parsed as Record<string, unknown>;
    if (!record.regions || typeof record.regions !== 'object') {
      return createDefaultDockLayout();
    }

    const rawRegions = record.regions as Record<string, unknown>;
    const seenStatic = new Set<string>();
    const regions = {} as Record<DockRegionId, DockRegionState>;
    let validRegionCount = 0;

    for (const r of DOCK_REGIONS) {
      const entry = rawRegions[r];
      if (!entry || typeof entry !== 'object') {
        regions[r] = {tabs: [], activeTab: null, visible: false};
        continue;
      }
      validRegionCount += 1;
      const obj = entry as Record<string, unknown>;
      const tabs: DockTabId[] = [];
      if (Array.isArray(obj.tabs)) {
        for (const item of obj.tabs) {
          if (typeof item !== 'string') continue;
          if (!isStaticDockTab(item as DockTabId)) continue;
          if (seenStatic.has(item)) continue;
          seenStatic.add(item);
          tabs.push(item as DockTabId);
        }
      }
      const rawActive = typeof obj.activeTab === 'string' ? (obj.activeTab as DockTabId) : null;
      const activeTab = rawActive && tabs.includes(rawActive) ? rawActive : (tabs[0] ?? null);
      const visible = tabs.length === 0 ? false : (typeof obj.visible === 'boolean' ? obj.visible : true);
      regions[r] = {tabs, activeTab, visible};
    }

    if (validRegionCount === 0) return createDefaultDockLayout();

    const preferredTerminalRegion =
      typeof record.preferredTerminalRegion === 'string' && VALID_REGION_SET.has(record.preferredTerminalRegion)
        ? (record.preferredTerminalRegion as DockRegionId)
        : 'bottom';

    return {regions, preferredTerminalRegion};
  } catch {
    return createDefaultDockLayout();
  }
}

export function saveDockLayout(storage: Pick<Storage, 'setItem'>, layout: DockLayoutState): void {
  try {
    storage.setItem(DOCK_LAYOUT_STORAGE_KEY, JSON.stringify(serializeDockLayout(layout)));
  } catch {
    // 受限存储环境忽略持久化失败
  }
}
