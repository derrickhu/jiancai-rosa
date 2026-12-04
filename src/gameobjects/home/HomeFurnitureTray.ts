/**
 * 烟火家园 — 编辑态底部已购家具托盘（胡桃木 + 宣纸风）
 *
 * 规则：
 * - 仅展示玩家「已拥有」的家具（不泄露天机），支持 6 大分类筛选；
 * - 每张卡清晰展示「余 X」（同款多件时额外标「共 Y」）；
 * - 支持横向滑动浏览、轻点一键放进房间、按住向上拖直接拖入房间；
 * - 拖回托盘区域时显示「松手收进仓库」暖色提示层。
 */
import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { KitchenManager } from '@/managers/KitchenManager';
import {
  HOME_CATEGORY_TABS,
  HOME_FURN_CATALOG,
  homeAvailableCount,
  homeOwnedCount,
  type HomeCategoryId,
  type HomeFurnDef,
} from '@/sim';
import { attachCanvasMoveUp, federatedToDesign, type DesignPoint } from '@/utils/canvasInteraction';
import { fitSpriteInBox, isTextureReady, watchTextures } from '@/utils/assets';
import { homeFurnPreviewTexture } from '@/utils/homeAssets';
import { destroyDisplayChildren } from '@/utils/destroy';
import {
  UI_PALETTE,
  bindUiClick,
  fitTextWidth,
  makeSlicedButton,
  makeText,
} from '@/utils/ui';
import { SCENE_INK } from '@/gameobjects/ui/scenePanel';

export const HOME_TRAY_H = 300;

export interface HomeFurnitureTrayCallbacks {
  onTapPlace: (furnId: string) => void;
  onPullOutDrag: (furnId: string, startDesign: DesignPoint) => void;
  onOpenShop: () => void;
  onClearAll: () => void;
  onDone: () => void;
}

interface CardGesture {
  furnId: string;
  available: number;
  startX: number;
  startY: number;
  startScrollX: number;
  mode: 'pending' | 'scroll' | 'pullout';
}

export class HomeFurnitureTray extends PIXI.Container {
  private _activeCat: 'all' | HomeCategoryId = 'all';
  private _scrollX = 0;
  private _maxScrollX = 0;
  private _listContent: PIXI.Container | null = null;
  private _hoverMask: PIXI.Container | null = null;
  private _hoverLabel: PIXI.Text | null = null;
  private _gesture: CardGesture | null = null;
  private _detachCanvas: (() => void) | null = null;
  private _clearArmedAt = 0;
  private _topY = 1000;
  private readonly _cb: HomeFurnitureTrayCallbacks;

  constructor(callbacks: HomeFurnitureTrayCallbacks) {
    super();
    this._cb = callbacks;
    this.visible = false;
    this.eventMode = 'static';
    this.on('pointerdown', (e) => e.stopPropagation());
    this.on('pointertap', (e) => e.stopPropagation());
  }

  get topY(): number {
    return this._topY;
  }

  open(): void {
    this.visible = true;
    this._clearArmedAt = 0;
    this._detachCanvas?.();
    this._detachCanvas = attachCanvasMoveUp({
      onMove: (pt) => this._onGestureMove(pt),
      onUp: (pt) => this._onGestureUp(pt),
    });
    this.refresh();
  }

  close(): void {
    this.visible = false;
    this._gesture = null;
    this._clearArmedAt = 0;
    this._detachCanvas?.();
    this._detachCanvas = null;
    destroyDisplayChildren(this);
  }

  isInDropZone(_dx: number, dy: number): boolean {
    return this.visible && dy >= this._topY - 12;
  }

  setDropHover(over: boolean, isNew: boolean): void {
    if (!this._hoverMask || this._hoverMask.destroyed) return;
    this._hoverMask.visible = over;
    if (this._hoverLabel) {
      this._hoverLabel.text = isNew ? '松手取消放置' : '松手将家具收进仓库';
    }
  }

  refresh(onReady?: () => void): void {
    if (!this.visible) return;
    destroyDisplayChildren(this);
    this._listContent = null;
    this._hoverMask = null;
    this._hoverLabel = null;

    const w = Game.designWidth;
    const h = Game.logicHeight;
    const safeBot = Math.max(12, Number.isFinite(Game.safeBottom) ? Game.safeBottom + 6 : 14);
    const trayH = HOME_TRAY_H;
    this._topY = h - trayH - safeBot;
    this.position.set(0, this._topY);

    // ── 顶部操作浮钮栏（贴托盘顶缘外探：左清空 / 中家居铺 / 右完成）──────────
    const barY = -56;
    const clearBtn = makeSlicedButton({
      label: Date.now() - this._clearArmedAt < 2600 ? '再点确认清空' : '全部收起',
      width: 156,
      height: 48,
      skin: Date.now() - this._clearArmedAt < 2600 ? 'terracotta' : 'wood',
      textColor: 0xFFF6E2,
      fontSize: 20,
      onReady,
    });
    clearBtn.position.set(18, barY);
    clearBtn.on('pointertap', (e) => {
      e.stopPropagation();
      const now = Date.now();
      if (now - this._clearArmedAt < 2600) {
        this._clearArmedAt = 0;
        this._cb.onClearAll();
      } else {
        this._clearArmedAt = now;
        AudioManager.play('ui_click');
        this.refresh(onReady);
      }
    });
    this.addChild(clearBtn);

    const shopBtn = makeSlicedButton({
      label: '去家居铺',
      width: 148,
      height: 48,
      skin: 'olive',
      textColor: 0xFFF9EC,
      fontSize: 20,
      onReady,
    });
    shopBtn.position.set(Math.round((w - 148) / 2), barY);
    shopBtn.on('pointertap', (e) => {
      e.stopPropagation();
      this._cb.onOpenShop();
    });
    this.addChild(shopBtn);

    const doneBtn = makeSlicedButton({
      label: '完成装修',
      width: 164,
      height: 48,
      skin: 'gold',
      textColor: 0x3B1F08,
      fontSize: 22,
      onReady,
    });
    doneBtn.position.set(w - 18 - 164, barY);
    doneBtn.on('pointertap', (e) => {
      e.stopPropagation();
      this._cb.onDone();
    });
    this.addChild(doneBtn);

    // ── 托盘主体壳（胡桃木框 + 宣纸底） ────────────────────────────────────
    const shell = new PIXI.Graphics();
    shell.beginFill(0x160E08, 0.36);
    shell.drawRoundedRect(10, -4, w - 20, trayH + safeBot + 16, 22);
    shell.endFill();
    shell.lineStyle(3, 0x2A2018, 1);
    shell.beginFill(UI_PALETTE.walnutDark, 1);
    shell.drawRoundedRect(10, 0, w - 20, trayH + safeBot + 14, 22);
    shell.endFill();
    shell.lineStyle(1.4, 0xDFB870, 0.85);
    shell.beginFill(0xFAF0DA, 0.99);
    shell.drawRoundedRect(17, 7, w - 34, trayH + safeBot, 16);
    shell.endFill();
    this.addChild(shell);

    // ── 7 分类标签行 ──────────────────────────────────────────────────────
    const tabPadX = 24;
    const tabGap = 6;
    const tabW = Math.floor((w - tabPadX * 2 - tabGap * (HOME_CATEGORY_TABS.length - 1)) / HOME_CATEGORY_TABS.length);
    const tabH = 40;
    const tabY = 16;

    HOME_CATEGORY_TABS.forEach((tab, idx) => {
      const tx = tabPadX + idx * (tabW + tabGap);
      const selected = this._activeCat === tab.id;
      const pill = new PIXI.Container();
      pill.position.set(tx, tabY);
      pill.eventMode = 'static';
      pill.cursor = 'pointer';

      const g = new PIXI.Graphics();
      g.lineStyle(selected ? 2.2 : 1.5, selected ? 0x5A3618 : 0xB89B74, 1);
      g.beginFill(selected ? 0x7A4B24 : 0xEFE1C4, 1);
      g.drawRoundedRect(0, 0, tabW, tabH, 10);
      g.endFill();
      pill.addChild(g);

      const lbl = makeText('caption', tab.label, selected ? 0xFFF6E2 : SCENE_INK.soft, {
        size: 19,
        fontWeight: '700',
      });
      lbl.anchor.set(0.5);
      fitTextWidth(lbl, tabW - 8);
      lbl.position.set(tabW / 2, tabH / 2);
      pill.addChild(lbl);

      bindUiClick(pill);
      pill.on('pointertap', (e) => {
        e.stopPropagation();
        if (this._activeCat === tab.id) return;
        this._activeCat = tab.id;
        this._scrollX = 0;
        this.refresh(onReady);
      });
      this.addChild(pill);
    });

    // ── 横向滑动已购家具列表 ──────────────────────────────────────────────
    const save = KitchenManager.save;
    const ownedList: HomeFurnDef[] = HOME_FURN_CATALOG.filter((f) => {
      if (homeOwnedCount(save, f.id) <= 0) return false;
      if (this._activeCat !== 'all' && f.category !== this._activeCat) return false;
      return true;
    }).sort((a, b) => {
      const avA = homeAvailableCount(save, a.id) > 0 ? 1 : 0;
      const avB = homeAvailableCount(save, b.id) > 0 ? 1 : 0;
      if (avA !== avB) return avB - avA;
      return a.price - b.price;
    });

    // 仓库未摆家具按需懒加载：图就绪后仅局部刷新托盘，绝不阻塞进家园过场、也不触发全屋重排
    if (ownedList.length > 0) {
      watchTextures(ownedList.map((f) => f.assetPath), () => {
        if (this.visible && !this.destroyed) this.refresh(onReady);
      });
    }

    const listX = 24;
    const listY = 66;
    const listW = w - 48;
    const listH = trayH - listY - 34;

    if (ownedList.length === 0) {
      const emptyMsg = this._activeCat === 'all'
        ? '仓库里还没有家具～点上方「去家居铺」买几件装扮橡树小屋吧！'
        : '这个分类下还没有家具，去今日家居铺逛逛看吧～';
      const emptyTxt = makeText('body', emptyMsg, SCENE_INK.muted, {
        size: 21,
        wordWrap: true,
        wordWrapWidth: listW - 40,
        align: 'center',
      });
      emptyTxt.anchor.set(0.5);
      emptyTxt.position.set(w / 2, listY + listH / 2);
      this.addChild(emptyTxt);
    } else {
      const clip = new PIXI.Graphics();
      clip.beginFill(0xffffff);
      clip.drawRoundedRect(listX, listY, listW, listH + 8, 12);
      clip.endFill();
      this.addChild(clip);

      const content = new PIXI.Container();
      content.position.set(listX, listY);
      content.mask = clip;
      this.addChild(content);
      this._listContent = content;

      const cardW = 148;
      const cardH = listH - 4;
      const gap = 12;
      const totalW = ownedList.length * (cardW + gap) - gap;
      this._maxScrollX = Math.max(0, totalW - listW + 12);
      this._scrollX = Math.max(0, Math.min(this._maxScrollX, this._scrollX));
      content.x = listX - this._scrollX;

      ownedList.forEach((furn, idx) => {
        const cx = idx * (cardW + gap);
        const owned = homeOwnedCount(save, furn.id);
        const avail = homeAvailableCount(save, furn.id);
        const card = this._buildFurnCard(furn, cardW, cardH, owned, avail);
        card.position.set(cx, 2);
        content.addChild(card);
      });
    }

    // 底部轻操作提示
    const hint = makeText('caption', '轻点卡片或向上拖出摆放 · 拖回此处松手收起', SCENE_INK.muted, {
      size: 16,
      fontWeight: '700',
    });
    hint.anchor.set(0.5, 1);
    hint.position.set(w / 2, trayH - 6);
    this.addChild(hint);

    // 拖回托盘收起高亮遮罩
    const hover = new PIXI.Container();
    hover.visible = false;
    hover.eventMode = 'none';
    const hBg = new PIXI.Graphics();
    hBg.lineStyle(3, 0xC84B32, 0.95);
    hBg.beginFill(0xC84B32, 0.18);
    hBg.drawRoundedRect(17, 7, w - 34, trayH - 8, 16);
    hBg.endFill();
    hover.addChild(hBg);
    const hTxt = makeText('display', '松手将家具收进仓库', 0x8F2414, {
      size: 28,
      stroke: 0xFFF8EC,
      strokeWidth: 5,
    });
    hTxt.anchor.set(0.5);
    hTxt.position.set(w / 2, trayH / 2);
    hover.addChild(hTxt);
    this._hoverMask = hover;
    this._hoverLabel = hTxt;
    this.addChild(hover);
  }

  private _buildFurnCard(
    furn: HomeFurnDef,
    w: number,
    h: number,
    owned: number,
    avail: number,
  ): PIXI.Container {
    const card = new PIXI.Container();
    const usable = avail > 0;

    const bg = new PIXI.Graphics();
    bg.lineStyle(2, usable ? 0x9C7242 : 0xC6B49A, 0.95);
    bg.beginFill(usable ? 0xFFFDF6 : 0xEFE7D8, 1);
    bg.drawRoundedRect(0, 0, w, h, 14);
    bg.endFill();
    card.addChild(bg);

    const tex = homeFurnPreviewTexture(furn);
    if (isTextureReady(tex)) {
      const sp = new PIXI.Sprite(tex);
      sp.anchor.set(0.5);
      fitSpriteInBox(sp, w - 24, h - 62);
      sp.position.set(w / 2, Math.round((h - 40) / 2) + 4);
      sp.alpha = usable ? 1 : 0.45;
      sp.eventMode = 'none';
      card.addChild(sp);
    }

    // 右上角数量徽章（清晰支持同款多件！）
    const badgeStr = usable
      ? (owned > 1 ? `余${avail}/${owned}` : `余1`)
      : `已摆完`;
    const bTxt = makeText('caption', badgeStr, usable ? 0xFFF8EC : SCENE_INK.muted, {
      size: 14,
      fontWeight: '700',
    });
    const bw = Math.max(44, Math.ceil(bTxt.width) + 12);
    const bh = 22;
    const bBg = new PIXI.Graphics();
    bBg.beginFill(usable ? 0x4A7C3A : 0xD8CCB6, 0.95);
    bBg.drawRoundedRect(w - bw - 6, 6, bw, bh, 8);
    bBg.endFill();
    card.addChild(bBg);
    bTxt.anchor.set(0.5);
    bTxt.position.set(w - bw / 2 - 6, 6 + bh / 2);
    card.addChild(bTxt);

    // 夜景发光小标
    if (furn.light) {
      const lTag = makeText('caption', '光', 0xFFF6D6, { size: 13, fontWeight: '700' });
      const lg = new PIXI.Graphics();
      lg.beginFill(0xC97D1A, 0.92);
      lg.drawCircle(18, 17, 11);
      lg.endFill();
      card.addChild(lg);
      lTag.anchor.set(0.5);
      lTag.position.set(18, 17);
      card.addChild(lTag);
    }

    const name = makeText('caption', furn.name, usable ? SCENE_INK.ink : SCENE_INK.muted, {
      size: 17,
      fontWeight: '700',
    });
    name.anchor.set(0.5, 1);
    fitTextWidth(name, w - 12);
    name.position.set(w / 2, h - 8);
    card.addChild(name);

    card.eventMode = 'static';
    card.cursor = usable ? 'pointer' : 'default';
    card.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
      const pt = federatedToDesign(e);
      this._gesture = {
        furnId: furn.id,
        available: avail,
        startX: pt.x,
        startY: pt.y,
        startScrollX: this._scrollX,
        mode: 'pending',
      };
    });
    return card;
  }

  private _onGestureMove(pt: DesignPoint): void {
    const g = this._gesture;
    if (!g) return;
    const dx = pt.x - g.startX;
    const dy = pt.y - g.startY;

    if (g.mode === 'pending') {
      if (Math.hypot(dx, dy) < 10) return;
      // 向上拉出 → 直接拖家具进房间；横向滑动 → 滚托盘列表
      if (dy < -14 && Math.abs(dy) > Math.abs(dx) * 0.85 && g.available > 0) {
        g.mode = 'pullout';
        this._gesture = null;
        this._cb.onPullOutDrag(g.furnId, pt);
        return;
      }
      g.mode = 'scroll';
    }

    if (g.mode === 'scroll' && this._listContent) {
      this._scrollX = Math.max(0, Math.min(this._maxScrollX, g.startScrollX - dx));
      this._listContent.x = 24 - this._scrollX;
    }
  }

  private _onGestureUp(_pt: DesignPoint): void {
    const g = this._gesture;
    if (!g) return;
    this._gesture = null;
    if (g.mode === 'pending') {
      if (g.available > 0) {
        this._cb.onTapPlace(g.furnId);
      } else {
        AudioManager.play('ui_deny');
      }
    }
  }
}
