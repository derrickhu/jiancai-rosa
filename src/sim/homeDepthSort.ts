/**
 * 家园房间 2.5D 景深排序引擎（精简移植自 game2D_huahua RoomDepthSort.ts）
 *
 * 规则：
 * 1. 脚点 Y 越大（越靠镜头下方）越靠前；
 * 2. 贴地地毯（isFloorMat）恒在房壳之上、任何家具之下，绝不盖住桌椅；
 * 3. 台面小物（小花盆、台灯、毛绒公仔、留声机）摆在桌几/柜架（isTopSurfaceHost）顶面附近时，
 *    排序脚点自动抬升至主机之前，彻底避免穿模遮挡。
 */
import type { HomeFurnDef } from './homeCatalog';

export const HOME_DEPTH_Y_MULT = 2000;
const Z_LAYER_WEIGHT = 40;
const Z_LAYER_CLAMP = 8;
export const HOME_DEPTH_FLOOR_MAT_BASE = 1;
const STACK_TIE_CLAMP = 999;
const ROOM_DEPTH_AUX_MAX = HOME_DEPTH_Y_MULT - 2 - Z_LAYER_CLAMP * Z_LAYER_WEIGHT - STACK_TIE_CLAMP;
const TOP_SURFACE_Y_SLACK = 42;
const TOP_SURFACE_X_FALLBACK = 72;

export interface HomeDepthPeer {
  instanceId: string;
  x: number;
  y: number;
  furn: HomeFurnDef;
  heightAboveFeet?: number;
  halfWidth?: number;
}

export function homeDepthZForFloorMat(stackTie: number): number {
  const tie = Math.min(Math.max(stackTie, 0), STACK_TIE_CLAMP);
  return HOME_DEPTH_FLOOR_MAT_BASE + tie;
}

export function getHomeTopSurfaceFeetBoost(
  item: HomeDepthPeer,
  peers: readonly HomeDepthPeer[],
): number {
  if (!item.furn.isSurfaceItem || item.furn.isFloorMat || item.furn.isTopSurfaceHost) return 0;

  let best = 0;
  for (const host of peers) {
    if (host.instanceId === item.instanceId) continue;
    if (!host.furn.isTopSurfaceHost) continue;

    const hostH = host.heightAboveFeet ?? Math.max(72, Math.round(115 * host.furn.defaultScale * 0.72));
    const hostHalfW = host.halfWidth ?? TOP_SURFACE_X_FALLBACK;
    const topY = host.y - hostH;

    if (item.y < topY - TOP_SURFACE_Y_SLACK) continue;
    if (item.y > topY + TOP_SURFACE_Y_SLACK * 1.9) continue;
    if (Math.abs(item.x - host.x) > hostHalfW + 26) continue;

    const boost = host.y - item.y + 10;
    if (boost > best) best = boost;
  }
  return best;
}

export function homeDepthZForPlacement(
  feetY: number,
  zLayer: number,
  stackTie: number,
  furn: HomeFurnDef,
  topSurfaceFeetBoost = 0,
): number {
  if (furn.isFloorMat) return homeDepthZForFloorMat(stackTie);
  const typeLift = furn.isSurfaceItem ? 180 : 0;
  const aux = Math.min(ROOM_DEPTH_AUX_MAX, typeLift);
  const zc = Math.min(Math.max(zLayer, 0), Z_LAYER_CLAMP);
  const tie = Math.min(Math.max(stackTie, 0), STACK_TIE_CLAMP);
  const sortFeetY = feetY + Math.max(0, topSurfaceFeetBoost);
  // 偏移 +1000 保证负本地坐标也产生严格大于地毯层的正 zIndex
  return Math.floor(sortFeetY + 1000) * HOME_DEPTH_Y_MULT + aux + zc * Z_LAYER_WEIGHT + tie;
}
