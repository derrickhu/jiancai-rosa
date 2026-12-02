/**
 * 跨平台 canvas 拖拽与手势工具（适配微信 / 抖音小游戏与桌面浏览器）。
 *
 * pointerdown 由 PIXI 精确命中；move / up 统一挂载 canvas + wx/tt 触摸兜底，
 * 避免手指移出目标精灵或微信小游戏吞掉 pointermove 造成断触。
 */
import { Game } from '@/core/Game';

export interface DesignPoint {
  x: number;
  y: number;
}

export function clientToDesign(clientX: number, clientY: number): DesignPoint {
  const view = Game.app?.view as HTMLCanvasElement | undefined;
  if (view && typeof view.getBoundingClientRect === 'function') {
    const rect = view.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: ((clientX - rect.left) / rect.width) * Game.designWidth,
        y: ((clientY - rect.top) / rect.height) * Game.logicHeight,
      };
    }
  }
  const cs = Game.contentScale > 0 ? Game.contentScale : 1;
  return { x: clientX / cs, y: clientY / cs };
}

export function globalToDesign(globalX: number, globalY: number): DesignPoint {
  const sc = Game.scale > 0 ? Game.scale : 1;
  return { x: globalX / sc, y: globalY / sc };
}

export function eventClientPoint(e: unknown): DesignPoint {
  const ev = e as {
    clientX?: number;
    clientY?: number;
    x?: number;
    y?: number;
    pageX?: number;
    pageY?: number;
    touches?: ArrayLike<{ clientX?: number; clientY?: number; pageX?: number; pageY?: number }>;
    changedTouches?: ArrayLike<{ clientX?: number; clientY?: number; pageX?: number; pageY?: number }>;
  };
  const t0 = ev?.changedTouches?.[0] ?? ev?.touches?.[0];
  return {
    x: ev?.clientX ?? t0?.clientX ?? ev?.pageX ?? t0?.pageX ?? ev?.x ?? 0,
    y: ev?.clientY ?? t0?.clientY ?? ev?.pageY ?? t0?.pageY ?? ev?.y ?? 0,
  };
}

export function federatedToDesign(e: {
  nativeEvent?: unknown;
  clientX?: number;
  clientY?: number;
  global?: { x: number; y: number };
}): DesignPoint {
  if (e.global && Number.isFinite(e.global.x) && Number.isFinite(e.global.y)) {
    return globalToDesign(e.global.x, e.global.y);
  }
  const p = eventClientPoint(e.nativeEvent ?? e);
  return clientToDesign(p.x, p.y);
}

export function eventTouchPointsDesign(e: unknown): Array<{ id: number; x: number; y: number }> {
  const ev = e as {
    touches?: ArrayLike<{ identifier?: number; clientX?: number; clientY?: number }>;
    pointerId?: number;
    clientX?: number;
    clientY?: number;
  };
  if (ev?.touches && ev.touches.length > 0) {
    const out: Array<{ id: number; x: number; y: number }> = [];
    for (let i = 0; i < ev.touches.length; i++) {
      const t = ev.touches[i];
      const d = clientToDesign(t.clientX ?? 0, t.clientY ?? 0);
      out.push({ id: typeof t.identifier === 'number' ? t.identifier : i, x: d.x, y: d.y });
    }
    return out;
  }
  if (typeof ev?.clientX === 'number' && typeof ev?.clientY === 'number') {
    const d = clientToDesign(ev.clientX, ev.clientY);
    return [{ id: ev.pointerId ?? 0, x: d.x, y: d.y }];
  }
  return [];
}

/**
 * 挂载全局级 move / up 监听，返回清理函数。
 * 优先听 canvas pointer 事件，并同步兼容 wx/tt.onTouchMove/End（按时间戳去重避免双触）。
 */
export function attachCanvasMoveUp(opts: {
  onMove: (pt: DesignPoint, raw: unknown) => void;
  onUp: (pt: DesignPoint, raw: unknown) => void;
}): () => void {
  let lastMoveStamp = -1;
  let lastUpStamp = -1;

  const fireMove = (raw: unknown) => {
    const ts = (raw as { timeStamp?: number })?.timeStamp ?? 0;
    if (ts > 0 && ts === lastMoveStamp) return;
    lastMoveStamp = ts;
    const c = eventClientPoint(raw);
    opts.onMove(clientToDesign(c.x, c.y), raw);
  };

  const fireUp = (raw: unknown) => {
    const ts = (raw as { timeStamp?: number })?.timeStamp ?? 0;
    if (ts > 0 && ts === lastUpStamp) return;
    lastUpStamp = ts;
    const c = eventClientPoint(raw);
    opts.onUp(clientToDesign(c.x, c.y), raw);
  };

  const target: any = (typeof window !== 'undefined' && typeof window.addEventListener === 'function')
    ? window
    : (Game.app?.view as any);
  const hasDom = target && typeof target.addEventListener === 'function';
  if (hasDom) {
    target.addEventListener('pointermove', fireMove);
    target.addEventListener('pointerup', fireUp);
    target.addEventListener('pointercancel', fireUp);
  }

  const api: any = (globalThis as any).wx ?? (globalThis as any).tt ?? null;
  const hasMiniTouch = api && typeof api.onTouchMove === 'function';
  if (hasMiniTouch) {
    api.onTouchMove(fireMove);
    api.onTouchEnd?.(fireUp);
    api.onTouchCancel?.(fireUp);
  }

  return () => {
    if (hasDom) {
      target.removeEventListener('pointermove', fireMove);
      target.removeEventListener('pointerup', fireUp);
      target.removeEventListener('pointercancel', fireUp);
    }
    if (hasMiniTouch) {
      api.offTouchMove?.(fireMove);
      api.offTouchEnd?.(fireUp);
      api.offTouchCancel?.(fireUp);
    }
  };
}
