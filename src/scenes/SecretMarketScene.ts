import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { CdnAssetService } from '@/core/CdnAssetService';
import { EventBus } from '@/core/EventBus';
import { EV } from '@/config/events';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { SceneManager, type Scene } from '@/core/SceneManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { KitchenManager } from '@/managers/KitchenManager';
import {
  SECRET_ITEM_LIST,
  SECRET_LANTERN_COST,
  SECRET_NODE_META,
  SECRET_STALL_EXTRA_COST,
  SECRET_VAULT_EXTRA_COST,
  addRewardsToSecretRun,
  basketCellKind,
  canUseDailyAd,
  dailyAdLeft,
  discardSecretSatchelItem,
  footprint,
  fridgeCap,
  fridgeItemName,
  fridgeItemPrice,
  fridgeItemQty,
  fridgeKind,
  getItem,
  hasHiddenFogAhead,
  itemArea,
  itemVisualTier,
  markCurrentNodeResolved,
  moveSecretStagingToBasket,
  previewFridgeAfterHaul,
  rarityStyleOf,
  rarityTierLabel,
  recipeById,
  repackSecretSatchelInPlace,
  resolveMerchantGamble,
  revealFogLayers,
  rollBlackMerchantDeals,
  rollMistDetourOutcome,
  rollSecretStallBoard,
  rollSecretVaultChest,
  rollShrineFortune,
  secretRouteRows,
  secretSatchelTotalCells,
  secretSatchelUsedCells,
  secretSatchelZoneStats,
  secretStepsLeft,
  stepIntoSecretNode,
  unlockSecretBasketFlex,
  type BasketItem,
  type BlackMerchantDeal,
  type ExtractedItem,
  type FridgeItem,
  type MistDetourOutcome,
  type Rarity,
  type SecretMarketRun,
  type SecretMazeNode,
  type SecretRunSettlement,
  type SecretStagingItem,
  type SecretStallBoard,
  type ShrineFortuneResult,
  type VaultChestDrop,
} from '@/sim';
import { CARD_FRAME } from '@/gameobjects/market/MapView';
import { MergeFruitOverlay } from '@/gameobjects/ui/MergeFruitOverlay';
import { DiceBoardOverlay } from '@/gameobjects/ui/DiceBoardOverlay';
import { SecretShopPanel } from '@/gameobjects/ui/SecretShopPanel';
import {
  SCENE_ART,
  SCENE_INK,
  drawInkDivider,
  drawPlaqueTitle,
  drawSceneWall,
  drawStretchSheet,
  makeRaritySeal,
  makeSceneRoot,
  makeSealStamp,
  sceneArtPaths,
  sceneSprite,
} from '@/gameobjects/ui/scenePanel';
import {
  formatSecretFoodToast,
  makeSecretFoodDisplay,
  playSecretLootFloats,
} from '@/gameobjects/ui/secretLootUi';
import {
  applyFit,
  dishTexture,
  fitCover,
  fitSpriteInBox,
  gameTexture,
  getPersistentKeepPaths,
  isTextureReady,
  itemLookTexture,
  resolveItemAssetPath,
  trimTexturesToBudget,
  watchTextures,
} from '@/utils/assets';
import { secretMarketSecondaryDiskPaths } from '@/utils/outingAssets';
import { destroyDisplayChildren, isStageMounted } from '@/utils/destroy';
import {
  HUD_ICON,
  MARKET_PROP_ART,
  P0_ART,
  UI_PALETTE,
  attachSpriteContour,
  bindUiClick,
  drawItemSlotBox,
  drawRarityFrame,
  fillRect,
  fitTextWidth,
  makeAdButton,
  makeCoinButton,
  makeHandProgressBar,
  makeLabel,
  makeSlicedButton,
  makeText,
  uiBarPaths,
} from '@/utils/ui';

const MAZE_BG = 'subpkg_images/special_secret_maze_bg.jpg';
const FOG_ART = 'subpkg_images/special_secret_fog.png';
const COIN_ART = 'subpkg_images/special_secret_coin.png';
const LANTERN_ART = 'subpkg_images/special_secret_lantern.png';
const CHEST_ART = 'subpkg_images/special_secret_chest.png';
const WALL_STALL = 'subpkg_images/scene_gacha_wall.png';
const WALL_WOOD = 'subpkg_images/scene_pk_cellar_wall.png';

/** 与常规菜场 MapView.ts 严格一致的 3 排纵深透视参数！ */
const FRAME_RATIO = 392 / 264;
const WIN = { x: 0.0727, y: 0.2333, w: 0.8545, h: 0.7034 };
const LANE_X = [0.2, 0.5, 0.8];
const CARD_FRACTION = 0.285;
const ROW_SCALES = [1, 0.64, 0.44];
const ROW_GAP = 24;
const ROW_MODES = ['full', 'peek', 'far'] as const;
const TITLE_FONT = 'Songti SC, STSong, PingFang SC, serif';

const INK = 0x2A2018;
const RED_INK = 0xB8361F;
const CREAM = 0xFFF8EC;

interface SecretRouteCell {
  node: SecretMazeNode;
  card: PIXI.Container;
  cx: number;
  cy: number;
  top: number;
  bottom: number;
  width: number;
}

interface SecretRouteMapView {
  root: PIXI.Container;
  links: PIXI.Graphics;
  rows: SecretRouteCell[][];
}

type ActiveModal =
  | { kind: 'stall'; nodeId: string; board: SecretStallBoard; opened: number[]; extraUsed: boolean }
  | { kind: 'merchant'; nodeId: string; deals: BlackMerchantDeal[]; boughtIds: string[]; gambleText?: string }
  | { kind: 'shrine'; nodeId: string; fortune: ShrineFortuneResult; rerolled: boolean }
  | { kind: 'detour'; nodeId: string; outcome: MistDetourOutcome }
  | { kind: 'vault'; nodeId: string; chests: VaultChestDrop[]; extraUsed: boolean }
  | { kind: 'satchel'; returnTo?: Extract<ActiveModal, { kind: 'vault' }> }
  | { kind: 'fridge_unpack'; result: SecretRunSettlement; sellUids: Set<string>; page: number }
  | { kind: 'settlement'; result: SecretRunSettlement };

export class SecretMarketScene implements Scene {
  readonly name = 'secretMarket';
  readonly container = new PIXI.Container();

  private static _queuedRun: SecretMarketRun | null = null;
  static queue(run: SecretMarketRun): void {
    SecretMarketScene._queuedRun = run;
  }

  private _bg = new PIXI.Container();
  private _body = new PIXI.Container();
  private _hud = new PIXI.Container();
  private _dock = new PIXI.Container();
  private _modalHost = new PIXI.Container();
  private _fxLayer = new PIXI.Container();

  private _run: SecretMarketRun | null = null;
  private _modal: ActiveModal | null = null;
  private _satchelSelectedUid: string | null = null;
  private _stagingPage = 0;
  private _mapView: SecretRouteMapView | null = null;
  private _walking = false;
  private _walkTimer = { t: 0 };
  private _mergeOverlay = new MergeFruitOverlay();
  private _diceOverlay = new DiceBoardOverlay();
  private _shopPanel = new SecretShopPanel();
  private _settled = false;
  private _adBusy = false;
  private _prefetchEpoch = 0;

  private _startSecondaryDiskPrefetch(): void {
    const epoch = ++this._prefetchEpoch;
    const paths = secretMarketSecondaryDiskPaths();
    if (!paths.length) return;
    void (async () => {
      for (let i = 0; i < paths.length; i++) {
        if (epoch !== this._prefetchEpoch || !this.container.parent) return;
        try {
          await CdnAssetService.download(paths[i]);
        } catch { /* ignore */ }
        if (i + 1 < paths.length) {
          await new Promise<void>((r) => globalThis.setTimeout(r, 90));
        }
      }
    })();
  }

  private _trimAfterSubOverlay(): void {
    globalThis.setTimeout(() => {
      if (!this.container.parent) return;
      trimTexturesToBudget(52, true, getPersistentKeepPaths());
    }, 60);
  }

  constructor() {
    this.container.eventMode = 'static';
    this._fxLayer.eventMode = 'none';
    this.container.addChild(this._bg, this._body, this._hud, this._dock, this._modalHost, this._fxLayer);
  }

  onEnter(): void {
    this._run = SecretMarketScene._queuedRun;
    SecretMarketScene._queuedRun = null;
    this._modal = null;
    this._satchelSelectedUid = null;
    this._stagingPage = 0;
    this._settled = false;
    this._walking = false;
    this._adBusy = false;
    this._body.alpha = 1;
    destroyDisplayChildren(this._fxLayer);
    if (!this._run) {
      SceneManager.switchTo('destinations');
      return;
    }
    EventBus.on(EV.kitchenChanged, this._onKitchen);
    AudioManager.playBgm('outing');
    this.relayout();
    this._startSecondaryDiskPrefetch();
    if (this._run.visionAll) {
      Platform.showToast('羊肚菌炖鸡食效生效：整片晨雾秘境迷雾全开！', 'success');
    }
  }

  onExit(): void {
    this._prefetchEpoch += 1;
    EventBus.off(EV.kitchenChanged, this._onKitchen);
    TweenManager.cancelTarget(this._walkTimer);
    TweenManager.cancelTarget(this._body);
    this._walking = false;
    this._adBusy = false;
    this._mapView = null;
    this._mergeOverlay.close(true);
    this._diceOverlay.close(true);
    this._shopPanel.close(true);
    this._modal = null;
    destroyDisplayChildren(this._bg);
    destroyDisplayChildren(this._body);
    destroyDisplayChildren(this._hud);
    destroyDisplayChildren(this._dock);
    destroyDisplayChildren(this._modalHost);
    destroyDisplayChildren(this._fxLayer);
  }

  private _onKitchen = (): void => {
    if (this.container.parent && !this._walking) this.relayout();
  };

  private _hudTop(): number {
    return Math.max(6, (Number.isFinite(Game.safeTop) ? Game.safeTop : 96) - 4);
  }

  private _pillY(): number {
    return this._hudTop() + 132;
  }

  private _hudFloor(): number {
    return this._pillY() + 62;
  }

  relayout(): void {
    if (!this._run || this._walking) return;
    destroyDisplayChildren(this._bg);
    destroyDisplayChildren(this._body);
    destroyDisplayChildren(this._hud);
    destroyDisplayChildren(this._dock);
    destroyDisplayChildren(this._modalHost);
    this._mapView = null;

    const w = Game.designWidth;
    const h = Game.logicHeight;
    this.container.hitArea = new PIXI.Rectangle(0, 0, w, h);

    const onReady = () => {
      if (this.container.parent && !this._walking) this.relayout();
    };

    watchTextures([
      MAZE_BG,
      CARD_FRAME,
      FOG_ART,
      COIN_ART,
      LANTERN_ART,
      CHEST_ART,
      WALL_STALL,
      WALL_WOOD,
      MARKET_PROP_ART.mysterySack,
      P0_ART.adClapper,
      HUD_ICON.coin,
      HUD_ICON.clock,
      HUD_ICON.basket,
      HUD_ICON.leave,
      ...sceneArtPaths(),
      ...uiBarPaths(),
      ...Object.values(SECRET_NODE_META).map((m) => m.cardPath),
    ], onReady);

    // ── 全屏晨雾古集山水底图 ───────────────────────────────────────────────
    const fallback = new PIXI.Graphics();
    fillRect(fallback, 0, 0, w, h, 0x1A2126);
    this._bg.addChild(fallback);
    const bgTex = gameTexture(MAZE_BG);
    if (isTextureReady(bgTex)) {
      const sp = new PIXI.Sprite(bgTex);
      applyFit(sp, fitCover(bgTex.width, bgTex.height, w, h));
      this._bg.addChild(sp);
    }

    // ── 顶部常规菜场同款 HUD（悬挂天色木匾 + 金币/通宝/行囊宣纸条 + 收工木章）──
    this._drawHud(w, onReady);

    // ── 中部 3 排纵深透视卡片路线（与常规菜场 MapView 完全一致！） ───────────
    const cardsBottom = Math.round(h * 0.74);
    this._drawPerspectiveRoute(w, this._hudFloor() + 10, cardsBottom, onReady);

    // ── 底部清爽操作条（提灯探雾 + 古集暗标铺） ────────────────────────────
    this._drawBottomDock(w, h, cardsBottom, onReady);

    // ── 节点互动弹窗（盲盖三篓 / 黑市商 / 签筒亭 / 迷雾深巷 / 暗库 / 结算）───
    if (this._modal) {
      this._drawModal(this._modal, onReady);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 顶部 HUD：对齐 MarketScene 悬挂胡桃木匾 + 宣纸滑条 + 胡桃木圆章按钮
  // ═══════════════════════════════════════════════════════════════════════════

  private _drawHud(w: number, onReady: () => void): void {
    const run = this._run!;
    const save = KitchenManager.save;
    const top = this._hudTop();
    const cx = w / 2;
    const stepsLeft = secretStepsLeft(run);
    const urgent = stepsLeft <= 2 && !run.completed;

    // 1. 中央悬挂木匾（迷雾余步）
    const pw = 244;
    const ph = 122;
    const pTex = gameTexture(SCENE_ART.plaque);
    if (isTextureReady(pTex)) {
      const sp = new PIXI.Sprite(pTex);
      sp.width = pw;
      sp.height = ph;
      sp.anchor.set(0.5, 0);
      sp.position.set(cx, top - 16);
      this._hud.addChild(sp);
    } else {
      const g = new PIXI.Graphics();
      g.lineStyle(2.8, INK, 1);
      g.beginFill(0x8B5A2B, 1);
      g.drawRoundedRect(cx - pw / 2, top + 6, pw, 96, 16);
      g.endFill();
      this._hud.addChild(g);
    }
    const faceCy = top + 60;
    const lSp = sceneSprite(LANTERN_ART, 46, 46);
    if (lSp) {
      lSp.anchor.set(0.5);
      lSp.position.set(cx - 72, faceCy - 10);
      this._hud.addChild(lSp);
    }
    const cap = makeText('heading', '迷雾', CREAM, { size: 22, stroke: 0x2A180C, strokeWidth: 5 });
    cap.anchor.set(0.5);
    cap.position.set(cx - 72, faceCy + 22);
    this._hud.addChild(cap);

    const num = makeLabel(`${stepsLeft}`, 58, urgent ? 0xF0503E : 0xFFE074, {
      fontFamily: TITLE_FONT,
      fontWeight: '700',
      stroke: '#2A180C',
      strokeThickness: 7,
    });
    num.anchor.set(0.5);
    num.position.set(cx + 14, faceCy + 2);
    this._hud.addChild(num);

    const unit = makeText('caption', '步', CREAM, { size: 22, fontWeight: '700', stroke: 0x2A180C, strokeWidth: 4 });
    unit.anchor.set(0, 0.5);
    unit.position.set(cx + 14 + num.width / 2 + 4, faceCy + 10);
    this._hud.addChild(unit);

    // 2. 左上角：晨雾天时挂签
    const wChip = new PIXI.Container();
    wChip.position.set(14, top + 8);
    const w1 = makeText('heading', '晨雾秘境', 0x3D5A66, { size: 22 });
    const w2 = makeText('caption', run.visionAll ? '食效·迷雾全开' : `今日第 ${run.attempt} 趟`, 0x5A422D, { size: 19, fontWeight: '700' });
    const cw = Math.min(206, Math.max(152, Math.ceil(Math.max(w1.width, w2.width)) + 30));
    const ch = 68;
    const cbg = new PIXI.Graphics();
    cbg.beginFill(0x160E08, 0.26);
    cbg.drawRoundedRect(0, 4, cw, ch, 12);
    cbg.endFill();
    cbg.lineStyle(2.4, 0x3D5A66, 0.95);
    cbg.beginFill(0xEEF5F6, 0.96);
    cbg.drawRoundedRect(0, 0, cw, ch, 12);
    cbg.endFill();
    cbg.lineStyle(1.2, INK, 0.85);
    cbg.beginFill(0xE8BE66, 1);
    cbg.drawCircle(11, 11, 3.5);
    cbg.endFill();
    w1.position.set(20, 8);
    w2.position.set(14, 38);
    fitTextWidth(w1, cw - 24);
    fitTextWidth(w2, cw - 24);
    wChip.addChild(cbg, w1, w2);
    this._hud.addChild(wChip);

    // 3. 右上角：收工胡桃木圆章钮
    const leave = this._roundIconBtn(
      HUD_ICON.leave,
      run.completed ? '结算归家' : '收工',
      () => this._finishAndSettle(),
      run.completed,
    );
    leave.position.set(w - 14 - 96, top);
    this._hud.addChild(leave);

    // 4. 第二排：金币签 + 通宝签 + 行囊进度牌
    const pillY = this._pillY();
    const gap = 10;
    const coinW = 166;
    const tokenW = 186;
    const bagW = 248;
    const totalRowW = coinW + tokenW + bagW + gap * 2;
    const rowX = Math.round((w - totalRowW) / 2);

    const goldSlip = this._makeHudSlip(coinW, HUD_ICON.coin, `${save.money}`, INK);
    goldSlip.position.set(rowX, pillY + 3);
    this._hud.addChild(goldSlip);

    const tokenSlip = this._makeHudSlip(tokenW, COIN_ART, `+${run.earnedCoins} 通宝`, 0x8F3519);
    tokenSlip.position.set(rowX + coinW + gap, pillY + 3);
    this._hud.addChild(tokenSlip);

    const bagPlaque = this._makeSatchelHudPlaque(bagW, onReady);
    bagPlaque.position.set(rowX + coinW + tokenW + gap * 2, pillY);
    bagPlaque.on('pointertap', () => {
      AudioManager.play('ui_open');
      this._modal = { kind: 'satchel' };
      this.relayout();
    });
    this._hud.addChild(bagPlaque);
  }

  private _makeHudSlip(width: number, iconPath: string, text: string, color: number): PIXI.Container {
    const root = new PIXI.Container();
    const h = 48;
    const barX = 18;
    const barW = width - barX;
    const bg = new PIXI.Graphics();
    bg.beginFill(0x160E08, 0.26);
    bg.drawRoundedRect(barX, 4, barW, h, 10);
    bg.endFill();
    bg.lineStyle(2.4, INK, 1);
    bg.beginFill(0xFAF0DA, 0.98);
    bg.drawRoundedRect(barX, 0, barW, h, 10);
    bg.endFill();
    bg.lineStyle(2, INK, 1);
    bg.beginFill(0x7A4B24, 1);
    bg.drawRoundedRect(barX + barW - 8, -1, 8, h + 2, 4);
    bg.endFill();
    root.addChild(bg);

    const num = makeText('number', text, color, { size: 22, stroke: 0xFFFDF8, strokeWidth: 3 });
    num.anchor.set(0.5);
    fitTextWidth(num, barW - 32);
    num.position.set(barX + 16 + (barW - 28) / 2, h / 2 - 0.5);
    root.addChild(num);

    const sp = sceneSprite(iconPath, 44, 44);
    if (sp) {
      sp.anchor.set(0.5);
      sp.position.set(20, h / 2);
      root.addChild(sp);
    }
    return root;
  }

  private _makeSatchelHudPlaque(width: number, onReady: () => void): PIXI.Container {
    const run = this._run!;
    const root = new PIXI.Container();
    const h = 54;
    const barX = 22;
    const barW = width - barX;
    const used = secretSatchelUsedCells(run);
    const total = secretSatchelTotalCells(run);
    const full = used >= total;

    const bg = new PIXI.Graphics();
    bg.beginFill(0x160E08, 0.28);
    bg.drawRoundedRect(barX, 4, barW, h, 12);
    bg.endFill();
    bg.lineStyle(2.4, full ? RED_INK : INK, 1);
    bg.beginFill(full ? 0xFCE8E2 : 0xFAF0DA, 0.98);
    bg.drawRoundedRect(barX, 0, barW, h, 12);
    bg.endFill();
    bg.lineStyle(2, INK, 1);
    bg.beginFill(0x7A4B24, 1);
    bg.drawRoundedRect(barX + barW - 8, -1, 8, h + 2, 4);
    bg.endFill();
    root.addChild(bg);

    const innerX = barX + 30;
    const innerW = barW - 44;
    const lbl = makeText('caption', `行囊 · ${used}/${total}格`, full ? RED_INK : INK, { size: 20, fontWeight: '700' });
    lbl.position.set(innerX, 4);
    fitTextWidth(lbl, innerW);
    root.addChild(lbl);

    const bar = makeHandProgressBar({
      width: innerW,
      height: 15,
      ratio: used > 0 ? Math.max(0.08, used / Math.max(1, total)) : 0,
      onReady,
    });
    bar.node.position.set(innerX, 32);
    root.addChild(bar.node);

    const sp = sceneSprite(HUD_ICON.basket, 52, 52);
    if (sp) {
      sp.anchor.set(0.5);
      sp.position.set(24, h / 2);
      root.addChild(sp);
    }

    // 暂存木案有待整理鲜货时，在行囊牌右上角亮醒目朱砂角标
    if (run.staging.length > 0) {
      const badge = new PIXI.Graphics();
      badge.lineStyle(2, INK, 1);
      badge.beginFill(0xD93822, 1);
      badge.drawRoundedRect(width - 78, -11, 80, 22, 10);
      badge.endFill();
      root.addChild(badge);
      const bt = makeText('caption', `暂存 ${run.staging.length}`, 0xFFF9EC, { size: 13, fontWeight: '700' });
      bt.anchor.set(0.5);
      bt.position.set(width - 38, 0);
      root.addChild(bt);
    }

    root.eventMode = 'static';
    root.cursor = 'pointer';
    root.hitArea = new PIXI.Rectangle(0, -4, width, h + 8);
    bindUiClick(root);
    return root;
  }

  private _roundIconBtn(icon: string, label: string, onTap: () => void, highlight = false): PIXI.Container {
    const size = 96;
    const root = new PIXI.Container();
    if (highlight) {
      const halo = new PIXI.Graphics();
      halo.beginFill(0xF2C14D, 0.36);
      halo.drawCircle(size / 2, size / 2, size / 2 + 12);
      halo.endFill();
      root.addChild(halo);
      const pulse = (): void => {
        if (!isStageMounted(halo)) return;
        TweenManager.to({
          target: halo,
          props: { alpha: 0.25 },
          duration: 0.55,
          ease: Ease.easeInOutQuad,
          onComplete: () => {
            if (!isStageMounted(halo)) return;
            TweenManager.to({ target: halo, props: { alpha: 1 }, duration: 0.55, ease: Ease.easeInOutQuad, onComplete: pulse });
          },
        });
      };
      pulse();
    }
    const plate = new PIXI.Graphics();
    plate.beginFill(0x180F07, 0.28);
    plate.drawCircle(size / 2 + 1, size / 2 + 3.5, size / 2);
    plate.endFill();
    plate.lineStyle(3.2, INK, 1);
    plate.beginFill(highlight ? 0xE2843A : 0xC46A3A);
    plate.drawCircle(size / 2, size / 2, size / 2 - 2);
    plate.endFill();
    plate.lineStyle(highlight ? 3.5 : 2, 0xF5CB68, highlight ? 1 : 0.88);
    plate.drawCircle(size / 2, size / 2, size / 2 - 8);
    root.addChild(plate);

    const spr = sceneSprite(icon, 66, 66);
    if (spr) {
      spr.anchor.set(0.5);
      spr.position.set(size / 2, size / 2 - 4);
      root.addChild(spr);
    }

    const pw = Math.max(size + 8, label.length * 22 + 20);
    const ph = 30;
    const px = Math.round((size - pw) / 2);
    const py = size - 14;
    const namePlate = new PIXI.Graphics();
    namePlate.lineStyle(2.4, INK, 1);
    namePlate.beginFill(UI_PALETTE.walnutDark, 1);
    namePlate.drawRoundedRect(px, py, pw, ph, 10);
    namePlate.endFill();
    namePlate.lineStyle(1, 0xD6A660, 0.8);
    namePlate.drawRoundedRect(px + 2.5, py + 2.5, pw - 5, ph - 5, 8);
    root.addChild(namePlate);

    const tag = makeText('caption', label, CREAM, { size: 22, fontWeight: '700', stroke: 0x241408, strokeWidth: 3 });
    tag.anchor.set(0.5);
    fitTextWidth(tag, pw - 12);
    tag.position.set(size / 2, py + ph / 2 - 0.5);
    root.addChild(tag);

    root.eventMode = 'static';
    root.cursor = 'pointer';
    root.hitArea = new PIXI.Rectangle(-8, -6, size + 16, size + 28);
    bindUiClick(root);
    root.on('pointertap', onTap);
    return root;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3 排纵深透视路径渲染（与 MapView.ts 同款胡桃木窗口卡 + 双层路线连线）
  // ═══════════════════════════════════════════════════════════════════════════

  private _drawPerspectiveRoute(w: number, top: number, bottom: number, onReady: () => void): void {
    const run = this._run!;
    const rows = secretRouteRows(run, 3);
    if (run.completed || rows.length === 0) {
      const doneBtn = makeSlicedButton({
        label: '已探完秘境 · 点此结算归家',
        width: 380,
        height: 68,
        skin: 'gold',
        textColor: 0x3B1F08,
        fontSize: 26,
        onReady,
      });
      doneBtn.position.set(Math.round((w - 380) / 2), Math.round((top + bottom) / 2 - 34));
      doneBtn.on('pointertap', () => this._finishAndSettle());
      this._body.addChild(doneBtn);
      return;
    }

    const root = new PIXI.Container();
    const links = new PIXI.Graphics();
    const room = bottom - top;
    const stack = (nRows: number, baseW: number) =>
      ROW_SCALES.slice(0, nRows).reduce((s, sc) => s + baseW * sc * FRAME_RATIO, 0) + ROW_GAP * (nRows - 1);
    const fitBase = (nRows: number) => Math.floor(
      (room - ROW_GAP * (nRows - 1))
      / (ROW_SCALES.slice(0, nRows).reduce((a, b) => a + b, 0) * FRAME_RATIO),
    );
    const minBase = Math.round(w * 0.245);

    let shown = Math.min(rows.length, ROW_SCALES.length);
    let base = Math.round(w * CARD_FRACTION);
    while (shown > 1 && stack(shown, base) > room) {
      const shrunk = fitBase(shown);
      if (shrunk >= minBase) {
        base = shrunk;
        break;
      }
      shown -= 1;
    }
    if (stack(shown, base) > room) base = fitBase(shown);

    const placed: SecretRouteCell[][] = [];
    let lineY = bottom;
    for (let i = 0; i < shown; i++) {
      const width = Math.round(base * ROW_SCALES[i]);
      const height = Math.round(width * FRAME_RATIO);
      const rowTop = lineY - height;
      placed.push(rows[i].map((node) => ({
        node,
        card: new PIXI.Container(),
        cx: Math.round(w * (LANE_X[Math.max(0, Math.min(2, node.lane))] ?? 0.5)),
        cy: rowTop + Math.round(height / 2),
        top: rowTop,
        bottom: lineY,
        width,
      })));
      lineY = rowTop - ROW_GAP;
    }

    // 双层路线连线（深墨影 + 宣纸米白）+ 底部朱砂圆点起点
    const linkPasses = [
      { grow: 4, color: 0x2A2018, near: 0.48, far: 0.28 },
      { grow: 0, color: 0xFAF0DA, near: 0.78, far: 0.46 },
    ];
    for (const pass of linkPasses) {
      for (let i = 0; i < placed.length - 1; i++) {
        const near = i === 0;
        links.lineStyle((near ? 5 : 4) + pass.grow, pass.color, near ? pass.near : pass.far);
        placed[i].forEach((from) => {
          from.node.nextIds.forEach((nid) => {
            const to = placed[i + 1].find((c) => c.node.id === nid);
            if (!to) return;
            links.moveTo(from.cx, from.top + 6);
            links.lineTo(to.cx, to.bottom - 6);
          });
        });
      }
    }
    const rootY = placed[0][0].bottom + 34;
    const midX = Math.round(w / 2);
    links.lineStyle(5, 0xE07A3A, 0.62);
    placed[0].forEach((c) => {
      links.moveTo(midX, rootY);
      links.lineTo(c.cx, c.bottom - 4);
    });
    links.lineStyle(3, 0x2A2018, 0.9);
    links.beginFill(0xE07A3A);
    links.drawCircle(midX, rootY, 11);
    links.endFill();
    root.addChild(links);

    // 远排先加、近排后加，确保前排大卡自然压在前方小卡上
    for (let i = placed.length - 1; i >= 0; i--) {
      const mode = ROW_MODES[i];
      for (const cell of placed[i]) {
        const face = this._makeSecretRouteCard(cell.node, cell.width, mode, () => this._walkTo(cell));
        face.position.set(-Math.round(cell.width / 2), -(cell.cy - cell.top));
        cell.card.addChild(face);
        cell.card.position.set(cell.cx, cell.cy);
        root.addChild(cell.card);
      }
    }

    this._mapView = { root, links, rows: placed };
    this._body.addChild(root);
  }

  private _makeSecretRouteCard(
    node: SecretMazeNode,
    width: number,
    mode: 'full' | 'peek' | 'far',
    onTap: () => void,
  ): PIXI.Container {
    const height = Math.round(width * FRAME_RATIO);
    const meta = SECRET_NODE_META[node.kind];
    const root = new PIXI.Container();

    const winX = Math.round(width * WIN.x);
    const winY = Math.round(height * WIN.y);
    const winW = Math.round(width * WIN.w);
    const winH = Math.round(height * WIN.h);

    // 1. 卡窗插画（明牌显示精美节点全画；迷雾未散显示青蓝雾底 + 手绘缭绕云雾）
    if (node.revealed && node.kind !== 'mist_detour') {
      const tex = gameTexture(meta.cardPath);
      if (isTextureReady(tex)) {
        const sp = new PIXI.Sprite(tex);
        sp.position.set(winX, winY);
        sp.width = winW;
        sp.height = winH;
        sp.eventMode = 'none';
        root.addChild(sp);
      } else {
        const hole = new PIXI.Graphics();
        hole.beginFill(0xE7DCC8);
        hole.drawRect(winX, winY, winW, winH);
        hole.endFill();
        root.addChild(hole);
      }
    } else {
      const mist = new PIXI.Graphics();
      mist.beginFill(node.revealed ? 0x33444E : 0x28353E, 1);
      mist.drawRect(winX, winY, winW, winH);
      mist.endFill();
      root.addChild(mist);
      const fog = sceneSprite(FOG_ART, winW * 0.92, winH * 0.72);
      if (fog) {
        fog.anchor.set(0.5);
        fog.position.set(winX + winW / 2, winY + winH * 0.45);
        root.addChild(fog);
      }
    }

    // 2. 常规菜场同款胡桃木窗口卡框（ui_card_frame.png）
    const frameTex = gameTexture(CARD_FRAME);
    if (isTextureReady(frameTex)) {
      const frame = new PIXI.Sprite(frameTex);
      frame.width = width;
      frame.height = height;
      frame.eventMode = 'none';
      root.addChild(frame);
    } else {
      const edge = new PIXI.Graphics();
      edge.lineStyle(4, 0x5A3B1E, 1);
      edge.drawRoundedRect(0, 0, width, height, 18);
      root.addChild(edge);
    }

    // 3. 顶部木匾名
    const titleStr = node.revealed ? meta.title : '？迷雾深处';
    const titleSize = Math.max(21, Math.round(width * 0.132));
    const title = makeText('heading', titleStr, 0xFFF7E6, {
      size: titleSize,
      stroke: 0x241408,
      strokeWidth: 4,
    });
    title.anchor.set(0.5);
    fitTextWidth(title, width * 0.82);
    title.position.set(width / 2, height * 0.118);
    root.addChild(title);

    // 4. 明牌小游戏 / 终点暗库朱砂角章
    if (node.revealed && mode === 'full' && (node.kind === 'merge_game' || node.kind === 'dice_game' || node.kind === 'vault')) {
      const stampText = node.kind === 'vault' ? '暗库' : '玩乐';
      const seal = makeSealStamp(stampText, 44, 0.12);
      seal.position.set(width - 24, winY + 24);
      root.addChild(seal);
    }

    // 5. 底部铜钉宣纸签（对齐 MapView.ts）
    if (mode === 'full') {
      const stripH = Math.max(36, Math.round(height * 0.12));
      const stripY = height - stripH - Math.round(height * 0.052);
      const sx = winX + 6;
      const sw = winW - 12;

      const strip = new PIXI.Graphics();
      strip.beginFill(0x160E08, 0.24);
      strip.drawRoundedRect(sx, stripY + 2.5, sw, stripH, 7);
      strip.endFill();
      strip.lineStyle(2, 0x5A3D24, 0.95);
      strip.beginFill(0xFAF0DA, 0.96);
      strip.drawRoundedRect(sx, stripY, sw, stripH, 7);
      strip.endFill();
      for (const px of [sx + 8, sx + sw - 8]) {
        strip.lineStyle(0);
        strip.beginFill(0xC69548, 0.85);
        strip.drawCircle(px, stripY + stripH / 2, 2.5);
        strip.endFill();
      }
      root.addChild(strip);

      const copy = node.revealed ? meta.hint : '踏入或提灯探明';
      const info = makeText('caption', copy, INK, { size: 19, fontWeight: '700' });
      info.anchor.set(0.5);
      fitTextWidth(info, sw - 24);
      info.position.set(width / 2, stripY + stripH / 2 - 0.5);
      root.addChild(info);

      root.eventMode = 'static';
      root.cursor = 'pointer';
      root.hitArea = new PIXI.Rectangle(0, 0, width, height);
      bindUiClick(root);
      root.on('pointertap', () => {
        if (!this._modal && !this._walking) onTap();
      });
    } else if (mode === 'peek' && node.revealed) {
      const info = makeText('caption', meta.tag, 0xFFF8EC, {
        size: 19,
        fontWeight: '700',
        stroke: 0x241408,
        strokeWidth: 4,
      });
      info.anchor.set(0.5, 1);
      fitTextWidth(info, winW - 10);
      info.position.set(width / 2, winY + winH - 6);
      root.addChild(info);
      root.alpha = 0.92;
      root.eventMode = 'none';
    } else {
      root.alpha = mode === 'peek' ? 0.88 : 0.74;
      root.eventMode = 'none';
    }

    return root;
  }

  /** 对齐 MarketScene._walkForward：点击前排卡片时丝滑推进透视路线再开启节点！ */
  private _walkTo(picked: SecretRouteCell): void {
    const run = this._run;
    const view = this._mapView;
    if (!run || !view || this._walking) return;
    this._walking = true;
    AudioManager.play('walk');
    const dur = 0.32;

    TweenManager.to({ target: view.links, props: { alpha: 0 }, duration: dur * 0.6 });

    view.rows[0].forEach((cell) => {
      const chosen = cell === picked;
      const grow = chosen ? 1.55 : 1.08;
      TweenManager.to({
        target: cell.card,
        props: { y: cell.card.y + (chosen ? 160 : 90), alpha: 0 },
        duration: chosen ? dur : dur * 0.72,
        ease: Ease.easeInQuad,
      });
      TweenManager.to({ target: cell.card.scale, props: { x: grow, y: grow }, duration: dur, ease: Ease.easeInQuad });
    });

    let stay = [...picked.node.nextIds];
    for (let i = 1; i < view.rows.length; i++) {
      const slot = view.rows[i - 1][0];
      const next: string[] = [];
      view.rows[i].forEach((cell) => {
        if (!stay.includes(cell.node.id)) {
          TweenManager.to({ target: cell.card, props: { alpha: 0 }, duration: dur * 0.6, ease: Ease.easeInQuad });
          return;
        }
        for (const nid of cell.node.nextIds) if (!next.includes(nid)) next.push(nid);
        const sc = slot.width / cell.width;
        TweenManager.to({ target: cell.card, props: { y: slot.cy, alpha: 1 }, duration: dur, ease: Ease.easeInOutQuad });
        TweenManager.to({ target: cell.card.scale, props: { x: sc, y: sc }, duration: dur, ease: Ease.easeInOutQuad });
      });
      stay = next;
    }

    TweenManager.to({
      target: this._walkTimer,
      props: { t: 1 },
      duration: dur,
      onComplete: () => {
        this._walkTimer.t = 0;
        this._walking = false;
        this._enterNode(picked.node.id);
      },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 底部操作栏（提灯探雾[看广告免费 / 200金] + 古集暗标铺）
  // ═══════════════════════════════════════════════════════════════════════════

  private _drawBottomDock(w: number, h: number, cardsBottom: number, onReady: () => void): void {
    const run = this._run!;
    const safeBot = Math.max(22, Number.isFinite(Game.safeBottom) ? Game.safeBottom + 16 : 24);
    const btnH = 62;
    const dockY = Math.min(h - safeBot - btnH, cardsBottom + 78);

    const hasFog = hasHiddenFogAhead(run) && !run.completed;
    const canAdLantern = hasFog && KitchenManager.canUseAdQuota('secret_lantern');
    const pad = 24;
    const gap = 12;

    if (hasFog && canAdLantern) {
      // 3 钮并排：广告免费提灯 + 金币提灯 + 暗标铺
      const wAd = 258;
      const wGold = 216;
      const wShop = w - pad * 2 - wAd - wGold - gap * 2;

      const adBtn = makeAdButton({
        label: '免费提灯探雾',
        width: wAd,
        height: btnH,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      });
      adBtn.position.set(pad, dockY);
      adBtn.on('pointertap', () => this._useLanternByAd());
      this._dock.addChild(adBtn);

      const canPay = KitchenManager.save.money >= SECRET_LANTERN_COST;
      const gBtn = makeCoinButton({
        prefix: '提灯探雾',
        price: SECRET_LANTERN_COST,
        width: wGold,
        height: btnH,
        skin: canPay ? 'olive' : 'cream',
        textColor: canPay ? 0xFFF8EC : 0x8A7358,
        fontSize: 21,
        onReady,
      });
      gBtn.position.set(pad + wAd + gap, dockY);
      gBtn.on('pointertap', () => this._useLanternByGold());
      this._dock.addChild(gBtn);

      const shopBtn = makeSlicedButton({
        label: '暗标铺',
        width: wShop,
        height: btnH,
        skin: 'wood',
        textColor: 0xFFF5DF,
        fontSize: 23,
        onReady,
      });
      shopBtn.position.set(pad + wAd + wGold + gap * 2, dockY);
      shopBtn.on('pointertap', () => this._shopPanel.open({ onClose: () => this.relayout() }));
      this._dock.addChild(shopBtn);
    } else {
      const wLantern = 360;
      const wShop = 240;
      const startX = Math.round((w - wLantern - wShop - gap) / 2);

      const lBtn = hasFog
        ? makeCoinButton({
          prefix: '提灯探雾（照亮前方2排）',
          price: SECRET_LANTERN_COST,
          width: wLantern,
          height: btnH,
          skin: KitchenManager.save.money >= SECRET_LANTERN_COST ? 'gold' : 'cream',
          textColor: KitchenManager.save.money >= SECRET_LANTERN_COST ? 0x3B1F08 : 0x8A7358,
          fontSize: 21,
          onReady,
        })
        : (() => {
          const b = makeSlicedButton({
            label: '前方迷雾已全部照亮',
            width: wLantern,
            height: btnH,
            skin: 'cream',
            textColor: SCENE_INK.green,
            fontSize: 22,
            onReady,
          });
          b.alpha = 0.78;
          b.eventMode = 'none';
          return b;
        })();
      lBtn.position.set(startX, dockY);
      if (hasFog) lBtn.on('pointertap', () => this._useLanternByGold());
      this._dock.addChild(lBtn);

      const shopBtn = makeSlicedButton({
        label: '古集暗标铺',
        width: wShop,
        height: btnH,
        skin: 'wood',
        textColor: 0xFFF5DF,
        fontSize: 23,
        onReady,
      });
      shopBtn.position.set(startX + wLantern + gap, dockY);
      shopBtn.on('pointertap', () => this._shopPanel.open({ onClose: () => this.relayout() }));
      this._dock.addChild(shopBtn);
    }
  }

  private _useLanternByGold(): void {
    const run = this._run;
    if (!run || !hasHiddenFogAhead(run)) return;
    if (!KitchenManager.trySpend(SECRET_LANTERN_COST)) return;
    const n = revealFogLayers(run, 2);
    run.lanternUses += 1;
    AudioManager.play('event_pop');
    Platform.showToast(`暖灯照散前方 ${n} 处迷雾！`, 'success');
    this.relayout();
  }

  private _useLanternByAd(): void {
    const run = this._run;
    if (!run || this._adBusy || !hasHiddenFogAhead(run)) return;
    if (!KitchenManager.canUseAdQuota('secret_lantern')) {
      Platform.showToast('今日免费提灯次数已用完');
      return;
    }
    this._adBusy = true;
    Platform.showRewardedVideo('secret_bonus', () => {
      this._adBusy = false;
      KitchenManager.consumeAdQuota('secret_lantern');
      const n = revealFogLayers(run, 2);
      run.lanternUses += 1;
      AudioManager.play('recipe_paper');
      Platform.showToast(`暖灯免费照散前方 ${n} 处迷雾！`, 'success');
      this.relayout();
    }, () => {
      this._adBusy = false;
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 节点触发与互动事件弹窗（真实随机 + 克制稀缺 + 广告/金币双选）
  // ═══════════════════════════════════════════════════════════════════════════

  private _enterNode(nodeId: string): void {
    const run = this._run;
    if (!run) return;
    const node = stepIntoSecretNode(run, nodeId);
    if (!node) {
      this.relayout();
      return;
    }

    if (node.kind === 'merge_game') {
      this.relayout();
      this._mergeOverlay.open({
        seed: (run.seed ^ (node.layer * 7919 + node.lane * 101)) >>> 0,
        onComplete: (summary) => {
          const added = addRewardsToSecretRun(run, {
            coins: summary.coins,
            foods: summary.foods,
            recipeId: summary.bonusRecipe,
            mergeScore: summary.score,
          });
          markCurrentNodeResolved(run);
          if (added.stagedFoods > 0) {
            Platform.showToast(`篮满暂存 ${added.stagedFoods} 件至木案，点行囊可腾挪或添竹屉`, 'none');
          }
          this.relayout();
          this._trimAfterSubOverlay();
        },
      });
      return;
    }

    if (node.kind === 'dice_game') {
      this.relayout();
      this._diceOverlay.open({
        seed: (run.seed ^ (node.layer * 9973 + node.lane * 313)) >>> 0,
        onComplete: (summary) => {
          const added = addRewardsToSecretRun(run, {
            coins: summary.coins,
            foods: summary.foods,
            recipeId: summary.bonusRecipe,
            diceCoins: summary.coins,
          });
          markCurrentNodeResolved(run);
          if (added.stagedFoods > 0) {
            Platform.showToast(`篮满暂存 ${added.stagedFoods} 件至木案，点行囊可腾挪或添竹屉`, 'none');
          }
          this.relayout();
          this._trimAfterSubOverlay();
        },
      });
      return;
    }

    if (node.kind === 'secret_stall') {
      AudioManager.play('event_pop');
      this._modal = {
        kind: 'stall',
        nodeId: node.id,
        board: rollSecretStallBoard(run, node.id),
        opened: [],
        extraUsed: false,
      };
      this.relayout();
      return;
    }

    if (node.kind === 'black_merchant') {
      AudioManager.play('ui_open');
      this._modal = {
        kind: 'merchant',
        nodeId: node.id,
        deals: rollBlackMerchantDeals(run, node.id),
        boughtIds: [],
      };
      this.relayout();
      return;
    }

    if (node.kind === 'lantern_shrine') {
      const fortune = rollShrineFortune(run, node.id, false);
      if (fortune.clearFog) revealFogLayers(run, 2);
      const added = addRewardsToSecretRun(run, {
        coins: fortune.coins,
        foods: fortune.defId ? [{ defId: fortune.defId, qty: 1 }] : undefined,
      });
      AudioManager.play(fortune.grade === 'great' ? 'recipe_paper' : 'event_pop');
      this._modal = { kind: 'shrine', nodeId: node.id, fortune, rerolled: false };
      this.relayout();
      if (fortune.defId) {
        playSecretLootFloats(this._fxLayer, [{ defId: fortune.defId, qty: 1 }]);
        if (added.stagedFoods > 0) Platform.showToast('篮满已放「暂存木案」，点行囊可腾挪', 'none');
      }
      return;
    }

    if (node.kind === 'mist_detour') {
      const outcome = rollMistDetourOutcome(run, node.id);
      const added = addRewardsToSecretRun(run, {
        coins: outcome.coins,
        foods: outcome.defId ? [{ defId: outcome.defId, qty: 1 }] : undefined,
      });
      markCurrentNodeResolved(run);
      AudioManager.play(outcome.kind === 'lucky' ? 'event_pop' : 'ui_click');
      this._modal = { kind: 'detour', nodeId: node.id, outcome };
      this.relayout();
      if (outcome.defId) {
        playSecretLootFloats(this._fxLayer, [{ defId: outcome.defId, qty: 1 }]);
        if (added.stagedFoods > 0) Platform.showToast('篮满已放「暂存木案」，点行囊可腾挪', 'none');
      }
      return;
    }

    // 第 6 层终点暗库
    const firstChest = rollSecretVaultChest(run, node.id, KitchenManager.save, 0);
    const added = addRewardsToSecretRun(run, {
      coins: firstChest.coins,
      foods: firstChest.food ? [{ defId: firstChest.food.defId, qty: firstChest.food.qty }] : undefined,
      recipeId: firstChest.recipeId,
    });
    markCurrentNodeResolved(run);
    AudioManager.play('recipe_paper');
    this._modal = { kind: 'vault', nodeId: node.id, chests: [firstChest], extraUsed: false };
    this.relayout();
    if (firstChest.food) {
      playSecretLootFloats(this._fxLayer, [{ defId: firstChest.food.defId, qty: firstChest.food.qty }]);
      if (added.stagedFoods > 0) Platform.showToast('篮满已放「暂存木案」，点行囊可腾挪', 'none');
    }
  }

  private _finishAndSettle(): void {
    if (!this._run || this._settled) return;
    this._settled = true;
    const result = KitchenManager.settleSecretMarket(this._run);
    AudioManager.play('recipe_paper');
    if (result.needsFridgeUnpack && result.pendingHaul.length > 0) {
      this._modal = { kind: 'fridge_unpack', result, sellUids: new Set<string>(), page: 0 };
      this.relayout();
      Platform.showToast('厨房冰箱满格！请腾出空位收好秘境鲜货', 'none');
      return;
    }
    this._modal = { kind: 'settlement', result };
    this.relayout();
    if (result.foodsInFridge.length > 0) {
      playSecretLootFloats(this._fxLayer, result.foodsInFridge, { startYRatio: 0.56 });
    }
  }

  private _drawModal(modal: ActiveModal, onReady: () => void): void {
    const W = 680;
    const H = modal.kind === 'stall' ? 820
      : modal.kind === 'satchel' ? 980
      : modal.kind === 'fridge_unpack' ? 980
      : modal.kind === 'settlement' ? 840
      : modal.kind === 'vault' ? 790
      : 680;

    const { scene } = makeSceneRoot({
      parent: this._modalHost,
      designW: W,
      panelH: H,
      topBleed: 46,
      dimAlpha: 0.72,
      onDimTap: () => {
        if (modal.kind === 'satchel') {
          this._satchelSelectedUid = null;
          this._modal = modal.returnTo ?? null;
          this.relayout();
        } else if (modal.kind === 'detour') {
          this._modal = null;
          this.relayout();
        }
      },
    });

    const wall = modal.kind === 'stall' ? WALL_STALL : WALL_WOOD;
    drawSceneWall(scene, wall, W, H, 120, 110, 0x5B351A);

    const plaqueTitle = modal.kind === 'stall' ? '盲盖山珍篓'
      : modal.kind === 'merchant' ? '古集黑市商'
      : modal.kind === 'shrine' ? '晨雾签筒亭'
      : modal.kind === 'detour' ? modal.outcome.title
      : modal.kind === 'vault' ? '御膳暗库'
      : modal.kind === 'satchel' ? '秘境行囊'
      : modal.kind === 'fridge_unpack' ? '冰箱腾格子'
      : '满载归家';
    drawPlaqueTitle(scene, plaqueTitle, W / 2, -46, 356);

    const sheetX = 36;
    const sheetY = 96;
    const sheetW = W - 72;
    const sheetH = H - sheetY - 36;
    drawStretchSheet(scene, SCENE_ART.sheet, sheetX, sheetY, sheetW, sheetH, 56, 56);

    const inner = { x: sheetX + 22, y: sheetY + 20, w: sheetW - 44, h: sheetH - 36 };

    if (modal.kind === 'stall') this._renderStallModal(scene, inner, modal, onReady);
    else if (modal.kind === 'merchant') this._renderMerchantModal(scene, inner, modal, onReady);
    else if (modal.kind === 'shrine') this._renderShrineModal(scene, inner, modal, onReady);
    else if (modal.kind === 'detour') this._renderDetourModal(scene, inner, modal.outcome, onReady);
    else if (modal.kind === 'vault') this._renderVaultModal(scene, inner, modal, onReady);
    else if (modal.kind === 'satchel') this._renderSatchelModal(scene, inner, modal, onReady);
    else if (modal.kind === 'fridge_unpack') this._renderFridgeUnpackModal(scene, inner, modal, onReady);
    else this._renderSettlementModal(scene, inner, modal.result, onReady);
  }

  private _renderStallModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    modal: Extract<ActiveModal, { kind: 'stall' }>,
    onReady: () => void,
  ): void {
    const run = this._run!;
    const pickedFirst = modal.opened.length > 0;
    const descStr = !pickedFirst
      ? '三只盖着荷叶的盲篓，1 只藏好货或稀世珍品、1 只寻常鲜菜、1 只受潮空篓。\n免费盲挑 1 只拆开碰碰运气！'
      : modal.extraUsed
        ? '已加拆完毕，其余荷叶篓留给有缘人吧！'
        : '所有盲篓已显露真容！想顺走另一只里藏的好货吗？';

    const desc = makeText('body', descStr, SCENE_INK.soft, {
      size: 21,
      wordWrap: true,
      wordWrapWidth: box.w - 16,
      align: 'center',
    });
    desc.anchor.set(0.5, 0);
    desc.position.set(box.x + box.w / 2, box.y + 6);
    scene.addChild(desc);

    drawInkDivider(scene, box.x + 8, box.y + 78, box.w - 16, 0.35);

    const colW = 178;
    const cardH = 312;
    const gap = 14;
    const ox = box.x + Math.round((box.w - (colW * 3 + gap * 2)) / 2);
    const cy = box.y + 102;

    const grantBasket = (idx: number): void => {
      const prize = modal.board.baskets[idx];
      modal.opened.push(idx);
      const added = addRewardsToSecretRun(run, {
        coins: prize.coins,
        foods: prize.defId ? [{ defId: prize.defId, qty: 1 }] : undefined,
      });
      AudioManager.play(prize.kind === 'secret_food' ? 'recipe_paper' : prize.kind === 'dud' ? 'ui_deny' : 'event_pop');
      if (prize.defId) {
        const msg = added.stagedFoods > 0
          ? `开出${formatSecretFoodToast(prize.defId, 1)}（篮满已放暂存木案）`
          : `开出${formatSecretFoodToast(prize.defId, 1)}！`;
        Platform.showToast(msg, 'success');
      } else {
        Platform.showToast('拆开是只受潮空篓，这回扑了个空…', 'none');
      }
      if (modal.opened.length >= 2) markCurrentNodeResolved(run);
      this.relayout();
      if (prize.defId) {
        playSecretLootFloats(this._fxLayer, [{ defId: prize.defId, qty: 1 }]);
      }
    };

    modal.board.baskets.forEach((prize, idx) => {
      const ix = ox + idx * (colW + gap);
      const isTaken = modal.opened.includes(idx);
      const isRevealed = pickedFirst;
      const tier = prize.defId ? itemVisualTier(prize.defId) : 'common';
      const style = rarityStyleOf(tier);

      const card = new PIXI.Container();
      card.position.set(ix, cy);

      const borderCol = isTaken
        ? 0x3F7034
        : isRevealed && tier !== 'common'
          ? style.frame
          : 0xB58E5B;
      const bg = new PIXI.Graphics();
      bg.lineStyle(2.4, borderCol, 0.94);
      bg.beginFill(isTaken ? 0xEEF6E8 : 0xFFF9EC, 0.98);
      bg.drawRoundedRect(0, 0, colW, cardH, 14);
      bg.endFill();
      card.addChild(bg);

      if (!isRevealed) {
        const sack = sceneSprite(MARKET_PROP_ART.mysterySack, 132, 132);
        if (sack) {
          sack.anchor.set(0.5);
          sack.position.set(colW / 2, 118);
          card.addChild(sack);
        }
        const lbl = makeText('heading', `第 ${idx + 1} 只盲篓`, SCENE_INK.ink, { size: 22 });
        lbl.anchor.set(0.5, 0);
        lbl.position.set(colW / 2, 196);
        card.addChild(lbl);

        const pickBtn = makeSlicedButton({
          label: '免费拆开',
          width: colW - 22,
          height: 48,
          skin: 'gold',
          textColor: 0x3B1F08,
          fontSize: 21,
          onReady,
        });
        pickBtn.position.set(11, cardH - 64);
        pickBtn.on('pointertap', () => grantBasket(idx));
        card.addChild(pickBtn);
      } else {
        if (prize.defId) {
          const disp = makeSecretFoodDisplay({
            defId: prize.defId,
            size: 112,
            showSeal: true,
            showName: true,
            showFootprint: true,
            maxNameW: colW - 14,
          });
          disp.position.set(colW / 2, 82);
          card.addChild(disp);

          const tagLabel = tier === 'mythic'
            ? '古集极品！'
            : tier === 'legendary'
              ? '秘境珍品！'
              : tier === 'epic'
                ? '上品鲜货'
                : tier === 'rare'
                  ? '良品鲜货'
                  : '寻常菜蔬';
          const tag = makeText('caption', tagLabel, tier === 'common' ? SCENE_INK.muted : style.ink, {
            size: 17,
            fontWeight: '700',
          });
          tag.anchor.set(0.5, 0);
          tag.position.set(colW / 2, 200);
          card.addChild(tag);
        } else {
          const fog = sceneSprite(FOG_ART, 94, 94);
          if (fog) {
            fog.anchor.set(0.5);
            fog.position.set(colW / 2, 88);
            card.addChild(fog);
          }
          const name = makeText('heading', '受潮空篓', SCENE_INK.muted, { size: 22 });
          name.anchor.set(0.5, 0);
          name.position.set(colW / 2, 150);
          card.addChild(name);

          const tag = makeText('caption', '空空如也', SCENE_INK.muted, { size: 17, fontWeight: '700' });
          tag.anchor.set(0.5, 0);
          tag.position.set(colW / 2, 186);
          card.addChild(tag);
        }

        if (isTaken) {
          const st = makeSealStamp('已得', 50, -0.12);
          st.position.set(colW / 2, cardH - 46);
          card.addChild(st);
        } else if (!modal.extraUsed) {
          const canAd = KitchenManager.canUseAdQuota('secret_bonus');
          const b = canAd
            ? makeAdButton({
              label: '免费再拆',
              width: colW - 18,
              height: 46,
              skin: 'gold',
              textColor: 0x3B1F08,
              onReady,
            })
            : makeCoinButton({
              prefix: '买下',
              price: SECRET_STALL_EXTRA_COST,
              width: colW - 18,
              height: 46,
              skin: KitchenManager.save.money >= SECRET_STALL_EXTRA_COST ? 'terracotta' : 'cream',
              textColor: KitchenManager.save.money >= SECRET_STALL_EXTRA_COST ? 0xFFF8EC : 0x8A7358,
              fontSize: 18,
              onReady,
            });
          b.position.set(9, cardH - 60);
          b.on('pointertap', () => {
            if (canAd) {
              if (this._adBusy) return;
              this._adBusy = true;
              Platform.showRewardedVideo('secret_bonus', () => {
                this._adBusy = false;
                KitchenManager.consumeAdQuota('secret_bonus');
                modal.extraUsed = true;
                grantBasket(idx);
              }, () => { this._adBusy = false; });
            } else {
              if (!KitchenManager.trySpend(SECRET_STALL_EXTRA_COST)) return;
              modal.extraUsed = true;
              grantBasket(idx);
            }
          });
          card.addChild(b);
        }
      }

      scene.addChild(card);
    });

    if (pickedFirst) {
      const doneBtn = makeSlicedButton({
        label: '收好继续前行',
        width: 280,
        height: 60,
        skin: 'olive',
        fontSize: 24,
        onReady,
      });
      doneBtn.position.set(box.x + (box.w - 280) / 2, box.y + box.h - 70);
      doneBtn.on('pointertap', () => {
        markCurrentNodeResolved(run);
        this._modal = null;
        this.relayout();
      });
      scene.addChild(doneBtn);
    }
  }

  private _renderMerchantModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    modal: Extract<ActiveModal, { kind: 'merchant' }>,
    onReady: () => void,
  ): void {
    const run = this._run!;
    const save = KitchenManager.save;
    const desc = makeText('body', '雾中行商只认金币，绝不白送——可高价直收稀货，或花 320 金赌一只盲袋！', SCENE_INK.soft, {
      size: 20,
      wordWrap: true,
      wordWrapWidth: box.w - 16,
      align: 'center',
    });
    desc.anchor.set(0.5, 0);
    desc.position.set(box.x + box.w / 2, box.y + 4);
    scene.addChild(desc);

    drawInkDivider(scene, box.x + 8, box.y + 62, box.w - 16, 0.35);

    modal.deals.forEach((deal, idx) => {
      const bought = modal.boughtIds.includes(deal.id);
      const ry = box.y + 80 + idx * 146;
      const rh = 132;
      const def = deal.defId ? getItem(deal.defId) : null;
      const tier = deal.defId ? itemVisualTier(deal.defId) : 'common';
      const style = rarityStyleOf(tier);

      const bg = new PIXI.Graphics();
      bg.lineStyle(2.2, bought ? 0xC6B89E : tier !== 'common' ? style.frame : 0xB58E5B, 0.92);
      bg.beginFill(bought ? 0xEFE4CD : 0xFFF9EC, 0.98);
      bg.drawRoundedRect(box.x, ry, box.w, rh, 14);
      bg.endFill();
      scene.addChild(bg);

      if (deal.defId) {
        const disp = makeSecretFoodDisplay({
          defId: deal.defId,
          size: 96,
          dim: bought,
          showSeal: true,
        });
        disp.position.set(box.x + 62, ry + rh / 2);
        scene.addChild(disp);
      } else {
        const sack = sceneSprite(MARKET_PROP_ART.mysterySack, 88, 88);
        if (sack) {
          sack.anchor.set(0.5);
          sack.position.set(box.x + 62, ry + rh / 2);
          if (bought) sack.alpha = 0.45;
          scene.addChild(sack);
        }
      }

      const titleColor = bought ? SCENE_INK.muted : tier !== 'common' ? style.ink : SCENE_INK.ink;
      const t = makeText('heading', deal.label, titleColor, { size: 24 });
      t.position.set(box.x + 122, ry + 20);
      fitTextWidth(t, box.w - 300);
      scene.addChild(t);

      const subStr = def ? `${deal.desc}（占 ${def.w}×${def.h} 格）` : deal.desc;
      const s = makeText('body', subStr, SCENE_INK.soft, { size: 18, wordWrap: true, wordWrapWidth: box.w - 300 });
      s.position.set(box.x + 122, ry + 56);
      scene.addChild(s);

      if (bought) {
        const stamp = makeSealStamp('已拍', 52, -0.14);
        stamp.position.set(box.x + box.w - 80, ry + rh / 2);
        scene.addChild(stamp);
      } else {
        const canPay = save.money >= deal.costGold;
        const btn = makeCoinButton({
          prefix: deal.kind === 'mystery_gamble' ? '赌一把' : '拍下',
          price: deal.costGold,
          width: 160,
          height: 54,
          skin: canPay ? 'gold' : 'cream',
          textColor: canPay ? 0x3B1F08 : 0x8A7358,
          fontSize: 20,
          onReady,
        });
        btn.position.set(box.x + box.w - 172, ry + (rh - 54) / 2);
        btn.on('pointertap', () => {
          if (!KitchenManager.trySpend(deal.costGold)) return;
          modal.boughtIds.push(deal.id);
          let hitDefId: string | undefined;
          if (deal.kind === 'direct_secret' && deal.defId) {
            const added = addRewardsToSecretRun(run, { foods: [{ defId: deal.defId, qty: 1 }] });
            hitDefId = deal.defId;
            AudioManager.play('recipe_paper');
            const msg = added.stagedFoods > 0
              ? `拍下${formatSecretFoodToast(deal.defId, 1)}（篮满已放暂存木案）`
              : `拍下${formatSecretFoodToast(deal.defId, 1)}！`;
            Platform.showToast(msg, 'success');
          } else {
            const gRes = resolveMerchantGamble(run, modal.nodeId);
            modal.gambleText = gRes.toast;
            const added = addRewardsToSecretRun(run, {
              coins: gRes.coins,
              foods: gRes.defId ? [{ defId: gRes.defId, qty: 1 }] : undefined,
            });
            hitDefId = gRes.defId;
            AudioManager.play(gRes.tier === 'jackpot' ? 'recipe_paper' : gRes.tier === 'bust' ? 'ui_deny' : 'event_pop');
            const msg = added.stagedFoods > 0
              ? `${gRes.toast}（篮满已放暂存木案）`
              : gRes.toast;
            Platform.showToast(msg, gRes.tier === 'bust' ? 'none' : 'success');
          }
          this.relayout();
          if (hitDefId) {
            playSecretLootFloats(this._fxLayer, [{ defId: hitDefId, qty: 1 }]);
          }
        });
        scene.addChild(btn);
      }
    });

    if (modal.gambleText) {
      const gt = makeText('heading', modal.gambleText, SCENE_INK.red, { size: 21 });
      gt.anchor.set(0.5, 0);
      fitTextWidth(gt, box.w - 16);
      gt.position.set(box.x + box.w / 2, box.y + 374);
      scene.addChild(gt);
    }

    const leaveBtn = makeSlicedButton({
      label: modal.boughtIds.length > 0 ? '成交前行' : '不买 · 空手告辞',
      width: 280,
      height: 58,
      skin: 'olive',
      fontSize: 23,
      onReady,
    });
    leaveBtn.position.set(box.x + (box.w - 280) / 2, box.y + box.h - 68);
    leaveBtn.on('pointertap', () => {
      markCurrentNodeResolved(run);
      this._modal = null;
      this.relayout();
    });
    scene.addChild(leaveBtn);
  }

  private _renderShrineModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    modal: Extract<ActiveModal, { kind: 'shrine' }>,
    onReady: () => void,
  ): void {
    const run = this._run!;
    const f = modal.fortune;

    if (f.defId) {
      const disp = makeSecretFoodDisplay({
        defId: f.defId,
        size: 118,
        showSeal: true,
        showName: true,
        showFootprint: true,
        maxNameW: box.w - 60,
      });
      disp.position.set(box.x + box.w / 2, box.y + 82);
      scene.addChild(disp);
    } else {
      const sp = sceneSprite(LANTERN_ART, 130, 130);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(box.x + box.w / 2, box.y + 84);
        scene.addChild(sp);
      }
    }

    const sealText = f.grade === 'great' ? '上上签' : f.grade === 'good' ? '中吉' : '下签';
    const seal = makeSealStamp(sealText, 64, -0.1);
    seal.position.set(box.x + box.w - 58, box.y + 62);
    scene.addChild(seal);

    const t = makeText('display', f.title, f.grade === 'great' ? SCENE_INK.red : SCENE_INK.ink, { size: 30 });
    t.anchor.set(0.5, 0);
    t.position.set(box.x + box.w / 2, box.y + (f.defId ? 200 : 168));
    scene.addChild(t);

    const d = makeText('body', f.desc, SCENE_INK.soft, {
      size: 21,
      wordWrap: true,
      wordWrapWidth: box.w - 40,
      align: 'center',
    });
    d.anchor.set(0.5, 0);
    d.position.set(box.x + box.w / 2, box.y + (f.defId ? 244 : 220));
    scene.addChild(d);

    const canReroll = f.grade !== 'great' && !modal.rerolled && KitchenManager.canUseAdQuota('secret_bonus');
    if (canReroll) {
      const adBtn = makeAdButton({
        label: '看广告 · 重摇必中上上签',
        width: 340,
        height: 62,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      });
      adBtn.position.set(box.x + (box.w - 340) / 2, box.y + (f.defId ? 326 : 306));
      adBtn.on('pointertap', () => {
        if (this._adBusy) return;
        this._adBusy = true;
        Platform.showRewardedVideo('secret_bonus', () => {
          this._adBusy = false;
          KitchenManager.consumeAdQuota('secret_bonus');
          const best = rollShrineFortune(run, modal.nodeId, true);
          modal.fortune = best;
          modal.rerolled = true;
          if (best.clearFog) revealFogLayers(run, 2);
          const added = addRewardsToSecretRun(run, {
            coins: best.coins,
            foods: best.defId ? [{ defId: best.defId, qty: 1 }] : undefined,
          });
          AudioManager.play('recipe_paper');
          const msg = added.stagedFoods > 0
            ? `换得上上签！${best.desc}（篮满已放暂存木案）`
            : `换得上上签！${best.desc}`;
          Platform.showToast(msg, 'success');
          this.relayout();
          if (best.defId) {
            playSecretLootFloats(this._fxLayer, [{ defId: best.defId, qty: 1 }]);
          }
        }, () => { this._adBusy = false; });
      });
      scene.addChild(adBtn);
    }

    const ok = makeSlicedButton({
      label: '收签继续前行',
      width: 260,
      height: 58,
      skin: 'olive',
      fontSize: 24,
      onReady,
    });
    ok.position.set(box.x + (box.w - 260) / 2, box.y + box.h - 68);
    ok.on('pointertap', () => {
      markCurrentNodeResolved(run);
      this._modal = null;
      this.relayout();
    });
    scene.addChild(ok);
  }

  private _renderDetourModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    outcome: MistDetourOutcome,
    onReady: () => void,
  ): void {
    if (outcome.defId) {
      const disp = makeSecretFoodDisplay({
        defId: outcome.defId,
        size: 132,
        showSeal: true,
        showName: true,
        showFootprint: true,
        maxNameW: box.w - 40,
      });
      disp.position.set(box.x + box.w / 2, box.y + 104);
      scene.addChild(disp);
    } else {
      const sp = sceneSprite(outcome.kind === 'lucky' ? COIN_ART : FOG_ART, 124, 124);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(box.x + box.w / 2, box.y + 114);
        scene.addChild(sp);
      }
    }

    const d = makeText('body', outcome.desc, SCENE_INK.soft, {
      size: 22,
      wordWrap: true,
      wordWrapWidth: box.w - 48,
      align: 'center',
    });
    d.anchor.set(0.5, 0);
    d.position.set(box.x + box.w / 2, box.y + (outcome.defId ? 236 : 210));
    scene.addChild(d);

    const ok = makeSlicedButton({
      label: '继续往前走',
      width: 260,
      height: 60,
      skin: 'olive',
      fontSize: 24,
      onReady,
    });
    ok.position.set(box.x + (box.w - 260) / 2, box.y + box.h - 72);
    ok.on('pointertap', () => {
      this._modal = null;
      this.relayout();
    });
    scene.addChild(ok);
  }

  private _renderVaultModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    modal: Extract<ActiveModal, { kind: 'vault' }>,
    onReady: () => void,
  ): void {
    const run = this._run!;
    const chest = sceneSprite(CHEST_ART, 114, 114);
    if (chest) {
      chest.anchor.set(0.5);
      chest.position.set(box.x + box.w / 2, box.y + 62);
      scene.addChild(chest);
    }

    const totalCoins = modal.chests.reduce((s, c) => s + c.coins, 0);
    const cRow = new PIXI.Container();
    const cSp = sceneSprite(COIN_ART, 36, 36);
    if (cSp) {
      cSp.anchor.set(0, 0.5);
      cRow.addChild(cSp);
    }
    const cTxt = makeText('number', `暗库宝箱 · 古集通宝 +${totalCoins}`, 0x8F3519, { size: 26 });
    cTxt.anchor.set(0, 0.5);
    cTxt.position.set(44, 0);
    cRow.addChild(cTxt);
    cRow.position.set(box.x + (box.w - (44 + cTxt.width)) / 2, box.y + 140);
    scene.addChild(cRow);

    const lootItems = modal.chests.filter((c) => c.food || c.recipeId);
    const step = 224;
    const sx = box.x + box.w / 2 - ((lootItems.length - 1) * step) / 2;
    lootItems.forEach((c, i) => {
      const cx = sx + i * step;
      if (c.food) {
        const disp = makeSecretFoodDisplay({
          defId: c.food.defId,
          size: 118,
          qty: c.food.qty,
          showSeal: true,
          showName: true,
          showFootprint: true,
          maxNameW: 204,
        });
        disp.position.set(cx, box.y + 258);
        scene.addChild(disp);
      } else if (c.recipeId) {
        const rName = recipeById(c.recipeId)?.name ?? c.recipeId;
        const badge = new PIXI.Graphics();
        badge.lineStyle(2.4, 0xC83E26, 0.92);
        badge.beginFill(0xFFF3DC, 0.96);
        badge.drawRoundedRect(cx - 98, box.y + 220, 196, 86, 14);
        badge.endFill();
        scene.addChild(badge);
        const rTxt = makeText('heading', `御膳谱\n《${rName}》`, SCENE_INK.red, { size: 22, align: 'center' });
        rTxt.anchor.set(0.5);
        rTxt.position.set(cx, box.y + 263);
        scene.addChild(rTxt);
      }
    });

    const openExtra = (): void => {
      const nextChest = rollSecretVaultChest(run, modal.nodeId, KitchenManager.save, modal.chests.length);
      modal.chests.push(nextChest);
      modal.extraUsed = true;
      const added = addRewardsToSecretRun(run, {
        coins: nextChest.coins,
        foods: nextChest.food ? [{ defId: nextChest.food.defId, qty: nextChest.food.qty }] : undefined,
        recipeId: nextChest.recipeId,
      });
      AudioManager.play('recipe_paper');
      const hitStr = nextChest.recipeId
        ? `御膳谱《${recipeById(nextChest.recipeId)?.name}》`
        : nextChest.food
          ? formatSecretFoodToast(nextChest.food.defId, nextChest.food.qty)
          : '通宝';
      const ovStr = added.stagedFoods > 0 ? '（篮满已放暂存木案）' : '';
      Platform.showToast(`再撬暗库宝箱：+${nextChest.coins}通宝 & ${hitStr}${ovStr}！`, 'success');
      this.relayout();
      if (nextChest.food) {
        playSecretLootFloats(this._fxLayer, [{ defId: nextChest.food.defId, qty: nextChest.food.qty }]);
      }
    };

    if (!modal.extraUsed) {
      const canAd = KitchenManager.canUseAdQuota('secret_bonus');
      const rowY = box.y + 412;
      if (canAd) {
        const adBtn = makeAdButton({
          label: '免费再撬一箱',
          width: 264,
          height: 58,
          skin: 'gold',
          textColor: 0x3B1F08,
          onReady,
        });
        adBtn.position.set(box.x + 12, rowY);
        adBtn.on('pointertap', () => {
          if (this._adBusy) return;
          this._adBusy = true;
          Platform.showRewardedVideo('secret_bonus', () => {
            this._adBusy = false;
            KitchenManager.consumeAdQuota('secret_bonus');
            openExtra();
          }, () => { this._adBusy = false; });
        });
        scene.addChild(adBtn);

        const gBtn = makeCoinButton({
          prefix: '再撬',
          price: SECRET_VAULT_EXTRA_COST,
          width: 256,
          height: 58,
          skin: KitchenManager.save.money >= SECRET_VAULT_EXTRA_COST ? 'terracotta' : 'cream',
          textColor: KitchenManager.save.money >= SECRET_VAULT_EXTRA_COST ? 0xFFF8EC : 0x8A7358,
          fontSize: 21,
          onReady,
        });
        gBtn.position.set(box.x + box.w - 268, rowY);
        gBtn.on('pointertap', () => {
          if (!KitchenManager.trySpend(SECRET_VAULT_EXTRA_COST)) return;
          openExtra();
        });
        scene.addChild(gBtn);
      } else {
        const gBtn = makeCoinButton({
          prefix: '再撬一只暗库箱',
          price: SECRET_VAULT_EXTRA_COST,
          width: 320,
          height: 58,
          skin: KitchenManager.save.money >= SECRET_VAULT_EXTRA_COST ? 'gold' : 'cream',
          textColor: KitchenManager.save.money >= SECRET_VAULT_EXTRA_COST ? 0x3B1F08 : 0x8A7358,
          fontSize: 21,
          onReady,
        });
        gBtn.position.set(box.x + (box.w - 320) / 2, rowY);
        gBtn.on('pointertap', () => {
          if (!KitchenManager.trySpend(SECRET_VAULT_EXTRA_COST)) return;
          openExtra();
        });
        scene.addChild(gBtn);
      }
    }

    if (run.staging.length > 0) {
      const sortBtn = makeSlicedButton({
        label: `整理行囊(暂存${run.staging.length})`,
        width: 248,
        height: 62,
        skin: 'gold',
        textColor: 0x3B1F08,
        fontSize: 21,
        onReady,
      });
      sortBtn.position.set(box.x + 12, box.y + box.h - 70);
      sortBtn.on('pointertap', () => {
        AudioManager.play('ui_open');
        this._satchelSelectedUid = run.staging[0]?.uid ?? null;
        this._modal = { kind: 'satchel', returnTo: modal };
        this.relayout();
      });
      scene.addChild(sortBtn);

      const done = makeSlicedButton({
        label: '满载收工结算',
        width: 264,
        height: 62,
        skin: 'olive',
        fontSize: 22,
        onReady,
      });
      done.position.set(box.x + box.w - 276, box.y + box.h - 70);
      done.on('pointertap', () => this._finishAndSettle());
      scene.addChild(done);
    } else {
      const done = makeSlicedButton({
        label: '满载收工 · 统一结算',
        width: 310,
        height: 62,
        skin: 'olive',
        fontSize: 24,
        onReady,
      });
      done.position.set(box.x + (box.w - 310) / 2, box.y + box.h - 70);
      done.on('pointertap', () => this._finishAndSettle());
      scene.addChild(done);
    }
  }

  private _renderSatchelModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    modal: Extract<ActiveModal, { kind: 'satchel' }>,
    onReady: () => void,
  ): void {
    const run = this._run!;
    const basket = run.basket;
    const z = secretSatchelZoneStats(run);
    const used = secretSatchelUsedCells(run);
    const total = secretSatchelTotalCells(run);

    // 1. 顶部汇总行（左右内缩 30px，完全避开宣纸四角铜钉）
    const headL = box.x + 30;
    const headR = box.x + box.w - 30;
    const capTxt = makeText(
      'heading',
      `已装 ${basket.items.length} 件 · 占 ${used}/${total} 格`,
      used >= total ? SCENE_INK.red : SCENE_INK.ink,
      { size: 21 },
    );
    capTxt.position.set(headL, box.y + 4);
    fitTextWidth(capTxt, 310);
    scene.addChild(capTxt);

    const shareTxt = makeText('caption', '共用菜场干湿竹篮', SCENE_INK.muted, {
      size: 16,
      fontWeight: '700',
    });
    shareTxt.anchor.set(1, 0);
    shareTxt.position.set(headR, box.y + 8);
    scene.addChild(shareTxt);

    // 2. 干 / 湿 / 通放 分区图例条
    const legY = box.y + 36;
    const wetBadge = new PIXI.Graphics();
    wetBadge.lineStyle(1.4, 0x3D7DA3, 0.9);
    wetBadge.beginFill(0xDFF1FC, 0.96);
    wetBadge.drawRoundedRect(box.x + 4, legY, 166, 28, 14);
    wetBadge.endFill();
    scene.addChild(wetBadge);
    const wetLbl = makeText('caption', `湿区 ${z.wetUsed}/${z.wetTotal} 格`, 0x1D577A, {
      size: 16,
      fontWeight: '800',
    });
    wetLbl.anchor.set(0.5);
    wetLbl.position.set(box.x + 4 + 83, legY + 14);
    scene.addChild(wetLbl);

    const dryBadge = new PIXI.Graphics();
    dryBadge.lineStyle(1.4, 0xA8763C, 0.9);
    dryBadge.beginFill(0xF8EBD0, 0.96);
    dryBadge.drawRoundedRect(box.x + 178, legY, 166, 28, 14);
    dryBadge.endFill();
    scene.addChild(dryBadge);
    const dryLbl = makeText('caption', `干区 ${z.dryUsed}/${z.dryTotal} 格`, 0x6E4218, {
      size: 16,
      fontWeight: '800',
    });
    dryLbl.anchor.set(0.5);
    dryLbl.position.set(box.x + 178 + 83, legY + 14);
    scene.addChild(dryLbl);

    if (basket.flexUnlocked) {
      const flexBadge = new PIXI.Graphics();
      flexBadge.lineStyle(1.4, 0xC98820, 0.92);
      flexBadge.beginFill(0xFFF3CE, 0.98);
      flexBadge.drawRoundedRect(box.x + 352, legY, box.w - 356, 28, 14);
      flexBadge.endFill();
      scene.addChild(flexBadge);
      const flexLbl = makeText('caption', `竹屉通放 ${z.flexUsed}/${z.flexTotal} 格`, 0x8C520A, {
        size: 16,
        fontWeight: '800',
      });
      flexLbl.anchor.set(0.5);
      flexLbl.position.set(box.x + 352 + (box.w - 356) / 2, legY + 14);
      scene.addChild(flexLbl);
    } else {
      const tipTag = makeText('caption', '蓝格放海鲜 · 棕格放山珍', SCENE_INK.soft, {
        size: 15,
        fontWeight: '700',
      });
      tipTag.anchor.set(1, 0.5);
      tipTag.position.set(box.x + box.w - 4, legY + 14);
      scene.addChild(tipTag);
    }

    // 3. 顶部广告加层条（未解锁通放竹屉时，与普通菜场一致可看广告添一层干湿通放格）
    let gridAreaTop = legY + 36;
    if (!basket.flexUnlocked) {
      const flexBtn = makeAdButton({
        label: `添一层竹屉 · 干湿通放 (+${basket.cols}格)`,
        width: box.w - 8,
        height: 40,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      });
      flexBtn.position.set(box.x + 4, legY + 34);
      flexBtn.on('pointertap', () => {
        if (this._adBusy || basket.flexUnlocked) return;
        this._adBusy = true;
        Platform.showRewardedVideo('activity', () => {
          this._adBusy = false;
          const res = unlockSecretBasketFlex(run);
          if (res.unlocked) {
            AudioManager.play('ui_open');
            const extra = res.placedFromStaging > 0
              ? `，并自动装入 ${res.placedFromStaging} 件暂存鲜货！`
              : '，干湿都能放！';
            Platform.showToast(`多了一层竹屉${extra}`, 'success');
            this.relayout();
          }
        }, () => { this._adBusy = false; });
      });
      scene.addChild(flexBtn);
      gridAreaTop = legY + 82;
    }

    // 底部自下而上锚定，确保任意等级竹篮（Lv.0~15）都绝不溢出遮挡
    const btnY = box.y + box.h - 60;
    const infoH = 112;
    const infoY = btnY - 10 - infoH;
    const stageH = 152;
    const stageY = infoY - 12 - stageH;
    const gridAreaBottom = stageY - 12;

    // 4. 干湿分区真实竹篮网格（共享玩家当前解锁的菜篮 + 泡沫箱尺寸）
    const startRow = basket.flexUnlocked ? 0 : 1;
    const visRows = Math.max(1, basket.rows - startRow);
    const maxGridW = box.w - 22;
    const maxGridH = Math.max(120, gridAreaBottom - gridAreaTop - 20);
    const cell = Math.max(
      24,
      Math.min(72, Math.floor(maxGridW / basket.cols), Math.floor(maxGridH / visRows)),
    );
    const gridW = basket.cols * cell;
    const gridH = visRows * cell;
    const gridX = box.x + Math.round((box.w - gridW) / 2);
    const gridY = gridAreaTop + Math.round((gridAreaBottom - gridAreaTop - gridH) / 2);

    const tray = new PIXI.Graphics();
    tray.lineStyle(2.4, 0x8A633C, 0.92);
    tray.beginFill(0xD8BC90, 0.96);
    tray.drawRoundedRect(gridX - 10, gridY - 10, gridW + 20, gridH + 20, 14);
    tray.endFill();
    scene.addChild(tray);

    for (let gy = startRow; gy < basket.rows; gy++) {
      for (let gx = 0; gx < basket.cols; gx++) {
        const kind = basketCellKind(basket, gx, gy);
        if (kind === 'none') continue;
        const g = new PIXI.Graphics();
        drawItemSlotBox(g, gridX + gx * cell, gridY + (gy - startRow) * cell, cell - 3, cell - 3, {
          radius: cell >= 42 ? 8 : 5,
          empty: true,
          zoneTone: kind,
        });
        g.eventMode = 'none';
        scene.addChild(g);
      }
    }

    // 干湿区清晰分割线（泡沫箱湿区 | 竹篮干区）
    if (basket.wetCols > 0 && basket.wetCols < basket.cols) {
      const divX = gridX + basket.wetCols * cell - 1.5;
      const divTop = gridY + (basket.flexUnlocked ? cell : 0) + 2;
      const divBot = gridY + gridH - 4;
      if (divBot > divTop) {
        const sep = new PIXI.Graphics();
        sep.lineStyle(2.5, 0x5B7B8C, 0.72);
        sep.moveTo(divX, divTop);
        sep.lineTo(divX, divBot);
        sep.eventMode = 'none';
        scene.addChild(sep);
      }
    }

    if (basket.items.length === 0) {
      const empty = makeText('body', '干湿竹篮空着呢，快沿迷雾路线拾珍吧！', SCENE_INK.soft, {
        size: 20,
        wordWrap: true,
        wordWrapWidth: Math.max(220, gridW - 24),
        align: 'center',
        stroke: 0xFFF8EA,
        strokeWidth: 4,
      });
      empty.anchor.set(0.5);
      empty.position.set(gridX + gridW / 2, gridY + gridH / 2);
      scene.addChild(empty);
    } else {
      for (const it of basket.items) {
        scene.addChild(this._makeSatchelTile(it, gridX, gridY - startRow * cell, cell));
      }
    }

    // 5. 「暂存木案」临时存放区（篮满或干/湿区满时溢出食材暂放此处，玩家可自由取舍）
    const stageBg = new PIXI.Graphics();
    stageBg.lineStyle(2, run.staging.length > 0 ? 0xC83E26 : 0xB8986E, 0.92);
    stageBg.beginFill(run.staging.length > 0 ? 0xFFF3E2 : 0xF7EEDB, 0.97);
    stageBg.drawRoundedRect(box.x, stageY, box.w, stageH, 14);
    stageBg.endFill();
    scene.addChild(stageBg);

    const stageTitle = makeText(
      'heading',
      `暂存木案（待决定 ${run.staging.length} 件）`,
      run.staging.length > 0 ? SCENE_INK.red : SCENE_INK.ink,
      { size: 19 },
    );
    stageTitle.position.set(box.x + 14, stageY + 10);
    scene.addChild(stageTitle);

    const stageRule = makeText('caption', '收工仍装不下则自动折通宝', SCENE_INK.muted, {
      size: 15,
      fontWeight: '700',
    });
    stageRule.anchor.set(1, 0);
    stageRule.position.set(box.x + box.w - 14, stageY + 13);
    scene.addChild(stageRule);

    if (run.staging.length === 0) {
      const stEmpty = makeText(
        'body',
        '暂存木案空空如也～篮满或对应干/湿区满时，新得鲜货会先放这里等你取舍。',
        SCENE_INK.soft,
        { size: 17, wordWrap: true, wordWrapWidth: box.w - 40, align: 'center' },
      );
      stEmpty.anchor.set(0.5);
      stEmpty.position.set(box.x + box.w / 2, stageY + 92);
      scene.addChild(stEmpty);
    } else {
      const perPage = 5;
      const totalPages = Math.max(1, Math.ceil(run.staging.length / perPage));
      this._stagingPage = Math.max(0, Math.min(this._stagingPage, totalPages - 1));
      const slice = run.staging.slice(this._stagingPage * perPage, (this._stagingPage + 1) * perPage);
      const cardW = 94;
      const cardH = 98;
      const cardGap = 10;
      const rowW = slice.length * cardW + (slice.length - 1) * cardGap;
      const rowX = box.x + Math.round((box.w - rowW) / 2);
      const rowY = stageY + 42;
      slice.forEach((st, idx) => {
        scene.addChild(this._makeStagingCard(st, rowX + idx * (cardW + cardGap), rowY, cardW, cardH));
      });

      if (totalPages > 1) {
        const pager = makeText('caption', `${this._stagingPage + 1}/${totalPages}`, SCENE_INK.ink, {
          size: 15,
          fontWeight: '800',
        });
        pager.anchor.set(0.5, 0.5);
        pager.position.set(box.x + box.w - 58, stageY + 22);
        scene.addChild(pager);

        const mkArrow = (sym: string, ax: number, delta: number): void => {
          const hit = new PIXI.Container();
          hit.position.set(ax, stageY + 8);
          const bg = new PIXI.Graphics();
          bg.beginFill(0xEAD8B8, 0.95);
          bg.lineStyle(1.4, 0x8A633C, 0.9);
          bg.drawRoundedRect(0, 0, 26, 26, 6);
          bg.endFill();
          hit.addChild(bg);
          const t = makeText('heading', sym, SCENE_INK.ink, { size: 15 });
          t.anchor.set(0.5);
          t.position.set(13, 13);
          hit.addChild(t);
          hit.eventMode = 'static';
          hit.cursor = 'pointer';
          hit.hitArea = new PIXI.Rectangle(0, 0, 26, 26);
          bindUiClick(hit);
          hit.on('pointertap', () => {
            this._stagingPage = (this._stagingPage + delta + totalPages) % totalPages;
            this.relayout();
          });
          scene.addChild(hit);
        };
        mkArrow('‹', box.x + box.w - 102, -1);
        mkArrow('›', box.x + box.w - 40, 1);
        stageRule.visible = false;
      }
    }

    // 6. 已选食材详情与操作卡（支持篮内「丢弃腾格」或暂存区「装入竹篮 / 丢弃」）
    const selBasket = basket.items.find((x) => x.uid === this._satchelSelectedUid) ?? null;
    const selStaging = !selBasket
      ? (run.staging.find((x) => x.uid === this._satchelSelectedUid) ?? null)
      : null;
    const selDefId = selBasket?.defId ?? selStaging?.defId ?? null;

    const infoBg = new PIXI.Graphics();
    infoBg.lineStyle(2, selDefId ? rarityStyleOf(itemVisualTier(selDefId)).frame : 0xC6B28D, 0.9);
    infoBg.beginFill(0xFFF9EC, 0.98);
    infoBg.drawRoundedRect(box.x, infoY, box.w, infoH, 14);
    infoBg.endFill();
    scene.addChild(infoBg);

    if (selBasket) {
      const def = getItem(selBasket.defId);
      const tier = itemVisualTier(selBasket.defId);
      const style = rarityStyleOf(tier);
      const disp = makeSecretFoodDisplay({ defId: selBasket.defId, size: 74, showSeal: true });
      disp.position.set(box.x + 50, infoY + infoH / 2);
      scene.addChild(disp);

      const titleStr = tier === 'common' ? def.name : `${rarityTierLabel(tier)} · ${def.name}`;
      const t = makeText('heading', titleStr, style.ink, { size: 22 });
      t.position.set(box.x + 100, infoY + 18);
      fitTextWidth(t, box.w - 266);
      scene.addChild(t);

      const zoneName = def.zone === 'wet' ? '湿区海鲜' : '干区食材';
      const sub = makeText(
        'body',
        `${zoneName} · 占 ${def.w}×${def.h}（${itemArea(selBasket.defId)}格）\n在竹篮中 · 收工后送入厨房冰箱`,
        SCENE_INK.soft,
        { size: 17 },
      );
      sub.position.set(box.x + 100, infoY + 50);
      scene.addChild(sub);

      const dropBtn = makeSlicedButton({
        label: '丢弃腾格',
        width: 140,
        height: 48,
        skin: 'terracotta',
        fontSize: 19,
        onReady,
      });
      dropBtn.position.set(box.x + box.w - 152, infoY + (infoH - 48) / 2);
      dropBtn.on('pointertap', () => {
        if (discardSecretSatchelItem(run, selBasket.uid)) {
          this._satchelSelectedUid = run.staging[0]?.uid ?? null;
          AudioManager.play('ui_click');
          Platform.showToast(`已丢弃 ${def.name}，腾出 ${itemArea(selBasket.defId)} 格`, 'none');
          this.relayout();
        }
      });
      scene.addChild(dropBtn);
    } else if (selStaging) {
      const def = getItem(selStaging.defId);
      const tier = itemVisualTier(selStaging.defId);
      const style = rarityStyleOf(tier);
      const disp = makeSecretFoodDisplay({ defId: selStaging.defId, size: 74, showSeal: true });
      disp.position.set(box.x + 50, infoY + infoH / 2);
      scene.addChild(disp);

      const titleStr = tier === 'common' ? def.name : `${rarityTierLabel(tier)} · ${def.name}`;
      const t = makeText('heading', `[暂存] ${titleStr}`, style.ink, { size: 21 });
      t.position.set(box.x + 100, infoY + 18);
      fitTextWidth(t, box.w - 310);
      scene.addChild(t);

      const zoneName = def.zone === 'wet' ? '需湿区/竹屉' : '需干区/竹屉';
      const sub = makeText(
        'body',
        `${zoneName} · 占 ${def.w}×${def.h}（${itemArea(selStaging.defId)}格）\n腾出对应格子后即可装入竹篮`,
        SCENE_INK.soft,
        { size: 16 },
      );
      sub.position.set(box.x + 100, infoY + 50);
      scene.addChild(sub);

      const putBtn = makeSlicedButton({
        label: '装入竹篮',
        width: 118,
        height: 46,
        skin: 'olive',
        fontSize: 18,
        onReady,
      });
      putBtn.position.set(box.x + box.w - 208, infoY + (infoH - 46) / 2);
      putBtn.on('pointertap', () => {
        const res = moveSecretStagingToBasket(run, selStaging.uid);
        if (res.ok) {
          this._satchelSelectedUid = run.staging[0]?.uid ?? null;
          AudioManager.play('recipe_paper');
          Platform.showToast(`已将 ${def.name} 装入竹篮！`, 'success');
          this.relayout();
        } else {
          AudioManager.play('ui_deny');
          Platform.showToast(res.reason, 'none');
        }
      });
      scene.addChild(putBtn);

      const dropBtn = makeSlicedButton({
        label: '弃',
        width: 72,
        height: 46,
        skin: 'terracotta',
        fontSize: 18,
        onReady,
      });
      dropBtn.position.set(box.x + box.w - 82, infoY + (infoH - 46) / 2);
      dropBtn.on('pointertap', () => {
        if (discardSecretSatchelItem(run, selStaging.uid)) {
          this._satchelSelectedUid = run.staging[0]?.uid ?? null;
          AudioManager.play('ui_click');
          Platform.showToast(`已放弃暂存的 ${def.name}`, 'none');
          this.relayout();
        }
      });
      scene.addChild(dropBtn);
    } else {
      const tip = makeText(
        'body',
        '点击篮内食材可「丢弃腾格」，点击暂存木案食材可「装入竹篮」。\n点「一键码齐」会自动规整干湿格，并优先把暂存珍货收进篮中！',
        SCENE_INK.soft,
        { size: 17, wordWrap: true, wordWrapWidth: box.w - 32, align: 'center' },
      );
      tip.anchor.set(0.5);
      tip.position.set(box.x + box.w / 2, infoY + infoH / 2);
      scene.addChild(tip);
    }

    // 7. 底部按钮：一键码齐 + 继续探索 / 返回暗库
    const packBtn = makeSlicedButton({
      label: '一键码齐',
      width: 246,
      height: 56,
      skin: 'gold',
      textColor: 0x3B1F08,
      fontSize: 22,
      onReady,
    });
    packBtn.position.set(box.x + 8, btnY);
    packBtn.on('pointertap', () => {
      const r = repackSecretSatchelInPlace(run, selStaging?.uid ?? null);
      AudioManager.play('ui_click');
      if (r.placedFromStaging > 0) {
        this._satchelSelectedUid = run.staging[0]?.uid ?? null;
        Platform.showToast(`码齐成功！顺手装入 ${r.placedFromStaging} 件暂存鲜货`, 'success');
      } else {
        Platform.showToast('干湿竹篮已按占格自动码齐！', 'success');
      }
      this.relayout();
    });
    scene.addChild(packBtn);

    const ok = makeSlicedButton({
      label: modal.returnTo ? '返回暗库' : '继续探索',
      width: 268,
      height: 56,
      skin: 'olive',
      fontSize: 22,
      onReady,
    });
    ok.position.set(box.x + box.w - 276, btnY);
    ok.on('pointertap', () => {
      this._satchelSelectedUid = null;
      this._modal = modal.returnTo ?? null;
      this.relayout();
    });
    scene.addChild(ok);
  }

  private _makeStagingCard(
    st: SecretStagingItem,
    x: number,
    y: number,
    w: number,
    h: number,
  ): PIXI.Container {
    const def = getItem(st.defId);
    const tier = itemVisualTier(st.defId);
    const style = rarityStyleOf(tier);
    const selected = this._satchelSelectedUid === st.uid;

    const card = new PIXI.Container();
    card.position.set(x, y);

    const bg = new PIXI.Graphics();
    bg.lineStyle(selected ? 3 : 2, selected ? 0xD89829 : tier !== 'common' ? style.frame : 0xB8986E, 0.96);
    bg.beginFill(selected ? 0xFFF5D4 : 0xFFFDF7, 0.98);
    bg.drawRoundedRect(0, 0, w, h, 10);
    bg.endFill();
    card.addChild(bg);

    const tex = itemLookTexture(st.defId, 'clean');
    if (isTextureReady(tex)) {
      const sp = new PIXI.Sprite(tex);
      fitSpriteInBox(sp, w - 26, h - 38);
      sp.anchor.set(0.5);
      sp.position.set(w / 2, h / 2 - 8);
      sp.eventMode = 'none';
      card.addChild(sp);
      attachSpriteContour(card, sp, tier, { selected, thicknessScale: 0.78 });
    }

    // 左上角 干/湿 微标
    const isWet = def.zone === 'wet';
    const zTag = new PIXI.Graphics();
    zTag.beginFill(isWet ? 0x2F78A8 : 0x9C682F, 0.92);
    zTag.drawRoundedRect(4, 4, 22, 18, 5);
    zTag.endFill();
    card.addChild(zTag);
    const zTxt = makeText('caption', isWet ? '湿' : '干', 0xFFFDF8, { size: 12, fontWeight: '800' });
    zTxt.anchor.set(0.5);
    zTxt.position.set(15, 13);
    card.addChild(zTxt);

    // 右上角 占格尺寸
    const szTxt = makeText('caption', `${def.w}×${def.h}`, SCENE_INK.soft, { size: 12, fontWeight: '800' });
    szTxt.anchor.set(1, 0);
    szTxt.position.set(w - 5, 4);
    card.addChild(szTxt);

    // 底部名称
    const nm = makeText('caption', def.name, tier !== 'common' ? style.ink : SCENE_INK.ink, {
      size: 13,
      fontWeight: '800',
    });
    nm.anchor.set(0.5, 1);
    fitTextWidth(nm, w - 8);
    nm.position.set(w / 2, h - 4);
    card.addChild(nm);

    card.eventMode = 'static';
    card.cursor = 'pointer';
    card.hitArea = new PIXI.Rectangle(0, 0, w, h);
    bindUiClick(card);
    card.on('pointertap', () => {
      this._satchelSelectedUid = selected ? null : st.uid;
      this.relayout();
    });
    return card;
  }

  private _makeSatchelTile(
    it: BasketItem,
    gridX: number,
    gridY: number,
    cell: number,
  ): PIXI.Container {
    const def = getItem(it.defId);
    const tier = itemVisualTier(it.defId);
    const style = rarityStyleOf(tier);
    const { w: fw, h: fh } = footprint(def, it.rot);
    const tileW = fw * cell - 3;
    const tileH = fh * cell - 3;
    const selected = this._satchelSelectedUid === it.uid;

    const root = new PIXI.Container();
    root.position.set(gridX + it.x * cell, gridY + it.y * cell);

    const baseRarity: Rarity = tier === 'god' || tier === 'mythic' ? 'legendary' : tier;
    const bg = new PIXI.Graphics();
    drawItemSlotBox(bg, 0, 0, tileW, tileH, {
      radius: cell >= 42 ? 10 : 6,
      rarity: baseRarity,
      selected: false,
      medallion: tier === 'common' && Math.min(tileW, tileH) >= 48 && Math.abs(tileW - tileH) < 16,
    });
    if (tier !== 'common') {
      bg.lineStyle(0);
      bg.beginFill(style.cell, selected ? 0.24 : 0.16);
      bg.drawRoundedRect(2, 2, tileW - 4, Math.max(8, tileH - 5), cell >= 42 ? 8 : 5);
      bg.endFill();
      drawRarityFrame(bg, 1, 1, tileW - 2, tileH - 2, tier, { radius: cell >= 42 ? 9 : 6, thick: true });
    }
    if (selected) {
      const selRim = tier === 'common' ? 0xD89829 : style.frame;
      bg.lineStyle(3, selRim, 1);
      bg.drawRoundedRect(0.5, 0.5, tileW - 1, tileH - 1, cell >= 42 ? 10 : 6);
      bg.lineStyle(1.4, 0xFFFDF8, 0.92);
      bg.drawRoundedRect(3, 3, Math.max(4, tileW - 6), Math.max(4, tileH - 6), cell >= 42 ? 8 : 5);
    }
    root.addChild(bg);

    const tex = itemLookTexture(it.defId, 'clean');
    if (isTextureReady(tex)) {
      const icon = new PIXI.Sprite(tex);
      const pad = Math.min(12, Math.max(4, Math.floor(cell * 0.18)));
      if (it.rot === 1) {
        fitSpriteInBox(icon, Math.max(12, tileH - pad), Math.max(12, tileW - pad));
        icon.rotation = Math.PI / 2;
      } else {
        fitSpriteInBox(icon, Math.max(12, tileW - pad), Math.max(12, tileH - pad));
      }
      icon.anchor.set(0.5);
      icon.position.set(tileW / 2, tileH / 2);
      icon.eventMode = 'none';
      root.addChild(icon);
      attachSpriteContour(root, icon, tier, { selected, thicknessScale: cell >= 48 ? 0.9 : 0.65 });
    }

    if (tier !== 'common' && Math.min(tileW, tileH) >= 34) {
      const sealSize = Math.min(28, Math.max(18, Math.floor(Math.min(tileW, tileH) * 0.36)));
      const seal = makeRaritySeal(tier, sealSize, -0.06);
      seal.position.set(sealSize * 0.62, sealSize * 0.62);
      root.addChild(seal);
    }

    root.eventMode = 'static';
    root.cursor = 'pointer';
    root.hitArea = new PIXI.Rectangle(0, 0, tileW, tileH);
    root.on('pointertap', () => {
      AudioManager.play('ui_click');
      this._satchelSelectedUid = selected ? null : it.uid;
      this.relayout();
    });
    return root;
  }

  private _collectKeptHaul(
    haul: readonly ExtractedItem[],
    preview: readonly FridgeItem[],
    afterFridge: readonly FridgeItem[],
    soldUids?: ReadonlySet<string>,
  ): Array<{ defId: string; name: string; qty: number }> {
    const previewUids = new Set(preview.map((p) => p.uid));
    const afterUids = new Set(afterFridge.map((f) => f.uid));
    const afterDefs = new Set(afterFridge.filter((f) => fridgeKind(f) === 'food').map((f) => f.defId));
    const map = new Map<string, number>();
    for (const h of haul) {
      if (soldUids && soldUids.has(h.uid)) continue;
      const kept = previewUids.has(h.uid) ? afterUids.has(h.uid) : afterDefs.has(h.defId);
      if (kept) map.set(h.defId, (map.get(h.defId) ?? 0) + 1);
    }
    return [...map.entries()].map(([defId, qty]) => ({ defId, name: getItem(defId).name, qty }));
  }

  private _renderFridgeUnpackModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    modal: Extract<ActiveModal, { kind: 'fridge_unpack' }>,
    onReady: () => void,
  ): void {
    const save = KitchenManager.save;
    const haul = KitchenManager.pendingHaul ?? modal.result.pendingHaul;
    const preview = previewFridgeAfterHaul(save, haul);
    const valid = new Set(preview.map((it) => it.uid));
    for (const uid of [...modal.sellUids]) {
      if (!valid.has(uid)) modal.sellUids.delete(uid);
    }

    const cap = fridgeCap(save);
    const owned = new Set(save.fridge.map((it) => it.uid));
    const need = Math.max(0, preview.length - cap);
    const picked = modal.sellUids.size;
    const remain = preview.length - picked;
    const ready = remain <= cap;
    const sellGold = preview.reduce(
      (sum, it) => (modal.sellUids.has(it.uid) ? sum + fridgeItemPrice(it, save) : sum),
      0,
    );

    // 1. 顶部容量与腾格进度（内缩避开铜钉）
    const headL = box.x + 30;
    const headR = box.x + box.w - 30;
    const capTxt = makeText(
      'heading',
      `冰箱占格 ${remain} / ${cap}`,
      ready ? SCENE_INK.green : SCENE_INK.red,
      { size: 24 },
    );
    capTxt.position.set(headL, box.y + 4);
    scene.addChild(capTxt);

    if (picked > 0 && sellGold > 0) {
      const gTxt = makeText('heading', `变现 +${sellGold} 金币`, SCENE_INK.gold, { size: 21 });
      gTxt.anchor.set(1, 0);
      gTxt.position.set(headR, box.y + 7);
      scene.addChild(gTxt);
    } else {
      const nTxt = makeText('heading', `需腾 ${Math.max(0, need - picked)} 格`, SCENE_INK.red, { size: 21 });
      nTxt.anchor.set(1, 0);
      nTxt.position.set(headR, box.y + 7);
      scene.addChild(nTxt);
    }

    const hint = makeText(
      'body',
      ready
        ? '空位已够！点下方「确认入冰箱」，所有未选鲜货将直接入库'
        : `点选要变现的旧食材，再腾 ${need - picked} 格即可收下全部秘境鲜货（标「新」为本趟收获）`,
      ready ? SCENE_INK.soft : SCENE_INK.red,
      { size: 17, wordWrap: true, wordWrapWidth: box.w - 12, align: 'center' },
    );
    hint.anchor.set(0.5, 0);
    hint.position.set(box.x + box.w / 2, box.y + 38);
    scene.addChild(hint);

    drawInkDivider(scene, box.x + 8, box.y + 84, box.w - 16, 0.4);

    // 2. 分页冰箱格子网格（4×4 = 16 格/页，确保 18/24/36+ 格冰箱都能完整浏览）
    const cols = 4;
    const rowsPerPage = 4;
    const perPage = cols * rowsPerPage;
    const totalPages = Math.max(1, Math.ceil(preview.length / perPage));
    modal.page = Math.max(0, Math.min(modal.page, totalPages - 1));
    const slice = preview.slice(modal.page * perPage, (modal.page + 1) * perPage);

    const gapX = 8;
    const gapY = 8;
    const cellW = Math.floor((box.w - gapX * (cols - 1)) / cols);
    const cellH = 122;
    const gridX = box.x + Math.round((box.w - (cellW * cols + gapX * (cols - 1))) / 2);
    const gridY = box.y + 94;

    slice.forEach((it, idx) => {
      const gx = gridX + (idx % cols) * (cellW + gapX);
      const gy = gridY + Math.floor(idx / cols) * (cellH + gapY);
      const isNew = !owned.has(it.uid);
      const isSel = modal.sellUids.has(it.uid);
      const isDish = fridgeKind(it) === 'dish';
      const qty = fridgeItemQty(it);
      const price = fridgeItemPrice(it, save);
      const tier = isDish ? 'common' : itemVisualTier(it.defId);
      const style = rarityStyleOf(tier);

      const cellBox = new PIXI.Container();
      cellBox.position.set(gx, gy);

      const bg = new PIXI.Graphics();
      const borderCol = isSel ? 0xC83E26 : isNew ? 0xD9821E : tier !== 'common' ? style.frame : 0xB8986E;
      bg.lineStyle(isSel || isNew ? 2.6 : 1.6, borderCol, 0.95);
      bg.beginFill(isSel ? 0xFBE4DE : isNew ? 0xFFF7E0 : 0xFFFBF2, 0.98);
      bg.drawRoundedRect(0, 0, cellW, cellH, 11);
      bg.endFill();
      cellBox.addChild(bg);

      const tex = isDish ? dishTexture(it.defId) : itemLookTexture(it.defId, 'clean');
      if (isTextureReady(tex)) {
        const sp = new PIXI.Sprite(tex);
        fitSpriteInBox(sp, cellW - 36, 62);
        sp.anchor.set(0.5);
        sp.position.set(cellW / 2, 46);
        if (isSel) sp.alpha = 0.48;
        sp.eventMode = 'none';
        cellBox.addChild(sp);
        if (!isDish && !isSel) {
          attachSpriteContour(cellBox, sp, tier, { thicknessScale: 0.72 });
        }
      }

      if (isNew) {
        const tag = new PIXI.Graphics();
        tag.beginFill(0xC83E26, 0.96);
        tag.drawRoundedRect(4, 4, 24, 20, 6);
        tag.endFill();
        cellBox.addChild(tag);
        const tagTxt = makeText('caption', '新', 0xFFFDF8, { size: 13, fontWeight: '800' });
        tagTxt.anchor.set(0.5);
        tagTxt.position.set(16, 14);
        cellBox.addChild(tagTxt);
      }

      if (qty > 1) {
        const qTxt = makeText('number', `×${qty}`, SCENE_INK.ink, {
          size: 15,
          stroke: 0xFFFDF8,
          strokeWidth: 3,
        });
        qTxt.anchor.set(1, 0);
        qTxt.position.set(cellW - 6, 4);
        cellBox.addChild(qTxt);
      }

      const nameTxt = makeText('caption', fridgeItemName(it), tier !== 'common' ? style.ink : SCENE_INK.ink, {
        size: 14,
        fontWeight: '800',
      });
      nameTxt.anchor.set(0.5, 0);
      fitTextWidth(nameTxt, cellW - 8);
      nameTxt.position.set(cellW / 2, 79);
      cellBox.addChild(nameTxt);

      const priceTxt = makeText('caption', `卖 ${price}金`, SCENE_INK.gold, {
        size: 13,
        fontWeight: '700',
      });
      priceTxt.anchor.set(0.5, 1);
      priceTxt.position.set(cellW / 2, cellH - 4);
      cellBox.addChild(priceTxt);

      if (isSel) {
        const stamp = makeSealStamp('卖出', 44, -0.14);
        stamp.position.set(cellW / 2, 46);
        cellBox.addChild(stamp);
      }

      cellBox.eventMode = 'static';
      cellBox.cursor = 'pointer';
      cellBox.hitArea = new PIXI.Rectangle(0, 0, cellW, cellH);
      bindUiClick(cellBox);
      cellBox.on('pointertap', () => {
        if (modal.sellUids.has(it.uid)) modal.sellUids.delete(it.uid);
        else modal.sellUids.add(it.uid);
        this.relayout();
      });
      scene.addChild(cellBox);
    });

    // 3. 分页控制栏
    const pageY = gridY + rowsPerPage * (cellH + gapY) + 4;
    if (totalPages > 1) {
      const prevBtn = makeSlicedButton({
        label: '◀ 上一页',
        width: 130,
        height: 36,
        skin: modal.page > 0 ? 'cream' : 'cream',
        textColor: modal.page > 0 ? SCENE_INK.ink : SCENE_INK.muted,
        fontSize: 16,
        onReady,
      });
      prevBtn.position.set(box.x + 12, pageY);
      prevBtn.on('pointertap', () => {
        if (modal.page <= 0) return;
        AudioManager.play('ui_click');
        modal.page -= 1;
        this.relayout();
      });
      scene.addChild(prevBtn);

      const pageLbl = makeText('caption', `第 ${modal.page + 1} / ${totalPages} 页（共 ${preview.length} 格）`, SCENE_INK.soft, {
        size: 16,
        fontWeight: '700',
      });
      pageLbl.anchor.set(0.5, 0.5);
      pageLbl.position.set(box.x + box.w / 2, pageY + 18);
      scene.addChild(pageLbl);

      const nextBtn = makeSlicedButton({
        label: '下一页 ▶',
        width: 130,
        height: 36,
        skin: 'cream',
        textColor: modal.page < totalPages - 1 ? SCENE_INK.ink : SCENE_INK.muted,
        fontSize: 16,
        onReady,
      });
      nextBtn.position.set(box.x + box.w - 142, pageY);
      nextBtn.on('pointertap', () => {
        if (modal.page >= totalPages - 1) return;
        AudioManager.play('ui_click');
        modal.page += 1;
        this.relayout();
      });
      scene.addChild(nextBtn);
    }

    // 4. 底部操作按钮（1.5倍街坊包圆 + 确认入冰箱）
    const footY = box.y + box.h - 108;
    drawInkDivider(scene, box.x + 8, footY, box.w - 16, 0.4);

    const canVip = need > 0 && canUseDailyAd(save, 'unpack_vip');
    const finishToSettlement = (kept: Array<{ defId: string; name: string; qty: number }>): void => {
      modal.result.needsFridgeUnpack = false;
      modal.result.foodsInFridge = kept;
      modal.result.pendingHaul = [];
      this._modal = { kind: 'settlement', result: modal.result };
      this.relayout();
      if (kept.length > 0) {
        playSecretLootFloats(this._fxLayer, kept, { startYRatio: 0.56 });
      }
    };

    const btnY = box.y + box.h - 64;
    if (canVip) {
      const tip = makeText('caption', '或请街坊 1.5 倍高价包圆最低价旧菜，稀世鲜货全部入冰箱：', SCENE_INK.muted, {
        size: 15,
        fontWeight: '700',
      });
      tip.anchor.set(0.5, 0);
      tip.position.set(box.x + box.w / 2, footY + 10);
      scene.addChild(tip);

      const vipBtn = makeAdButton({
        label: `1.5倍包圆余菜(${dailyAdLeft(save, 'unpack_vip')})`,
        width: 286,
        height: 58,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      });
      vipBtn.position.set(box.x + 6, btnY);
      vipBtn.on('pointertap', () => {
        if (this._adBusy) return;
        this._adBusy = true;
        Platform.showRewardedVideo('activity', () => {
          this._adBusy = false;
          const res = KitchenManager.vipUnpackOverflow();
          if (res.error) return;
          AudioManager.play('recipe_paper');
          Platform.showToast(`街坊 1.5 倍包圆 ${res.soldCount} 格，入账 +${res.gained} 金！`, 'success');
          finishToSettlement(this._collectKeptHaul(haul, preview, KitchenManager.save.fridge));
        }, () => { this._adBusy = false; });
      });
      scene.addChild(vipBtn);

      const okBtn = makeSlicedButton({
        label: ready ? '确认入冰箱' : `还差 ${need - picked} 格`,
        width: 256,
        height: 58,
        skin: ready ? 'olive' : 'cream',
        textColor: ready ? 0xFFF8EC : SCENE_INK.muted,
        fontSize: 21,
        onReady,
      });
      okBtn.position.set(box.x + box.w - 262, btnY);
      okBtn.on('pointertap', () => {
        if (!ready) {
          AudioManager.play('ui_deny');
          Platform.showToast(`还需再点选 ${need - picked} 格旧菜变现`, 'none');
          return;
        }
        const soldSnapshot = new Set(modal.sellUids);
        const res = KitchenManager.commitUnpack([...soldSnapshot]);
        if (res.error) {
          AudioManager.play('ui_deny');
          Platform.showToast(res.error, 'none');
          return;
        }
        AudioManager.play('recipe_paper');
        Platform.showToast(
          res.gained > 0 ? `秘境鲜货已入冰箱，卖旧菜入账 +${res.gained} 金！` : '秘境鲜货已全部存入冰箱！',
          'success',
        );
        finishToSettlement(this._collectKeptHaul(haul, preview, KitchenManager.save.fridge, soldSnapshot));
      });
      scene.addChild(okBtn);
    } else {
      const okBtn = makeSlicedButton({
        label: ready ? '确认存入厨房冰箱' : `请再选 ${need - picked} 格旧菜变现`,
        width: 360,
        height: 58,
        skin: ready ? 'olive' : 'cream',
        textColor: ready ? 0xFFF8EC : SCENE_INK.muted,
        fontSize: 21,
        onReady,
      });
      okBtn.position.set(box.x + (box.w - 360) / 2, btnY);
      okBtn.on('pointertap', () => {
        if (!ready) {
          AudioManager.play('ui_deny');
          Platform.showToast(`还需再点选 ${need - picked} 格旧菜变现`, 'none');
          return;
        }
        const soldSnapshot = new Set(modal.sellUids);
        const res = KitchenManager.commitUnpack([...soldSnapshot]);
        if (res.error) {
          AudioManager.play('ui_deny');
          Platform.showToast(res.error, 'none');
          return;
        }
        AudioManager.play('recipe_paper');
        Platform.showToast(
          res.gained > 0 ? `秘境鲜货已入冰箱，卖旧菜入账 +${res.gained} 金！` : '秘境鲜货已全部存入冰箱！',
          'success',
        );
        finishToSettlement(this._collectKeptHaul(haul, preview, KitchenManager.save.fridge, soldSnapshot));
      });
      scene.addChild(okBtn);
    }
  }

  private _renderSettlementModal(
    scene: PIXI.Container,
    box: { x: number; y: number; w: number; h: number },
    res: SecretRunSettlement,
    onReady: () => void,
  ): void {
    const coinRow = new PIXI.Container();
    const cSp = sceneSprite(COIN_ART, 44, 44);
    if (cSp) {
      cSp.anchor.set(0, 0.5);
      coinRow.addChild(cSp);
    }
    const cTxt = makeText('number', `本趟收获古集通宝 +${res.coinsGained}`, 0x8F3519, { size: 28 });
    cTxt.anchor.set(0, 0.5);
    cTxt.position.set(52, 0);
    coinRow.addChild(cTxt);
    coinRow.position.set(box.x + (box.w - (52 + cTxt.width)) / 2, box.y + 34);
    scene.addChild(coinRow);

    drawInkDivider(scene, box.x + 8, box.y + 72, box.w - 16, 0.35);

    const allFoods = [
      ...res.foodsInFridge.map((f) => ({ ...f, staged: false })),
      ...res.stagingFolded.map((f) => ({ defId: f.defId, name: f.name, qty: f.qty, staged: true })),
    ];

    if (allFoods.length > 0) {
      const maxShow = allFoods.length > 6 ? 8 : 6;
      const shown = allFoods.slice(0, maxShow);
      const cols = shown.length <= 3 ? shown.length : shown.length <= 6 ? 3 : 4;
      const cellW = Math.floor(box.w / Math.max(1, cols));
      const iconSize = shown.length <= 3 ? 122 : shown.length <= 6 ? 104 : 88;
      const rowH = shown.length <= 6 ? 180 : 162;
      const startY = shown.length <= 3 ? box.y + 216 : box.y + 158;

      shown.forEach((f, idx) => {
        const cx = box.x + (idx % cols) * cellW + cellW / 2;
        const cy = startY + Math.floor(idx / cols) * rowH;
        const disp = makeSecretFoodDisplay({
          defId: f.defId,
          size: iconSize,
          qty: f.qty,
          showSeal: true,
          showName: true,
          nameSuffix: f.staged ? '(折通宝)' : '',
          maxNameW: cellW - 10,
        });
        disp.position.set(cx, cy);
        scene.addChild(disp);
      });

      if (allFoods.length > maxShow) {
        const more = makeText('caption', `…另有 ${allFoods.length - maxShow} 种鲜货已一并入库`, SCENE_INK.muted, {
          size: 18,
          fontWeight: '700',
        });
        more.anchor.set(0.5, 0);
        more.position.set(box.x + box.w / 2, box.y + box.h - 186);
        scene.addChild(more);
      }

      if (res.foodsInFridge.length > 0) {
        const okLine = makeText('heading', '以上带回鲜货已安全存入厨房冰箱！', SCENE_INK.green, { size: 19 });
        okLine.anchor.set(0.5, 0);
        okLine.position.set(box.x + box.w / 2, box.y + box.h - 156);
        scene.addChild(okLine);
      }
    } else {
      const empty = makeText('body', '通宝已入账！可前往「古集暗标铺 · 通宝兑珍阁」积攒兑换御膳菜谱。', SCENE_INK.soft, {
        size: 21,
        wordWrap: true,
        wordWrapWidth: box.w - 40,
        align: 'center',
      });
      empty.anchor.set(0.5);
      empty.position.set(box.x + box.w / 2, box.y + 220);
      scene.addChild(empty);
    }

    if (res.stagingCoins > 0) {
      const stagedCount = res.stagingFolded.reduce((s, x) => s + x.qty, 0);
      const fLine = makeText(
        'caption',
        `暂存木案装不下的 ${stagedCount} 件已折算 +${res.stagingCoins} 古集通宝`,
        SCENE_INK.gold,
        { size: 18, fontWeight: '700' },
      );
      fLine.anchor.set(0.5, 0);
      fLine.position.set(box.x + box.w / 2, box.y + box.h - 128);
      scene.addChild(fLine);
    }

    if (res.unlockedRecipes.length > 0) {
      const names = res.unlockedRecipes.map((r) => `《${r.name}》`).join('、');
      const rLine = makeText('heading', `新收录御膳：${names}`, SCENE_INK.red, { size: 22 });
      rLine.anchor.set(0.5, 0);
      fitTextWidth(rLine, box.w - 16);
      rLine.position.set(box.x + box.w / 2, box.y + box.h - 102);
      scene.addChild(rLine);
    }

    const shopBtn = makeSlicedButton({ label: '逛通宝兑珍阁', width: 248, height: 58, skin: 'gold', textColor: 0x3B1F08, fontSize: 22, onReady });
    shopBtn.position.set(box.x + 12, box.y + box.h - 68);
    shopBtn.on('pointertap', () => this._shopPanel.open({ tab: 'coin' }));
    scene.addChild(shopBtn);

    const backBtn = makeSlicedButton({ label: '回小厨看冰箱', width: 248, height: 58, skin: 'olive', fontSize: 22, onReady });
    backBtn.position.set(box.x + box.w - 260, box.y + box.h - 68);
    backBtn.on('pointertap', () => SceneManager.switchTo('kitchen'));
    scene.addChild(backBtn);
  }
}
