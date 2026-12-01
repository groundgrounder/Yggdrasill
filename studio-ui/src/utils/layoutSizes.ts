export const LAYOUT_STORAGE_KEY = 'ygg-studio:layout-sizes';
export const DEFAULT_LAYOUT_SIZES = {left: 276, right: 320, bottom: 204} as const;

export type LayoutPanel = keyof typeof DEFAULT_LAYOUT_SIZES;
export type LayoutSizes = Record<LayoutPanel, number>;
export type LayoutViewport = {width: number; height: number};
type SidebarVisibility = {left: boolean; right: boolean};

const MIN_LEFT = 180;
const MIN_RIGHT = 220;
const MIN_BOTTOM = 120;
const MIN_EDITOR_WIDTH = 280;
const RESERVED_EDITOR_HEIGHT = 208; // 给编辑区以及顶栏和标签栏留出空间。

function clampSize(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(Math.min(min, max), Math.round(value)));
}

function sidebarLimits(width: number) {
  return {
    left: Math.min(520, Math.floor(width * 0.4)),
    right: Math.min(560, Math.floor(width * 0.45)),
  };
}

function bottomLimit(height: number): number {
  return Math.min(Math.max(260, Math.floor(height * 0.65)), Math.max(0, height - RESERVED_EDITOR_HEIGHT));
}

export function clampLayoutSizes(
  sizes: LayoutSizes,
  viewport: LayoutViewport,
  visible: SidebarVisibility,
): LayoutSizes {
  const {width, height} = viewport;
  const limits = sidebarLimits(width);
  const budget = Math.max(0, width - MIN_EDITOR_WIDTH);
  const minLeft = visible.left ? Math.min(MIN_LEFT, limits.left) : 0;
  const minRight = visible.right ? Math.min(MIN_RIGHT, limits.right) : 0;
  const left = visible.left ? clampSize(sizes.left, minLeft, limits.left) : 0;
  const right = visible.right ? clampSize(sizes.right, minRight, limits.right) : 0;
  const bottom = clampSize(sizes.bottom, MIN_BOTTOM, bottomLimit(height));

  if (left + right <= budget) return {left, right, bottom};
  const minimum = minLeft + minRight;
  // 先压缩可拖拽的余量。窗口更窄时，按两栏最小宽度的比例缩小。
  const adjustedLeft = budget <= minimum
    ? Math.round(budget * minLeft / minimum)
    : minLeft + Math.round((budget - minimum) * (left - minLeft) / (left + right - minimum));
  return {left: adjustedLeft, right: budget - adjustedLeft, bottom};
}

export function resizeLayoutPanel(
  panel: LayoutPanel,
  value: number,
  current: LayoutSizes,
  viewport: LayoutViewport,
): number {
  if (panel === 'bottom') return clampSize(value, MIN_BOTTOM, bottomLimit(viewport.height));

  const other = panel === 'left' ? current.right : current.left;
  const max = Math.min(sidebarLimits(viewport.width)[panel], Math.max(0, viewport.width - MIN_EDITOR_WIDTH - other));
  return clampSize(value, panel === 'left' ? MIN_LEFT : MIN_RIGHT, max);
}

export function restoredPanelSize(sizes: LayoutSizes, panel: LayoutPanel): LayoutSizes {
  return {...sizes, [panel]: DEFAULT_LAYOUT_SIZES[panel]};
}

export function loadLayoutSizes(storage: Pick<Storage, 'getItem'>): LayoutSizes {
  try {
    const saved = JSON.parse(storage.getItem(LAYOUT_STORAGE_KEY) ?? 'null');
    const size = (panel: LayoutPanel) => (
      typeof saved?.[panel] === 'number' && Number.isFinite(saved[panel]) && saved[panel] > 0
        ? saved[panel]
        : DEFAULT_LAYOUT_SIZES[panel]
    );
    return {left: size('left'), right: size('right'), bottom: size('bottom')};
  } catch {
    return {...DEFAULT_LAYOUT_SIZES};
  }
}

export function saveLayoutSizes(storage: Pick<Storage, 'setItem'>, sizes: LayoutSizes): void {
  try {
    storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // 受限存储环境仍可拖动分隔条。
  }
}
