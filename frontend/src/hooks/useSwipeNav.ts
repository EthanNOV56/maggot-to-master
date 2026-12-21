import { useCallback, useRef, useState, type TouchEvent } from 'react';

export interface UseSwipeNavOptions {
  onNext: () => void;
  onPrev: () => void;
  canNext: boolean;
  canPrev: boolean;
  enabled?: boolean;
  thresholdPx?: number;
  flickPx?: number;
  flickVelocity?: number;
  axisRatio?: number;
}

export interface SwipeNavVisualState {
  direction: 'prev' | 'next';
  offsetX: number;
  ready: boolean;
  atEdge: boolean;
}

// Only hard-block true code editors, form inputs, and explicit no-swipe zones.
// Inline <code>, tables, and KaTeX formulas only yield when they genuinely overflow horizontally.
const HARD_IGNORE_SELECTOR =
  '.monaco-editor, textarea, input, select, [contenteditable="true"], [data-no-swipe="true"]';

function collectHorizontallyScrollableAncestors(
  target: HTMLElement | null,
  boundary: HTMLElement | null
): HTMLElement[] {
  const result: HTMLElement[] = [];
  let el: HTMLElement | null = target;
  while (el && el !== boundary && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 6) {
      const style = window.getComputedStyle(el);
      const ox = style.overflowX;
      if (ox === 'auto' || ox === 'scroll' || ox === 'overlay' || el.tagName === 'PRE') {
        result.push(el);
      }
    }
    el = el.parentElement;
  }
  return result;
}

function canAnyAncestorScrollInSwipeDir(ancestors: HTMLElement[], dx: number): boolean {
  if (ancestors.length === 0) return false;
  for (const el of ancestors) {
    if (el.scrollWidth <= el.clientWidth + 6) continue;
    if (dx < 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2) {
      return true;
    }
    if (dx > 0 && el.scrollLeft > 2) {
      return true;
    }
  }
  return false;
}

export function useSwipeNav({
  onNext,
  onPrev,
  canNext,
  canPrev,
  enabled = true,
  thresholdPx = 40,
  flickPx = 22,
  flickVelocity = 0.24,
  axisRatio = 1.0,
}: UseSwipeNavOptions) {
  const [swipeState, setSwipeState] = useState<SwipeNavVisualState | null>(null);

  const trackRef = useRef<{
    active: boolean;
    ignored: boolean;
    locked: 'none' | 'horizontal' | 'vertical';
    startX: number;
    startY: number;
    startTime: number;
    lastX: number;
    lastY: number;
    scrollableAncestors: HTMLElement[];
  }>({
    active: false,
    ignored: false,
    locked: 'none',
    startX: 0,
    startY: 0,
    startTime: 0,
    lastX: 0,
    lastY: 0,
    scrollableAncestors: [],
  });

  const reset = useCallback(() => {
    trackRef.current.active = false;
    trackRef.current.ignored = false;
    trackRef.current.locked = 'none';
    trackRef.current.scrollableAncestors = [];
    setSwipeState(null);
  }, []);

  const onTouchStart = useCallback(
    (e: TouchEvent<HTMLElement>) => {
      if (!enabled || e.touches.length !== 1) {
        reset();
        return;
      }

      const target = e.target as HTMLElement | null;
      if (target?.closest(HARD_IGNORE_SELECTOR)) {
        trackRef.current.active = false;
        trackRef.current.ignored = true;
        return;
      }

      const touch = e.touches[0];
      const scrollableAncestors = collectHorizontallyScrollableAncestors(
        target,
        e.currentTarget
      );

      trackRef.current = {
        active: true,
        ignored: false,
        locked: 'none',
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: performance.now(),
        lastX: touch.clientX,
        lastY: touch.clientY,
        scrollableAncestors,
      };
    },
    [enabled, reset]
  );

  const onTouchMove = useCallback(
    (e: TouchEvent<HTMLElement>) => {
      const tr = trackRef.current;
      if (!enabled || !tr.active || tr.ignored) return;
      if (e.touches.length !== 1) {
        reset();
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - tr.startX;
      const dy = touch.clientY - tr.startY;
      tr.lastX = touch.clientX;
      tr.lastY = touch.clientY;

      if (tr.locked === 'vertical') return;

      if (tr.locked === 'none') {
        if (Math.hypot(dx, dy) < 8) return;

        const selectionText = window.getSelection?.()?.toString();
        if (
          selectionText ||
          Math.abs(dx) < Math.abs(dy) * axisRatio ||
          canAnyAncestorScrollInSwipeDir(tr.scrollableAncestors, dx)
        ) {
          tr.locked = 'vertical';
          setSwipeState(null);
          return;
        }
        tr.locked = 'horizontal';
      }

      const direction: 'prev' | 'next' = dx < 0 ? 'next' : 'prev';
      const canMove = direction === 'next' ? canNext : canPrev;
      const absDx = Math.abs(dx);
      const elapsed = Math.max(1, performance.now() - tr.startTime);
      const velocity = absDx / elapsed;
      const ready = canMove && (absDx >= thresholdPx || (absDx >= flickPx && velocity >= flickVelocity));

      const damped = canMove
        ? Math.sign(dx) * Math.min(88, absDx * 0.58)
        : Math.sign(dx) * Math.min(20, absDx * 0.18);

      setSwipeState({
        direction,
        offsetX: Math.round(damped),
        ready,
        atEdge: !canMove,
      });
    },
    [axisRatio, canNext, canPrev, enabled, flickPx, flickVelocity, reset, thresholdPx]
  );

  const onTouchEnd = useCallback(
    (e: TouchEvent<HTMLElement>) => {
      const tr = trackRef.current;
      if (!enabled || !tr.active || tr.ignored) {
        reset();
        return;
      }

      const endTouch = e.changedTouches[0];
      const endX = endTouch ? endTouch.clientX : tr.lastX;
      const endY = endTouch ? endTouch.clientY : tr.lastY;
      const dx = endX - tr.startX;
      const dy = endY - tr.startY;
      const absDx = Math.abs(dx);
      const elapsed = Math.max(1, performance.now() - tr.startTime);
      const velocity = absDx / elapsed;

      const isQuickFlick = absDx >= flickPx && velocity >= flickVelocity && absDx >= Math.abs(dy) * 0.85;
      const isDragSwitch = tr.locked === 'horizontal' && absDx >= thresholdPx;
      const blockedByScroll = canAnyAncestorScrollInSwipeDir(tr.scrollableAncestors, dx);

      reset();

      if (blockedByScroll || (!isDragSwitch && !isQuickFlick)) return;
      if (dx < 0 && canNext) {
        onNext();
      } else if (dx > 0 && canPrev) {
        onPrev();
      }
    },
    [canNext, canPrev, enabled, flickPx, flickVelocity, onNext, onPrev, reset, thresholdPx]
  );

  const onTouchCancel = useCallback(() => {
    reset();
  }, [reset]);

  return {
    swipeHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
    swipeState,
  };
}
