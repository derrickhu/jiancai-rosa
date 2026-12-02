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
import { getHomeSave } from '@/sim/home';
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

/** 进家园前需要预加载的路径集合（仅拉取房壳 + 仓库已购 + 今日 3 件商店，极省流量）。 */
export function homeSceneBootPaths(save: KitchenSave): string[] {
  const home = getHomeSave(save);
  const house = getHomeHouse(home.activeHouseId);
  const paths = new Set<string>([
    HOME_COIN_ICON_PATH,
    'subpkg_images/home_btn_night.png',
    'subpkg_images/home_btn_day.png',
    'subpkg_images/home_btn_house.png',
    HUD_ICON.coin,
    P0_ART.adClapper,
    house.bgPath,
    house.shellPath,
    'subpkg_images/scene_pk_cellar_wall.png',
    ...sceneArtPaths(),
    ...uiBarPaths(),
  ]);

  for (const [fid, qty] of Object.entries(home.owned)) {
    if (qty > 0) {
      const def = getHomeFurn(fid);
      if (def) paths.add(def.assetPath);
    }
  }
  for (const offer of home.dailyShop?.offers ?? []) {
    const def = getHomeFurn(offer.furnId);
    if (def) paths.add(def.assetPath);
  }
  return [...paths];
}
