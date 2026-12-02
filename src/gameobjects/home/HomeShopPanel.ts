/**
 * 烟火家园 — 今日家居铺 & 每日限次金币兑「暖居币」弹窗
 *
 * - 每日 0 点从 50 件纯家居池随机上架 3 件，每件单次限购 1 件；
 * - 买过的家具不踢出总池，后续可再次刷出并多次囤多件；
 * - 顶部支持每日 3 档金币兑暖居币（500→30 / 1200→45 / 2500→65）；
 * - 底部支持每日看广告免费刷新 1 次（重抽 3 件新家具并重置限购）。
 */
import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { KitchenManager } from '@/managers/KitchenManager';
import {
  HOME_COIN_ICON_PATH,
  HOME_EXCHANGE_TIERS,
  HOME_FURN_CATALOG,
  canRefreshHomeShopByAd,
  getHomeFurn,
  getHomeSave,
  homeExchangeRemaining,
  homeOwnedCount,
  homeUniqueOwnedCount,
  nextHomeExchangeTier,
  type HomeFurnDef,
} from '@/sim';
import { fitSpriteInBox, isTextureReady, watchTextures } from '@/utils/assets';
import { homeFurnPreviewTexture } from '@/utils/homeAssets';
import { destroyDisplayChildren } from '@/utils/destroy';
import {
  HUD_ICON,
  P0_ART,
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
  drawSceneClose,
  drawSceneWall,
  drawStretchSheet,
  makeSceneRoot,
  makeSealStamp,
  sceneArtPaths,
  sceneSprite,
} from '@/gameobjects/ui/scenePanel';

const WALL_WOOD = 'subpkg_images/scene_pk_cellar_wall.png';

export class HomeShopPanel {
  readonly root = new PIXI.Container();
  _isOpen = false;
  private _onClose?: () => void;
  private _adBusy = false;

  constructor() {
    this.root.zIndex = 56;
    this.root.visible = false;
    this.root.eventMode = 'static';
  }

  open(opts?: { onClose?: () => void }): void {
    this._onClose = opts?.onClose;
    this._adBusy = false;
    KitchenManager.ensureHome();
    KitchenManager.homeMarkShopSeen();
    if (!this.root.parent) OverlayManager.container.addChild(this.root);
    this.root.visible = true;
    this._isOpen = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');
    this.relayout();
  }

  close(silent = false): void {
    if (!this._isOpen && !this.root.visible) return;
    if (!silent) AudioManager.play('ui_close');
    this._isOpen = false;
    this._adBusy = false;
    this.root.visible = false;
    destroyDisplayChildren(this.root);
    const cb = this._onClose;
    this._onClose = undefined;
    cb?.();
  }

  relayout(): void {
    if (!this._isOpen) return;
    destroyDisplayChildren(this.root);

    KitchenManager.ensureHome();
    const save = KitchenManager.save;
    const home = getHomeSave(save);
    const offers = home.dailyShop?.offers ?? [];

    const onReady = () => {
      if (this._isOpen) this.relayout();
    };
    watchTextures([
      WALL_WOOD,
      HOME_COIN_ICON_PATH,
      HUD_ICON.coin,
      P0_ART.adClapper,
      ...sceneArtPaths(),
      ...offers.map((o) => getHomeFurn(o.furnId)?.assetPath ?? '').filter(Boolean),
    ], onReady);

    const pw = 696;
    const ph = 946;
    const { scene } = makeSceneRoot({
      parent: this.root,
      designW: pw,
      panelH: ph,
      topBleed: 44,
      dimAlpha: 0.70,
      onDimTap: () => this.close(),
    });

    drawSceneWall(scene, WALL_WOOD, pw, ph, 130, 110, 0x5C381F);
    drawPlaqueTitle(scene, '今日家居铺', pw / 2, -44, 320);
    drawSceneClose(scene, pw - 52, 8, () => this.close(), onReady);

    // ── 顶部双货币宣纸条（金币 + 暖居币） ──────────────────────────────────
    const topY = 92;
    this._drawCurrencyBar(scene, 28, topY, pw - 56, save.money, home.coins);

    // ── 每日限次金币兑换「暖居币」区 ────────────────────────────────────────
    const exY = 160;
    const exH = 128;
    drawStretchSheet(scene, SCENE_ART.sheet, 28, exY, pw - 56, exH, 34, 34);
    this._drawExchangeSection(scene, 28, exY, pw - 56, exH, onReady);

    // ── 中部今日随机 3 件家具展柜 ───────────────────────────────────────────
    const shelfY = 304;
    const shelfH = 472;
    drawStretchSheet(scene, SCENE_ART.sheet, 28, shelfY, pw - 56, shelfH, 52, 52);

    const headTxt = makeText('heading', '今日随机上新（每件限购 1 个）', SCENE_INK.ink, { size: 24 });
    headTxt.position.set(54, shelfY + 20);
    scene.addChild(headTxt);

    const colTxt = makeText('caption', `已收藏 ${homeUniqueOwnedCount(save)}/${HOME_FURN_CATALOG.length} 款`, SCENE_INK.muted, {
      size: 19,
      fontWeight: '700',
    });
    colTxt.anchor.set(1, 0);
    colTxt.position.set(pw - 54, shelfY + 24);
    scene.addChild(colTxt);

    drawInkDivider(scene, 48, shelfY + 56, pw - 96, 0.32);

    const cardGap = 14;
    const innerW = pw - 92;
    const cardW = Math.floor((innerW - cardGap * 2) / 3);
    const cardH = 342;
    const cardY = shelfY + 72;

    offers.forEach((offer, idx) => {
      const def = getHomeFurn(offer.furnId);
      if (!def) return;
      const cx = 46 + idx * (cardW + cardGap);
      const card = this._buildOfferCard(def, offer.price, offer.purchased, home.coins, homeOwnedCount(save, def.id), cardW, cardH, () => {
        if (KitchenManager.homeBuyDailyFurn(idx)) {
          this.relayout();
        }
      }, onReady);
      card.position.set(cx, cardY);
      scene.addChild(card);
    });

    const tipTxt = makeText('caption', '买过的家具之后还会再次随机上新，可多次购入摆满多件～', SCENE_INK.muted, {
      size: 17,
      fontWeight: '700',
    });
    tipTxt.anchor.set(0.5, 0);
    tipTxt.position.set(pw / 2, shelfY + shelfH - 36);
    scene.addChild(tipTxt);

    // ── 底部：每日 1 次看广告免费刷新今日 3 件家具 ────────────────────────────
    const adCan = canRefreshHomeShopByAd(save);
    const btnY = ph - 122;
    if (adCan) {
      const adBtn = makeAdButton({
        label: '看广告 · 免费换 3 件新家具（今日 1/1）',
        width: 472,
        height: 68,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      });
      adBtn.position.set(Math.round((pw - 472) / 2), btnY);
      adBtn.on('pointertap', () => {
        if (this._adBusy) return;
        this._adBusy = true;
        Platform.showRewardedVideo('home_shop_refresh', () => {
          this._adBusy = false;
          if (KitchenManager.homeRefreshShopByAd()) {
            this.relayout();
          }
        }, () => { this._adBusy = false; });
      });
      scene.addChild(adBtn);
    } else {
      const doneBtn = makeSlicedButton({
        label: '今日免费刷新已用 · 明日 0 点自动上新',
        width: 472,
        height: 62,
        skin: 'cream',
        textColor: SCENE_INK.muted,
        fontSize: 22,
        onReady,
      });
      doneBtn.alpha = 0.78;
      doneBtn.eventMode = 'none';
      doneBtn.position.set(Math.round((pw - 472) / 2), btnY + 4);
      scene.addChild(doneBtn);
    }
  }

  private _drawCurrencyBar(
    scene: PIXI.Container,
    x: number,
    y: number,
    w: number,
    gold: number,
    homeCoins: number,
  ): void {
    const gap = 14;
    const halfW = Math.floor((w - gap) / 2);
    const h = 52;

    const drawSlip = (sx: number, iconPath: string, label: string, val: string, valColor: number) => {
      const g = new PIXI.Graphics();
      g.lineStyle(2.2, 0x2A2018, 0.95);
      g.beginFill(0xFAF0DA, 0.98);
      g.drawRoundedRect(sx, y, halfW, h, 14);
      g.endFill();
      scene.addChild(g);

      const sp = sceneSprite(iconPath, 38, 38);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(sx + 28, y + h / 2);
        scene.addChild(sp);
      }
      const l = makeText('caption', label, SCENE_INK.soft, { size: 19, fontWeight: '700' });
      l.anchor.set(0, 0.5);
      l.position.set(sx + 54, y + h / 2);
      scene.addChild(l);

      const v = makeText('number', val, valColor, { size: 26 });
      v.anchor.set(1, 0.5);
      v.position.set(sx + halfW - 18, y + h / 2);
      scene.addChild(v);
    };

    drawSlip(x, HUD_ICON.coin, '金币', `${gold}`, SCENE_INK.ink);
    drawSlip(x + halfW + gap, HOME_COIN_ICON_PATH, '暖居币', `${homeCoins}`, 0x8F3519);
  }

  private _drawExchangeSection(
    scene: PIXI.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    onReady: () => void,
  ): void {
    const save = KitchenManager.save;
    const rem = homeExchangeRemaining(save);
    const tier = nextHomeExchangeTier(save);

    const title = makeText('heading', `金币兑换暖居币（今日余 ${rem}/${HOME_EXCHANGE_TIERS.length} 次）`, SCENE_INK.ink, {
      size: 22,
    });
    title.position.set(x + 24, y + 20);
    scene.addChild(title);

    if (tier) {
      const sub = makeText('body', `本次可兑：${tier.goldCost} 金币 → +${tier.homeCoins} 暖居币`, SCENE_INK.soft, {
        size: 19,
      });
      sub.position.set(x + 24, y + 58);
      scene.addChild(sub);

      const desc = makeText('caption', '每日 0 点重置次数，后续也将开放更多暖居币获取途径', SCENE_INK.muted, {
        size: 15,
        fontWeight: '700',
      });
      desc.position.set(x + 24, y + 88);
      scene.addChild(desc);

      const canPay = save.money >= tier.goldCost;
      const btn = makeCoinButton({
        prefix: `兑 +${tier.homeCoins}`,
        price: tier.goldCost,
        width: 198,
        height: 60,
        skin: canPay ? 'gold' : 'cream',
        textColor: canPay ? 0x3B1F08 : 0x8A7358,
        fontSize: 21,
        onReady,
      });
      btn.position.set(x + w - 216, y + Math.round((h - 60) / 2));
      btn.on('pointertap', () => {
        if (KitchenManager.homeExchangeGold()) {
          this.relayout();
        }
      });
      scene.addChild(btn);
    } else {
      const done = makeText('body', '今日 3 次金币兑换已全部完成，明天 0 点再来换吧！', SCENE_INK.green, {
        size: 20,
      });
      done.position.set(x + 24, y + 66);
      scene.addChild(done);
    }
  }

  private _buildOfferCard(
    furn: HomeFurnDef,
    price: number,
    purchased: boolean,
    coins: number,
    ownedCount: number,
    w: number,
    h: number,
    onBuy: () => void,
    onReady: () => void,
  ): PIXI.Container {
    const card = new PIXI.Container();
    const bg = new PIXI.Graphics();
    bg.lineStyle(2, purchased ? 0xC6B49A : 0x9E7442, 0.95);
    bg.beginFill(purchased ? 0xEFE6D6 : 0xFFFDF6, 1);
    bg.drawRoundedRect(0, 0, w, h, 16);
    bg.endFill();
    card.addChild(bg);

    // 特性小签（优先显示夜景暖光 / 可互动 / 四向旋转 / 贴地毯）
    const feat = furn.light
      ? { text: '夜景暖光', col: 0xC87A18 }
      : furn.interaction
        ? { text: '可点击互动', col: 0xB8462A }
        : furn.fourFacing
          ? { text: '四向旋转', col: 0x4E7C3E }
          : furn.isFloorMat
            ? { text: '贴地软毯', col: 0x6A5A88 }
            : null;
    if (feat) {
      const fTxt = makeText('caption', feat.text, 0xFFF8EC, { size: 14, fontWeight: '700' });
      const fw = Math.ceil(fTxt.width) + 14;
      const fg = new PIXI.Graphics();
      fg.beginFill(feat.col, 0.92);
      fg.drawRoundedRect(8, 8, fw, 24, 8);
      fg.endFill();
      card.addChild(fg);
      fTxt.anchor.set(0.5);
      fTxt.position.set(8 + fw / 2, 20);
      card.addChild(fTxt);
    }

    // 家具高清展图
    const tex = homeFurnPreviewTexture(furn);
    if (isTextureReady(tex)) {
      const sp = new PIXI.Sprite(tex);
      sp.anchor.set(0.5);
      fitSpriteInBox(sp, w - 26, 152);
      sp.position.set(w / 2, 114);
      sp.alpha = purchased ? 0.55 : 1;
      sp.eventMode = 'none';
      card.addChild(sp);
    }

    const name = makeText('heading', furn.name, SCENE_INK.ink, { size: 21 });
    name.anchor.set(0.5, 0);
    fitTextWidth(name, w - 16);
    name.position.set(w / 2, 198);
    card.addChild(name);

    const ownedStr = ownedCount > 0 ? `仓库已有 ${ownedCount} 件` : '尚未拥有';
    const ownedTxt = makeText('caption', ownedStr, ownedCount > 0 ? SCENE_INK.green : SCENE_INK.muted, {
      size: 16,
      fontWeight: '700',
    });
    ownedTxt.anchor.set(0.5, 0);
    ownedTxt.position.set(w / 2, 232);
    card.addChild(ownedTxt);

    if (purchased) {
      const seal = makeSealStamp('已购', 56, -0.14);
      seal.position.set(w - 38, 44);
      card.addChild(seal);

      const doneBtn = makeSlicedButton({
        label: '本轮已购',
        width: w - 22,
        height: 50,
        skin: 'cream',
        textColor: SCENE_INK.muted,
        fontSize: 19,
        onReady,
      });
      doneBtn.alpha = 0.72;
      doneBtn.eventMode = 'none';
      doneBtn.position.set(11, h - 62);
      card.addChild(doneBtn);
    } else {
      const canBuy = coins >= price;
      const buyBtn = makeSlicedButton({
        label: `    ${price}`,
        width: w - 22,
        height: 52,
        skin: canBuy ? 'gold' : 'cream',
        textColor: canBuy ? 0x3B1F08 : 0x8A7358,
        fontSize: 22,
        onReady,
      });
      buyBtn.position.set(11, h - 64);
      const cSp = sceneSprite(HOME_COIN_ICON_PATH, 28, 28);
      if (cSp) {
        cSp.anchor.set(0.5);
        cSp.position.set(Math.round((w - 22) * 0.33), 26);
        buyBtn.addChild(cSp);
      }
      buyBtn.on('pointertap', onBuy);
      card.addChild(buyBtn);
    }

    return card;
  }
}
