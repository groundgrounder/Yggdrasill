import {useEffect, useLayoutEffect, useRef, type ReactNode} from 'react';

export interface ScrollPosition {
  left: number;
  top: number;
}

export interface ScrollableElementLike {
  scrollLeft: number;
  scrollTop: number;
  isConnected: boolean;
}

export type ScrollPositionMap = Map<ScrollableElementLike, ScrollPosition>;

export function isScrollableElementLike(value: unknown): value is ScrollableElementLike {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ScrollableElementLike>;
  return (
    typeof candidate.scrollLeft === 'number'
    && Number.isFinite(candidate.scrollLeft)
    && typeof candidate.scrollTop === 'number'
    && Number.isFinite(candidate.scrollTop)
    && typeof candidate.isConnected === 'boolean'
  );
}

export function recordScrollPosition(
  store: ScrollPositionMap,
  target: unknown,
  options: {active: boolean; restoring?: boolean; rootHidden?: boolean},
): boolean {
  if (!options.active || options.restoring || options.rootHidden) return false;
  if (!isScrollableElementLike(target) || !target.isConnected) return false;
  store.set(target, {left: target.scrollLeft, top: target.scrollTop});
  if (store.size > 32) {
    for (const el of store.keys()) {
      if (!el.isConnected) store.delete(el);
    }
  }
  return true;
}

export function restoreScrollPositions(
  store: ScrollPositionMap,
  contains?: (el: ScrollableElementLike) => boolean,
): {restored: number; pruned: number} {
  let restored = 0;
  let pruned = 0;
  for (const [el, pos] of store) {
    if (!el.isConnected || (contains && !contains(el))) {
      store.delete(el);
      pruned += 1;
      continue;
    }
    if (el.scrollLeft !== pos.left) el.scrollLeft = pos.left;
    if (el.scrollTop !== pos.top) el.scrollTop = pos.top;
    restored += 1;
  }
  return {restored, pruned};
}

export interface ViewTabSlotProps {
  active: boolean;
  viewId?: string;
  children: ReactNode;
}

export function ViewTabSlot({active, viewId, children}: ViewTabSlotProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  const scrollPositionsRef = useRef<ScrollPositionMap>(new Map());
  const activeRef = useRef<boolean>(active);
  const prevActiveRef = useRef<boolean>(active);
  const restoringRef = useRef<boolean>(false);

  // 切隐时立即关闭记录开关，防止 WebView 切换 display: none 时触发的归零事件覆写已记录坐标。
  if (!active) {
    activeRef.current = false;
  }

  useEffect(() => {
    const root = slotRef.current;
    if (!root) return;
    const store = scrollPositionsRef.current;

    const handleScroll = (event: Event) => {
      const target = event.target;
      if (!target || typeof target !== 'object') return;
      if (typeof Node !== 'undefined' && target instanceof Node && !root.contains(target)) {
        return;
      }
      recordScrollPosition(store, target, {
        active: activeRef.current,
        restoring: restoringRef.current,
        rootHidden: root.hidden,
      });
    };

    root.addEventListener('scroll', handleScroll, {capture: true, passive: true});
    return () => {
      root.removeEventListener('scroll', handleScroll, {capture: true});
      store.clear();
    };
  }, []);

  useLayoutEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = active;

    if (!active) {
      activeRef.current = false;
      restoringRef.current = false;
      return;
    }

    activeRef.current = true;
    if (wasActive) return;

    const root = slotRef.current;
    const store = scrollPositionsRef.current;
    if (!root || store.size === 0) {
      restoringRef.current = false;
      return;
    }

    const contains = (el: ScrollableElementLike) =>
      typeof Node === 'undefined' || (el instanceof Node && root.contains(el));

    restoringRef.current = true;
    restoreScrollPositions(store, contains);

    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      restoringRef.current = false;
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      if (activeRef.current && slotRef.current && !slotRef.current.hidden) {
        restoreScrollPositions(store, el =>
          typeof Node === 'undefined'
          || (el instanceof Node && Boolean(slotRef.current?.contains(el))),
        );
      }
      restoringRef.current = false;
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      restoringRef.current = false;
    };
  }, [active]);

  return (
    <div
      ref={slotRef}
      className="studio-view-slot"
      hidden={!active}
      data-view-id={viewId}
    >
      {children}
    </div>
  );
}
