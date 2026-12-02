import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { EventBus } from '@/core/EventBus';
import { Platform } from '@/core/PlatformService';
import { destroyDisplayChildren } from '@/utils/destroy';
import { EV } from '@/config/events';
import { RunManager, type OutingLoot } from '@/managers/RunManager';
import {
  basketZoneStats,
  diagnoseCannotPlace,
  diagnoseCellBlock,
  displayName,
  footprint,
  getItem,
  itemVisualTier,
  occupiedCells,
  packStagingLayout,
  previewDrop,
  rarityStyleOf,
  rarityTierLabel,
  repackBasketWithStaging,
  tryAutoPackBasket,
  basketCellKind,
  type BasketItem,
  type DropPreview,
  type Quality,
  type Rarity,
  type RarityTier,
} from '@/sim';
import { inspectFromFood, makeItemInspectCard } from './ItemInspectCard';
import { TutorialOverlay, worldRectToStage, type SpotlightRect } from './TutorialOverlay';
import { TutorialManager, TutorialStep } from '@/managers/TutorialManager';
import { TutorialGuard } from '@/systems/TutorialGuard';
import {
  P0_ART,
  UI_KIT,
  attachSpriteContour,
  drawItemSlotBox,
  drawRarityFrame,
  fillRect,
  fitTextWidth,
  makeCloseButton,
  makeSlicedButton,
  makeText,
} from '@/utils/ui';
import { VerticalScroller } from '@/utils/scroll';
import { fitSpriteInBox, gameTexture, isTextureReady, itemLookTexture, watchTextures } from '@/utils/assets';
import { basketPanelPaths } from '@/utils/panelAssets';
import { SCENE_INK, drawPlaqueTitle, sceneArtPaths, sceneSprite } from './scenePanel';

const BG = 'subpkg_kitchen/ui_basket_panel.png';
const INK = SCENE_INK.ink;
const OK = 0x5C8A3A;
const SWAP = 0xC48A22;
const BAD = 0xB04A3A;

const STAGE_BOX = { x: 0.095, y: 0.068, w: 0.81, h: 0.224 };
const INFO_BAR = { x: 0.095, y: 0.338, w: 0.81, h: 0.048 };
const CAVITY = { x: 0.095, y: 0.388, w: 0.81, h: 0.442 };
const FOOTER = { y: 0.844, h: 0.112 };

type DragFrom = 'basket' | 'stage';

export class BasketPanel extends PIXI.Container {
  _isOpen = false;
  placingUid: string | null = null;
  selectedUid: string | null = null;
  private _inspectUid: string | null = null;
  private _rot: 0 | 1 = 0;
  private _root = new PIXI.Container();
  private _ghost = new PIXI.Graphics();
  private _float = new PIXI.Container();
  private _unsub: (() => void) | null = null;
  private _grid = { x: 0, y: 0, cell: 56, cols: 6, rows: 5 };
  private _closeBtn: PIXI.Container | null = null;
  private _closeRect = { x: 0, y: 0, w: 0, h: 0 };
  private _stageRect = { x: 0, y: 0, w: 0, h: 0 };
  private _scroller: VerticalScroller;
  private _stageScroller: VerticalScroller;
  private _unlocking = false;
  private _flexTapAt = 0;
  private _paintQueued = false;
  private _drag: {
    uid: string;
    from: DragFrom;
    rot: 0 | 1;
    defId: string;
    quality: Quality;
    ox: number;
    oy: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    liftAt: number;
    gx: number;
    gy: number;
    lastCellKey: string;
    preview: DropPreview;
    source: PIXI.Container | null;
  } | null = null;

  constructor() {
    super();
    this.visible = false;
    this.zIndex = 20;
    this.addChild(this._root);
    this.addChild(this._ghost);
    this.addChild(this._float);
    this.eventMode = 'static';
    this.on('globalpointermove', (e) => this._onMove(e.global.x, e.global.y));
    this.on('pointerup', (e) => this._onUp(e.global.x, e.global.y));
    this.on('pointerupoutside', (e) => this._onUp(e.global.x, e.global.y));
    OverlayManager.container.addChild(this);
    this._scroller = new VerticalScroller(this, { visible: () => this._isOpen && !this._drag });
    this._stageScroller = new VerticalScroller(this, { visible: () => this._isOpen && !this._drag });
    EventBus.on(EV.tutorialCloseBasket, () => {
      if (this._isOpen) this.close();
    });
  }

  open(placingUid?: string): void {
    if (!this._isOpen) AudioManager.play('ui_open');
    this.placingUid = placingUid ?? null;
    this.selectedUid = placingUid ?? null;
    this._inspectUid = null;
    this._rot = 0;
    this._drag = null;
    this._unlocking = false;
    this._isOpen = true;
    this.visible = true;
    this._scroller.reset();
    this._scroller.enable();
    this._stageScroller.reset();
    this._stageScroller.enable();
    this.hitArea = new PIXI.Rectangle(0, 0, Game.designWidth, Game.logicHeight);
    OverlayManager.container.on('pointerup', this._boundUp);
    OverlayManager.container.on('pointerupoutside', this._boundUp);
    try { Platform.api?.onTouchMove?.(this._onWxMove); } catch (_) {}
    try { Platform.api?.onTouchEnd?.(this._onWxEnd); } catch (_) {}
    try { Platform.api?.onTouchCancel?.(this._onWxEnd); } catch (_) {}
    this.relayout();
    this._unsub?.();
    const handler = () => {
      if (this._drag) return;
      this.relayout();
    };
    EventBus.on(EV.basketChanged, handler);
    this._unsub = () => EventBus.off(EV.basketChanged, handler);
    OverlayManager.bringToFront();
    TutorialOverlay.register('basket', () => this.tutorialRect());
    this._warm();
  }

  close(silent = false): void {
    if (!silent && TutorialGuard.block('closeBasket')) return;
    if (this._isOpen && !silent) AudioManager.play('ui_close');
    if (!silent) TutorialManager.advanceIf(TutorialStep.CLOSE_BASKET);
    TutorialOverlay.unregister('basket');
    this._isOpen = false;
    TutorialOverlay.refresh();
    this.visible = false;
    this.placingUid = null;
    this._inspectUid = null;
    this._drag = null;
    this._unlocking = false;
    destroyDisplayChildren(this._float);
    destroyDisplayChildren(this._root);
    this._ghost.clear();
    this._scroller.disable();
    this._scroller.clear();
    this._stageScroller.disable();
    this._stageScroller.clear();
    this._unsub?.();
    this._unsub = null;
    OverlayManager.container.off('pointerup', this._boundUp);
    OverlayManager.container.off('pointerupoutside', this._boundUp);
    try { Platform.api?.offTouchMove?.(this._onWxMove); } catch (_) {}
    try { Platform.api?.offTouchEnd?.(this._onWxEnd); } catch (_) {}
    try { Platform.api?.offTouchCancel?.(this._onWxEnd); } catch (_) {}
  }

  tutorialRect(): SpotlightRect | null {
    if (!this._isOpen || !TutorialManager.isActive) return null;
    if (TutorialManager.isStep(TutorialStep.BASKET_DRY)) return this._zoneRect('dry');
    if (TutorialManager.isStep(TutorialStep.BASKET_WET)) return this._zoneRect('wet');
    if (TutorialManager.isStep(TutorialStep.CLOSE_BASKET)) return worldRectToStage(this, this._closeLocal(), 6);
    return null;
  }

  private _closeLocal(): { x: number; y: number; w: number; h: number } {
    if (this._closeRect.w > 0 && this._closeRect.h > 0) return this._closeRect;
    if (this._closeBtn && !this._closeBtn.destroyed) {
      const b = this._closeBtn.getBounds();
      const tl = this.toLocal({ x: b.x, y: b.y });
      return { x: tl.x, y: tl.y, w: b.width, h: b.height };
    }
    return { x: 0, y: 0, w: 0, h: 0 };
  }

  private _zoneRect(kind: 'dry' | 'wet'): SpotlightRect | null {
    const basket = RunManager.basket;
    let minX = 99;
    let minY = 99;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < basket.rows; y++) {
      for (let x = 0; x < basket.cols; x++) {
        if (basketCellKind(basket, x, y) !== kind) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    if (maxX < 0) return null;
    const { x, cell } = this._grid;
    return worldRectToStage(this, {
      x: x + minX * cell,
      y: this._gridTop() + minY * cell,
      w: (maxX - minX + 1) * cell,
      h: (maxY - minY + 1) * cell,
    }, 8);
  }

  private _warm(): void {
    const ids = [
      ...RunManager.basket.items.map((it) => it.defId),
      ...RunManager.stagingItems().map((it) => it.defId),
    ];
    watchTextures(
      [
        ...basketPanelPaths(ids),
        ...sceneArtPaths(),
        UI_KIT.closeRound,
        UI_KIT.btnOlive,
        UI_KIT.btnGold,
        P0_ART.adClapper,
      ],
      this._scheduleRelayout,
    );
  }

  private _scheduleRelayout = (): void => {
    if (!this._isOpen || this._drag || this._paintQueued) return;
    this._paintQueued = true;
    const later = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (cb: () => void) => setTimeout(cb, 0);
    later(() => {
      this._paintQueued = false;
      if (this._isOpen && !this._drag) this.relayout();
    });
  };

  relayout(): void {
    this._warm();
    this._closeBtn = null;
    destroyDisplayChildren(this._root);
    if (!this._drag) destroyDisplayChildren(this._float);
    const w = Game.designWidth;
    const h = Game.logicHeight;
    const dim = new PIXI.Graphics();
    fillRect(dim, 0, 0, w, h, 0x160E08);
    dim.alpha = 0.64;
    dim.eventMode = 'static';
    dim.on('pointertap', () => {
      if (!this._inspectUid && !this._drag) this.close();
    });
    this._root.addChild(dim);

    const box = this._shellBox(w, h);
    const shell = new PIXI.Container();
    shell.position.set(box.x, box.y);
    shell.eventMode = 'static';
    shell.hitArea = new PIXI.Rectangle(0, -96, box.w, box.h + 104);
    shell.on('pointertap', (e) => e.stopPropagation());
    this._root.addChild(shell);
    this._paintBg(shell, box.w, box.h);

    // 顶部悬挂木牌标题（上提至 -92，底边落在顶横梁上，绝不遮挡暂存木案文字）+ 关闭圆钮
    const plaqueW = Math.min(292, Math.round(box.w * 0.43));
    drawPlaqueTitle(shell, '竹编菜篮', box.w / 2, -92, plaqueW);

    const topClose = makeCloseButton({
      size: 56,
      silent: true,
      onReady: this._scheduleRelayout,
      onTap: () => this.close(),
    });
    topClose.position.set(box.w - 48, -22);
    shell.addChild(topClose);

    const basket = RunManager.basket;
    const cav = {
      x: box.w * CAVITY.x,
      y: box.h * CAVITY.y,
      w: box.w * CAVITY.w,
      h: box.h * CAVITY.h,
    };
    const pad = 6;
    const cell = Math.max(28, Math.min(78, Math.floor((cav.w - pad * 2) / Math.max(1, basket.cols))));

    const staging = RunManager.stagingItems();
    const stage = {
      x: box.w * STAGE_BOX.x,
      y: box.h * STAGE_BOX.y,
      w: box.w * STAGE_BOX.w,
      h: box.h * STAGE_BOX.h,
    };
    this._stageRect = { x: box.x + stage.x, y: box.y + stage.y, w: stage.w, h: stage.h };
    this._drawStage(shell, box, stage, staging, cell, basket.cols);

    this._drawInfoStrip(shell, box);
    this._drawGrid(shell, box, cav, cell);

    // 底部操作按钮：一键码齐 / 旋转 / 丢掉 / 关好
    const fy = box.h * FOOTER.y;
    const fh = box.h * FOOTER.h;
    const btnH = 54;
    const btnY = fy + Math.max(4, (fh - btnH) * 0.24);
    const gap = 9;
    const totalBtnW = box.w * 0.815;
    const tidyW = Math.floor(totalBtnW * 0.28);
    const restW = Math.floor((totalBtnW - tidyW - gap * 3) / 3);
    const bx = Math.round((box.w - (tidyW + restW * 3 + gap * 3)) / 2);

    const hasSel = !!this.selectedUid && !!this._foodByUid(this.selectedUid);
    const canTidyNow = staging.length > 0 || basket.items.length > 1;

    const tidy = makeSlicedButton({
      label: '一键码齐',
      width: tidyW,
      height: btnH,
      skin: staging.length > 0 ? 'gold' : 'cream',
      fontSize: 24,
      onReady: this._scheduleRelayout,
    });
    tidy.alpha = canTidyNow ? 1 : 0.82;
    tidy.position.set(bx, btnY);
    tidy.on('pointertap', () => this._tidyBasket());
    shell.addChild(tidy);

    const rotX = bx + tidyW + gap;
    const rot = makeSlicedButton({
      label: '旋转',
      width: restW,
      height: btnH,
      skin: 'wood',
      fontSize: 25,
      onReady: this._scheduleRelayout,
    });
    rot.alpha = hasSel ? 1 : 0.85;
    rot.position.set(rotX, btnY);
    rot.on('pointertap', () => this._rotate());
    shell.addChild(rot);

    const dropX = rotX + restW + gap;
    const drop = makeSlicedButton({
      label: '丢掉',
      width: restW,
      height: btnH,
      skin: 'cream',
      textColor: SCENE_INK.red,
      fontSize: 25,
      onReady: this._scheduleRelayout,
    });
    drop.alpha = hasSel ? 1 : 0.82;
    drop.position.set(dropX, btnY);
    drop.on('pointertap', () => this._discard());
    shell.addChild(drop);

    const close = makeSlicedButton({
      label: '关好',
      width: restW,
      height: btnH,
      skin: 'olive',
      fontSize: 25,
      onReady: this._scheduleRelayout,
    });
    const closeX = dropX + restW + gap;
    close.position.set(closeX, btnY);
    close.on('pointertap', () => this.close());
    this._closeBtn = close;
    this._closeRect = { x: box.x + closeX, y: box.y + btnY, w: restW, h: btnH };
    shell.addChild(close);

    const inspecting = this._inspectUid ? this._foodByUid(this._inspectUid) : null;
    if (inspecting) {
      const view = inspectFromFood({
        defId: inspecting.defId,
        quality: inspecting.quality,
        inspected: inspecting.inspected,
      });
      if (view) {
        this._root.addChild(makeItemInspectCard({
          view,
          qty: 1,
          actions: false,
          onQty: () => {},
          onClose: () => {
            this._inspectUid = null;
            this.relayout();
          },
          onReady: this._scheduleRelayout,
        }));
      }
    }
    TutorialOverlay.refresh();
  }

  /** 竹篮中梁上的干湿分区余量指示 + 大字已选尺寸提示 */
  private _drawInfoStrip(shell: PIXI.Container, box: { x: number; y: number; w: number; h: number }): void {
    const basket = RunManager.basket;
    const stats = basketZoneStats(basket);
    const totalCells = stats.wetTotal + stats.dryTotal + stats.flexTotal;
    const usedCells = stats.wetUsed + stats.dryUsed + stats.flexUsed;

    const ix = box.w * INFO_BAR.x;
    const iy = box.h * INFO_BAR.y;
    const iw = box.w * INFO_BAR.w;
    const ih = box.h * INFO_BAR.h;
    const cy = iy + ih / 2;

    // 宣纸衬条贴在竹编顶沿，墨字直接书写其上，不套生硬黑框
    const strip = new PIXI.Graphics();
    strip.lineStyle(1.8, 0x8F6B43, 0.85);
    strip.beginFill(0xFAF0DC, 0.94);
    strip.drawRoundedRect(ix + 2, iy + 2, iw - 4, ih - 4, 10);
    strip.endFill();
    shell.addChild(strip);

    const selFood = this.selectedUid ? this._foodByUid(this.selectedUid) : null;
    if (selFood) {
      const def = getItem(selFood.defId);
      const selInBasket = basket.items.find((it) => it.uid === this.selectedUid);
      const { w: fw, h: fh } = footprint(def, selInBasket?.rot ?? this._rot);
      const name = displayName(selFood.defId, selFood.inspected, selFood.quality);
      const zoneTxt = def.zone === 'wet' ? '湿货' : '干货';
      const rotten = selFood.quality === 'rotten';
      const tier: RarityTier = rotten ? 'common' : itemVisualTier(selFood.defId, selFood.quality);
      const style = rarityStyleOf(tier);
      const tierTagTxt = rotten ? '[蔫货]' : `[${rarityTierLabel(tier)}]`;

      const tagColor = rotten ? SCENE_INK.muted : style.ink;
      const tierTag = makeText('caption', tierTagTxt, tagColor, { size: 21, fontWeight: '700' });
      const tagW = Math.ceil(tierTag.width) + 14;
      const tagH = 30;
      const tagBg = new PIXI.Graphics();
      tagBg.lineStyle(1.6, rotten ? 0xA48C72 : style.frame, 0.92);
      tagBg.beginFill(rotten ? 0xEBE1D3 : (tier === 'common' ? 0xF3E6CF : style.glow), tier === 'common' || rotten ? 0.9 : 0.2);
      tagBg.drawRoundedRect(ix + 10, cy - tagH / 2, tagW, tagH, 7);
      tagBg.endFill();
      shell.addChild(tagBg);

      tierTag.anchor.set(0.5);
      tierTag.position.set(ix + 10 + tagW / 2, cy - 0.5);
      shell.addChild(tierTag);

      const selColor = rotten ? SCENE_INK.muted : (tier === 'common' ? INK : style.ink);
      const selLabel = makeText('body', `${name}（${zoneTxt} · ${fw}×${fh}）`, selColor, { size: 22 });
      selLabel.anchor.set(0, 0.5);
      const labelLeft = ix + 10 + tagW + 7;
      selLabel.position.set(labelLeft, cy);
      fitTextWidth(selLabel, Math.max(96, ix + iw - 208 - labelLeft));
      shell.addChild(selLabel);

      const wetFull = stats.wetUsed >= stats.wetTotal && stats.flexUsed >= stats.flexTotal;
      const zoneSummary = makeText(
        'number',
        `湿${stats.wetUsed}/${stats.wetTotal} · 干${stats.dryUsed}/${stats.dryTotal}${stats.flexTotal > 0 ? ` · 通${stats.flexUsed}/${stats.flexTotal}` : ''}`,
        def.zone === 'wet' && wetFull ? SCENE_INK.red : SCENE_INK.gold,
        { size: 21 },
      );
      zoneSummary.anchor.set(1, 0.5);
      zoneSummary.position.set(ix + iw - 12, cy);
      fitTextWidth(zoneSummary, 196);
      shell.addChild(zoneSummary);
      return;
    }

    const sw = new PIXI.Graphics();
    // 湿格色点
    sw.lineStyle(1.5, 0x3A6A72, 1);
    sw.beginFill(0xA6C6C4, 1);
    sw.drawRoundedRect(ix + 12, cy - 9, 17, 17, 4);
    sw.endFill();
    // 干格色点
    sw.lineStyle(1.5, 0x7A5E3A, 1);
    sw.beginFill(0xDFCFAF, 1);
    sw.drawRoundedRect(ix + 158, cy - 9, 17, 17, 4);
    sw.endFill();
    shell.addChild(sw);

    const wetFull = stats.wetUsed >= stats.wetTotal && stats.flexUsed >= stats.flexTotal;
    const wetT = makeText(
      'caption',
      `湿区 ${stats.wetUsed}/${stats.wetTotal}`,
      wetFull ? SCENE_INK.red : 0x2F5C63,
      { size: 21, fontWeight: '700' },
    );
    wetT.anchor.set(0, 0.5);
    wetT.position.set(ix + 34, cy);
    const dryT = makeText(
      'caption',
      `干区 ${stats.dryUsed}/${stats.dryTotal}${stats.flexTotal > 0 ? ` +通${stats.flexTotal - stats.flexUsed}` : ''}`,
      SCENE_INK.soft,
      { size: 21, fontWeight: '700' },
    );
    dryT.anchor.set(0, 0.5);
    dryT.position.set(ix + 180, cy);
    shell.addChild(wetT, dryT);

    const full = usedCells >= totalCells && totalCells > 0;
    const capT = makeText(
      'number',
      `总 ${usedCells}/${totalCells}`,
      full ? SCENE_INK.red : SCENE_INK.gold,
      { size: 23 },
    );
    capT.anchor.set(1, 0.5);
    capT.position.set(ix + iw - 12, cy);
    shell.addChild(capT);
  }

  private _foodByUid(uid: string): { defId: string; quality: Quality; inspected: boolean } | null {
    const staged = RunManager.stagingItems().find((it) => it.uid === uid);
    if (staged) return staged;
    return RunManager.basket.items.find((it) => it.uid === uid) ?? null;
  }

  private _shellBox(screenW: number, screenH: number): { x: number; y: number; w: number; h: number } {
    const tex = gameTexture(BG);
    const marginX = 10;
    const top = Game.safeTop + 88;
    const bottom = Math.max(10, Game.safeBottom + 6);
    const maxW = screenW - marginX * 2;
    const maxH = screenH - top - bottom;
    const tw = isTextureReady(tex) ? tex.width : 800;
    const th = isTextureReady(tex) ? tex.height : 1200;
    const scale = Math.min(maxW / tw, maxH / th);
    const w = tw * scale;
    const h = th * scale;
    return { x: (screenW - w) / 2, y: top + (maxH - h) / 2, w, h };
  }

  private _paintBg(host: PIXI.Container, width: number, height: number): void {
    const shadow = new PIXI.Graphics();
    shadow.beginFill(0x0E0804, 0.42);
    shadow.drawRoundedRect(6, 12, width - 12, height - 4, 30);
    shadow.endFill();
    host.addChild(shadow);

    const tex = gameTexture(BG);
    if (isTextureReady(tex)) {
      const sp = new PIXI.Sprite(tex);
      sp.width = width;
      sp.height = height;
      sp.eventMode = 'none';
      host.addChild(sp);
      return;
    }
    const g = new PIXI.Graphics();
    g.lineStyle(4, INK, 1);
    g.beginFill(0xC4A574);
    g.drawRoundedRect(0, 0, width, height, 28);
    g.endFill();
    host.addChild(g);
  }

  private _drawStage(
    shell: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    stage: { x: number; y: number; w: number; h: number },
    items: OutingLoot[],
    cell: number,
    cols: number,
  ): void {
    const pad = 4;
    let hintText = '暂存木案（篮满装不下的菜暂放这儿）';
    let hintColor: number = SCENE_INK.soft;
    if (items.length > 0) {
      const focusItem = items.find((it) => it.uid === (this.selectedUid ?? this.placingUid)) ?? items[0];
      const canAutoFit = !!tryAutoPackBasket(RunManager.basket, focusItem);
      if (canAutoFit) {
        hintText = `待装 ${items.length} 件 · 点下方「一键码齐」可自动腾挪入篮！`;
        hintColor = SCENE_INK.green;
      } else {
        hintText = diagnoseCannotPlace(RunManager.basket, focusItem.defId);
        hintColor = SCENE_INK.red;
      }
    }
    const cap = makeText('caption', hintText, hintColor, {
      size: 22,
      fontWeight: '700',
      stroke: 0xFFF8EA,
      strokeWidth: 4,
    });
    cap.anchor.set(0.5, 0);
    cap.position.set(stage.x + stage.w / 2, stage.y + 4);
    fitTextWidth(cap, stage.w - 16);
    shell.addChild(cap);

    const capH = Math.ceil(cap.height) + 8;
    const stageCell = Math.max(
      24,
      Math.min(
        cell,
        Math.floor((stage.w - pad * 2) / Math.max(1, cols)),
        Math.floor((stage.h - capH - pad) / 2.6),
      ),
    );
    const layout = packStagingLayout(items, cols);
    const rows = layout.rows;
    const gridW = cols * stageCell;
    const gridH = rows * stageCell;
    const gridX = stage.x + (stage.w - gridW) / 2;
    const gridY = stage.y + capH;

    const viewport = new PIXI.Container();
    const mask = new PIXI.Graphics();
    mask.beginFill(0xffffff);
    mask.drawRoundedRect(stage.x, stage.y + capH - 2, stage.w, Math.max(20, stage.h - capH + 2), 10);
    mask.endFill();
    mask.eventMode = 'none';
    viewport.mask = mask;
    shell.addChild(mask);
    shell.addChild(viewport);

    const content = new PIXI.Container();
    viewport.addChild(content);

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const g = new PIXI.Graphics();
        drawItemSlotBox(g, gridX + x * stageCell, gridY + y * stageCell, stageCell - 3, stageCell - 3, {
          radius: 8,
          empty: true,
        });
        g.eventMode = 'none';
        content.addChild(g);
      }
    }

    const byUid = new Map(items.map((it) => [it.uid, it]));
    for (const slot of layout.slots) {
      if (this._drag?.uid === slot.uid) continue;
      const it = byUid.get(slot.uid);
      if (!it) continue;
      const { w: fw, h: fh } = footprint(getItem(it.defId), slot.rot);
      content.addChild(this._itemTile({
        uid: it.uid,
        defId: it.defId,
        quality: it.quality,
        rarity: getItem(it.defId).rarity,
        from: 'stage',
        x: gridX + slot.x * stageCell,
        y: gridY + slot.y * stageCell,
        w: fw * stageCell - 3,
        h: fh * stageCell - 3,
        rot: slot.rot,
      }));
    }

    this._stageScroller.attach({
      content,
      maxScroll: Math.max(0, gridH - (stage.h - capH - pad)),
      baseY: 0,
      hit: { x: box.x + stage.x, y: box.y + stage.y, w: stage.w, h: stage.h },
    });
  }

  private _drawGrid(
    shell: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    cav: { x: number; y: number; w: number; h: number },
    cell: number,
  ): void {
    const basket = RunManager.basket;
    const pad = 6;
    const gridW = basket.cols * cell;
    const gridH = basket.rows * cell;
    const gridX = cav.x + (cav.w - gridW) / 2;
    const gridY = cav.y + pad;
    this._grid = { x: box.x + gridX, y: box.y + gridY, cell, cols: basket.cols, rows: basket.rows };

    const viewport = new PIXI.Container();
    const mask = new PIXI.Graphics();
    mask.beginFill(0xffffff);
    mask.drawRoundedRect(cav.x, cav.y, cav.w, cav.h, 12);
    mask.endFill();
    mask.eventMode = 'none';
    viewport.mask = mask;
    shell.addChild(mask);
    shell.addChild(viewport);

    const padHit = new PIXI.Graphics();
    padHit.beginFill(0x000000, 0.001);
    padHit.drawRect(cav.x, cav.y, cav.w, cav.h);
    padHit.endFill();
    padHit.eventMode = 'none';
    viewport.addChild(padHit);

    const content = new PIXI.Container();
    viewport.addChild(content);

    for (let y = 0; y < basket.rows; y++) {
      for (let x = 0; x < basket.cols; x++) {
        const kind = basketCellKind(basket, x, y);
        if (kind === 'none') continue;
        const g = new PIXI.Graphics();
        drawItemSlotBox(g, gridX + x * cell, gridY + y * cell, cell - 3, cell - 3, {
          radius: 9,
          empty: true,
          zoneTone: kind === 'wet' ? 'wet' : kind === 'flex' ? 'flex' : 'dry',
        });
        g.eventMode = 'none';
        content.addChild(g);
      }
    }

    if (!basket.flexUnlocked) {
      content.addChild(this._flexUnlockBtn(gridX, gridY, gridW, cell));
    }

    for (const item of basket.items) {
      if (this._drag?.uid === item.uid) continue;
      content.addChild(this._basketTile(item, gridX, gridY, cell));
    }

    this._scroller.attach({
      content,
      maxScroll: Math.max(0, gridH - (cav.h - pad)),
      baseY: 0,
      hit: { x: box.x + cav.x, y: box.y + cav.y, w: cav.w, h: cav.h },
    });
  }

  private _flexUnlockBtn(gridX: number, gridY: number, gridW: number, cell: number): PIXI.Container {
    const root = new PIXI.Container();
    const w = gridW - 3;
    const h = cell - 3;
    const btnH = Math.min(58, Math.max(44, h - 4));
    const btnW = Math.max(180, w - 6);
    const btn = makeSlicedButton({
      label: '',
      width: btnW,
      height: btnH,
      skin: 'gold',
      onReady: this._scheduleRelayout,
    });

    const row = new PIXI.Container();
    row.eventMode = 'none';
    let rx = 0;
    const clap = sceneSprite(P0_ART.adClapper, 30, 30);
    if (clap) {
      clap.anchor.set(0, 0.5);
      clap.position.set(0, 0);
      row.addChild(clap);
      rx += 36;
    }
    const title = makeText('body', '添一层竹屉 · 干湿通放', INK, {
      size: 23,
      fontWeight: '700',
      stroke: 0xFFF5D4,
      strokeWidth: 3,
    });
    title.anchor.set(0, 0.5);
    title.position.set(rx, 0);
    row.addChild(title);
    const totalW = rx + title.width;
    if (totalW > btnW - 24) row.scale.set((btnW - 24) / totalW);
    const scaledW = totalW * row.scale.x;
    row.position.set(Math.round((btnW - scaledW) / 2), Math.round(btnH / 2 - 1));
    btn.addChild(row);

    btn.position.set((w - btnW) / 2, (h - btnH) / 2);
    btn.eventMode = 'none';
    root.addChild(btn);
    root.position.set(gridX, gridY);
    root.eventMode = 'static';
    root.cursor = 'pointer';
    root.hitArea = new PIXI.Rectangle(0, 0, w, h);
    let downX = 0;
    let downY = 0;
    let armed = false;
    root.on('pointerdown', (e) => {
      if (this._drag) return;
      downX = e.global.x;
      downY = e.global.y;
      armed = true;
    });
    root.on('pointertap', (e) => {
      if (!armed) return;
      armed = false;
      if (this._drag || this._scroller.moved) return;
      if (Math.hypot(e.global.x - downX, e.global.y - downY) > 14) return;
      e.stopPropagation();
      this._onFlexTap();
    });
    return root;
  }

  private _onFlexTap(): void {
    const now = Date.now();
    if (now - this._flexTapAt < 280) return;
    this._flexTapAt = now;
    AudioManager.play('ui_click');
    this._watchFlexAd();
  }

  private _watchFlexAd(): void {
    if (this._unlocking || RunManager.basket.flexUnlocked) return;
    this._unlocking = true;
    Platform.showRewardedVideo('basket', () => {
      this._unlocking = false;
      if (!RunManager.unlockBasketFlex()) return;
      AudioManager.play('ui_open');
      Platform.showToast('多了一层竹屉，干湿都能放！', 'success');
    }, () => {
      this._unlocking = false;
    });
  }

  private _drawGhost(): void {
    this._ghost.clear();
    const drag = this._drag;
    if (!drag?.moved) return;
    const def = getItem(drag.defId);
    const { w: fw, h: fh } = footprint(def, drag.rot);
    const { x, cell } = this._grid;
    const tone = drag.preview === 'empty' ? OK : drag.preview === 'swap' ? SWAP : BAD;
    const line = drag.preview === 'empty' ? 0x8FCB6B : drag.preview === 'swap' ? 0xE0A100 : 0xE07A5F;
    this._ghost.beginFill(tone, 0.38);
    this._ghost.lineStyle(3, line, 0.95);
    this._ghost.drawRoundedRect(x + drag.gx * cell, this._gridTop() + drag.gy * cell, fw * cell - 3, fh * cell - 3, 9);
    this._ghost.endFill();
  }

  private _itemTile(opts: {
    uid: string;
    defId: string;
    quality: Quality;
    rarity: Rarity;
    from: DragFrom;
    x: number;
    y: number;
    w: number;
    h: number;
    rot?: 0 | 1;
  }): PIXI.Container {
    const root = new PIXI.Container();
    const on = opts.uid === this.selectedUid;
    const rotten = opts.quality === 'rotten';
    const tier: RarityTier = rotten ? 'common' : itemVisualTier(opts.defId, opts.quality);
    const bg = new PIXI.Graphics();
    this._paintItemCell(bg, opts.w, opts.h, tier, on, rotten);
    root.addChild(bg);

    const look = rotten ? 'rotten' : 'clean';
    const tex = itemLookTexture(opts.defId, look);
    if (isTextureReady(tex)) {
      const icon = new PIXI.Sprite(tex);
      fitSpriteInBox(icon, opts.w - 8, opts.h - 8);
      icon.anchor.set(0.5);
      icon.position.set(opts.w / 2, opts.h / 2);
      icon.eventMode = 'none';
      root.addChild(icon);
      if (!rotten) {
        attachSpriteContour(root, icon, tier, { selected: on, thicknessScale: 0.88 });
      }
    }
    root.position.set(opts.x, opts.y);
    this._bindDrag(root, opts.uid, opts.defId, opts.quality, opts.from, opts.w, opts.h, opts.rot);
    return root;
  }

  private _paintItemCell(
    g: PIXI.Graphics,
    w: number,
    h: number,
    tier: RarityTier,
    selected: boolean,
    rotten = false,
  ): void {
    const baseRarity: Rarity = tier === 'god' || tier === 'mythic' ? 'legendary' : tier;
    const style = rarityStyleOf(tier);
    drawItemSlotBox(g, 0, 0, w, h, {
      radius: 10,
      rarity: rotten ? 'common' : baseRarity,
      selected: false,
      dimmed: rotten,
      medallion: tier === 'common' && Math.min(w, h) >= 48 && Math.abs(w - h) < 16,
    });
    if (!rotten && tier !== 'common') {
      g.lineStyle(0);
      g.beginFill(style.cell, selected ? 0.22 : 0.15);
      g.drawRoundedRect(2, 2, w - 4, Math.max(8, h - 5), 8);
      g.endFill();
      drawRarityFrame(g, 1, 1, w - 2, h - 2, tier, {
        radius: 9,
        thick: true,
      });
    }
    if (selected) {
      const selRim = rotten ? 0xB07A48 : (tier === 'common' ? 0xD89829 : style.frame);
      g.lineStyle(2.8, selRim, 1);
      g.drawRoundedRect(0.5, 0.5, w - 1, h - 1, 10);
      g.lineStyle(1.4, 0xFFFDF8, 0.9);
      g.drawRoundedRect(3, 3, Math.max(4, w - 6), Math.max(4, h - 6), 8);
    }
  }

  private _basketTile(item: BasketItem, gridX: number, gridY: number, cell: number): PIXI.Container {
    const def = getItem(item.defId);
    const cells = occupiedCells(item);
    const minX = Math.min(...cells.map((c) => c.x));
    const minY = Math.min(...cells.map((c) => c.y));
    const { w: fw, h: fh } = footprint(def, item.rot);
    return this._itemTile({
      uid: item.uid,
      defId: item.defId,
      quality: item.quality,
      rarity: def.rarity,
      from: 'basket',
      x: gridX + minX * cell,
      y: gridY + minY * cell,
      w: fw * cell - 3,
      h: fh * cell - 3,
      rot: item.rot,
    });
  }

  private _bindDrag(
    root: PIXI.Container,
    uid: string,
    defId: string,
    quality: Quality,
    from: DragFrom,
    w: number,
    h: number,
    rot?: 0 | 1,
  ): void {
    root.eventMode = 'static';
    root.cursor = 'pointer';
    root.hitArea = new PIXI.Rectangle(0, 0, w, h);
    root.on('pointerdown', (e) => {
      e.stopPropagation();
      this._scroller.cancel();
      this._stageScroller.cancel();
      const item = from === 'basket' ? RunManager.basket.items.find((it) => it.uid === uid) : null;
      this.selectedUid = uid;
      this.placingUid = from === 'stage' ? uid : this.placingUid;
      this._rot = rot ?? item?.rot ?? this._rot;
      this._drag = {
        uid,
        from,
        rot: this._rot,
        defId,
        quality,
        ox: e.global.x - root.getGlobalPosition().x,
        oy: e.global.y - root.getGlobalPosition().y,
        startX: e.global.x,
        startY: e.global.y,
        lastX: e.global.x,
        lastY: e.global.y,
        moved: false,
        liftAt: 0,
        gx: 0,
        gy: 0,
        lastCellKey: '',
        preview: 'blocked',
        source: root,
      };
      this._syncGhost(e.global.x, e.global.y);
    });
  }

  private _onMove(gx: number, gy: number): void {
    const drag = this._drag;
    if (!drag) return;
    drag.lastX = gx;
    drag.lastY = gy;
    if (!drag.moved && Math.hypot(gx - drag.startX, gy - drag.startY) > 8) {
      drag.moved = true;
      drag.liftAt = Date.now();
      if (drag.source) drag.source.visible = false;
      this._lift(drag);
    }
    if (!drag.moved) return;
    this._float.position.set(gx - drag.ox, gy - drag.oy);
    const cell = this._cellAt(gx, gy);
    const inStage = this._hitStage(gx, gy);
    const cellKey = `${cell?.x ?? -1},${cell?.y ?? -1},${inStage ? 1 : 0},${drag.rot}`;
    if (cellKey === drag.lastCellKey) return;
    drag.lastCellKey = cellKey;
    this._syncGhost(gx, gy, cell);
    this._drawGhost();
  }

  private _onUp(gx: number, gy: number): void {
    const drag = this._drag;
    if (!drag) return;
    if (drag.liftAt && Date.now() - drag.liftAt < 100) return;
    const px = Number.isFinite(gx) ? gx : drag.lastX;
    const py = Number.isFinite(gy) ? gy : drag.lastY;
    if (drag.moved) {
      this._syncGhost(px, py);
    }
    this._drag = null;
    destroyDisplayChildren(this._float);
    this._ghost.clear();
    if (!drag.moved) {
      this._inspectUid = drag.uid;
      this.relayout();
      return;
    }
    if (this._hitStage(px, py) && drag.from === 'basket') {
      const err = RunManager.returnToStaging(drag.uid);
      if (err) Platform.showToast(err);
      this.relayout();
      return;
    }
    if (drag.preview === 'blocked') {
      if (this._cellAt(px, py)) {
        const blockReason = diagnoseCellBlock(RunManager.basket, {
          uid: drag.uid,
          defId: drag.defId,
          x: drag.gx,
          y: drag.gy,
          rot: drag.rot,
        }) ?? diagnoseCannotPlace(RunManager.basket, drag.defId);
        AudioManager.play('ui_deny');
        Platform.showToast(blockReason);
      }
      this.relayout();
      return;
    }
    const err = drag.from === 'basket'
      ? RunManager.moveBasketItem(drag.uid, drag.gx, drag.gy, drag.rot)
      : RunManager.dropStagingToCell(drag.uid, drag.gx, drag.gy, drag.rot);
    if (err) {
      AudioManager.play('ui_deny');
      Platform.showToast(err);
    } else {
      AudioManager.play('basket_place');
      this.placingUid = null;
    }
    this.relayout();
  }

  private _lift(drag: NonNullable<BasketPanel['_drag']>): void {
    destroyDisplayChildren(this._float);
    const def = getItem(drag.defId);
    const { w: fw, h: fh } = footprint(def, drag.rot);
    const cell = this._grid.cell;
    const bw = Math.max(cell, fw * cell - 3);
    const bh = Math.max(cell, fh * cell - 3);
    const rotten = drag.quality === 'rotten';
    const tier: RarityTier = rotten ? 'common' : itemVisualTier(drag.defId, drag.quality);
    const wrap = new PIXI.Container();
    wrap.alpha = 0.94;
    const bg = new PIXI.Graphics();
    this._paintItemCell(bg, bw, bh, tier, true, rotten);
    wrap.addChild(bg);
    const look = rotten ? 'rotten' : 'clean';
    const tex = itemLookTexture(drag.defId, look);
    if (isTextureReady(tex)) {
      const icon = new PIXI.Sprite(tex);
      fitSpriteInBox(icon, bw - 8, bh - 8);
      icon.anchor.set(0.5);
      icon.position.set(bw / 2, bh / 2);
      wrap.addChild(icon);
      if (!rotten) {
        attachSpriteContour(wrap, icon, tier, { selected: true, thicknessScale: 0.92 });
      }
    }
    this._float.addChild(wrap);
  }

  private _syncGhost(gx: number, gy: number, precomputedCell?: { x: number; y: number } | null): void {
    const drag = this._drag;
    if (!drag) return;
    const cell = precomputedCell !== undefined ? precomputedCell : this._cellAt(gx, gy);
    if (!cell) {
      drag.preview = 'blocked';
      return;
    }
    const def = getItem(drag.defId);
    const { w, h } = footprint(def, drag.rot);
    drag.gx = Math.max(0, Math.min(cell.x, this._grid.cols - w));
    drag.gy = Math.max(0, Math.min(cell.y, this._grid.rows - h));
    drag.preview = previewDrop(RunManager.basket, {
      uid: drag.uid,
      defId: drag.defId,
      x: drag.gx,
      y: drag.gy,
      rot: drag.rot,
    });
  }

  private _boundUp = (e: PIXI.FederatedPointerEvent): void => {
    this._onUp(e.global.x, e.global.y);
  };

  private _onWxMove = (res: { touches?: Array<{ clientX?: number; clientY?: number; x?: number; y?: number }> }): void => {
    const t = res.touches?.[0];
    if (!t || !this._drag) return;
    const scale = Game.contentScale || 1;
    this._onMove((t.clientX ?? t.x ?? 0) / scale, (t.clientY ?? t.y ?? 0) / scale);
  };

  private _onWxEnd = (res: {
    changedTouches?: Array<{ clientX?: number; clientY?: number; x?: number; y?: number }>;
    touches?: Array<{ clientX?: number; clientY?: number; x?: number; y?: number }>;
  }): void => {
    const drag = this._drag;
    if (!drag) return;
    const t = res.changedTouches?.[0] ?? res.touches?.[0];
    const scale = Game.contentScale || 1;
    if (t && t.clientX != null && t.clientY != null) {
      this._onUp(t.clientX / scale, t.clientY / scale);
      return;
    }
    this._onUp(drag.lastX, drag.lastY);
  };

  private _gridTop(): number {
    return this._grid.y + this._scroller.y;
  }

  private _cellAt(left: number, top: number): { x: number; y: number } | null {
    const { x, cell, cols, rows } = this._grid;
    const cx = Math.floor((left - x) / cell);
    const cy = Math.floor((top - this._gridTop()) / cell);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return null;
    return { x: cx, y: cy };
  }

  private _hitStage(gx: number, gy: number): boolean {
    const r = this._stageRect;
    return gx >= r.x && gx <= r.x + r.w && gy >= r.y && gy <= r.y + r.h;
  }

  private _rotate(): void {
    this._rot = this._rot === 0 ? 1 : 0;
    if (this._drag) {
      this._drag.rot = this._rot;
      this._lift(this._drag);
      const cell = this._cellAt(this._drag.lastX, this._drag.lastY);
      const inStage = this._hitStage(this._drag.lastX, this._drag.lastY);
      this._drag.lastCellKey = `${cell?.x ?? -1},${cell?.y ?? -1},${inStage ? 1 : 0},${this._drag.rot}`;
      this._syncGhost(this._drag.lastX, this._drag.lastY, cell);
      this._drawGhost();
      return;
    }
    const selected = RunManager.basket.items.find((it) => it.uid === this.selectedUid);
    if (selected) {
      RunManager.rotateBasketItem(selected.uid);
      this.relayout();
      return;
    }
    this.relayout();
  }

  private _tidyBasket(): void {
    if (this._drag) return;
    if (TutorialManager.isActive && TutorialGuard.block('closeBasket')) return;

    const staging = RunManager.stagingItems();
    const basket = RunManager.basket;
    if (staging.length === 0 && basket.items.length <= 1) {
      AudioManager.play('ui_click');
      Platform.showToast('竹篮里东西不多，已经整齐啦');
      return;
    }

    const res = repackBasketWithStaging(basket, staging, this.selectedUid ?? this.placingUid);
    if (res.movedCount === 0 && res.placedStaging.length === 0) {
      if (staging.length > 0) {
        const focus = staging.find((it) => it.uid === (this.selectedUid ?? this.placingUid)) ?? staging[0];
        AudioManager.play('ui_deny');
        Platform.showToast(diagnoseCannotPlace(basket, focus.defId));
      } else {
        AudioManager.play('ui_click');
        Platform.showToast('竹篮已经按最优紧凑度码好啦');
      }
      return;
    }

    const fromStageSet = new Set(res.placedStaging.map((it) => it.uid));
    const reorderedExisting = res.state.items.filter((it) => !fromStageSet.has(it.uid));

    if (res.placedStaging.length === 0 && reorderedExisting.length > 0) {
      const head = reorderedExisting.slice(0, -1);
      const tail = reorderedExisting[reorderedExisting.length - 1];
      RunManager.basket = { ...basket, items: head };
      RunManager.tryManualPlace(tail);
    } else {
      RunManager.basket = { ...basket, items: reorderedExisting };
      for (const item of res.placedStaging) {
        RunManager.dropStagingToCell(item.uid, item.x, item.y, item.rot);
      }
    }

    if (this.placingUid && fromStageSet.has(this.placingUid)) {
      this.placingUid = null;
    }
    AudioManager.play('basket_place');
    if (res.placedStaging.length > 0) {
      const left = res.remainingStaging.length;
      Platform.showToast(
        left === 0
          ? `一键码齐！暂存 ${res.placedStaging.length} 件鲜货已全数装入竹篮`
          : `已腾挪装入 ${res.placedStaging.length} 件鲜货（剩 ${left} 件空间不足）`,
        'success',
      );
    } else {
      Platform.showToast('竹篮已自动紧凑码齐！', 'success');
    }
    this.relayout();
  }

  private _discard(): void {
    const uid = this.selectedUid;
    if (!uid) {
      AudioManager.play('ui_deny');
      Platform.showToast('先点选一件食材');
      return;
    }
    AudioManager.play('basket_discard');
    if (RunManager.basket.items.some((it) => it.uid === uid)) {
      RunManager.discard(uid);
    } else {
      RunManager.discardStaging(uid);
    }
    this.selectedUid = null;
    this.placingUid = null;
    this.relayout();
  }
}
