import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { OverlayManager } from '@/core/OverlayManager';
import { Platform } from '@/core/PlatformService';
import { KitchenManager } from '@/managers/KitchenManager';
import {
  SECRET_COIN_CATALOG,
  SECRET_SHOP_MAX_REFRESH,
  eligibleMasteryScrollRecipes,
  getItem,
  isRecipeUnlocked,
  recipeById,
  recipeMasteryNeeds,
  recipeTotalCooked,
  recipeUnlockView,
  resolveRarityTier,
  secretShopRefreshCost,
  type RecipeDef,
  type RecipeId,
  type SecretCoinOffer,
  type SecretGoldOffer,
} from '@/sim';
import {
  resolveDishAssetPath,
  resolveItemAssetPath,
  watchTextures,
} from '@/utils/assets';
import { destroyDisplayChildren } from '@/utils/destroy';
import { VerticalScroller } from '@/utils/scroll';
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
  drawSceneClose,
  drawSceneWall,
  drawStretchSheet,
  makeDishDisplay,
  makePlateItem,
  makeRaritySeal,
  makeSceneRoot,
  makeSealStamp,
  sceneArtPaths,
  sceneSprite,
} from './scenePanel';

type ShopTab = 'gold' | 'coin';

const W = 700;
const H = 1080;

const SHOP_ART = {
  wall: 'subpkg_images/scene_pk_cellar_wall.png',
  coin: 'subpkg_images/special_secret_coin.png',
  scroll: 'subpkg_images/special_secret_scroll.png',
  chest: 'subpkg_images/special_secret_chest.png',
  tab: 'subpkg_images/scene_dex_tab.png',
} as const;

export class SecretShopPanel {
  readonly root = new PIXI.Container();
  _isOpen = false;
  private _tab: ShopTab = 'gold';
  private _scroller: VerticalScroller;
  private _pickTargetFor: { mode: 'gold' | 'coin'; id: string; pots: number } | null = null;
  private _onClosed?: () => void;

  constructor() {
    this.root.zIndex = 65;
    this.root.visible = false;
    this._scroller = new VerticalScroller(this.root, {
      slop: 10,
      visible: () => this._isOpen && !this._pickTargetFor,
    });
  }

  open(opts?: { tab?: ShopTab; onClose?: () => void }): void {
    this._tab = opts?.tab ?? 'gold';
    this._pickTargetFor = null;
    this._onClosed = opts?.onClose;
    KitchenManager.ensureSecretShop();
    if (!this.root.parent) OverlayManager.container.addChild(this.root);
    this.root.visible = true;
    this._isOpen = true;
    this._scroller.enable();
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');
    this.relayout();
  }

  close(silent = false): void {
    if (!this._isOpen && !this.root.visible) return;
    if (!silent) AudioManager.play('ui_close');
    this._isOpen = false;
    this._pickTargetFor = null;
    this._scroller.clear();
    this._scroller.disable();
    this.root.visible = false;
    destroyDisplayChildren(this.root);
    const cb = this._onClosed;
    this._onClosed = undefined;
    cb?.();
  }

  relayout(): void {
    if (!this._isOpen) return;
    this._scroller.clear();
    destroyDisplayChildren(this.root);

    const save = KitchenManager.save;
    const onReady = () => {
      if (this._isOpen) this.relayout();
    };

    const watchList: string[] = [
      ...sceneArtPaths(),
      ...Object.values(SHOP_ART),
      P0_ART.adClapper,
      HUD_ICON.coin,
      HUD_ICON.ticket,
    ];
    for (const offer of save.secretShop?.offers ?? []) {
      if (offer.defId) watchList.push(resolveItemAssetPath(offer.defId));
    }
    for (const c of SECRET_COIN_CATALOG) {
      if (c.recipeId) watchList.push(resolveDishAssetPath(c.recipeId));
      if (c.defId) watchList.push(resolveItemAssetPath(c.defId));
    }
    watchTextures(watchList, onReady);

    const { scene, scale } = makeSceneRoot({
      parent: this.root,
      designW: W,
      panelH: H,
      topBleed: 44,
      dimAlpha: 0.72,
      onDimTap: () => {
        if (this._pickTargetFor) {
          this._pickTargetFor = null;
          this.relayout();
        } else {
          this.close();
        }
      },
    });

    drawSceneWall(scene, SHOP_ART.wall, W, H, 110, 110, 0x5B351A);
    drawPlaqueTitle(scene, '古集暗标铺', W / 2, -46, 360);
    drawSceneClose(scene, W - 78, 12, () => this.close(), onReady);

    // ── 顶部双货币栏（金币 + 古集通宝） ──────────────────────────────────
    const barY = 92;
    this._drawWalletBar(scene, 42, barY, W - 84, 58);

    // ── 双页签切换（金币暗标行 / 通宝兑珍阁） ────────────────────────────
    const tabY = barY + 70;
    this._drawTabs(scene, 42, tabY, W - 84, 56, onReady);

    // ── 宣纸正文容器 ────────────────────────────────────────────────────
    const sheetX = 36;
    const sheetY = tabY + 60;
    const sheetW = W - 72;
    const sheetH = H - sheetY - 36;
    drawStretchSheet(scene, SCENE_ART.sheet, sheetX, sheetY, sheetW, sheetH, 56, 56);

    if (this._tab === 'gold') {
      this._drawGoldMarket(scene, sheetX + 20, sheetY + 18, sheetW - 40, sheetH - 34, onReady);
    } else {
      this._drawCoinCatalog(scene, sheetX + 20, sheetY + 18, sheetW - 40, sheetH - 34, scale, onReady);
    }

    if (this._pickTargetFor) {
      this._drawMasteryRecipePicker(scene, onReady);
    }
  }

  private _drawWalletBar(scene: PIXI.Container, x: number, y: number, w: number, h: number): void {
    const save = KitchenManager.save;
    const bg = new PIXI.Graphics();
    bg.lineStyle(2, 0x3A2110, 0.9);
    bg.beginFill(0xFFF6E2, 0.94);
    bg.drawRoundedRect(x, y, w, h, 14);
    bg.endFill();
    scene.addChild(bg);

    // 左侧金币
    const gIcon = sceneSprite(HUD_ICON.coin, 34, 34);
    if (gIcon) {
      gIcon.anchor.set(0.5);
      gIcon.position.set(x + 34, y + h / 2);
      scene.addChild(gIcon);
    }
    const gTxt = makeText('number', `金币 ${save.money}`, SCENE_INK.gold, { size: 24 });
    gTxt.anchor.set(0, 0.5);
    gTxt.position.set(x + 56, y + h / 2);
    scene.addChild(gTxt);

    // 中间竖线
    const mid = new PIXI.Graphics();
    mid.lineStyle(1.5, 0xB89B76, 0.6);
    mid.moveTo(x + w / 2, y + 10);
    mid.lineTo(x + w / 2, y + h - 10);
    scene.addChild(mid);

    // 右侧古集通宝
    const cIcon = sceneSprite(SHOP_ART.coin, 36, 36);
    if (cIcon) {
      cIcon.anchor.set(0.5);
      cIcon.position.set(x + w / 2 + 34, y + h / 2);
      scene.addChild(cIcon);
    }
    const cTxt = makeText('number', `古集通宝 ${save.secretCoins ?? 0}`, 0x8F3519, { size: 24 });
    cTxt.anchor.set(0, 0.5);
    cTxt.position.set(x + w / 2 + 58, y + h / 2);
    scene.addChild(cTxt);
  }

  private _drawTabs(
    scene: PIXI.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    onReady: () => void,
  ): void {
    const gap = 14;
    const tw = Math.floor((w - gap) / 2);
    const tabs: Array<{ id: ShopTab; label: string }> = [
      { id: 'gold', label: '金币暗标行' },
      { id: 'coin', label: '通宝兑珍阁' },
    ];
    tabs.forEach((t, i) => {
      const active = this._tab === t.id;
      const btn = makeSlicedButton({
        label: t.label,
        width: tw,
        height: h,
        skin: active ? 'gold' : 'wood',
        textColor: active ? 0x3B1F08 : 0xF5E6CB,
        fontSize: 26,
        onReady,
      });
      btn.position.set(x + i * (tw + gap), y);
      btn.on('pointertap', () => {
        if (this._tab === t.id) return;
        AudioManager.play('ui_click');
        this._tab = t.id;
        this._scroller.reset();
        this.relayout();
      });
      scene.addChild(btn);
    });
  }

  private _drawGoldMarket(
    scene: PIXI.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    onReady: () => void,
  ): void {
    const save = KitchenManager.save;
    const shop = save.secretShop;
    const offers = shop?.offers ?? [];

    const intro = makeText(
      'body',
      '每日四格稀缺暗标，专收富余金币换秘境珍味、火候秘籍与菜谱券',
      SCENE_INK.soft,
      { size: 21 },
    );
    intro.anchor.set(0.5, 0);
    fitTextWidth(intro, w - 12);
    intro.position.set(x + w / 2, y + 4);
    scene.addChild(intro);

    drawInkDivider(scene, x + 8, y + 36, w - 16, 0.35);

    const rowY0 = y + 52;
    const rowH = 148;
    const rowGap = 12;

    offers.forEach((offer, idx) => {
      const ry = rowY0 + idx * (rowH + rowGap);
      this._drawGoldOfferRow(scene, offer, x, ry, w, rowH, onReady);
    });

    // 底部刷新按钮（支持每日 1 次看广告免费换货 + 3 次金币换货）
    const refreshCost = secretShopRefreshCost(shop);
    const refreshesLeft = Math.max(0, SECRET_SHOP_MAX_REFRESH - (shop?.refreshes ?? 0));
    const canAdRefresh = KitchenManager.canUseAdQuota('secret_shop_refresh');
    const footY = y + h - 68;

    if (canAdRefresh) {
      const adBtn = makeAdButton({
        label: '免费换一批货',
        width: 240,
        height: 56,
        skin: 'gold',
        textColor: 0x3B1F08,
        onReady,
      });
      adBtn.position.set(x + 4, footY + 2);
      adBtn.on('pointertap', () => {
        Platform.showRewardedVideo('secret_entry', () => {
          if (KitchenManager.refreshSecretShopByAd()) this.relayout();
        });
      });
      scene.addChild(adBtn);
    } else {
      const footHint = makeText(
        'caption',
        refreshCost !== null
          ? `金币换货余 ${refreshesLeft}/${SECRET_SHOP_MAX_REFRESH} 次`
          : '今日换货已满，明日 0 点上新',
        SCENE_INK.muted,
        { size: 20, fontWeight: '600' },
      );
      footHint.anchor.set(0, 0.5);
      footHint.position.set(x + 8, footY + 30);
      scene.addChild(footHint);
    }

    if (refreshCost !== null) {
      const canPay = save.money >= refreshCost;
      const rBtn = makeCoinButton({
        prefix: '换一批货',
        price: refreshCost,
        width: 224,
        height: 56,
        skin: canPay ? 'terracotta' : 'cream',
        textColor: canPay ? 0xFFF8EC : 0x8A7358,
        fontSize: 22,
        onReady,
      });
      rBtn.position.set(x + w - 224, footY + 2);
      rBtn.on('pointertap', () => {
        if (KitchenManager.refreshSecretShop()) this.relayout();
      });
      scene.addChild(rBtn);
    }
  }

  private _drawGoldOfferRow(
    scene: PIXI.Container,
    offer: SecretGoldOffer,
    x: number,
    y: number,
    w: number,
    h: number,
    onReady: () => void,
  ): void {
    const save = KitchenManager.save;
    const bg = new PIXI.Graphics();
    bg.lineStyle(1.8, offer.purchased ? 0xC8B89C : 0xB58E5B, 0.85);
    bg.beginFill(offer.purchased ? 0xEFE4CD : 0xFFF9EC, 0.96);
    bg.drawRoundedRect(x, y, w, h, 14);
    bg.endFill();
    scene.addChild(bg);

    // 左侧插画图标
    const iconCx = x + 64;
    const iconCy = y + h / 2;
    if (offer.kind === 'secret_food' && offer.defId) {
      const item = getItem(offer.defId);
      const plate = makePlateItem({
        iconPath: resolveItemAssetPath(offer.defId),
        plateW: 102,
        qty: offer.qty,
        dim: offer.purchased,
        rarity: resolveRarityTier(item.rarity),
      });
      plate.position.set(iconCx, iconCy + 6);
      scene.addChild(plate);
    } else {
      const iconPath = offer.kind === 'mastery_scroll'
        ? SHOP_ART.scroll
        : offer.kind === 'recipe_ticket'
          ? HUD_ICON.ticket
          : SHOP_ART.chest;
      const sp = sceneSprite(iconPath, 88, 88);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(iconCx, iconCy);
        if (offer.purchased) sp.alpha = 0.45;
        scene.addChild(sp);
      }
    }

    const tx = x + 128;
    const btnW = 164;
    const maxTextW = w - 128 - btnW - 22;

    const title = makeText('heading', offer.title, offer.purchased ? SCENE_INK.muted : SCENE_INK.ink, { size: 26 });
    title.position.set(tx, y + 24);
    fitTextWidth(title, maxTextW);
    scene.addChild(title);

    const sub = makeText('body', offer.subtitle, SCENE_INK.soft, { size: 20 });
    sub.position.set(tx, y + 66);
    fitTextWidth(sub, maxTextW);
    scene.addChild(sub);

    if (offer.kind === 'secret_food' && offer.defId) {
      const seal = makeRaritySeal(resolveRarityTier(getItem(offer.defId).rarity), 36, -0.08);
      seal.position.set(tx + 20, y + 114);
      scene.addChild(seal);
      const hint = makeText('caption', '秘境限定食材', SCENE_INK.muted, { size: 19 });
      hint.anchor.set(0, 0.5);
      hint.position.set(tx + 46, y + 114);
      scene.addChild(hint);
    } else if (offer.kind === 'mastery_scroll') {
      const topTarget = eligibleMasteryScrollRecipes(save)[0];
      const hint = makeText(
        'caption',
        topTarget ? `可任选菜谱 · 推荐「${topTarget.name}」` : '全菜谱金勺时自动折赠菜谱券',
        SCENE_INK.gold,
        { size: 19, fontWeight: '600' },
      );
      hint.position.set(tx, y + 102);
      fitTextWidth(hint, maxTextW);
      scene.addChild(hint);
    }

    if (offer.purchased) {
      const stamp = makeSealStamp('已拍', 56, -0.14);
      stamp.position.set(x + w - 92, y + h / 2);
      scene.addChild(stamp);
    } else {
      const canPay = save.money >= offer.costGold;
      const buyBtn = makeCoinButton({
        prefix: '拍下',
        price: offer.costGold,
        width: btnW,
        height: 58,
        skin: canPay ? 'gold' : 'cream',
        textColor: canPay ? 0x3B1F08 : 0x8A7358,
        fontSize: 22,
        onReady,
      });
      buyBtn.position.set(x + w - btnW - 14, y + (h - 58) / 2);
      buyBtn.on('pointertap', () => {
        if (offer.kind === 'mastery_scroll' && eligibleMasteryScrollRecipes(KitchenManager.save).length > 1) {
          if (KitchenManager.save.money < offer.costGold) {
            KitchenManager.buySecretGoldOffer(offer.id);
            return;
          }
          this._pickTargetFor = { mode: 'gold', id: offer.id, pots: offer.pots ?? 5 };
          this.relayout();
          return;
        }
        const res = KitchenManager.buySecretGoldOffer(offer.id);
        if (!res.error) this.relayout();
      });
      scene.addChild(buyBtn);
    }
  }

  private _drawCoinCatalog(
    scene: PIXI.Container,
    x: number,
    y: number,
    w: number,
    h: number,
    scale: number,
    onReady: () => void,
  ): void {
    const save = KitchenManager.save;
    const view = recipeUnlockView(save);
    const intro = makeText(
      'body',
      '逛晨雾秘境与玩小游戏攒古集通宝，直接兑换 6 道御膳私房菜谱与珍稀食材',
      SCENE_INK.soft,
      { size: 20 },
    );
    intro.anchor.set(0.5, 0);
    fitTextWidth(intro, w - 12);
    intro.position.set(x + w / 2, y + 4);
    scene.addChild(intro);
    drawInkDivider(scene, x + 8, y + 34, w - 16, 0.35);

    const listTop = y + 46;
    const listH = Math.max(200, h - 48);
    const content = new PIXI.Container();
    content.position.set(x, listTop);

    const rowH = 128;
    const gap = 10;
    const rows = SECRET_COIN_CATALOG;

    rows.forEach((item, idx) => {
      const ry = idx * (rowH + gap);
      this._drawCoinCatalogRow(content, item, 0, ry, w, rowH, view, onReady);
    });
    scene.addChild(content);

    const totalH = rows.length * (rowH + gap) + 8;
    const mask = new PIXI.Graphics();
    fillRect(mask, x - 4, listTop, w + 8, listH, 0xFFFFFF);
    mask.eventMode = 'none';
    scene.addChild(mask);
    content.mask = mask;

    // 把场景局部坐标换算成根容器坐标给 VerticalScroller
    const hitX = scene.position.x + x * scale;
    const hitY = scene.position.y + listTop * scale;
    this._scroller.attach({
      content,
      maxScroll: Math.max(0, totalH - listH),
      baseY: listTop,
      hit: { x: hitX, y: hitY, w: w * scale, h: listH * scale },
    });
  }

  private _drawCoinCatalogRow(
    parent: PIXI.Container,
    item: SecretCoinOffer,
    x: number,
    y: number,
    w: number,
    h: number,
    view: ReturnType<typeof recipeUnlockView>,
    onReady: () => void,
  ): void {
    const save = KitchenManager.save;
    const coins = save.secretCoins ?? 0;
    const ownedRecipe = item.kind === 'secret_recipe' && item.recipeId
      ? isRecipeUnlocked(view, item.recipeId)
      : false;

    const bg = new PIXI.Graphics();
    bg.lineStyle(1.8, ownedRecipe ? 0xC6B79E : item.kind === 'secret_recipe' ? 0xA85828 : 0xBA9A6E, 0.88);
    bg.beginFill(ownedRecipe ? 0xEFE4CE : item.kind === 'secret_recipe' ? 0xFFF5DE : 0xFFF9EC, 0.96);
    bg.drawRoundedRect(x, y, w, h, 14);
    bg.endFill();
    parent.addChild(bg);

    const iconCx = x + 60;
    const iconCy = y + h / 2;
    if (item.kind === 'secret_recipe' && item.recipeId) {
      const rec = recipeById(item.recipeId);
      const disp = makeDishDisplay({
        dishPath: resolveDishAssetPath(item.recipeId),
        size: 92,
        dim: ownedRecipe,
        rarity: rec ? resolveRarityTier(rec.rarity) : undefined,
      });
      disp.position.set(iconCx, iconCy);
      parent.addChild(disp);
    } else if (item.kind === 'secret_food' && item.defId) {
      const def = getItem(item.defId);
      const plate = makePlateItem({
        iconPath: resolveItemAssetPath(item.defId),
        plateW: 94,
        qty: item.qty,
        rarity: resolveRarityTier(def.rarity),
      });
      plate.position.set(iconCx, iconCy + 6);
      parent.addChild(plate);
    } else {
      const sp = sceneSprite(item.kind === 'mastery_scroll' ? SHOP_ART.scroll : HUD_ICON.ticket, 78, 78);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(iconCx, iconCy);
        parent.addChild(sp);
      }
    }

    const tx = x + 120;
    const btnW = 152;
    const maxW = w - 120 - btnW - 22;

    const title = makeText('heading', item.title, ownedRecipe ? SCENE_INK.muted : SCENE_INK.ink, { size: 25 });
    title.position.set(tx, y + 24);
    fitTextWidth(title, maxW);
    parent.addChild(title);

    const sub = makeText('body', item.subtitle, SCENE_INK.soft, { size: 19 });
    sub.position.set(tx, y + 66);
    fitTextWidth(sub, maxW);
    parent.addChild(sub);

    if (ownedRecipe) {
      const stamp = makeSealStamp('已收录', 54, -0.12);
      stamp.position.set(x + w - 84, y + h / 2);
      parent.addChild(stamp);
    } else {
      const canPay = coins >= item.costCoins;
      const btn = makeSlicedButton({
        label: '',
        width: btnW,
        height: 54,
        skin: canPay ? 'terracotta' : 'cream',
        onReady,
      });
      btn.position.set(x + w - btnW - 14, y + (h - 54) / 2);
      const face = ((btn as any)._face as PIXI.Container | undefined) ?? btn;
      const cIcon = sceneSprite(SHOP_ART.coin, 28, 28);
      const lbl = makeText(
        'number',
        `${item.costCoins} 兑`,
        canPay ? 0xFFF8EC : 0x8A7358,
        { size: 23, ...(canPay ? { stroke: 0x4A1E0C, strokeWidth: 3 } : {}) },
      );
      lbl.anchor.set(0, 0.5);
      const totalCluster = (cIcon ? 32 : 0) + lbl.width;
      const startX = Math.round((btnW - totalCluster) / 2);
      if (cIcon) {
        cIcon.anchor.set(0.5);
        cIcon.position.set(startX + 14, 27);
        face.addChild(cIcon);
      }
      lbl.position.set(startX + (cIcon ? 32 : 0), 27);
      face.addChild(lbl);

      btn.on('pointertap', () => {
        if (this._scroller.moved) return;
        if (item.kind === 'mastery_scroll' && eligibleMasteryScrollRecipes(KitchenManager.save).length > 1) {
          if ((KitchenManager.save.secretCoins ?? 0) < item.costCoins) {
            KitchenManager.buySecretCoinOffer(item.id);
            return;
          }
          this._pickTargetFor = { mode: 'coin', id: item.id, pots: item.pots ?? 5 };
          this.relayout();
          return;
        }
        const res = KitchenManager.buySecretCoinOffer(item.id);
        if (!res.error) this.relayout();
      });
      parent.addChild(btn);
    }
  }

  /** 购买《御厨火候秘籍》时让玩家任选一道未满金勺菜谱加 +5 锅熟练度。 */
  private _drawMasteryRecipePicker(scene: PIXI.Container, onReady: () => void): void {
    const req = this._pickTargetFor;
    if (!req) return;
    const save = KitchenManager.save;
    const candidates: RecipeDef[] = eligibleMasteryScrollRecipes(save).slice(0, 6);

    const veil = new PIXI.Graphics();
    fillRect(veil, 0, 0, W, H, 0x120A05);
    veil.alpha = 0.65;
    veil.eventMode = 'static';
    veil.on('pointertap', () => {
      this._pickTargetFor = null;
      this.relayout();
    });
    scene.addChild(veil);

    const pw = 580;
    const ph = 720;
    const px = (W - pw) / 2;
    const py = (H - ph) / 2;
    const modal = new PIXI.Container();
    modal.position.set(px, py);
    modal.eventMode = 'static';
    modal.on('pointertap', (e) => e.stopPropagation());
    scene.addChild(modal);

    drawStretchSheet(modal, SCENE_ART.sheet, 0, 0, pw, ph, 56, 56);
    const title = makeText('display', `选择秘籍研读菜谱（+${req.pots}锅）`, SCENE_INK.ink, { size: 30 });
    title.anchor.set(0.5, 0);
    fitTextWidth(title, pw - 80);
    title.position.set(pw / 2, 24);
    modal.addChild(title);

    drawInkDivider(modal, 26, 68, pw - 52, 0.38);

    const rowH = 88;
    const gap = 10;
    candidates.forEach((rec, i) => {
      const ry = 84 + i * (rowH + gap);
      const row = new PIXI.Container();
      row.position.set(26, ry);
      row.eventMode = 'static';
      row.cursor = 'pointer';
      const rw = pw - 52;
      const rbg = new PIXI.Graphics();
      rbg.lineStyle(1.8, 0xB58E5B, 0.9);
      rbg.beginFill(0xFFF9EC, 0.98);
      rbg.drawRoundedRect(0, 0, rw, rowH, 12);
      rbg.endFill();
      row.addChild(rbg);

      const disp = makeDishDisplay({
        dishPath: resolveDishAssetPath(rec.id),
        size: 66,
        rarity: resolveRarityTier(rec.rarity),
      });
      disp.position.set(44, rowH / 2);
      row.addChild(disp);

      const cooked = recipeTotalCooked(save, rec.id);
      const goldNeed = recipeMasteryNeeds(rec.rarity)[2];
      const rName = makeText('heading', rec.name, SCENE_INK.ink, { size: 24 });
      rName.position.set(92, 16);
      fitTextWidth(rName, rw - 240);
      row.addChild(rName);

      const prog = makeText('body', `当前 ${cooked}/${goldNeed} 锅 → 研读后 ${cooked + req.pots} 锅`, SCENE_INK.green, { size: 19 });
      prog.position.set(92, 50);
      fitTextWidth(prog, rw - 240);
      row.addChild(prog);

      const pickBtn = makeSlicedButton({
        label: '就选这道',
        width: 126,
        height: 46,
        skin: 'olive',
        fontSize: 21,
        onReady,
      });
      pickBtn.position.set(rw - 138, (rowH - 46) / 2);
      const onPick = () => {
        const chosenId: RecipeId = rec.id;
        this._pickTargetFor = null;
        if (req.mode === 'gold') KitchenManager.buySecretGoldOffer(req.id, chosenId);
        else KitchenManager.buySecretCoinOffer(req.id, chosenId);
        this.relayout();
      };
      pickBtn.on('pointertap', (e) => {
        e.stopPropagation();
        onPick();
      });
      bindUiClick(row);
      row.on('pointertap', onPick);
      row.addChild(pickBtn);
      modal.addChild(row);
    });

    const cancel = makeSlicedButton({
      label: '先不买了',
      width: 180,
      height: 52,
      skin: 'cream',
      textColor: SCENE_INK.soft,
      fontSize: 23,
      onReady,
    });
    cancel.position.set((pw - 180) / 2, ph - 72);
    cancel.on('pointertap', () => {
      this._pickTargetFor = null;
      this.relayout();
    });
    modal.addChild(cancel);
  }
}
