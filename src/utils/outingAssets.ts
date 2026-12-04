import {
  MARKETS,
  MARKET_ART,
  MERGE_FRUIT_TIERS,
  SECRET_ITEM_LIST,
  SECRET_NODE_META,
  SPECIAL_MARKETS,
  VEHICLES,
  getSpecialMarket,
  hudBuffPaths,
  specialBootItems,
  sceneBg,
  type MarketId,
  type RunState,
  type SpecialFlavor,
  type SpecialMarketId,
} from '@/sim';
import { CARD_FRAME } from '@/gameobjects/market/MapView';
import { HUD_ICON, MARKET_PROP_ART, P0_ART, UI_BTN } from '@/utils/ui';

/** 出门过场整图。厨房启动时预载，点门不用再等一堆菜图。 */
export const OUTING_CURTAIN = 'subpkg_images/outing_curtain.jpg';

/** 挑完回家领奖壳，进菜场时预载，收摊不用再等贴图。 */
export const RESULT_UI = [
  'subpkg_kitchen/ui_result_title_safe.png',
  'subpkg_kitchen/ui_result_title_messy.png',
] as const;

const SPECIAL_FLAVOR_PROPS: Record<SpecialFlavor, readonly string[]> = {
  spice: [
    'subpkg_images/special_spice_table.png',
    'subpkg_images/special_spice_jar.png',
    'subpkg_images/special_spice_jar_lid.png',
    'subpkg_images/special_spice_steam.png',
  ],
  fish: [
    'subpkg_images/special_fish_rod.png',
    'subpkg_images/special_fish_bobber.png',
    'subpkg_images/special_fish_splash.png',
  ],
  dry: [
    'subpkg_images/special_dry_tray_raw.png',
    'subpkg_images/special_dry_tray_gold.png',
  ],
  field: [
    'subpkg_images/special_field_mound.png',
    'subpkg_images/special_field_lantern.png',
  ],
};

/** 选点页开门后立刻要用的图。 */
export function destinationBootPaths(): string[] {
  return [
    'subpkg_images/dest_street_bg.jpg',
    HUD_ICON.destBanner,
    HUD_ICON.home,
    HUD_ICON.player,
    HUD_ICON.coin,
    HUD_ICON.stamina,
    ...hudBuffPaths(),
    HUD_ICON.peek,
    UI_BTN.terracotta,
    UI_BTN.cream,
    UI_BTN.wood,
    ...MARKETS.map((m) => m.thumb),
    ...SPECIAL_MARKETS.map((m) => m.thumb),
    ...VEHICLES.map((v) => v.art),
    'subpkg_images/dest_secret_mist.jpg',
    'subpkg_images/special_secret_coin.png',
    'subpkg_images/special_secret_lantern.png',
    'subpkg_images/special_secret_scroll.png',
  ];
}

/** 进入「晨雾秘境」过场最小阻塞集合：仅首屏迷宫底图、节点卡、雾气与常用图标（大西瓜/掷骰背景改在局内静默预热，大幅缩短进场等待与峰值显存）。 */
export function secretMarketBootPaths(): string[] {
  return [...new Set([
    'subpkg_images/special_secret_maze_bg.jpg',
    'subpkg_images/special_secret_coin.png',
    'subpkg_images/special_secret_lantern.png',
    'subpkg_images/special_secret_scroll.png',
    'subpkg_images/special_secret_chest.png',
    'subpkg_images/special_secret_fog.png',
    ...Object.values(SECRET_NODE_META).map((m) => m.cardPath),
    CARD_FRAME,
    'subpkg_images/scene_pk_plaque.png',
    'subpkg_images/scene_pk_recipe_sheet.png',
    'subpkg_images/scene_pk_seal.png',
    'subpkg_images/scene_pk_cellar_wall.png',
    'subpkg_images/scene_gacha_wall.png',
    MARKET_PROP_ART.mysterySack,
    P0_ART.adClapper,
    HUD_ICON.coin,
    HUD_ICON.clock,
    HUD_ICON.basket,
    HUD_ICON.back,
    HUD_ICON.leave,
    UI_BTN.terracotta,
    UI_BTN.cream,
    UI_BTN.wood,
    UI_BTN.olive,
    UI_BTN.gold,
  ])];
}

/** 进晨雾秘境后在后台静默落盘预热（不占显存、不阻塞进场）的两款小游戏与珍稀食材素材。 */
export function secretMarketSecondaryDiskPaths(): string[] {
  return [...new Set([
    'subpkg_images/special_secret_merge_bg.jpg',
    'subpkg_images/special_secret_dice_bg.jpg',
    'subpkg_images/special_secret_jade_melon.png',
    'subpkg_images/special_secret_avatar_pawn.png',
    'subpkg_images/special_secret_dice_1.png',
    'subpkg_images/special_secret_dice_2.png',
    'subpkg_images/special_secret_dice_3.png',
    'subpkg_images/special_secret_dice_4.png',
    'subpkg_images/special_secret_dice_5.png',
    'subpkg_images/special_secret_dice_6.png',
    ...MERGE_FRUIT_TIERS.map((t) => t.assetPath),
    ...SECRET_ITEM_LIST.map((id) => `subpkg_images/${id}.png`),
    'subpkg_images/mushroom.png',
  ])];
}

export function specialBootPaths(id: SpecialMarketId): string[] {
  const def = getSpecialMarket(id);
  const extra = SPECIAL_FLAVOR_PROPS[def.flavor] ?? [];
  return [...new Set([
    def.bg,
    def.thumb,
    'subpkg_images/special_action_drum.png',
    HUD_ICON.peek,
    HUD_ICON.leave,
    HUD_ICON.coin,
    ...RESULT_UI,
    ...extra,
    ...specialBootItems(def).map((itemId) => `subpkg_images/${itemId}.png`),
  ])];
}

/** 进某个菜场路线页立刻要用的图。只算场景，不算厨房里已经有的顶栏。 */
export function marketBootPaths(marketId: MarketId, run?: RunState): string[] {
  const art = MARKET_ART[marketId];
  const paths = [
    sceneBg(marketId, run?.sceneId ?? 'main'),
    art.routeBg,
    art.cardAtlas,
    art.meatCard,
    CARD_FRAME,
    HUD_ICON.leave,
    HUD_ICON.back,
    HUD_ICON.clock,
    HUD_ICON.coin,
    HUD_ICON.basket,
    MARKET_PROP_ART.mysterySack,
    MARKET_PROP_ART.steelyardIcon,
    ...RESULT_UI,
  ];
  if (run) {
    Object.values(run.map.scenes).forEach((scene) => {
      if (scene.bg) paths.push(scene.bg);
    });
    Object.values(run.map.nodes).forEach((node) => {
      if (node.cardArt) paths.push(node.cardArt);
    });
  }
  return [...new Set(paths.filter((path): path is string => !!path))];
}
