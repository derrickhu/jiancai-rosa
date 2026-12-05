import {
  FURN_IDS,
  catBedTier,
  catUnlocked,
  furnLevel,
  houseLevel,
  houseRoomCandidates,
  hudBuffPaths,
  liveNeighborOrders,
  neighborNpc,
  pickleTier,
  type KitchenSave,
} from '@/sim';
import { HUD_ICON, P0_ART, P2_ART, UI_BTN, UI_KIT } from '@/utils/ui';

/** 厨房首屏立刻看见的图：房间、家具、顶栏、教程角色、通用手工 UI 底件。 */
export function kitchenBootPaths(save: KitchenSave): string[] {
  const house = houseLevel(save);
  const paths = [
    ...houseRoomCandidates(house),
    HUD_ICON.coin,
    HUD_ICON.stamina,
    HUD_ICON.dex,
    HUD_ICON.gameClub,
    HUD_ICON.gacha,
    'subpkg_images/hud_gacha_box.png',
    'subpkg_images/ui_menu_ticket.png',
    HUD_ICON.dailyMenu,
    HUD_ICON.ticket,
    HUD_ICON.player,
    HUD_ICON.fridge,
    HUD_ICON.basket,
    HUD_ICON.homeEntry,
    ...hudBuffPaths(),
    UI_KIT.headerRibbon,
    UI_KIT.closeRound,
    UI_BTN.terracotta,
    UI_BTN.cream,
    UI_BTN.wood,
    UI_BTN.olive,
    UI_BTN.gold,
    'subpkg_kitchen/ui_kitchen_slip.png',
    'subpkg_kitchen/tutorial_hand.png',
    'subpkg_kitchen/tutorial_cabbage.png',
    P2_ART.pickleTiers[pickleTier(save)].idle,
    P2_ART.pickleTiers[pickleTier(save)].ready,
    P2_ART.catTiers[catBedTier(save)].idle,
    P2_ART.catTiers[catBedTier(save)].away,
    P2_ART.catTiers[catBedTier(save)].gift,
    P2_ART.catCan,
  ];
  for (const id of FURN_IDS) {
    const lv = furnLevel(save, id);
    paths.push(`subpkg_kitchen/kitchen_${id}_${lv}.png`);
  }
  return [...new Set(paths)];
}

/** 没齐就不能关 loading：房间、当前家具、顶栏与左侧常驻功能图标。 */
export function kitchenCriticalPaths(save: KitchenSave): string[] {
  const house = houseLevel(save);
  const paths = [
    ...houseRoomCandidates(house),
    HUD_ICON.coin,
    HUD_ICON.stamina,
    HUD_ICON.ticket,
    HUD_ICON.dex,
    HUD_ICON.dailyMenu,
    HUD_ICON.gacha,
    HUD_ICON.homeEntry,
    HUD_ICON.gameClub,
    HUD_ICON.player,
  ];
  for (const id of FURN_IDS) {
    paths.push(`subpkg_kitchen/kitchen_${id}_${furnLevel(save, id)}.png`);
  }
  return [...new Set(paths)];
}

/**
 * 厨房高频常驻弹窗固定底壳与装饰贴图：
 * - 房间互动页：冰箱 / 灶台 / 老坛腌菜 / 阿橘小窝（~9.1–12.7MB）
 * - 左侧常驻入口页：烟火手账 / 今日菜单 / 寻味抽签 / 街坊点单（~15.1MB）
 * 合计约 24–28MB（含当前房屋+家具总常驻约 35MB，远低于 52MB 预算且收到 onMemoryWarning 仍允许强回收）：
 * 在厨房闲时分帧静默预热一次后常驻显存，出门逛菜场/去家园回房也不卸载，点开零网络等待、零兜底图闪烁。
 */
export function kitchenPermanentPanelPaths(save: KitchenSave): string[] {
  const paths = [
    // 冰箱柜体、分页签、托盘
    'subpkg_kitchen/ui_fridge_panel.png',
    'subpkg_images/scene_dex_tab.png',
    'subpkg_images/scene_fridge_tray.png',
    // 灶台与老坛共用木墙、宣纸卷底与图标
    'subpkg_images/scene_pk_cellar_wall.png',
    'subpkg_images/scene_pk_recipe_sheet.png',
    'subpkg_images/scene_dex_spot.png',
    P0_ART.chefFire,
    P0_ART.adClapper,
    ...P0_ART.spoons,
    // 左侧常驻功能页：今日菜单 / 寻味抽签 / 街坊点单 / 烟火手账
    'subpkg_images/scene_menu_wall.png',
    'subpkg_images/scene_gacha_wall.png',
    'subpkg_images/scene_gacha_cushion.png',
    'subpkg_kitchen/ui_recipe_paper.png',
    'subpkg_images/scene_order_wall.png',
    'subpkg_images/scene_order_slip.png',
    'subpkg_images/scene_order_photo.png',
    'subpkg_images/scene_dex_book.png',
    'subpkg_images/scene_dex_photo.png',
    'subpkg_images/scene_dex_washi.png',
    'subpkg_images/scene_club_note.png',
    P0_ART.dexStamp,
  ];
  if (catUnlocked(save)) {
    paths.push(
      'subpkg_images/scene_cat_nook_wall.png',
      'subpkg_images/scene_cat_mat.png',
      'subpkg_images/scene_cat_bowl.png',
      'subpkg_images/scene_cat_bubble.png',
      'subpkg_images/scene_cat_heart_tag.png',
      'subpkg_images/scene_cat_paw.png',
      P2_ART.catCan,
    );
  }
  return [...new Set(paths)];
}

/**
 * 常规场景切换常驻保活的当前厨房核心视觉集合：
 * - 当前房屋底图 + 当前 4 件家具 + 当前档位老坛/猫窝（~7.5MB）
 * - 冰箱 / 灶台 / 老坛 / 小橘猫 4 个常驻页面固定底壳（~9.1–12.7MB）
 * 出门逛菜场或去家园时保留在显存中，回房间及打开常驻页面 0ms 秒出、零兜底图闪烁；
 * 旧等级房屋/家具会自动淘汰，且收到系统 onMemoryWarning 时仍允许强回收。
 */
export function kitchenResidentKeepPaths(save: KitchenSave): string[] {
  const house = houseLevel(save);
  const pArt = P2_ART.pickleTiers[pickleTier(save)];
  const cArt = P2_ART.catTiers[catBedTier(save)];
  const paths = [
    ...houseRoomCandidates(house),
    'subpkg_kitchen/ui_kitchen_slip.png',
    pArt.idle,
    pArt.ready,
    cArt.idle,
    cArt.away,
    cArt.gift,
    ...kitchenPermanentPanelPaths(save),
  ];
  for (const id of FURN_IDS) {
    paths.push(`subpkg_kitchen/kitchen_${id}_${furnLevel(save, id)}.png`);
  }
  const activeOrders = liveNeighborOrders(save.neighborOrders ?? []);
  if (activeOrders.length > 0) {
    paths.push(neighborNpc(activeOrders[0].npcId).portrait);
  }
  return [...new Set(paths)];
}
