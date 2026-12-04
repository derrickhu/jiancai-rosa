/**
 * 烟火家园美术资源加载与 2×1 雪碧图子帧切片工具。
 */
import * as PIXI from 'pixi.js';
import {
  HOME_COIN_ICON_PATH,
  HOME_FURN_DISPLAY_MUL,
  HOME_FURN_TEX_BASE_PX,
  getHomeFurn,
  getHomeHouse,
  resolveHomeFurnVisual,
  type HomeFacing4,
  type HomeFurnDef,
} from '@/sim/homeCatalog';
import type { KitchenSave } from '@/sim/kitchen';
import { getHomeSave, homeRoomPlacements } from '@/sim/home';
import { gameTexture, isTextureReady } from './assets';
import { sceneArtPaths } from '@/gameobjects/ui/scenePanel';
import { HUD_ICON, P0_ART, uiBarPaths } from './ui';

interface SliceEntry {
  baseTex: PIXI.BaseTexture;
  frame0: PIXI.Texture;
  frame1: PIXI.Texture;
}

const _sliceCache = new Map<string, SliceEntry>();

/** 获取单图或 2×1 雪碧图对应列（0/1）的 PIXI.Texture。 */
export function homeFurnFrameTexture(furn: HomeFurnDef, col: 0 | 1 = 0): PIXI.Texture {
  const base = gameTexture(furn.assetPath);
  if (furn.cols !== 2 || !isTextureReady(base)) return base;

  const existing = _sliceCache.get(furn.assetPath);
  if (existing && existing.baseTex === base.baseTexture && !existing.frame0.destroyed && !existing.frame1.destroyed) {
    return col === 1 ? existing.frame1 : existing.frame0;
  }
  if (existing) {
    try { existing.frame0.destroy(false); } catch { /* ignore */ }
    try { existing.frame1.destroy(false); } catch { /* ignore */ }
  }

  const w = base.width;
  const h = base.height;
  const halfW = Math.max(1, Math.floor(w / 2));
  const f0 = new PIXI.Texture(base.baseTexture, new PIXI.Rectangle(0, 0, halfW, h));
  const f1 = new PIXI.Texture(base.baseTexture, new PIXI.Rectangle(halfW, 0, w - halfW, h));
  _sliceCache.set(furn.assetPath, { baseTex: base.baseTexture, frame0: f0, frame1: f1 });
  return col === 1 ? f1 : f0;
}

/** 预览卡片（商店 / 托盘）统一展示最吸睛的默认帧（如热气球灯亮态、三角梅盛放态）。 */
export function homeFurnPreviewTexture(furn: HomeFurnDef): PIXI.Texture {
  const vis = resolveHomeFurnVisual(furn, {
    facing: 'front_right',
    interactionState: furn.interaction?.defaultState,
  });
  return homeFurnFrameTexture(furn, vis.col);
}

/** 房间内家具 Sprite 纹理与水平翻转计算。 */
export function homeFurnPlacementTexture(
  furn: HomeFurnDef,
  opts: { facing?: HomeFacing4; flipped?: boolean; interactionState?: string },
): { texture: PIXI.Texture; flipped: boolean } {
  const vis = resolveHomeFurnVisual(furn, opts);
  return {
    texture: homeFurnFrameTexture(furn, vis.col),
    flipped: vis.flipped,
  };
}

/** 计算房间内某件家具在指定 placement.scale 下的最终 Sprite 绝对 scale。 */
export function homeFurnBaseScale(tex: PIXI.Texture, houseFurnMul: number): number {
  const w = Math.max(1, tex.width || 128);
  const h = Math.max(1, tex.height || 128);
  const maxSide = Math.max(w, h);
  return (HOME_FURN_TEX_BASE_PX / maxSide) * HOME_FURN_DISPLAY_MUL * houseFurnMul;
}

/** 退出家园场景时清理 2×1 切片子纹理壳，避免持有已被淘汰的 BaseTexture 引用。 */
export function clearHomeSliceCache(): void {
  for (const entry of _sliceCache.values()) {
    try { entry.frame0.destroy(false); } catch { /* ignore */ }
    try { entry.frame1.destroy(false); } catch { /* ignore */ }
  }
  _sliceCache.clear();
}

/** 进家园过场最小阻塞集合：仅首屏立即可见的底图、房壳、当前已摆家具与顶栏/侧栏图标，极速秒进。 */
export function homeSceneBootPaths(save: KitchenSave): string[] {
  const home = getHomeSave(save);
  const house = getHomeHouse(home.activeHouseId);
  const activeTimeBtn = home.timeMode === 'night'
    ? 'subpkg_images/home_btn_day.png'
    : 'subpkg_images/home_btn_night.png';
  const paths = new Set<string>([
    house.bgPath,
    house.shellPath,
    HOME_COIN_ICON_PATH,
    activeTimeBtn,
    'subpkg_images/home_btn_house.png',
    HUD_ICON.coin,
    ...uiBarPaths(),
  ]);

  for (const p of homeRoomPlacements(save, home.activeHouseId)) {
    const def = getHomeFurn(p.furnId);
    if (def) paths.add(def.assetPath);
  }
  return [...paths];
}

/** 进家园后在后台静默预热到磁盘（不占显存、不阻塞进场）的次级资源：切换昼夜钮、商店 3 件与仓库未摆家具。 */
export function homeSceneSecondaryDiskPaths(save: KitchenSave): string[] {
  const home = getHomeSave(save);
  const essential = new Set(homeSceneBootPaths(save));
  const paths = new Set<string>([
    'subpkg_images/home_btn_night.png',
    'subpkg_images/home_btn_day.png',
    'subpkg_images/scene_pk_cellar_wall.png',
    P0_ART.adClapper,
    ...sceneArtPaths(),
  ]);

  for (const offer of home.dailyShop?.offers ?? []) {
    const def = getHomeFurn(offer.furnId);
    if (def) paths.add(def.assetPath);
  }
  for (const [fid, qty] of Object.entries(home.owned)) {
    if (qty > 0) {
      const def = getHomeFurn(fid);
      if (def) paths.add(def.assetPath);
    }
  }
  for (const p of essential) paths.delete(p);
  return [...paths];
}

/** 厨房闲时静默预热到磁盘的家园核心首屏资源（含前 6 件已摆家具，0 显存占用，首次点进家园即刻秒开）。 */
export function homeIdlePrefetchPaths(save: KitchenSave): string[] {
  const home = getHomeSave(save);
  const house = getHomeHouse(home.activeHouseId);
  const paths = new Set<string>([
    house.bgPath,
    house.shellPath,
    HOME_COIN_ICON_PATH,
    'subpkg_images/home_btn_night.png',
    'subpkg_images/home_btn_day.png',
    'subpkg_images/home_btn_house.png',
  ]);
  for (const p of homeRoomPlacements(save, home.activeHouseId)) {
    if (paths.size >= 12) break;
    const def = getHomeFurn(p.furnId);
    if (def) paths.add(def.assetPath);
  }
  return [...paths];
}
