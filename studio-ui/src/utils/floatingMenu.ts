export interface Point {
  x: number;
  y: number;
}

export interface RectSize {
  width: number;
  height: number;
}

export interface AnchorBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * 将右键菜单或上下文浮层坐标限制在视口安全边界内，杜绝右侧与底部裁切。
 */
export function clampMenuPosition(
  anchor: Point,
  menuSize: RectSize,
  viewport: RectSize,
  margin = 8,
): {left: number; top: number} {
  const maxLeft = Math.max(margin, viewport.width - menuSize.width - margin);
  const maxTop = Math.max(margin, viewport.height - menuSize.height - margin);
  return {
    left: Math.max(margin, Math.min(Math.round(anchor.x), Math.round(maxLeft))),
    top: Math.max(margin, Math.min(Math.round(anchor.y), Math.round(maxTop))),
  };
}

/**
 * 为按钮触发的 Popover 计算不溢出视口的定位：优先向下右对齐展开，下方不足时自动向上翻转。
 */
export function computePopoverPosition(
  trigger: AnchorBox,
  menuSize: RectSize,
  viewport: RectSize,
  margin = 8,
  gap = 4,
): {left: number; top: number} {
  const preferLeft = trigger.right - menuSize.width;
  const maxLeft = Math.max(margin, viewport.width - menuSize.width - margin);
  const left = Math.max(margin, Math.min(Math.round(preferLeft), Math.round(maxLeft)));

  const spaceBelow = viewport.height - trigger.bottom - margin;
  const spaceAbove = trigger.top - margin;
  let top: number;
  if (spaceBelow >= menuSize.height + gap || spaceBelow >= spaceAbove) {
    top = trigger.bottom + gap;
  } else {
    top = trigger.top - menuSize.height - gap;
  }
  const maxTop = Math.max(margin, viewport.height - menuSize.height - margin);
  top = Math.max(margin, Math.min(Math.round(top), Math.round(maxTop)));

  return {left, top};
}
