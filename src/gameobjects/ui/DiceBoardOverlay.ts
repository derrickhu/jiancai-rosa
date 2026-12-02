import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { KitchenManager } from '@/managers/KitchenManager';
import {
  DICE_BOARD_TILES,
  DICE_BUY_PACK,
  DICE_DOUBLE_STAKE_COST,
  DICE_REMOTE_COST,
  DICE_REMOTE_MAX,
  activateDoubleStake,
  applyBuyExtraDice,
  createDiceBoardState,
  getItem,
  nextBuyDiceCost,
  recipeById,
  rollDiceBoard,
  settleDiceBoardRewards,
  unownedSecretRecipes,
  type DiceBoardState,
  type DiceRewardSummary,
  type DiceRollOutcome,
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
  bindUiClick,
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
import { formatSecretFoodToast, makeSecretFoodDisplay, playSecretLootFloats } from './secretLootUi';

const DICE_BG = 'subpkg_images/special_secret_dice_bg.jpg';
const COIN_ART = 'subpkg_images/special_secret_coin.png';
const PAWN_ART = 'subpkg_images/special_secret_pawn.png';
const DICE_FACE_PATHS = [
  'subpkg_images/special_secret_dice_1.png',
  'subpkg_images/special_secret_dice_2.png',
  'subpkg_images/special_secret_dice_3.png',
  'subpkg_images/special_secret_dice_4.png',
  'subpkg_images/special_secret_dice_5.png',
  'subpkg_images/special_secret_dice_6.png',
] as const;

export class DiceBoardOverlay {
  readonly root = new PIXI.Container();
  _isOpen = false;

  private _state!: DiceBoardState;
  private _onComplete?: (summary: DiceRewardSummary) => void;
  private _settledSummary: DiceRewardSummary | null = null;
  private _showRemotePicker = false;
  private _remoteViaAd = false;
  private _showOutOfDiceModal = false;
  private _adBusy = false;

  private _animating = false;
  private _animPhase: 'idle' | 'spin' | 'hop' = 'idle';
  private _animTimer = 0;
  private _shownFace: 1 | 2 | 3 | 4 | 5 | 6 = 6;
  private _pendingOutcome: DiceRollOutcome | null = null;
  private _hopQueue: number[] = [];
  private _hopFromIdx = 0;
  private _hopToIdx = 0;
  private _hopProgress = 0;

  private _tileCenters: Array<{ x: number; y: number }> = [];
  private _pawnSprite: PIXI.Sprite | null = null;
  private _diceSprite: PIXI.Sprite | null = null;
  private _modalHost = new PIXI.Container();
  private _lootFxLayer = new PIXI.Container();

  constructor() {
    this.root.zIndex = 60;
    this.root.visible = false;
    this.root.eventMode = 'static';
  }

  open(opts: { seed?: number; onComplete: (summary: DiceRewardSummary) => void }): void {
    this._state = createDiceBoardState(opts.seed);
    this._onComplete = opts.onComplete;
    this._settledSummary = null;
    this._showRemotePicker = false;
    this._remoteViaAd = false;
    this._showOutOfDiceModal = false;
    this._adBusy = false;
    this._animating = false;
    this._animPhase = 'idle';
    this._pendingOutcome = null;
    this._hopQueue = [];
    this._shownFace = 6;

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
    this._animating = false;
    this._showRemotePicker = false;
    this._showOutOfDiceModal = false;
    this._adBusy = false;
    this.root.visible = false;
    destroyDisplayChildren(this.root);
  }

  relayout(): void {
    if (!this._isOpen) return;
    destroyDisplayChildren(this.root);
    this._tileCenters = [];
    this._pawnSprite = null;
    this._diceSprite = null;

    const w = Game.designWidth;
    const h = Game.logicHeight;
    this.root.hitArea = new PIXI.Rectangle(0, 0, w, h);

    const onReady = () => {
      if (this._isOpen) this.relayout();
    };
    watchTextures([
      DICE_BG,
      COIN_ART,
      PAWN_ART,
      HUD_ICON.coin,
      P0_ART.adClapper,
      SCENE_ART.plaque,
      SCENE_ART.sheet,
      SCENE_ART.seal,
      ...DICE_FACE_PATHS,
      ...DICE_BOARD_TILES.map((t) => t.iconPath),
    ], onReady);

    // ── 全屏手绘古集院落底图 ───────────────────────────────────────────────
    const fallback = new PIXI.Graphics();
    fillRect(fallback, 0, 0, w, h, 0x261A10);
    this.root.addChild(fallback);
    const bgTex = gameTexture(DICE_BG);
    if (isTextureReady(bgTex)) {
      const bg = new PIXI.Sprite(bgTex);
      applyFit(bg, fitCover(bgTex.width, bgTex.height, w, h));
      this.root.addChild(bg);
    }
    const veil = new PIXI.Graphics();
    fillRect(veil, 0, 0, w, h, 0x160E08);
    veil.alpha = 0.28;
    this.root.addChild(veil);

    const safeTop = Math.max(40, Number.isFinite(Game.safeTop) ? Game.safeTop + 2 : 48);
    const safeBot = Math.max(22, Number.isFinite(Game.safeBottom) ? Game.safeBottom + 16 : 24);

    // ── 顶部国风木匾 + 宣纸状态栏 ──────────────────────────────────────────
    this._drawHeader(w, safeTop, onReady);

    // ── 中央 5×5 古风院落 16 格大富翁棋盘 ────────────────────────────────────
    const boosterH = 74;
    const boosterY = h - safeBot - boosterH;
    const boardTop = safeTop + 164;
    const boardAvailH = Math.max(460, boosterY - 16 - boardTop);
    const boardSize = Math.min(w - 28, boardAvailH, 668);
    const boardX = Math.round((w - boardSize) / 2);
    const boardY = Math.round(boardTop + (boardAvailH - boardSize) / 2);

    this._drawBoard(boardX, boardY, boardSize, onReady);

    // ── 底部清爽单排三钮（翻倍押注 / 遥控骰子[广告或金币] / 加买3骰）──────────
    this._drawBoosters(20, boosterY, w - 40, boosterH, onReady);

    // ── 弹窗层（遥控 1–6 选择 / 续骰广告挽留 / 最终结算）+ 顶层收获飘字 ─────
    this._modalHost = new PIXI.Container();
    this._lootFxLayer = new PIXI.Container();
    this._lootFxLayer.eventMode = 'none';
    this.root.addChild(this._modalHost, this._lootFxLayer);
    if (this._showRemotePicker) {
      this._drawRemoteDicePicker(onReady);
    } else if (this._settledSummary) {
      this._drawSettlementModal(this._settledSummary, onReady);
    } else if (this._showOutOfDiceModal) {
      this._drawOutOfDiceModal(onReady);
    }
  }

  private _drawHeader(w: number, safeTop: number, onReady: () => void): void {
    drawPlaqueTitle(this.root, '古集掷骰巡街', w / 2, safeTop - 52, 268);

    // 左上角金币签
    const gWrap = new PIXI.Container();
    gWrap.position.set(20, safeTop + 16);
    const gBg = new PIXI.Graphics();
    gBg.lineStyle(2.2, 0x2A2018, 0.95);
    gBg.beginFill(0xFAF0DA, 0.96);
    gBg.drawRoundedRect(16, 0, 146, 44, 10);
    gBg.endFill();
    gWrap.addChild(gBg);
    const gSp = sceneSprite(HUD_ICON.coin, 40, 40);
    if (gSp) {
      gSp.anchor.set(0.5);
      gSp.position.set(20, 22);
      gWrap.addChild(gSp);
    }
    const gTxt = makeText('number', `${KitchenManager.save.money}`, SCENE_INK.ink, { size: 22 });
    gTxt.anchor.set(0.5);
    gTxt.position.set(96, 22);
    gWrap.addChild(gTxt);
    this.root.addChild(gWrap);

    // 右上角提前收工钮
    const endBtn = makeSlicedButton({
      label: this._state.rollsLeft <= 0 ? '去结算' : '提前收工',
      width: 122,
      height: 46,
      skin: this._state.rollsLeft <= 0 ? 'gold' : 'wood',
      textColor: this._state.rollsLeft <= 0 ? 0x3B1F08 : 0xFFF5DF,
      fontSize: 20,
      onReady,
    });
    endBtn.position.set(w - 142, safeTop + 16);
    endBtn.on('pointertap', () => {
      if (this._animating || this._settledSummary) return;
      this._state.finished = true;
      this._finishGame();
    });
    this.root.addChild(endBtn);

    // 宣纸核心状态栏
    const barY = safeTop + 94;
    const barW = w - 40;
    const barH = 58;
    const barBg = new PIXI.Graphics();
    barBg.beginFill(0x160D06, 0.34);
    barBg.drawRoundedRect(20, barY + 4, barW, barH, 14);
    barBg.endFill();
    barBg.lineStyle(2.2, 0x5A3A1E, 0.95);
    barBg.beginFill(0xFAF0DA, 0.96);
    barBg.drawRoundedRect(20, barY, barW, barH, 14);
    barBg.endFill();
    this.root.addChild(barBg);

    const cSp = sceneSprite(COIN_ART, 34, 34);
    if (cSp) {
      cSp.anchor.set(0.5);
      cSp.position.set(48, barY + barH / 2);
      this.root.addChild(cSp);
    }
    const cTxt = makeText('number', `通宝 +${this._state.coins}`, 0x8F3519, { size: 24 });
    cTxt.anchor.set(0, 0.5);
    cTxt.position.set(70, barY + barH / 2);
    this.root.addChild(cTxt);

    const foodQty = this._state.foods.reduce((s, f) => s + f.qty, 0);
    const midTxt = makeText('heading', `已绕 ${this._state.laps} 圈 · 拾珍 ${foodQty} 份`, SCENE_INK.soft, { size: 21 });
    midTxt.anchor.set(0.5);
    fitTextWidth(midTxt, 256);
    midTxt.position.set(w / 2 + 24, barY + barH / 2);
    this.root.addChild(midTxt);

    const rTxt = makeText('display', `余 ${this._state.rollsLeft} 骰`, this._state.rollsLeft > 0 ? SCENE_INK.green : SCENE_INK.red, { size: 25 });
    rTxt.anchor.set(1, 0.5);
    rTxt.position.set(w - 38, barY + barH / 2);
    this.root.addChild(rTxt);
  }

  private _drawBoard(bx: number, by: number, size: number, onReady: () => void): void {
    const gap = 8;
    const cell = Math.floor((size - gap * 4) / 5);
    const gridW = cell * 5 + gap * 4;
    const ox = bx + Math.round((size - gridW) / 2);
    const oy = by + Math.round((size - gridW) / 2);

    // 16 格宣纸瓦片卡
    for (const tile of DICE_BOARD_TILES) {
      const tx = ox + tile.col * (cell + gap);
      const ty = oy + tile.row * (cell + gap);
      this._tileCenters[tile.index] = { x: tx + cell / 2, y: ty + cell / 2 };

      const active = this._state.pos === tile.index;
      const g = new PIXI.Graphics();
      if (active) {
        g.beginFill(0xFFD452, 0.44);
        g.drawRoundedRect(tx - 5, ty - 5, cell + 10, cell + 10, 16);
        g.endFill();
      }
      g.beginFill(0x160C05, 0.34);
      g.drawRoundedRect(tx + 2, ty + 4, cell, cell, 13);
      g.endFill();
      g.lineStyle(active ? 3.4 : 2.2, active ? 0xE69A20 : 0x5A3A1E, 0.96);
      g.beginFill(active ? 0xFFF5D0 : 0xFAF0DA, 0.96);
      g.drawRoundedRect(tx, ty, cell, cell, 13);
      g.endFill();

      g.lineStyle(0);
      g.beginFill(tile.tint, 0.92);
      g.drawRoundedRect(tx + 3, ty + 3, cell - 6, 22, 8);
      g.endFill();
      this.root.addChild(g);

      const header = makeText('caption', tile.name, 0xFFF9EE, { size: 15, fontWeight: '700' });
      header.anchor.set(0.5);
      fitTextWidth(header, cell - 10);
      header.position.set(tx + cell / 2, ty + 14);
      this.root.addChild(header);

      const icon = sceneSprite(tile.iconPath, Math.round(cell * 0.45), Math.round(cell * 0.45));
      if (icon) {
        icon.anchor.set(0.5);
        icon.position.set(tx + cell / 2, ty + Math.round(cell * 0.54));
        this.root.addChild(icon);
      }

      const sub = makeText('caption', tile.shortLabel, SCENE_INK.ink, { size: 15, fontWeight: '700' });
      sub.anchor.set(0.5, 1);
      fitTextWidth(sub, cell - 8);
      sub.position.set(tx + cell / 2, ty + cell - 4);
      this.root.addChild(sub);
    }

    // ── 中央 3×3 国风宣纸庭院操作台 ────────────────────────────────────────
    const cx = ox + cell + gap;
    const cy = oy + cell + gap;
    const cw = cell * 3 + gap * 2;
    const ch = cell * 3 + gap * 2;

    const court = new PIXI.Graphics();
    court.lineStyle(2.5, 0x7A4B24, 0.95);
    court.beginFill(0x2B1B0F, 0.78);
    court.drawRoundedRect(cx + 4, cy + 4, cw - 8, ch - 8, 18);
    court.endFill();
    this.root.addChild(court);

    const badges: string[] = [];
    if (this._state.doubleStake) badges.push('翻倍押注 ×2');
    if (this._state.doubleNext) badges.push('下格收益 ×2');
    if (badges.length > 0) {
      const bTxt = makeText('caption', badges.join(' · '), 0xFFE38A, {
        size: 19,
        fontWeight: '700',
        stroke: 0x3A1A08,
        strokeWidth: 3,
      });
      bTxt.anchor.set(0.5, 0);
      bTxt.position.set(cx + cw / 2, cy + 14);
      this.root.addChild(bTxt);
    }

    // 雕花木骰子 + 柔和地面投影
    const shadow = new PIXI.Graphics();
    shadow.beginFill(0x0E0804, 0.42);
    shadow.drawEllipse(cx + cw / 2, cy + Math.round(ch * 0.34) + 52, 46, 13);
    shadow.endFill();
    this.root.addChild(shadow);

    const dicePath = DICE_FACE_PATHS[(this._shownFace - 1) % 6];
    const diceSp = new PIXI.Sprite(gameTexture(dicePath));
    diceSp.anchor.set(0.5);
    fitSpriteInBox(diceSp, 114, 114);
    diceSp.position.set(cx + cw / 2, cy + Math.round(ch * 0.33));
    this.root.addChild(diceSp);
    this._diceSprite = diceSp;

    const rollBtnW = Math.min(264, cw - 32);
    const rollBtn = makeSlicedButton({
      label: this._state.rollsLeft > 0 ? `掷 骰 子（余${this._state.rollsLeft}）` : '骰子用完 · 续骰/结算',
      width: rollBtnW,
      height: 62,
      skin: this._state.rollsLeft > 0 ? 'gold' : 'olive',
      textColor: this._state.rollsLeft > 0 ? 0x3B1F08 : 0xFFF9EC,
      fontSize: 23,
      onReady,
    });
    if (this._animating) {
      rollBtn.alpha = 0.65;
      rollBtn.eventMode = 'none';
    }
    rollBtn.position.set(cx + (cw - rollBtnW) / 2, cy + Math.round(ch * 0.55));
    rollBtn.on('pointertap', () => {
      if (this._animating || this._settledSummary) return;
      if (this._state.rollsLeft <= 0) {
        if (!this._state.adExtraUsed || nextBuyDiceCost(this._state) !== null) {
          this._showOutOfDiceModal = true;
          this.relayout();
        } else {
          this._state.finished = true;
          this._finishGame();
        }
        return;
      }
      this._triggerRoll();
    });
    this.root.addChild(rollBtn);

    // 底部宣纸战报条
    const logBg = new PIXI.Graphics();
    logBg.beginFill(0xFAF0DA, 0.92);
    logBg.drawRoundedRect(cx + 16, cy + Math.round(ch * 0.76), cw - 32, Math.round(ch * 0.2), 10);
    logBg.endFill();
    this.root.addChild(logBg);

    const logMsg = this._state.logs[0] ?? '点「掷骰子」开始巡街寻宝！';
    const logTxt = makeText('caption', logMsg, SCENE_INK.ink, {
      size: 18,
      fontWeight: '700',
      wordWrap: true,
      wordWrapWidth: cw - 48,
      align: 'center',
    });
    logTxt.anchor.set(0.5);
    logTxt.position.set(cx + cw / 2, cy + Math.round(ch * 0.86));
    this.root.addChild(logTxt);

    // 木雕灯笼棋子
    const pawn = new PIXI.Sprite(gameTexture(PAWN_ART));
    pawn.anchor.set(0.5, 0.78);
    fitSpriteInBox(pawn, Math.round(cell * 0.68), Math.round(cell * 0.68));
    const curCenter = this._tileCenters[this._state.pos] ?? { x: ox + cell / 2, y: oy + cell / 2 };
    pawn.position.set(curCenter.x, curCenter.y + 8);
    this.root.addChild(pawn);
    this._pawnSprite = pawn;
  }

  private _drawBoosters(x: number, y: number, w: number, h: number, onReady: () => void): void {
    const gap = 12;
    const bw = Math.floor((w - gap * 2) / 3);
    const money = KitchenManager.save.money;
    const bh = h - 10;

    // 1. 翻倍押注 ×2（纯金币回收）
    const stakeActive = !this._animating && !this._settledSummary && !this._state.doubleStake;
    const b0 = this._state.doubleStake
      ? (() => {
        const b = makeSlicedButton({ label: '翻倍已生效', width: bw, height: bh, skin: 'cream', textColor: SCENE_INK.green, fontSize: 20, onReady });
        b.alpha = 0.72;
        b.eventMode = 'none';
        return b;
      })()
      : makeCoinButton({
        prefix: '翻倍×2',
        price: DICE_DOUBLE_STAKE_COST,
        width: bw,
        height: bh,
        skin: stakeActive && money >= DICE_DOUBLE_STAKE_COST ? 'gold' : 'cream',
        textColor: stakeActive && money >= DICE_DOUBLE_STAKE_COST ? 0x3B1F08 : 0x8A7358,
        fontSize: 19,
        onReady,
      });
    b0.position.set(x, y + 5);
    if (stakeActive) {
      b0.on('pointertap', () => {
        if (!KitchenManager.trySpend(DICE_DOUBLE_STAKE_COST)) return;
        activateDoubleStake(this._state);
        AudioManager.play('recipe_paper');
        Platform.showToast('翻倍押注生效：此后通宝收益 ×2！', 'success');
        this.relayout();
      });
    }
    this.root.addChild(b0);

    // 2. 遥控骰子（首次免费看广告，后续 350 金！）
    const remLeft = Math.max(0, DICE_REMOTE_MAX - this._state.remoteUsed);
    const remEnabled = !this._animating && !this._settledSummary && remLeft > 0 && this._state.rollsLeft > 0;
    const remFreeAd = remEnabled && !this._state.adRemoteUsed;
    const b1 = remFreeAd
      ? makeAdButton({
        label: '免费遥控骰',
        width: bw,
        height: bh,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      })
      : makeCoinButton({
        prefix: '遥控骰',
        price: DICE_REMOTE_COST,
        width: bw,
        height: bh,
        skin: remEnabled && money >= DICE_REMOTE_COST ? 'olive' : 'cream',
        textColor: remEnabled && money >= DICE_REMOTE_COST ? 0xFFF8EC : 0x8A7358,
        fontSize: 19,
        onReady,
      });
    if (!remEnabled) {
      b1.alpha = 0.58;
      b1.eventMode = 'none';
    }
    b1.position.set(x + bw + gap, y + 5);
    if (remEnabled) {
      b1.on('pointertap', () => {
        if (!remFreeAd && KitchenManager.save.money < DICE_REMOTE_COST) {
          AudioManager.play('ui_deny');
          Platform.showToast(`差 ${DICE_REMOTE_COST - KitchenManager.save.money} 金币`);
          return;
        }
        AudioManager.play('ui_open');
        this._remoteViaAd = remFreeAd;
        this._showRemotePicker = true;
        this.relayout();
      });
    }
    this.root.addChild(b1);

    // 3. 加买 3 骰（首轮没用广告可看广告免费续 3 骰，或金币加买！）
    const adExtraAvail = !this._animating && !this._settledSummary && !this._state.adExtraUsed;
    const buyCost = nextBuyDiceCost(this._state);
    const canBuyGold = !this._animating && !this._settledSummary && buyCost !== null;
    const b2 = adExtraAvail
      ? makeAdButton({
        label: `免费+${DICE_BUY_PACK}骰`,
        width: bw,
        height: bh,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      })
      : buyCost !== null
        ? makeCoinButton({
          prefix: `+${DICE_BUY_PACK}骰`,
          price: buyCost,
          width: bw,
          height: bh,
          skin: canBuyGold && money >= buyCost ? 'terracotta' : 'cream',
          textColor: canBuyGold && money >= buyCost ? 0xFFF8EC : 0x8A7358,
          fontSize: 19,
          onReady,
        })
        : (() => {
          const b = makeSlicedButton({ label: '买骰已满', width: bw, height: bh, skin: 'cream', textColor: SCENE_INK.muted, fontSize: 19, onReady });
          b.alpha = 0.62;
          b.eventMode = 'none';
          return b;
        })();
    b2.position.set(x + (bw + gap) * 2, y + 5);
    if (adExtraAvail) {
      b2.on('pointertap', () => this._claimAdExtraDice());
    } else if (canBuyGold && buyCost !== null) {
      b2.on('pointertap', () => {
        if (!KitchenManager.trySpend(buyCost)) return;
        applyBuyExtraDice(this._state, false);
        AudioManager.play('event_pop');
        Platform.showToast(`加买 ${DICE_BUY_PACK} 颗雕花木骰！`, 'success');
        this.relayout();
      });
    }
    this.root.addChild(b2);
  }

  private _claimAdExtraDice(): void {
    if (this._adBusy || this._state.adExtraUsed) return;
    this._adBusy = true;
    Platform.showRewardedVideo('secret_game', () => {
      this._adBusy = false;
      applyBuyExtraDice(this._state, true);
      this._showOutOfDiceModal = false;
      AudioManager.play('recipe_paper');
      Platform.showToast(`免费领到 ${DICE_BUY_PACK} 颗木骰，继续冲暗库！`, 'success');
      this.relayout();
    }, () => { this._adBusy = false; });
  }

  private _drawRemoteDicePicker(onReady: () => void): void {
    destroyDisplayChildren(this._modalHost);
    const w = Game.designWidth;
    const h = Game.logicHeight;
    const dim = new PIXI.Graphics();
    fillRect(dim, 0, 0, w, h, 0x100804);
    dim.alpha = 0.68;
    dim.eventMode = 'static';
    dim.on('pointertap', () => {
      this._showRemotePicker = false;
      this.relayout();
    });
    this._modalHost.addChild(dim);

    const pw = 560;
    const ph = 436;
    const card = new PIXI.Container();
    card.position.set((w - pw) / 2, (h - ph) / 2);
    card.eventMode = 'static';
    card.on('pointertap', (e) => e.stopPropagation());
    this._modalHost.addChild(card);

    drawStretchSheet(card, SCENE_ART.sheet, 0, 0, pw, ph, 56, 56);
    const titleStr = this._remoteViaAd ? '看广告 · 免费遥控骰子' : `遥控骰子（${DICE_REMOTE_COST} 金）`;
    const title = makeText('display', titleStr, SCENE_INK.ink, { size: 30 });
    title.anchor.set(0.5, 0);
    title.position.set(pw / 2, 24);
    card.addChild(title);

    const sub = makeText('body', '任选本次步数，精准落进「古集暗库」或「古集牌坊」！', SCENE_INK.soft, { size: 20 });
    sub.anchor.set(0.5, 0);
    sub.position.set(pw / 2, 66);
    card.addChild(sub);

    const colGap = 22;
    const rowGap = 16;
    const itemW = 144;
    const itemH = 104;
    const gridX = (pw - (itemW * 3 + colGap * 2)) / 2;

    ([1, 2, 3, 4, 5, 6] as const).forEach((face, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cell = new PIXI.Container();
      cell.position.set(gridX + col * (itemW + colGap), 112 + row * (itemH + rowGap));
      cell.eventMode = 'static';
      cell.cursor = 'pointer';
      const bg = new PIXI.Graphics();
      bg.lineStyle(2, 0x9C6B3A, 0.9);
      bg.beginFill(0xFFF8E6, 0.96);
      bg.drawRoundedRect(0, 0, itemW, itemH, 14);
      bg.endFill();
      cell.addChild(bg);

      const sp = sceneSprite(DICE_FACE_PATHS[face - 1], 66, 66);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(42, itemH / 2);
        cell.addChild(sp);
      }

      const targetIdx = (this._state.pos + face) % DICE_BOARD_TILES.length;
      const targetTile = DICE_BOARD_TILES[targetIdx];
      const fTxt = makeText('heading', `${face} 点`, SCENE_INK.ink, { size: 22 });
      fTxt.position.set(80, 20);
      cell.addChild(fTxt);

      const tTxt = makeText('caption', targetTile.name, SCENE_INK.red, { size: 16, fontWeight: '700' });
      tTxt.position.set(80, 54);
      fitTextWidth(tTxt, itemW - 86);
      cell.addChild(tTxt);

      bindUiClick(cell);
      cell.on('pointertap', () => {
        if (this._remoteViaAd) {
          if (this._adBusy) return;
          this._adBusy = true;
          Platform.showRewardedVideo('secret_game', () => {
            this._adBusy = false;
            this._showRemotePicker = false;
            this.relayout();
            this._triggerRoll(face, true);
          }, () => { this._adBusy = false; });
        } else {
          if (!KitchenManager.trySpend(DICE_REMOTE_COST)) return;
          this._showRemotePicker = false;
          this.relayout();
          this._triggerRoll(face, false);
        }
      });
      card.addChild(cell);
    });

    const cancel = makeSlicedButton({ label: '先不用', width: 170, height: 50, skin: 'cream', textColor: SCENE_INK.soft, fontSize: 22, onReady });
    cancel.position.set((pw - 170) / 2, ph - 70);
    cancel.on('pointertap', () => {
      this._showRemotePicker = false;
      this.relayout();
    });
    card.addChild(cancel);
  }

  private _drawOutOfDiceModal(onReady: () => void): void {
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
    const title = makeText('display', '木骰用完啦！', SCENE_INK.ink, { size: 34 });
    title.anchor.set(0.5, 0);
    title.position.set(pw / 2, 28);
    card.addChild(title);

    const desc = makeText(
      'body',
      `当前已攒 ${this._state.coins} 通宝（绕 ${this._state.laps} 圈）\n续几颗骰子再冲一把古集暗库或牌坊绕圈箱？`,
      SCENE_INK.soft,
      { size: 21, wordWrap: true, wordWrapWidth: pw - 72, align: 'center' },
    );
    desc.anchor.set(0.5, 0);
    desc.position.set(pw / 2, 92);
    card.addChild(desc);

    let btnY = 196;
    if (!this._state.adExtraUsed) {
      const adBtn = makeAdButton({
        label: `看广告 · 免费领 ${DICE_BUY_PACK} 颗骰子`,
        width: 340,
        height: 62,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      });
      adBtn.position.set((pw - 340) / 2, btnY);
      adBtn.on('pointertap', () => this._claimAdExtraDice());
      card.addChild(adBtn);
      btnY += 76;
    } else {
      const cost = nextBuyDiceCost(this._state);
      if (cost !== null) {
        const gBtn = makeCoinButton({
          prefix: `加买 ${DICE_BUY_PACK} 颗骰子`,
          price: cost,
          width: 320,
          height: 60,
          skin: KitchenManager.save.money >= cost ? 'gold' : 'cream',
          textColor: KitchenManager.save.money >= cost ? 0x3B1F08 : 0x8A7358,
          fontSize: 22,
          onReady,
        });
        gBtn.position.set((pw - 320) / 2, btnY);
        gBtn.on('pointertap', () => {
          if (!KitchenManager.trySpend(cost)) return;
          applyBuyExtraDice(this._state, false);
          this._showOutOfDiceModal = false;
          AudioManager.play('event_pop');
          this.relayout();
        });
        card.addChild(gBtn);
        btnY += 76;
      }
    }

    const doneBtn = makeSlicedButton({
      label: '见好就收 · 结算奖励',
      width: 280,
      height: 54,
      skin: 'olive',
      fontSize: 22,
      onReady,
    });
    doneBtn.position.set((pw - 280) / 2, Math.max(btnY, ph - 82));
    doneBtn.on('pointertap', () => {
      this._showOutOfDiceModal = false;
      this._state.finished = true;
      this._finishGame();
    });
    card.addChild(doneBtn);
  }

  private _triggerRoll(forcedFace?: 1 | 2 | 3 | 4 | 5 | 6, viaAd = false): void {
    const startPos = this._state.pos;
    const outcome = rollDiceBoard(this._state, forcedFace, viaAd);
    if (!outcome) return;

    AudioManager.play('ui_click');
    this._pendingOutcome = outcome;
    this._animating = true;
    this._animPhase = 'spin';
    this._animTimer = 0;
    this._hopFromIdx = startPos;
    this._hopQueue = [...outcome.path, ...(outcome.chainedPath ?? [])];
    this._hopToIdx = this._hopQueue[0] ?? startPos;
    this._hopProgress = 0;
  }

  private _tick = (): void => {
    if (!this._isOpen || !this._animating) return;
    const dt = Math.min(0.05, Math.max(0.001, Game.ticker.deltaMS / 1000));

    if (this._animPhase === 'spin') {
      this._animTimer += dt;
      if (this._diceSprite) {
        const spinFace = (Math.floor(this._animTimer * 24) % 6) + 1;
        this._diceSprite.texture = gameTexture(DICE_FACE_PATHS[spinFace - 1]);
        this._diceSprite.rotation = Math.sin(this._animTimer * 32) * 0.25;
      }
      if (this._animTimer >= 0.36) {
        this._animPhase = 'hop';
        this._animTimer = 0;
        if (this._pendingOutcome && this._diceSprite) {
          this._shownFace = this._pendingOutcome.face;
          this._diceSprite.texture = gameTexture(DICE_FACE_PATHS[this._shownFace - 1]);
          this._diceSprite.rotation = 0;
        }
      }
      return;
    }

    if (this._animPhase === 'hop') {
      this._hopProgress += dt / 0.14;
      const from = this._tileCenters[this._hopFromIdx];
      const to = this._tileCenters[this._hopToIdx];
      if (this._pawnSprite && from && to) {
        const t = Math.min(1, this._hopProgress);
        const arc = Math.sin(t * Math.PI) * 28;
        this._pawnSprite.position.set(
          from.x + (to.x - from.x) * t,
          from.y + (to.y - from.y) * t + 8 - arc,
        );
      }
      if (this._hopProgress >= 1) {
        AudioManager.play('ui_click');
        this._hopFromIdx = this._hopToIdx;
        this._hopQueue.shift();
        if (this._hopQueue.length > 0) {
          this._hopToIdx = this._hopQueue[0];
          this._hopProgress = 0;
        } else {
          const outcome = this._pendingOutcome;
          this._animating = false;
          this._animPhase = 'idle';
          this._pendingOutcome = null;
          AudioManager.play(outcome?.passedStart || outcome?.primary.tileIndex === 8 ? 'recipe_paper' : 'event_pop');
          const landedFoods: Array<{ defId: string; qty: number }> = [];
          if (outcome?.lapFood) landedFoods.push(outcome.lapFood);
          if (outcome?.primary.foodGained) landedFoods.push(outcome.primary.foodGained);
          if (outcome?.chained?.foodGained) landedFoods.push(outcome.chained.foodGained);

          if (outcome?.passedStart) {
            const extraStr = outcome.lapFood ? ` · ${formatSecretFoodToast(outcome.lapFood.defId, outcome.lapFood.qty)}` : '';
            Platform.showToast(`绕完第 ${this._state.laps} 圈！通宝 +${outcome.lapCoins}${extraStr}`, 'success');
          } else if (outcome) {
            const msg = outcome.chained ? `${outcome.primary.title} → ${outcome.chained.desc}` : outcome.primary.desc;
            Platform.showToast(msg, 'success');
          }
          if (outcome?.finishedAfter) {
            if (!this._state.adExtraUsed || nextBuyDiceCost(this._state) !== null) {
              this._showOutOfDiceModal = true;
            } else {
              this._state.finished = true;
              this._finishGame();
              return;
            }
          }
          this.relayout();
          if (landedFoods.length > 0) {
            playSecretLootFloats(this._lootFxLayer, landedFoods, { startYRatio: 0.50 });
          }
        }
      }
    }
  };

  private _finishGame(): void {
    if (this._settledSummary) return;
    const unowned = unownedSecretRecipes(KitchenManager.save);
    this._settledSummary = settleDiceBoardRewards(this._state, unowned);
    AudioManager.play('recipe_paper');
    this._drawSettlementModal(this._settledSummary, () => {});
    if (this._settledSummary.foods.length > 0) {
      playSecretLootFloats(this._lootFxLayer, this._settledSummary.foods, { startYRatio: 0.56 });
    }
  }

  private _drawSettlementModal(summary: DiceRewardSummary, onReady: () => void): void {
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
    const title = makeText('display', '古集掷骰巡街 · 结算', SCENE_INK.ink, { size: 32 });
    title.anchor.set(0.5, 0);
    title.position.set(pw / 2, 26);
    card.addChild(title);

    const rankSeal = makeSealStamp(`${summary.rank} 级`, 70, -0.1);
    rankSeal.position.set(pw - 74, 60);
    card.addChild(rankSeal);

    drawInkDivider(card, 32, 82, pw - 64, 0.36);

    const lapTxt = makeText(
      'heading',
      `巡街绕行 ${summary.laps} 圈${summary.bonusCoins > 0 ? ` · 评级追加 +${summary.bonusCoins} 通宝` : ''}`,
      SCENE_INK.soft,
      { size: 22 },
    );
    lapTxt.anchor.set(0.5, 0);
    fitTextWidth(lapTxt, pw - 56);
    lapTxt.position.set(pw / 2, 102);
    card.addChild(lapTxt);

    const coinRow = new PIXI.Container();
    const cSp = sceneSprite(COIN_ART, 44, 44);
    if (cSp) {
      cSp.anchor.set(0, 0.5);
      coinRow.addChild(cSp);
    }
    const cTxt = makeText('number', `古集通宝 +${summary.coins}`, 0x8F3519, { size: 30 });
    cTxt.anchor.set(0, 0.5);
    cTxt.position.set(52, 0);
    coinRow.addChild(cTxt);
    coinRow.position.set((pw - (52 + cTxt.width)) / 2, 174);
    card.addChild(coinRow);

    drawInkDivider(card, 32, 220, pw - 64, 0.32);

    const shownFoods = summary.foods.slice(0, 4);
    if (shownFoods.length > 0) {
      const fHead = makeText('heading', '本局巡街拾获食材', SCENE_INK.ink, { size: 22 });
      fHead.anchor.set(0.5, 0);
      fHead.position.set(pw / 2, 236);
      card.addChild(fHead);

      const step = Math.min(144, Math.floor((pw - 46) / shownFoods.length));
      const iconSize = shownFoods.length <= 2 ? 122 : shownFoods.length === 3 ? 108 : 96;
      const startX = pw / 2 - ((shownFoods.length - 1) * step) / 2;
      shownFoods.forEach((f, idx) => {
        const fx = startX + idx * step;
        const disp = makeSecretFoodDisplay({
          defId: f.defId,
          size: iconSize,
          qty: f.qty,
          showName: true,
          showFootprint: true,
          maxNameW: step - 8,
        });
        disp.position.set(fx, 336);
        card.addChild(disp);
      });
    } else {
      const tip = makeText('body', '善用遥控骰精准踩进「古集暗库」或绕圈开牌坊盲箱可赢秘境稀货！', SCENE_INK.muted, {
        size: 19,
        wordWrap: true,
        wordWrapWidth: pw - 84,
        align: 'center',
      });
      tip.anchor.set(0.5);
      tip.position.set(pw / 2, 330);
      card.addChild(tip);
    }

    if (summary.bonusRecipe) {
      const rName = recipeById(summary.bonusRecipe)?.name ?? summary.bonusRecipe;
      const bonus = makeText('heading', `S 级惊喜：领悟御膳《${rName}》！`, SCENE_INK.red, { size: 23 });
      bonus.anchor.set(0.5, 0);
      fitTextWidth(bonus, pw - 48);
      bonus.position.set(pw / 2, 444);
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
