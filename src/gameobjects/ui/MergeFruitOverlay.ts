import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { KitchenManager } from '@/managers/KitchenManager';
import {
  MERGE_BOOSTERS,
  MERGE_BOX_H,
  MERGE_BOX_W,
  MERGE_DANGER_Y,
  MERGE_FRUIT_TIERS,
  applyMergeBooster,
  canDropFruit,
  canUseMergeBooster,
  confirmOverflowFinish,
  createMergeFruitState,
  dropMergeFruit,
  getItem,
  recipeById,
  reviveMergeFruit,
  settleMergeFruitRewards,
  stepMergeFruit,
  unownedSecretRecipes,
  type MergeBoosterId,
  type MergeFruitState,
  type MergePopEvent,
  type MergeRewardSummary,
} from '@/sim';
import {
  applyFit,
  fitCover,
  fitSpriteInBox,
  gameTexture,
  isTextureReady,
  resolveItemAssetPath,
  watchTextures,
} from '@/utils/assets';
import { destroyDisplayChildren } from '@/utils/destroy';
import {
  HUD_ICON,
  P0_ART,
  fillRect,
  fitTextWidth,
  makeAdButton,
  makeCoinButton,
  makeSlicedButton,
  makeText,
} from '@/utils/ui';
import {
  SCENE_ART,
  SCENE_INK,
  drawInkDivider,
  drawPlaqueTitle,
  drawStretchSheet,
  makeSealStamp,
  sceneSprite,
} from './scenePanel';
import { makeSecretFoodDisplay, playSecretLootFloats } from './secretLootUi';

const MERGE_BG = 'subpkg_images/special_secret_merge_bg.jpg';
const COIN_ART = 'subpkg_images/special_secret_coin.png';

interface FloatingFx {
  node: PIXI.Container;
  life: number;
  maxLife: number;
  vy: number;
}

export class MergeFruitOverlay {
  readonly root = new PIXI.Container();
  _isOpen = false;

  private _state!: MergeFruitState;
  private _onComplete?: (summary: MergeRewardSummary) => void;
  private _aimX = MERGE_BOX_W / 2;
  private _dragging = false;
  private _settledSummary: MergeRewardSummary | null = null;
  private _reviveModalShown = false;
  private _adBusy = false;

  private _boxOriginX = 0;
  private _boxOriginY = 0;
  private _boxScale = 1;
  private _ballsLayer = new PIXI.Container();
  private _fxLayer = new PIXI.Container();
  private _aimLayer = new PIXI.Container();
  private _dangerLine = new PIXI.Graphics();
  private _dangerWarnTxt: PIXI.Text | null = null;
  private _scoreTxt: PIXI.Text | null = null;
  private _goldTxt: PIXI.Text | null = null;
  private _bestTierTxt: PIXI.Text | null = null;
  private _nextIconHost: PIXI.Container | null = null;
  private _boosterWrap: PIXI.Container | null = null;
  private _modalHost = new PIXI.Container();
  private _lootFxLayer = new PIXI.Container();

  private _ballNodes = new Map<number, { wrap: PIXI.Container; sp: PIXI.Sprite }>();
  private _aliveIds = new Set<number>();
  private _fxs: FloatingFx[] = [];
  private _hudDirty = false;
  private _lastTierDrawn = -1;
  private _lastNextTierDrawn = -1;

  constructor() {
    this.root.zIndex = 60;
    this.root.visible = false;
    this.root.eventMode = 'static';
  }

  open(opts: { seed?: number; onComplete: (summary: MergeRewardSummary) => void }): void {
    this._state = createMergeFruitState(opts.seed);
    this._onComplete = opts.onComplete;
    this._aimX = MERGE_BOX_W / 2;
    this._dragging = false;
    this._settledSummary = null;
    this._reviveModalShown = false;
    this._adBusy = false;
    this._ballNodes.clear();
    this._fxs = [];
    this._lastTierDrawn = -1;
    this._lastNextTierDrawn = -1;

    if (!this.root.parent) OverlayManager.container.addChild(this.root);
    this.root.visible = true;
    this._isOpen = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');

    this.relayout();
    Game.ticker.add(this._tick);
  }

  close(silent = false): void {
    if (!this._isOpen && !this.root.visible) return;
    Game.ticker.remove(this._tick);
    if (!silent) AudioManager.play('ui_close');
    this._isOpen = false;
    this._dragging = false;
    this._adBusy = false;
    this._ballNodes.clear();
    this._fxs = [];
    this.root.visible = false;
    destroyDisplayChildren(this.root);
  }

  relayout(): void {
    if (!this._isOpen) return;
    this._ballNodes.clear();
    this._fxs = [];
    this._lastTierDrawn = -1;
    this._lastNextTierDrawn = -1;
    destroyDisplayChildren(this.root);

    const w = Game.designWidth;
    const h = Game.logicHeight;
    this.root.hitArea = new PIXI.Rectangle(0, 0, w, h);

    const onReady = () => {
      if (this._isOpen) this.relayout();
    };
    watchTextures([
      MERGE_BG,
      COIN_ART,
      HUD_ICON.coin,
      P0_ART.adClapper,
      SCENE_ART.plaque,
      SCENE_ART.sheet,
      SCENE_ART.seal,
      ...MERGE_FRUIT_TIERS.map((t) => t.assetPath),
    ], onReady);

    // ── 全屏手绘背景 ──────────────────────────────────────────────────────
    const fallback = new PIXI.Graphics();
    fillRect(fallback, 0, 0, w, h, 0x241910);
    this.root.addChild(fallback);
    const bgTex = gameTexture(MERGE_BG);
    if (isTextureReady(bgTex)) {
      const bg = new PIXI.Sprite(bgTex);
      applyFit(bg, fitCover(bgTex.width, bgTex.height, w, h));
      this.root.addChild(bg);
    }
    const veil = new PIXI.Graphics();
    fillRect(veil, 0, 0, w, h, 0x160D06);
    veil.alpha = 0.22;
    this.root.addChild(veil);

    const safeTop = Math.max(40, Number.isFinite(Game.safeTop) ? Game.safeTop + 2 : 48);
    const safeBot = Math.max(22, Number.isFinite(Game.safeBottom) ? Game.safeBottom + 16 : 24);

    // ── 顶部国风木匾 + 宣纸分数与下颗预告条 ───────────────────────────────
    this._drawHeader(w, safeTop, onReady);

    // ── 9 阶大果进化阶梯带 ────────────────────────────────────────────────
    const stripY = safeTop + 166;
    this._drawEvolutionStrip(w, stripY);

    // ── 中央紧凑黄金比例竹筐物理区（大果子饱满震撼）─────────────────────────
    const boosterH = 74;
    const boosterY = h - safeBot - boosterH;
    const playTop = stripY + 56;
    const playAvailH = Math.max(360, boosterY - 18 - playTop);
    const playAvailW = w - 64;
    this._boxScale = Math.min(1.42, playAvailW / MERGE_BOX_W, playAvailH / MERGE_BOX_H);
    const drawnW = Math.round(MERGE_BOX_W * this._boxScale);
    const drawnH = Math.round(MERGE_BOX_H * this._boxScale);
    this._boxOriginX = Math.round((w - drawnW) / 2);
    this._boxOriginY = Math.round(playTop + (playAvailH - drawnH) / 2);

    this._drawBasketBox(drawnW, drawnH);

    // ── 底部清爽单排三钮（摇竹筐 / 挑小果 / 换下颗，含广告免费与金币双轨）────
    this._boosterWrap = new PIXI.Container();
    this._boosterWrap.position.set(22, boosterY);
    this.root.addChild(this._boosterWrap);
    this._rebuildBoosters(w - 44, boosterH, onReady);

    // ── 弹窗层（濒危广告救场 / 结算面板） + 顶层品质收获飘字层 ──────────────
    this._modalHost = new PIXI.Container();
    this._lootFxLayer = new PIXI.Container();
    this._lootFxLayer.eventMode = 'none';
    this.root.addChild(this._modalHost, this._lootFxLayer);
    if (this._settledSummary) {
      this._drawSettlementModal(this._settledSummary, onReady);
    } else if (this._state.pendingRevive) {
      this._drawReviveModal(onReady);
    }

    this._syncAimVisual();
    this._syncBallsVisual();
  }

  private _drawHeader(w: number, safeTop: number, onReady: () => void): void {
    // 顶部居中木匾（底边 safeTop+82，与下方宣纸栏保留 10px 留白）
    drawPlaqueTitle(this.root, '竹筐叠鲜果', w / 2, safeTop - 52, 260);

    // 右上角：提前收果按钮
    const endBtn = makeSlicedButton({
      label: '收果结算',
      width: 122,
      height: 46,
      skin: 'wood',
      textColor: 0xFFF5DF,
      fontSize: 20,
      onReady,
    });
    endBtn.position.set(w - 142, safeTop + 16);
    endBtn.on('pointertap', () => {
      if (this._settledSummary || this._state.pendingRevive) return;
      this._state.finished = true;
      this._state.finishReason = 'manual';
      this._finishGame();
    });
    this.root.addChild(endBtn);

    // 左上角：金币宣纸滑条
    const gWrap = new PIXI.Container();
    gWrap.position.set(20, safeTop + 16);
    const gBg = new PIXI.Graphics();
    gBg.lineStyle(2.2, 0x2A2018, 0.95);
    gBg.beginFill(0xFAF0DA, 0.96);
    gBg.drawRoundedRect(16, 0, 146, 44, 10);
    gBg.endFill();
    gWrap.addChild(gBg);
    const cSp = sceneSprite(HUD_ICON.coin, 40, 40);
    if (cSp) {
      cSp.anchor.set(0.5);
      cSp.position.set(20, 22);
      gWrap.addChild(cSp);
    }
    this._goldTxt = makeText('number', `${KitchenManager.save.money}`, SCENE_INK.ink, { size: 22 });
    this._goldTxt.anchor.set(0.5);
    this._goldTxt.position.set(96, 22);
    gWrap.addChild(this._goldTxt);
    this.root.addChild(gWrap);

    // 宣纸得分 + 最高果 + 下颗预告栏
    const barY = safeTop + 92;
    const barW = w - 44;
    const barH = 62;
    const barBg = new PIXI.Graphics();
    barBg.beginFill(0x160D06, 0.34);
    barBg.drawRoundedRect(22, barY + 4, barW, barH, 14);
    barBg.endFill();
    barBg.lineStyle(2.2, 0x5A3A1E, 0.95);
    barBg.beginFill(0xFAF0DA, 0.96);
    barBg.drawRoundedRect(22, barY, barW, barH, 14);
    barBg.endFill();
    this.root.addChild(barBg);

    this._scoreTxt = makeText('display', `得分 ${this._state.score}`, SCENE_INK.red, { size: 30 });
    this._scoreTxt.anchor.set(0, 0.5);
    this._scoreTxt.position.set(42, barY + barH / 2);
    this.root.addChild(this._scoreTxt);

    const bestDef = MERGE_FRUIT_TIERS[this._state.maxTierReached] ?? MERGE_FRUIT_TIERS[0];
    this._bestTierTxt = makeText('caption', `最高：${bestDef.name} · 撑满结算`, SCENE_INK.soft, { size: 19, fontWeight: '700' });
    this._bestTierTxt.anchor.set(0.5);
    fitTextWidth(this._bestTierTxt, 250);
    this._bestTierTxt.position.set(w / 2 + 12, barY + barH / 2);
    this.root.addChild(this._bestTierTxt);

    const nextLbl = makeText('caption', '下颗', SCENE_INK.muted, { size: 18, fontWeight: '700' });
    nextLbl.anchor.set(1, 0.5);
    nextLbl.position.set(w - 92, barY + barH / 2);
    this.root.addChild(nextLbl);

    this._nextIconHost = new PIXI.Container();
    this._nextIconHost.position.set(w - 58, barY + barH / 2);
    this.root.addChild(this._nextIconHost);
  }

  private _drawEvolutionStrip(w: number, y: number): void {
    const pad = 22;
    const sw = w - pad * 2;
    const sh = 48;
    const bg = new PIXI.Graphics();
    bg.lineStyle(1.8, 0x7A4F26, 0.88);
    bg.beginFill(0x28180D, 0.74);
    bg.drawRoundedRect(pad, y, sw, sh, 12);
    bg.endFill();
    this.root.addChild(bg);

    const step = (sw - 20) / MERGE_FRUIT_TIERS.length;
    MERGE_FRUIT_TIERS.forEach((tier, i) => {
      const cx = pad + 10 + step * (i + 0.5);
      const sp = sceneSprite(tier.assetPath, 38, 38);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(cx, y + sh / 2);
        this.root.addChild(sp);
      }
      if (i < MERGE_FRUIT_TIERS.length - 1) {
        const arr = makeText('caption', '›', 0xF5D99B, { size: 18 });
        arr.anchor.set(0.5);
        arr.position.set(cx + step * 0.5, y + sh / 2);
        this.root.addChild(arr);
      }
    });
  }

  private _drawBasketBox(drawnW: number, drawnH: number): void {
    const x = this._boxOriginX;
    const y = this._boxOriginY;

    // 编织暖竹双层木筐框架
    const frame = new PIXI.Graphics();
    frame.beginFill(0x140A04, 0.48);
    frame.drawRoundedRect(x - 14, y - 6, drawnW + 28, drawnH + 24, 24);
    frame.endFill();

    frame.lineStyle(4, 0x3D210C, 1);
    frame.beginFill(0x8F5A2B, 1);
    frame.drawRoundedRect(x - 10, y - 8, drawnW + 20, drawnH + 18, 20);
    frame.endFill();

    frame.lineStyle(2.5, 0xDFB46A, 0.85);
    frame.beginFill(0xFBF3E0, 0.88);
    frame.drawRoundedRect(x, y, drawnW, drawnH, 14);
    frame.endFill();
    this.root.addChild(frame);

    const boxWrap = new PIXI.Container();
    boxWrap.position.set(x, y);
    boxWrap.scale.set(this._boxScale);
    this.root.addChild(boxWrap);

    this._dangerLine = new PIXI.Graphics();
    this._dangerLine.lineStyle(2.5, 0xFFFFFF, 1);
    for (let dx = 10; dx < MERGE_BOX_W - 10; dx += 16) {
      this._dangerLine.moveTo(dx, MERGE_DANGER_Y);
      this._dangerLine.lineTo(Math.min(MERGE_BOX_W - 10, dx + 9), MERGE_DANGER_Y);
    }
    this._dangerLine.tint = 0xC65A32;
    this._dangerLine.alpha = 0.38;
    boxWrap.addChild(this._dangerLine);

    this._dangerWarnTxt = makeText('caption', '快满啦！小心溢出', 0xD82C1C, {
      size: 18,
      fontWeight: '700',
      stroke: 0xFFF8EA,
      strokeWidth: 3,
    });
    this._dangerWarnTxt.anchor.set(0.5, 1);
    this._dangerWarnTxt.position.set(MERGE_BOX_W / 2, MERGE_DANGER_Y - 4);
    this._dangerWarnTxt.visible = false;
    boxWrap.addChild(this._dangerWarnTxt);

    const mask = new PIXI.Graphics();
    fillRect(mask, 0, 0, MERGE_BOX_W, MERGE_BOX_H, 0xFFFFFF);
    boxWrap.addChild(mask);

    this._aimLayer = new PIXI.Container();
    this._ballsLayer = new PIXI.Container();
    this._ballsLayer.mask = mask;
    this._fxLayer = new PIXI.Container();
    boxWrap.addChild(this._aimLayer, this._ballsLayer, this._fxLayer);

    const hit = new PIXI.Graphics();
    fillRect(hit, -16, -24, MERGE_BOX_W + 32, MERGE_BOX_H + 40, 0xFFFFFF);
    hit.alpha = 0.001;
    hit.eventMode = 'static';
    hit.cursor = 'pointer';

    const updateAim = (e: PIXI.FederatedPointerEvent): void => {
      const local = boxWrap.toLocal(e.global);
      const def = MERGE_FRUIT_TIERS[this._state.currentTier] ?? MERGE_FRUIT_TIERS[0];
      const pad = def.radius + 4;
      this._aimX = Math.max(pad, Math.min(MERGE_BOX_W - pad, local.x));
      this._syncAimVisual();
    };

    hit.on('pointerdown', (e) => {
      if (this._settledSummary || this._state.pendingRevive || !canDropFruit(this._state)) return;
      this._dragging = true;
      updateAim(e);
    });
    hit.on('pointermove', (e) => {
      if (!this._dragging || this._settledSummary || this._state.pendingRevive) return;
      updateAim(e);
    });
    const commitDrop = (e: PIXI.FederatedPointerEvent): void => {
      if (!this._dragging) return;
      this._dragging = false;
      updateAim(e);
      if (canDropFruit(this._state)) {
        const dropped = dropMergeFruit(this._state, this._aimX);
        if (dropped) {
          AudioManager.play('ui_click');
          this._hudDirty = true;
          this._syncAimVisual();
          this._syncBallsVisual();
        }
      }
    };
    hit.on('pointerup', commitDrop);
    hit.on('pointerupoutside', commitDrop);
    boxWrap.addChild(hit);
  }

  private _rebuildBoosters(w: number, h: number, onReady: () => void): void {
    if (!this._boosterWrap) return;
    destroyDisplayChildren(this._boosterWrap);
    const ids: MergeBoosterId[] = ['shake', 'clear_small', 'reroll_next'];
    const gap = 12;
    const bw = Math.floor((w - gap * 2) / 3);
    const money = KitchenManager.save.money;

    ids.forEach((id, i) => {
      const def = MERGE_BOOSTERS[id];
      const left = Math.max(0, def.maxUses - this._state.boosterUses[id]);
      const usable = left > 0 && !this._settledSummary && !this._state.pendingRevive;
      const useAd = def.allowAdFree && !this._state.adBoosterUsed && usable;

      let btn: PIXI.Container;
      if (useAd) {
        btn = makeAdButton({
          label: `免费${def.label}`,
          width: bw,
          height: h - 10,
          skin: 'gold',
          textColor: 0x3B1F08,
          onReady,
        });
      } else {
        const canPay = money >= def.costGold;
        btn = makeCoinButton({
          prefix: def.label,
          price: def.costGold,
          width: bw,
          height: h - 10,
          skin: usable && canPay ? 'olive' : 'cream',
          textColor: usable && canPay ? 0xFFF8EC : 0x8A7358,
          fontSize: 20,
          onReady,
        });
        if (!usable) {
          btn.alpha = 0.58;
          btn.eventMode = 'none';
        }
      }
      btn.position.set(i * (bw + gap), 5);
      btn.on('pointertap', () => {
        if (!usable || this._adBusy) return;
        const pre = canUseMergeBooster(this._state, id);
        if (!pre.ok) {
          AudioManager.play('ui_deny');
          Platform.showToast(pre.error ?? '暂时不可用');
          return;
        }
        const exec = (viaAd: boolean): void => {
          const res = applyMergeBooster(this._state, id, viaAd);
          if (!res.ok) return;
          AudioManager.play('event_pop');
          if (id === 'shake') Platform.showToast('竹筐一晃，大果滚拢连消！', 'success');
          else if (id === 'clear_small') Platform.showToast(`挑走了 ${res.removed ?? 0} 颗小果！`, 'success');
          else Platform.showToast('已换成顺手鲜果！', 'success');
          this._hudDirty = true;
          this._lastTierDrawn = -1;
          this._rebuildBoosters(w, h, onReady);
          this._syncAimVisual();
          this._syncBallsVisual();
        };

        if (useAd) {
          this._adBusy = true;
          Platform.showRewardedVideo('secret_game', () => {
            this._adBusy = false;
            exec(true);
          }, () => { this._adBusy = false; });
        } else {
          if (!KitchenManager.trySpend(def.costGold)) return;
          exec(false);
        }
      });
      this._boosterWrap!.addChild(btn);
    });
  }

  private _syncAimVisual(): void {
    destroyDisplayChildren(this._aimLayer);
    if (this._settledSummary || this._state.pendingRevive) return;
    const def = MERGE_FRUIT_TIERS[this._state.currentTier] ?? MERGE_FRUIT_TIERS[0];
    const pad = def.radius + 4;
    const ax = Math.max(pad, Math.min(MERGE_BOX_W - pad, this._aimX));
    const ay = Math.max(def.radius + 2, MERGE_DANGER_Y - 20);

    const guide = new PIXI.Graphics();
    guide.lineStyle(2, 0x9A6630, 0.38);
    for (let y = ay + def.radius + 4; y < MERGE_BOX_H - 8; y += 14) {
      guide.moveTo(ax, y);
      guide.lineTo(ax, Math.min(MERGE_BOX_H - 8, y + 7));
    }
    this._aimLayer.addChild(guide);

    const sp = sceneSprite(def.assetPath, def.radius * 2.16, def.radius * 2.16);
    if (sp) {
      sp.anchor.set(0.5);
      sp.position.set(ax, ay);
      sp.alpha = canDropFruit(this._state) ? 1 : 0.45;
      this._aimLayer.addChild(sp);
    }

    if (this._nextIconHost && this._lastNextTierDrawn !== this._state.nextTier) {
      this._lastNextTierDrawn = this._state.nextTier;
      destroyDisplayChildren(this._nextIconHost);
      const nextDef = MERGE_FRUIT_TIERS[this._state.nextTier] ?? MERGE_FRUIT_TIERS[0];
      const nsp = sceneSprite(nextDef.assetPath, 46, 46);
      if (nsp) {
        nsp.anchor.set(0.5);
        this._nextIconHost.addChild(nsp);
      }
    }
    this._lastTierDrawn = this._state.currentTier;
  }

  private _syncBallsVisual(): void {
    const aliveIds = this._aliveIds;
    aliveIds.clear();
    for (const b of this._state.balls) {
      aliveIds.add(b.id);
      let entry = this._ballNodes.get(b.id);
      if (!entry) {
        const def = MERGE_FRUIT_TIERS[b.tier] ?? MERGE_FRUIT_TIERS[0];
        const wrap = new PIXI.Container();
        const sp = new PIXI.Sprite(gameTexture(def.assetPath));
        sp.anchor.set(0.5);
        fitSpriteInBox(sp, b.radius * 2.16, b.radius * 2.16);
        sp.eventMode = 'none';
        wrap.addChild(sp);
        this._ballsLayer.addChild(wrap);
        entry = { wrap, sp };
        this._ballNodes.set(b.id, entry);
      }
      entry.wrap.position.set(b.x, b.y);
      entry.sp.rotation = b.rot;
      // 合成弹入 Q 弹曲线（overshoot -> 1.0）
      const p = b.popAnim;
      const popScale = p < 1 ? 0.65 + 0.48 * Math.sin(p * Math.PI * 0.72) : 1;
      entry.wrap.scale.set(popScale);
    }

    for (const [id, entry] of this._ballNodes) {
      if (!aliveIds.has(id)) {
        if (entry.wrap.parent) entry.wrap.parent.removeChild(entry.wrap);
        entry.wrap.destroy({ children: true });
        this._ballNodes.delete(id);
      }
    }
  }

  private _spawnPopFx(pop: MergePopEvent): void {
    const def = MERGE_FRUIT_TIERS[pop.tier] ?? MERGE_FRUIT_TIERS[0];
    const node = new PIXI.Container();
    node.position.set(pop.x, pop.y);

    const ring = new PIXI.Graphics();
    ring.lineStyle(4, pop.superHarvest ? 0xFFD84D : def.accent, 0.92);
    ring.drawCircle(0, 0, def.radius * 0.92);
    node.addChild(ring);

    const label = pop.superHarvest
      ? `翠玉大西瓜 +${pop.points}!`
      : this._state.comboCount >= 2
        ? `${def.name} +${pop.points} ×${this._state.comboCount}连!`
        : `+${pop.points}`;
    const txt = makeText('number', label, pop.superHarvest ? 0xFFF3B0 : 0xB8361F, {
      size: pop.superHarvest ? 26 : 22,
      stroke: 0xFFF9EC,
      strokeWidth: 4,
    });
    txt.anchor.set(0.5);
    node.addChild(txt);
    this._fxLayer.addChild(node);

    this._fxs.push({ node, life: 0, maxLife: 0.75, vy: -54 });
  }

  private _tick = (): void => {
    if (!this._isOpen || this._settledSummary) return;
    if (this._state.pendingRevive) {
      if (!this._reviveModalShown) {
        this._reviveModalShown = true;
        AudioManager.play('ui_deny');
        this._drawReviveModal(() => {});
      }
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, Game.ticker.deltaMS / 1000));
    const pops = stepMergeFruit(this._state, dt);

    if (pops.length > 0) {
      this._hudDirty = true;
      const big = pops.some((p) => p.tier >= 6 || p.superHarvest);
      AudioManager.play(big ? 'recipe_paper' : 'event_pop');
      for (const p of pops) this._spawnPopFx(p);
    }

    if (this._state.dangerTimer > 0.08) {
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(this._state.dangerTimer * 9));
      this._dangerLine.tint = 0xD82C1C;
      this._dangerLine.alpha = pulse;
      if (this._dangerWarnTxt) this._dangerWarnTxt.visible = true;
    } else {
      if (this._dangerLine.tint !== 0xC65A32) this._dangerLine.tint = 0xC65A32;
      if (this._dangerLine.alpha !== 0.38) this._dangerLine.alpha = 0.38;
      if (this._dangerWarnTxt && this._dangerWarnTxt.visible) this._dangerWarnTxt.visible = false;
    }

    for (let i = this._fxs.length - 1; i >= 0; i--) {
      const fx = this._fxs[i];
      fx.life += dt;
      const t = fx.life / fx.maxLife;
      fx.node.y += fx.vy * dt;
      fx.node.scale.set(1 + t * 0.25);
      fx.node.alpha = Math.max(0, 1 - t);
      if (fx.life >= fx.maxLife) {
        if (fx.node.parent) fx.node.parent.removeChild(fx.node);
        fx.node.destroy({ children: true });
        this._fxs.splice(i, 1);
      }
    }

    this._syncBallsVisual();
    if (this._lastTierDrawn !== this._state.currentTier) this._syncAimVisual();

    if (this._hudDirty) {
      this._hudDirty = false;
      if (this._scoreTxt) this._scoreTxt.text = `得分 ${this._state.score}`;
      if (this._goldTxt) this._goldTxt.text = `${KitchenManager.save.money}`;
      if (this._bestTierTxt) {
        const bestDef = MERGE_FRUIT_TIERS[this._state.maxTierReached] ?? MERGE_FRUIT_TIERS[0];
        this._bestTierTxt.text = `最高：${bestDef.name} · 撑满结算`;
      }
    }

    if (this._state.finished) {
      this._finishGame();
    }
  };

  /** 经典合成大西瓜救场广告点：首次撑满时看广告清走顶层 3 颗果子续命！ */
  private _drawReviveModal(onReady: () => void): void {
    destroyDisplayChildren(this._modalHost);
    const w = Game.designWidth;
    const h = Game.logicHeight;
    const dim = new PIXI.Graphics();
    fillRect(dim, 0, 0, w, h, 0x100804);
    dim.alpha = 0.72;
    dim.eventMode = 'static';
    this._modalHost.addChild(dim);

    const pw = 560;
    const ph = 420;
    const card = new PIXI.Container();
    card.position.set((w - pw) / 2, (h - ph) / 2);
    this._modalHost.addChild(card);

    drawStretchSheet(card, SCENE_ART.sheet, 0, 0, pw, ph, 56, 56);
    const title = makeText('display', '竹筐快撑满啦！', SCENE_INK.red, { size: 34 });
    title.anchor.set(0.5, 0);
    title.position.set(pw / 2, 28);
    card.addChild(title);

    const best = MERGE_FRUIT_TIERS[this._state.maxTierReached] ?? MERGE_FRUIT_TIERS[0];
    const desc = makeText(
      'body',
      `当前已得 ${this._state.score} 分（最高 ${best.name}）\n看一段广告立刻清走顶层 3 颗果子继续冲大西瓜！`,
      SCENE_INK.soft,
      { size: 22, wordWrap: true, wordWrapWidth: pw - 72, align: 'center' },
    );
    desc.anchor.set(0.5, 0);
    desc.position.set(pw / 2, 96);
    card.addChild(desc);

    const reviveBtn = makeAdButton({
      label: '看广告 · 清顶 3 果续命',
      width: 340,
      height: 66,
      skin: 'gold',
      textColor: 0x3B1F08,
      onReady,
    });
    reviveBtn.position.set((pw - 340) / 2, 212);
    reviveBtn.on('pointertap', () => {
      if (this._adBusy) return;
      this._adBusy = true;
      Platform.showRewardedVideo('secret_game', () => {
        this._adBusy = false;
        const cleared = reviveMergeFruit(this._state);
        this._reviveModalShown = false;
        destroyDisplayChildren(this._modalHost);
        AudioManager.play('recipe_paper');
        Platform.showToast(`救场成功！清走顶层 ${cleared} 颗果子，继续冲瓜！`, 'success');
        this._syncBallsVisual();
        this._syncAimVisual();
      }, () => { this._adBusy = false; });
    });
    card.addChild(reviveBtn);

    const endBtn = makeSlicedButton({
      label: '不续了 · 直接收果结算',
      width: 280,
      height: 54,
      skin: 'cream',
      textColor: SCENE_INK.soft,
      fontSize: 22,
      onReady,
    });
    endBtn.position.set((pw - 280) / 2, 306);
    endBtn.on('pointertap', () => {
      confirmOverflowFinish(this._state);
      this._finishGame();
    });
    card.addChild(endBtn);
  }

  private _finishGame(): void {
    if (this._settledSummary) return;
    const unowned = unownedSecretRecipes(KitchenManager.save);
    this._settledSummary = settleMergeFruitRewards(this._state, unowned);
    AudioManager.play('recipe_paper');
    this._drawSettlementModal(this._settledSummary, () => {});
    if (this._settledSummary.foods.length > 0) {
      playSecretLootFloats(this._lootFxLayer, this._settledSummary.foods, { startYRatio: 0.56 });
    }
  }

  private _drawSettlementModal(summary: MergeRewardSummary, onReady: () => void): void {
    destroyDisplayChildren(this._modalHost);
    const w = Game.designWidth;
    const h = Game.logicHeight;

    const dim = new PIXI.Graphics();
    fillRect(dim, 0, 0, w, h, 0x100804);
    dim.alpha = 0.72;
    dim.eventMode = 'static';
    this._modalHost.addChild(dim);

    const pw = 580;
    const ph = 600;
    const card = new PIXI.Container();
    card.position.set((w - pw) / 2, (h - ph) / 2);
    this._modalHost.addChild(card);

    drawStretchSheet(card, SCENE_ART.sheet, 0, 0, pw, ph, 56, 56);
    const title = makeText('display', '竹筐叠鲜果 · 结算', SCENE_INK.ink, { size: 33 });
    title.anchor.set(0.5, 0);
    title.position.set(pw / 2, 26);
    card.addChild(title);

    const rankSeal = makeSealStamp(`${summary.rank} 级`, 70, -0.1);
    rankSeal.position.set(pw - 74, 60);
    card.addChild(rankSeal);

    drawInkDivider(card, 32, 82, pw - 64, 0.36);

    const bestTier = MERGE_FRUIT_TIERS[summary.maxTier] ?? MERGE_FRUIT_TIERS[0];
    const fruitSp = sceneSprite(bestTier.assetPath, 106, 106);
    if (fruitSp) {
      fruitSp.anchor.set(0.5);
      fruitSp.position.set(112, 158);
      card.addChild(fruitSp);
    }

    const scoreLine = makeText('display', `本局得分：${summary.score}`, SCENE_INK.red, { size: 32 });
    scoreLine.position.set(184, 118);
    card.addChild(scoreLine);

    const tierLine = makeText('heading', `最高合成：${bestTier.name}`, SCENE_INK.soft, { size: 23 });
    tierLine.position.set(184, 166);
    card.addChild(tierLine);

    drawInkDivider(card, 32, 230, pw - 64, 0.32);

    const coinRow = new PIXI.Container();
    const coinSp = sceneSprite(COIN_ART, 42, 42);
    if (coinSp) {
      coinSp.anchor.set(0, 0.5);
      coinRow.addChild(coinSp);
    }
    const coinTxt = makeText('number', `古集通宝 +${summary.coins}`, 0x8F3519, { size: 28 });
    coinTxt.anchor.set(0, 0.5);
    coinTxt.position.set(50, 0);
    coinRow.addChild(coinTxt);
    coinRow.position.set((pw - (50 + coinTxt.width)) / 2, 278);
    card.addChild(coinRow);

    if (summary.foods.length > 0) {
      const f = summary.foods[0];
      const disp = makeSecretFoodDisplay({
        defId: f.defId,
        size: 132,
        qty: f.qty,
        showName: true,
        showFootprint: true,
        maxNameW: pw - 72,
      });
      disp.position.set(pw / 2, 370);
      card.addChild(disp);
    } else {
      const tip = makeText('body', '叠出高分冲击更高评级，概率赢取珍品/极品秘境食材！', SCENE_INK.muted, {
        size: 19,
        wordWrap: true,
        wordWrapWidth: pw - 84,
        align: 'center',
      });
      tip.anchor.set(0.5);
      tip.position.set(pw / 2, 378);
      card.addChild(tip);
    }

    if (summary.bonusRecipe) {
      const rName = recipeById(summary.bonusRecipe)?.name ?? summary.bonusRecipe;
      const bonus = makeText('heading', `S 级惊喜：领悟御膳《${rName}》！`, SCENE_INK.red, { size: 23 });
      bonus.anchor.set(0.5, 0);
      fitTextWidth(bonus, pw - 48);
      bonus.position.set(pw / 2, 464);
      card.addChild(bonus);
    }

    const claimBtn = makeSlicedButton({
      label: '收入秘境行囊',
      width: 280,
      height: 62,
      skin: 'gold',
      textColor: 0x3B1F08,
      fontSize: 26,
      onReady,
    });
    claimBtn.position.set((pw - 280) / 2, ph - 86);
    claimBtn.on('pointertap', () => {
      const cb = this._onComplete;
      const res = summary;
      this._onComplete = undefined;
      this.close(true);
      cb?.(res);
    });
    card.addChild(claimBtn);
  }
}
