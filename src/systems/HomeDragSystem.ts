/**
 * 烟火家园 — 2.5D 家具自由拖拽与选中系统（精简移植自 game2D_huahua FurnitureDragSystem.ts）
 *
 * 能力：
 * - 编辑态拖拽已摆放家具自由移动（canvas 级 move/up 防丢事件）
 * - 支持从底部托盘直接按住拖入房间（脚下柔光提示 + 松手 Q 弹落地）
 * - 拖入底部托盘收起区松手 = 一键收回仓库
 * - 选中家具显示暖金脉冲描边圈，同步触发顶部悬浮工具栏
 * - 拖动时实时按 2.5D 景深公式重排层级（地毯底层 / 台面小物自动抬升）
 */
import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import {
  HOME_PLACEMENT_SCALE_MAX,
  HOME_PLACEMENT_SCALE_MIN,
  getHomeFurn,
  getHomeHouse,
  getHomeTopSurfaceFeetBoost,
  homeDepthZForPlacement,
  type HomeDepthPeer,
  type HomePlacement,
} from '@/sim';
import { attachCanvasMoveUp, federatedToDesign, type DesignPoint } from '@/utils/canvasInteraction';
import { homeFurnBaseScale, homeFurnPlacementTexture } from '@/utils/homeAssets';

const DRAG_MOVE_THRESHOLD = 7;
const DRAG_ALPHA = 0.78;
const OVER_TRAY_ALPHA = 0.34;
const DRAG_SCALE_BOOST = 1.08;

export interface HomeDragCallbacks {
  getHouseId: () => string;
  getPlacements: () => HomePlacement[];
  onCommitMove: (instanceId: string, x: number, y: number) => void;
  onDropNewFromTray: (furnId: string, x: number, y: number) => HomePlacement | null;
  onRemoveToTray: (instanceId: string) => void;
  onSelectionChange: (instanceId: string | null) => void;
  onLightingDirty: () => void;
}

interface ActiveDrag {
  sprite: PIXI.Sprite;
  furnId: string;
  instanceId?: string;
  isNew: boolean;
  startRoomX: number;
  startRoomY: number;
  startDesignX: number;
  startDesignY: number;
  baseScaleMag: number;
  baseSignX: number;
  dragging: boolean;
  overTray: boolean;
  trayArmed: boolean;
  glow?: PIXI.Graphics;
}

export class HomeDragSystem {
  private _enabled = false;
  private _roomContainer: PIXI.Container | null = null;
  private _spriteMap = new Map<string, PIXI.Sprite>();
  private _selectedId: string | null = null;
  private _selRing: PIXI.Graphics | null = null;
  private _drag: ActiveDrag | null = null;
  private _detachMoveUp: (() => void) | null = null;
  private _trayDropTest: ((dx: number, dy: number) => boolean) | null = null;
  private _onTrayHover: ((over: boolean, isNew: boolean) => void) | null = null;
  private readonly _cb: HomeDragCallbacks;

  constructor(callbacks: HomeDragCallbacks) {
    this._cb = callbacks;
  }

  get enabled(): boolean { return this._enabled; }
  get selectedId(): string | null { return this._selectedId; }
  get isDragging(): boolean { return !!this._drag?.dragging; }

  setTrayDropZone(
    test: ((dx: number, dy: number) => boolean) | null,
    onHover?: (over: boolean, isNew: boolean) => void,
  ): void {
    this._trayDropTest = test;
    this._onTrayHover = onHover ?? null;
  }

  bindRoom(roomContainer: PIXI.Container, spriteMap: Map<string, PIXI.Sprite>): void {
    this._roomContainer = roomContainer;
    this._spriteMap = spriteMap;
    roomContainer.sortableChildren = true;
    this._ensureSelRing();
    if (this._enabled) {
      this._wireSprites();
    }
    this.syncSelectionVisual();
  }

  enable(): void {
    if (this._enabled) return;
    this._enabled = true;
    this._wireSprites();
    this._detachMoveUp?.();
    this._detachMoveUp = attachCanvasMoveUp({
      onMove: (pt) => this._handleMove(pt),
      onUp: (pt) => this._handleUp(pt),
    });
  }

  disable(): void {
    if (!this._enabled) return;
    this._enabled = false;
    this._cancelDrag();
    this.select(null);
    for (const sp of this._spriteMap.values()) {
      sp.removeAllListeners();
    }
    this._detachMoveUp?.();
    this._detachMoveUp = null;
  }

  destroy(): void {
    this.disable();
    if (this._selRing && !this._selRing.destroyed) {
      this._selRing.destroy();
    }
    this._selRing = null;
  }

  select(instanceId: string | null): void {
    if (instanceId && !this._spriteMap.has(instanceId)) instanceId = null;
    if (this._selectedId === instanceId) {
      this.syncSelectionVisual();
      return;
    }
    this._selectedId = instanceId;
    this.syncSelectionVisual();
    this._cb.onSelectionChange(instanceId);
  }

  syncSelectionVisual(): void {
    if (!this._selRing || this._selRing.destroyed) return;
    if (!this._enabled || !this._selectedId) {
      this._selRing.visible = false;
      return;
    }
    const sp = this._spriteMap.get(this._selectedId);
    if (!sp || sp.destroyed) {
      this._selRing.visible = false;
      return;
    }
    const w = Math.max(46, Math.abs(sp.width) * 0.56);
    const h = Math.max(18, Math.min(46, Math.abs(sp.width) * 0.22));
    this._selRing.clear();
    this._selRing.lineStyle(3.5, 0xFFE27A, 0.96);
    this._selRing.beginFill(0xFFD24A, 0.22);
    this._selRing.drawEllipse(0, 0, w, h);
    this._selRing.endFill();
    this._selRing.position.set(sp.x, sp.y + 4);
    this._selRing.zIndex = Math.max(1, sp.zIndex - 1);
    this._selRing.visible = true;
    if (this._roomContainer && !this._roomContainer.destroyed) {
      this._roomContainer.sortChildren();
    }
  }

  /** 从底部家具托盘拖出一件新家具放入房间。 */
  startDragNewFromTray(furnId: string, startDesign: DesignPoint): void {
    if (!this._enabled || !this._roomContainer) return;
    if (this._drag) this._cancelDrag();
    const def = getHomeFurn(furnId);
    if (!def) return;

    const house = getHomeHouse(this._cb.getHouseId());
    const { texture, flipped } = homeFurnPlacementTexture(def, {
      facing: def.fourFacing ? 'front_right' : undefined,
      interactionState: def.interaction?.defaultState,
    });
    const sp = new PIXI.Sprite(texture);
    sp.anchor.set(0.5, 0.8);
    const baseMag = homeFurnBaseScale(texture, house.furnitureScaleMul) * def.defaultScale;
    const sign = flipped ? -1 : 1;
    sp.scale.set(sign * baseMag * DRAG_SCALE_BOOST, baseMag * DRAG_SCALE_BOOST);
    sp.alpha = DRAG_ALPHA;
    sp.zIndex = 9_999_000;

    const roomPt = this._designToRoomLocal(startDesign);
    sp.position.set(roomPt.x, roomPt.y - 36);

    const glow = new PIXI.Graphics();
    glow.beginFill(0xFFE07A, 0.34);
    glow.drawEllipse(0, 0, 56, 22);
    glow.endFill();
    glow.position.set(sp.x, sp.y + 4);
    glow.zIndex = 9_998_999;

    this._roomContainer.addChild(glow, sp);
    this._roomContainer.sortChildren();

    this._drag = {
      sprite: sp,
      furnId,
      isNew: true,
      startRoomX: sp.x,
      startRoomY: sp.y,
      startDesignX: startDesign.x,
      startDesignY: startDesign.y,
      baseScaleMag: baseMag,
      baseSignX: sign,
      dragging: true,
      overTray: false,
      trayArmed: false,
      glow,
    };
  }

  /** 重新计算并应用房间内全部已摆家具的 2.5D 景深 zIndex。 */
  resortDepth(): void {
    if (!this._roomContainer || this._roomContainer.destroyed) return;
    const placements = this._cb.getPlacements();
    const peers: HomeDepthPeer[] = [];
    for (const p of placements) {
      const def = getHomeFurn(p.furnId);
      const sp = this._spriteMap.get(p.instanceId);
      if (!def || !sp || sp.destroyed) continue;
      peers.push({
        instanceId: p.instanceId,
        x: sp.x,
        y: sp.y,
        furn: def,
        heightAboveFeet: Math.abs(sp.height) * 0.78,
        halfWidth: Math.abs(sp.width) * 0.45,
      });
    }
    placements.forEach((p, idx) => {
      const def = getHomeFurn(p.furnId);
      const sp = this._spriteMap.get(p.instanceId);
      if (!def || !sp || sp.destroyed) return;
      const peer = peers.find((x) => x.instanceId === p.instanceId);
      const boost = peer ? getHomeTopSurfaceFeetBoost(peer, peers) : 0;
      sp.zIndex = homeDepthZForPlacement(sp.y, p.zLayer ?? 0, idx, def, boost);
    });
    this._roomContainer.sortChildren();
    this.syncSelectionVisual();
  }

  private _ensureSelRing(): void {
    if (!this._roomContainer || this._roomContainer.destroyed) return;
    if (!this._selRing || this._selRing.destroyed) {
      this._selRing = new PIXI.Graphics();
      this._selRing.eventMode = 'none';
      this._selRing.visible = false;
    }
    if (this._selRing.parent !== this._roomContainer) {
      this._roomContainer.addChild(this._selRing);
    }
  }

  private _wireSprites(): void {
    for (const [instanceId, sp] of this._spriteMap.entries()) {
      if (sp.destroyed) continue;
      sp.eventMode = 'static';
      sp.cursor = 'pointer';
      sp.removeAllListeners();
      sp.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
        if (!this._enabled) return;
        e.stopPropagation();
        this._beginExistingDrag(instanceId, sp, federatedToDesign(e));
      });
    }
  }

  private _beginExistingDrag(instanceId: string, sp: PIXI.Sprite, startDesign: DesignPoint): void {
    if (this._drag) this._cancelDrag();
    const p = this._cb.getPlacements().find((x) => x.instanceId === instanceId);
    if (!p) return;
    const baseMag = Math.abs(sp.scale.y);
    const sign = sp.scale.x < 0 ? -1 : 1;
    this._drag = {
      sprite: sp,
      furnId: p.furnId,
      instanceId,
      isNew: false,
      startRoomX: sp.x,
      startRoomY: sp.y,
      startDesignX: startDesign.x,
      startDesignY: startDesign.y,
      baseScaleMag: baseMag,
      baseSignX: sign,
      dragging: false,
      overTray: false,
      trayArmed: true,
    };
  }

  private _handleMove(pt: DesignPoint): void {
    const ctx = this._drag;
    if (!ctx || !this._roomContainer) return;

    const dx = pt.x - ctx.startDesignX;
    const dy = pt.y - ctx.startDesignY;
    if (!ctx.dragging) {
      if (Math.hypot(dx, dy) < DRAG_MOVE_THRESHOLD) return;
      ctx.dragging = true;
      ctx.sprite.alpha = DRAG_ALPHA;
      ctx.sprite.scale.set(
        ctx.baseSignX * ctx.baseScaleMag * DRAG_SCALE_BOOST,
        ctx.baseScaleMag * DRAG_SCALE_BOOST,
      );
      ctx.sprite.zIndex = 9_999_000;
      this._roomContainer.sortChildren();
      if (ctx.instanceId) this.select(ctx.instanceId);
    }

    const inTray = this._trayDropTest ? this._trayDropTest(pt.x, pt.y) : false;
    if (!ctx.trayArmed && !inTray) ctx.trayArmed = true;
    const overTray = ctx.trayArmed && inTray;
    if (overTray !== ctx.overTray) {
      ctx.overTray = overTray;
      ctx.sprite.alpha = overTray ? OVER_TRAY_ALPHA : DRAG_ALPHA;
      this._onTrayHover?.(overTray, ctx.isNew);
    }

    const bounds = getHomeHouse(this._cb.getHouseId()).bounds;
    if (ctx.isNew) {
      const rp = this._designToRoomLocal(pt);
      ctx.sprite.x = Math.max(bounds.minX, Math.min(bounds.maxX, rp.x));
      ctx.sprite.y = Math.max(bounds.minY, Math.min(bounds.maxY, rp.y - 36));
      if (ctx.glow) ctx.glow.position.set(ctx.sprite.x, ctx.sprite.y + 4);
    } else {
      const rs = this._roomContainer.scale.x || 1;
      const nx = ctx.startRoomX + dx / rs;
      const ny = ctx.startRoomY + dy / rs;
      ctx.sprite.x = Math.max(bounds.minX, Math.min(bounds.maxX, nx));
      ctx.sprite.y = Math.max(bounds.minY, Math.min(bounds.maxY, ny));
      this.syncSelectionVisual();
    }
    this._cb.onLightingDirty();
  }

  private _handleUp(pt: DesignPoint): void {
    const ctx = this._drag;
    if (!ctx) return;
    this._drag = null;

    if (ctx.overTray) this._onTrayHover?.(false, ctx.isNew);
    if (ctx.glow && !ctx.glow.destroyed) {
      ctx.glow.parent?.removeChild(ctx.glow);
      ctx.glow.destroy();
    }

    const inTrayNow = this._trayDropTest ? this._trayDropTest(pt.x, pt.y) : false;
    const dropInTray = ctx.overTray || (ctx.trayArmed && inTrayNow);

    if (ctx.isNew) {
      const finalX = ctx.sprite.x;
      const finalY = ctx.sprite.y;
      if (!ctx.sprite.destroyed) {
        ctx.sprite.parent?.removeChild(ctx.sprite);
        ctx.sprite.destroy();
      }
      if (dropInTray || !ctx.trayArmed) {
        AudioManager.play('ui_click');
        return;
      }
      const placed = this._cb.onDropNewFromTray(ctx.furnId, finalX, finalY);
      if (placed) {
        AudioManager.play('event_pop');
        this.select(placed.instanceId);
        const sp = this._spriteMap.get(placed.instanceId);
        if (sp) this._playBounce(sp);
      }
      return;
    }

    // 已摆放家具
    if (!ctx.dragging) {
      if (ctx.instanceId) {
        AudioManager.play('ui_click');
        this.select(ctx.instanceId);
      }
      return;
    }

    ctx.sprite.alpha = 1;
    ctx.sprite.scale.set(ctx.baseSignX * ctx.baseScaleMag, ctx.baseScaleMag);

    if (dropInTray && ctx.instanceId) {
      this.select(null);
      this._cb.onRemoveToTray(ctx.instanceId);
      return;
    }

    if (ctx.instanceId) {
      AudioManager.play('event_pop');
      this._cb.onCommitMove(ctx.instanceId, Math.round(ctx.sprite.x), Math.round(ctx.sprite.y));
      this.resortDepth();
      this._playBounce(ctx.sprite);
      this._cb.onLightingDirty();
    }
  }

  private _cancelDrag(): void {
    const ctx = this._drag;
    if (!ctx) return;
    this._drag = null;
    if (ctx.overTray) this._onTrayHover?.(false, ctx.isNew);
    if (ctx.glow && !ctx.glow.destroyed) {
      ctx.glow.parent?.removeChild(ctx.glow);
      ctx.glow.destroy();
    }
    if (ctx.isNew) {
      if (!ctx.sprite.destroyed) {
        ctx.sprite.parent?.removeChild(ctx.sprite);
        ctx.sprite.destroy();
      }
    } else if (!ctx.sprite.destroyed) {
      ctx.sprite.alpha = 1;
      ctx.sprite.position.set(ctx.startRoomX, ctx.startRoomY);
      ctx.sprite.scale.set(ctx.baseSignX * ctx.baseScaleMag, ctx.baseScaleMag);
      this.resortDepth();
    }
  }

  private _designToRoomLocal(pt: DesignPoint): DesignPoint {
    if (!this._roomContainer) return pt;
    const s = this._roomContainer.scale.x || 1;
    return {
      x: (pt.x - this._roomContainer.x) / s,
      y: (pt.y - this._roomContainer.y) / s,
    };
  }

  private _playBounce(sp: PIXI.Sprite): void {
    if (sp.destroyed) return;
    const tx = sp.scale.x;
    const ty = sp.scale.y;
    const clampedTy = Math.max(HOME_PLACEMENT_SCALE_MIN * 0.1, Math.min(HOME_PLACEMENT_SCALE_MAX * 4, ty));
    sp.scale.set(tx * 1.12, clampedTy * 0.90);
    TweenManager.to({
      target: sp.scale,
      props: { x: tx, y: ty },
      duration: 0.22,
      ease: Ease.easeOutBack,
    });
  }
}
