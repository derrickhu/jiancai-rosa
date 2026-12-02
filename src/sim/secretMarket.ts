import {
  basketZoneStats,
  createBasket,
  diagnoseCannotPlace,
  removeItem as removeBasketItem,
  repackBasketWithStaging,
  tryAutoPackBasket,
  unlockBasketFlex,
  type BasketExtras,
  type BasketState,
  type BasketZoneStats,
} from './basket';
import { getItem, initialFreshness, itemVisualTier, SECRET_ITEM_LIST, sellPrice, type Quality } from './items';
import {
  canUseDailyAd,
  cookLevel,
  dailyAdLeft,
  fridgeCanFit,
  furnLevel,
  ingestExtract,
  markDailyAdUsed,
  markSpecialVisit,
  specialVisitCount,
  spendStamina,
  todayKey,
  type KitchenSave,
} from './kitchen';
import { consumeSecretVisionBuff, outingHasSecretVision, outingRunMods } from './dishEffects';
import { recipeById, type RecipeId } from './recipes';
import { mulberry32, rngPick } from './rng';
import { nextUid, type ExtractedItem } from './run';
import { unownedSecretRecipes } from './secretShop';

export const SECRET_MARKET_ID = 'secret_mist';
export const SECRET_MARKET_UNLOCK_LEVEL = 8;
/** 每日免费进入 1 次，看激励视频广告可额外增加最多 3 次（共 4 次/日）。 */
export const SECRET_DAILY_FREE = 1;
export const SECRET_DAILY_AD_EXTRA = 3;
export const SECRET_DAILY_LIMIT = SECRET_DAILY_FREE + SECRET_DAILY_AD_EXTRA;
export const SECRET_ENTRY_STAMINA = 2;

export const SECRET_LANTERN_COST = 200;
export const SECRET_STALL_EXTRA_COST = 380;
export const SECRET_VAULT_EXTRA_COST = 850;
/** 秘境行囊 6×4 = 24 格 2D 占位网格（高品质食材占 4~6 格，普通蔬菜占 1~2 格）。 */
export const SECRET_SATCHEL_COLS = 6;
export const SECRET_SATCHEL_ROWS = 4;
export const SECRET_SATCHEL_CAP = SECRET_SATCHEL_COLS * SECRET_SATCHEL_ROWS;
export const SECRET_OVERFLOW_COIN_EACH = 3;
export const SECRET_LAYERS = 6;
export const SECRET_LANES = 3;

export type SecretNodeKind =
  | 'merge_game'
  | 'dice_game'
  | 'secret_stall'
  | 'black_merchant'
  | 'lantern_shrine'
  | 'mist_detour'
  | 'vault';

export interface SecretNodeMeta {
  kind: SecretNodeKind;
  title: string;
  tag: string;
  cardPath: string;
  accent: number;
  hint: string;
  /** 是否在未提灯/未踏入时即便到了脚下也保持迷雾伪装。 */
  mystery?: boolean;
}

export const SECRET_NODE_META: Record<SecretNodeKind, SecretNodeMeta> = {
  merge_game: {
    kind: 'merge_game',
    title: '竹筐叠鲜果',
    tag: '合成西瓜',
    cardPath: 'subpkg_images/special_secret_card_merge.jpg',
    accent: 0x3D8B4A,
    hint: '不限步 · 叠瓜冲高分',
  },
  dice_game: {
    kind: 'dice_game',
    title: '掷骰巡古街',
    tag: '大富翁',
    cardPath: 'subpkg_images/special_secret_card_dice.jpg',
    accent: 0xC65632,
    hint: '掷木骰 · 绕圈赌珍宝',
  },
  secret_stall: {
    kind: 'secret_stall',
    title: '盲盖山珍篓',
    tag: '盲挑三选一',
    cardPath: 'subpkg_images/special_secret_card_stall.jpg',
    accent: 0x5B7E3E,
    hint: '免费揭1篓 · 概率出稀货',
  },
  black_merchant: {
    kind: 'black_merchant',
    title: '古集黑市商',
    tag: '金币暗标',
    cardPath: 'subpkg_images/special_secret_card_merchant.jpg',
    accent: 0x8B582C,
    hint: '高价买稀货 · 或赌盲袋',
  },
  lantern_shrine: {
    kind: 'lantern_shrine',
    title: '晨雾签筒亭',
    tag: '随机抽签',
    cardPath: 'subpkg_images/special_secret_card_shrine.jpg',
    accent: 0xC88A2E,
    hint: '摇支雾签 · 吉凶未卜',
  },
  mist_detour: {
    kind: 'mist_detour',
    title: '迷雾深巷',
    tag: '未知岔路',
    cardPath: 'subpkg_images/special_secret_fog.png',
    accent: 0x4E6472,
    hint: '雾深难辨 · 可能扑空',
    mystery: true,
  },
  vault: {
    kind: 'vault',
    title: '御膳暗库',
    tag: '终点宝库',
    cardPath: 'subpkg_images/special_secret_card_vault.jpg',
    accent: 0xA83828,
    hint: '终点开箱 · 寻稀世珍味',
  },
};

export interface SecretMazeNode {
  id: string;
  layer: number; // 0..5
  lane: number;  // 0 左 / 1 中 / 2 右（与常规菜场 MapView 车道完全一致）
  kind: SecretNodeKind;
  nextIds: string[];
  /** 是否已被探明（决定前排/中排/远排展示真实插画还是云雾卡面）。 */
  revealed: boolean;
  visited: boolean;
  resolved: boolean;
}

export interface SecretSatchelEntry {
  defId: string;
  qty: number;
}

export interface SecretStagingItem {
  uid: string;
  defId: string;
  quality: Quality;
  inspected: boolean;
  freshness: number;
}

export interface SecretMarketRun {
  date: string;
  attempt: number;
  seed: number;
  nodes: SecretMazeNode[];
  currentNodeId: string | null;
  currentLayer: number; // -1 起点，0..5 已踏入层
  /** 与普通菜场共用当前已解锁的干/湿分区菜篮（帆布袋 + 泡沫箱 + 食效旁挂格 + 广告通用行）。 */
  basket: BasketState;
  /** 篮满或分区已满时的临时暂存木案，方便玩家查看、丢弃换菜或一键码齐后再做决策。 */
  staging: SecretStagingItem[];
  /** 按 defId 汇总的篮内视图（与 basket.items 实时同步，便于结算与展示）。 */
  satchel: SecretSatchelEntry[];
  lanternUses: number;
  visionAll: boolean;
  earnedCoins: number;
  earnedRecipes: RecipeId[];
  bestMergeThisRun: number;
  bestDiceThisRun: number;
  completed: boolean;
}

export function secretMarketUnlocked(save: Pick<KitchenSave, 'level'>): boolean {
  return cookLevel(save as KitchenSave) >= SECRET_MARKET_UNLOCK_LEVEL;
}

export function secretVisitsToday(save: KitchenSave, now = Date.now()): number {
  return specialVisitCount(save, SECRET_MARKET_ID, now);
}

export function secretFreeRunsLeftToday(save: KitchenSave, now = Date.now()): number {
  return Math.max(0, SECRET_DAILY_FREE - secretVisitsToday(save, now));
}

export function secretAdExtraLeftToday(save: KitchenSave, now = Date.now()): number {
  const visits = secretVisitsToday(save, now);
  const maxRemain = Math.max(0, SECRET_DAILY_LIMIT - Math.max(visits, SECRET_DAILY_FREE));
  return Math.min(maxRemain, dailyAdLeft(save, 'secret_entry', now));
}

export function secretRunsLeftToday(save: KitchenSave, now = Date.now()): number {
  return secretFreeRunsLeftToday(save, now) + secretAdExtraLeftToday(save, now);
}

export function canEnterSecretMarket(
  save: KitchenSave,
  now = Date.now(),
  opts?: { byAd?: boolean },
): {
  ok: boolean;
  goldCost: number;
  staminaCost: number;
  freeLeft: number;
  adExtraLeft: number;
  runsLeft: number;
  needsAd: boolean;
  error?: string;
} {
  const freeLeft = secretFreeRunsLeftToday(save, now);
  const adExtraLeft = secretAdExtraLeftToday(save, now);
  const runsLeft = freeLeft + adExtraLeft;
  const needsAd = freeLeft <= 0 && adExtraLeft > 0;

  if (!secretMarketUnlocked(save)) {
    return {
      ok: false,
      goldCost: 0,
      staminaCost: SECRET_ENTRY_STAMINA,
      freeLeft: 0,
      adExtraLeft: 0,
      runsLeft: 0,
      needsAd: false,
      error: `厨艺 Lv.${SECRET_MARKET_UNLOCK_LEVEL} 开启晨雾秘境`,
    };
  }
  if (runsLeft <= 0) {
    return {
      ok: false,
      goldCost: 0,
      staminaCost: SECRET_ENTRY_STAMINA,
      freeLeft: 0,
      adExtraLeft: 0,
      runsLeft: 0,
      needsAd: false,
      error: '今日晨雾秘境次数已全部用完，明日 0 点重置',
    };
  }
  if (needsAd && !opts?.byAd) {
    return {
      ok: false,
      goldCost: 0,
      staminaCost: SECRET_ENTRY_STAMINA,
      freeLeft,
      adExtraLeft,
      runsLeft,
      needsAd: true,
      error: '今日免费次数已用完，看广告可增加次数',
    };
  }
  if (opts?.byAd && !canUseDailyAd(save, 'secret_entry', now)) {
    return {
      ok: false,
      goldCost: 0,
      staminaCost: SECRET_ENTRY_STAMINA,
      freeLeft,
      adExtraLeft: 0,
      runsLeft: freeLeft,
      needsAd: false,
      error: '今日看广告加次已用完，明日再来',
    };
  }
  if (save.stamina < SECRET_ENTRY_STAMINA) {
    return {
      ok: false,
      goldCost: 0,
      staminaCost: SECRET_ENTRY_STAMINA,
      freeLeft,
      adExtraLeft,
      runsLeft,
      needsAd,
      error: `入场需要 ${SECRET_ENTRY_STAMINA} 点体力`,
    };
  }
  return {
    ok: true,
    goldCost: 0,
    staminaCost: SECRET_ENTRY_STAMINA,
    freeLeft,
    adExtraLeft,
    runsLeft,
    needsAd,
  };
}

export function paySecretMarketEntry(
  save: KitchenSave,
  now = Date.now(),
  opts?: { byAd?: boolean },
): { save: KitchenSave; run?: SecretMarketRun; goldCost: number; visionAll: boolean; error?: string } {
  const check = canEnterSecretMarket(save, now, opts);
  if (!check.ok) return { save, goldCost: 0, visionAll: false, error: check.error };
  const spent = spendStamina(save, SECRET_ENTRY_STAMINA, now);
  if (spent.error) return { save, goldCost: 0, visionAll: false, error: spent.error };

  const attempt = secretVisitsToday(save, now) + 1;
  const visionAll = outingHasSecretVision(spent.save);
  let nextSave: KitchenSave = { ...spent.save };
  if (opts?.byAd || check.needsAd) nextSave = markDailyAdUsed(nextSave, 'secret_entry', now);
  if (visionAll) nextSave = consumeSecretVisionBuff(nextSave);
  nextSave = markSpecialVisit(nextSave, SECRET_MARKET_ID, now);

  const date = todayKey(now);
  const seed = (now ^ (attempt * 0x9E3779B1)) >>> 0;
  const run = buildSecretMaze(date, attempt, seed, visionAll, {
    basketLevel: furnLevel(nextSave, 'basket'),
    foamLevel: furnLevel(nextSave, 'foam'),
    extras: outingRunMods(nextSave),
  });
  return { save: nextSave, run, goldCost: 0, visionAll };
}

function hashStr(s: string, salt = 0): number {
  let h = (0x811C9DC5 ^ salt) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * 构建 3 车道（左/中/右）× 6 层纵深透视秘境路线，与常规菜场 MapView 结构完全对齐：
 * - 第 0 层（脚下起手 3 张卡）：明牌起手（1 小游戏 + 1 盲盖山珍篓 + 1 签筒亭/迷雾岔路）；
 * - 第 1–4 层（每层 2~3 张卡交错分支）：默认被晨雾笼罩，含小游戏、盲篓、黑市商、签筒亭与迷雾空巷；
 *   保证第 1/3 层分别保底包含「合成西瓜」与「掷骰巡街」；
 * - 第 5 层（终点 2 张暗库卡）：左「山珍暗库」/ 右「海味暗库」。
 */
export function buildSecretMaze(
  date: string,
  attempt: number,
  seed: number,
  visionAll = false,
  basketOpts?: { basketLevel?: number; foamLevel?: number; extras?: BasketExtras },
): SecretMarketRun {
  const rng = mulberry32((seed ^ hashStr(`${date}#${attempt}`, 0x5EC202)) >>> 0);

  const laneLayouts: number[][] = [
    [0, 1, 2],
    [0, 1, 2],
    rngPick(rng, [[0, 1, 2], [0, 2], [0, 1], [1, 2]]),
    [0, 1, 2],
    rngPick(rng, [[0, 1, 2], [0, 2]]),
    [0, 2],
  ];

  const nodes: SecretMazeNode[] = [];
  const byLayer: SecretMazeNode[][] = [];

  const midPool: SecretNodeKind[] = [
    'secret_stall',
    'black_merchant',
    'lantern_shrine',
    'mist_detour',
    'mist_detour',
  ];

  for (let layer = 0; layer < SECRET_LAYERS; layer++) {
    const lanes = laneLayouts[layer];
    const row: SecretMazeNode[] = [];

    let layerKinds: SecretNodeKind[] = [];
    if (layer === SECRET_LAYERS - 1) {
      layerKinds = lanes.map(() => 'vault');
    } else if (layer === 0) {
      layerKinds = [
        'secret_stall',
        'lantern_shrine',
        'mist_detour',
      ];
    } else if (layer === 1) {
      layerKinds = ['merge_game', 'dice_game', rng() < 0.55 ? 'mist_detour' : 'black_merchant'];
    } else if (layer === 3) {
      layerKinds = [
        rng() < 0.5 ? 'dice_game' : 'merge_game',
        'secret_stall',
        rng() < 0.5 ? 'black_merchant' : 'mist_detour',
      ];
    } else {
      for (let i = 0; i < lanes.length; i++) {
        const avail = midPool.filter((k) => !layerKinds.includes(k) || k === 'mist_detour');
        layerKinds.push(rngPick(rng, avail.length ? avail : midPool));
      }
    }

    // Fisher-Yates 洗牌分配到左/中/右车道
    if (layer < SECRET_LAYERS - 1) {
      for (let i = layerKinds.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = layerKinds[i];
        layerKinds[i] = layerKinds[j];
        layerKinds[j] = tmp;
      }
    }

    for (let i = 0; i < lanes.length; i++) {
      const lane = lanes[i];
      const kind = layerKinds[i];
      const isMystery = SECRET_NODE_META[kind].mystery === true;
      const node: SecretMazeNode = {
        id: `m_${layer}_${lane}`,
        layer,
        lane,
        kind,
        nextIds: [],
        revealed: visionAll || (layer === 0 && !isMystery),
        visited: false,
        resolved: false,
      };
      row.push(node);
      nodes.push(node);
    }
    byLayer.push(row);
  }

  // 按车道邻接连边（左连左/中，中连左/中/右，右连中/右），保证零死路零孤岛
  for (let layer = 0; layer < SECRET_LAYERS - 1; layer++) {
    const curRow = byLayer[layer];
    const nxtRow = byLayer[layer + 1];
    const hasParent = new Set<string>();

    for (const a of curRow) {
      const sorted = [...nxtRow].sort((u, v) => Math.abs(u.lane - a.lane) - Math.abs(v.lane - a.lane));
      const near = sorted.filter((b) => Math.abs(b.lane - a.lane) <= 1);
      const targets = near.length ? near.slice(0, 2) : [sorted[0]];
      for (const t of targets) {
        if (!a.nextIds.includes(t.id)) a.nextIds.push(t.id);
        hasParent.add(t.id);
      }
      if (near.length >= 3 && rng() < 0.5) {
        const extra = near[2];
        if (!a.nextIds.includes(extra.id)) {
          a.nextIds.push(extra.id);
          hasParent.add(extra.id);
        }
      }
    }

    for (const b of nxtRow) {
      if (hasParent.has(b.id)) continue;
      const closest = [...curRow].sort((u, v) => Math.abs(u.lane - b.lane) - Math.abs(v.lane - b.lane))[0];
      if (closest && !closest.nextIds.includes(b.id)) {
        closest.nextIds.push(b.id);
      }
    }
  }

  const basket = createBasket(
    basketOpts?.basketLevel ?? 0,
    basketOpts?.foamLevel ?? 0,
    basketOpts?.extras ?? {},
  );

  return {
    date,
    attempt,
    seed,
    nodes,
    currentNodeId: null,
    currentLayer: -1,
    basket,
    staging: [],
    satchel: [],
    lanternUses: 0,
    visionAll,
    earnedCoins: 0,
    earnedRecipes: [],
    bestMergeThisRun: 0,
    bestDiceThisRun: 0,
    completed: false,
  };
}

export function getMazeNode(run: SecretMarketRun, id: string | null): SecretMazeNode | undefined {
  if (!id) return undefined;
  return run.nodes.find((n) => n.id === id);
}

/** 剩余探索步数（顶部天色木匾数字：起手 6 步，走到第 6 层暗库归 0）。 */
export function secretStepsLeft(run: SecretMarketRun): number {
  if (run.completed) return 0;
  return Math.max(0, SECRET_LAYERS - (run.currentLayer + 1));
}

/** 当前玩家下一步可点击踏入的脚下前排节点列表（按左→中→右排序）。 */
export function secretFrontNodes(run: SecretMarketRun): SecretMazeNode[] {
  if (run.completed) return [];
  if (!run.currentNodeId) {
    return run.nodes.filter((n) => n.layer === 0).sort((a, b) => a.lane - b.lane);
  }
  const cur = getMazeNode(run, run.currentNodeId);
  if (!cur || !cur.resolved) return [];
  return cur.nextIds
    .map((id) => getMazeNode(run, id))
    .filter((n): n is SecretMazeNode => !!n)
    .sort((a, b) => a.lane - b.lane);
}

export function reachableSecretNodeIds(run: SecretMarketRun): Set<string> {
  return new Set(secretFrontNodes(run).map((n) => n.id));
}

/**
 * 与常规菜场 `RunManager.routeRows(3)` 同款：从当前可走的前排起，
 * 依次展开最多 3 排（脚下全尺寸 full / 前方中排 peek / 远处小排 far）供纵深透视渲染。
 */
export function secretRouteRows(run: SecretMarketRun, depth = 3): SecretMazeNode[][] {
  const rows: SecretMazeNode[][] = [];
  let row = secretFrontNodes(run);
  for (let d = 0; d < depth && row.length > 0; d++) {
    rows.push(row);
    const nextSet = new Set<string>();
    for (const n of row) {
      for (const nid of n.nextIds) nextSet.add(nid);
    }
    row = [...nextSet]
      .map((id) => getMazeNode(run, id))
      .filter((n): n is SecretMazeNode => !!n)
      .sort((a, b) => a.lane - b.lane);
  }
  return rows;
}

export function stepIntoSecretNode(run: SecretMarketRun, nodeId: string): SecretMazeNode | null {
  const allowed = reachableSecretNodeIds(run);
  if (!allowed.has(nodeId)) return null;
  const node = getMazeNode(run, nodeId);
  if (!node) return null;
  node.revealed = true;
  node.visited = true;
  run.currentNodeId = node.id;
  run.currentLayer = node.layer;
  // 踏入本格后，只揭开直连下一排中「非迷雾岔路」的牌面；远排与迷雾岔路仍需提灯照亮！
  for (const nid of node.nextIds) {
    const child = getMazeNode(run, nid);
    if (child && !SECRET_NODE_META[child.kind].mystery) {
      child.revealed = true;
    }
  }
  return node;
}

export function markCurrentNodeResolved(run: SecretMarketRun): void {
  const cur = getMazeNode(run, run.currentNodeId);
  if (!cur) return;
  cur.resolved = true;
  if (cur.layer >= SECRET_LAYERS - 1 || cur.nextIds.length === 0) {
    run.completed = true;
  }
}

/** 「提灯探雾」：立即驱散前方 3 排内的所有迷雾与暗藏迷雾岔路。 */
export function revealFogLayers(run: SecretMarketRun, layerCount = 2): number {
  const rows = secretRouteRows(run, Math.max(2, layerCount + 1));
  let revealedNow = 0;
  for (const r of rows) {
    for (const n of r) {
      if (!n.revealed) {
        n.revealed = true;
        revealedNow += 1;
      }
    }
  }
  if (revealedNow === 0) {
    for (const n of run.nodes) {
      if (n.layer > run.currentLayer && !n.revealed) {
        n.revealed = true;
        revealedNow += 1;
      }
    }
  }
  return revealedNow;
}

export function hasHiddenFogAhead(run: SecretMarketRun): boolean {
  const rows = secretRouteRows(run, 3);
  if (rows.some((r) => r.some((n) => !n.revealed))) return true;
  return run.nodes.some((n) => n.layer > run.currentLayer && !n.revealed);
}

function syncSatchelSummary(run: SecretMarketRun): void {
  const map = new Map<string, number>();
  for (const it of run.basket.items) {
    map.set(it.defId, (map.get(it.defId) ?? 0) + 1);
  }
  run.satchel = [...map.entries()].map(([defId, qty]) => ({ defId, qty }));
}

export function secretSatchelZoneStats(run: SecretMarketRun): BasketZoneStats {
  return basketZoneStats(run.basket);
}

export function secretSatchelUsedCells(run: SecretMarketRun): number {
  const s = basketZoneStats(run.basket);
  return s.wetUsed + s.dryUsed + s.flexUsed;
}

export function secretSatchelTotalCells(run: SecretMarketRun): number {
  const s = basketZoneStats(run.basket);
  return s.wetTotal + s.dryTotal + s.flexTotal;
}

/** 兼容旧调用：返回已占用格数。 */
export function satchelUsedUnits(run: SecretMarketRun): number {
  return secretSatchelUsedCells(run);
}

/** 丢弃篮内或暂存木案上的指定物品（为高价值珍稀货腾出干/湿格）。 */
export function discardSecretSatchelItem(run: SecretMarketRun, uid: string): boolean {
  const inBasket = run.basket.items.some((it) => it.uid === uid);
  if (inBasket) {
    run.basket = removeBasketItem(run.basket, uid);
    syncSatchelSummary(run);
    return true;
  }
  const idx = run.staging.findIndex((it) => it.uid === uid);
  if (idx >= 0) {
    run.staging.splice(idx, 1);
    return true;
  }
  return false;
}

/** 将暂存木案上的一件食材尝试装入干/湿菜篮（支持自动旋转与碎片腾挪）。 */
export function moveSecretStagingToBasket(
  run: SecretMarketRun,
  uid: string,
): { ok: true } | { ok: false; reason: string } {
  const idx = run.staging.findIndex((it) => it.uid === uid);
  if (idx < 0) return { ok: false, reason: '暂存区没有这件鲜货' };
  const target = run.staging[idx];
  const packed = tryAutoPackBasket(run.basket, target);
  if (!packed) {
    return { ok: false, reason: diagnoseCannotPlace(run.basket, target.defId) };
  }
  run.basket = packed.state;
  run.staging.splice(idx, 1);
  syncSatchelSummary(run);
  return { ok: true };
}

/** 一键码齐：紧凑重排篮内干/湿货，并尽可能将暂存木案上的鲜货自动收入篮中。 */
export function repackSecretSatchelInPlace(
  run: SecretMarketRun,
  priorityUid?: string | null,
): { placedFromStaging: number; movedCount: number } {
  const res = repackBasketWithStaging(run.basket, run.staging, priorityUid);
  run.basket = res.state;
  run.staging = res.remainingStaging;
  syncSatchelSummary(run);
  return {
    placedFromStaging: res.placedStaging.length,
    movedCount: res.movedCount,
  };
}

/** 看广告添一层干湿通放竹屉，并自动尝试把暂存木案的货装进新格子。 */
export function unlockSecretBasketFlex(run: SecretMarketRun): { unlocked: boolean; placedFromStaging: number } {
  if (run.basket.flexUnlocked) return { unlocked: false, placedFromStaging: 0 };
  run.basket = unlockBasketFlex(run.basket);
  const res = repackBasketWithStaging(run.basket, run.staging);
  run.basket = res.state;
  run.staging = res.remainingStaging;
  syncSatchelSummary(run);
  return { unlocked: true, placedFromStaging: res.placedStaging.length };
}

function overflowCoinsForItem(defId: string): number {
  const tier = itemVisualTier(defId);
  if (tier === 'mythic' || tier === 'god') return 8;
  if (tier === 'legendary') return 6;
  if (tier === 'epic') return 4;
  if (tier === 'rare') return 3;
  return 2;
}

export function addRewardsToSecretRun(
  run: SecretMarketRun,
  payload: {
    coins?: number;
    foods?: ReadonlyArray<{ defId: string; qty: number }>;
    recipeId?: RecipeId;
    mergeScore?: number;
    diceCoins?: number;
  },
): {
  addedFoods: number;
  stagedFoods: number;
  overflowCoins: number;
  placedList: Array<{ defId: string; qty: number }>;
  stagedList: Array<{ defId: string; qty: number }>;
} {
  if (payload.coins && payload.coins > 0) {
    run.earnedCoins += Math.floor(payload.coins);
  }
  if (payload.recipeId && !run.earnedRecipes.includes(payload.recipeId)) {
    run.earnedRecipes.push(payload.recipeId);
  }
  if (payload.mergeScore && payload.mergeScore > run.bestMergeThisRun) {
    run.bestMergeThisRun = payload.mergeScore;
  }
  if (payload.diceCoins && payload.diceCoins > run.bestDiceThisRun) {
    run.bestDiceThisRun = payload.diceCoins;
  }

  let addedFoods = 0;
  let stagedFoods = 0;
  const placedMap = new Map<string, number>();
  const stagedMap = new Map<string, number>();

  if (payload.foods?.length) {
    for (const f of payload.foods) {
      const qty = Math.max(0, Math.floor(f.qty));
      for (let i = 0; i < qty; i++) {
        const draft: SecretStagingItem = {
          uid: nextUid('s'),
          defId: f.defId,
          quality: 'common',
          inspected: true,
          freshness: initialFreshness('common'),
        };
        const packed = tryAutoPackBasket(run.basket, draft);
        if (packed) {
          run.basket = packed.state;
          addedFoods += 1;
          placedMap.set(f.defId, (placedMap.get(f.defId) ?? 0) + 1);
        } else {
          // 篮满或对应干/湿区满：先放入暂存木案，让玩家自由丢菜腾格或添竹屉决策，绝不直接销毁
          run.staging.push(draft);
          stagedFoods += 1;
          stagedMap.set(f.defId, (stagedMap.get(f.defId) ?? 0) + 1);
        }
      }
    }
    syncSatchelSummary(run);
  }
  return {
    addedFoods,
    stagedFoods,
    overflowCoins: 0,
    placedList: [...placedMap.entries()].map(([defId, qty]) => ({ defId, qty })),
    stagedList: [...stagedMap.entries()].map(([defId, qty]) => ({ defId, qty })),
  };
}

// ── 强随机节点事件生成器（混入常规菜场食材，珍品/极品有真实概率惊喜，绝不泛滥） ────

const REGULAR_COMMON_FOODS = [
  'bokchoy', 'potato', 'tomato', 'carrot', 'scallion', 'cucumber',
  'egg', 'tofu', 'pork', 'smallfish', 'onion', 'pepper', 'garlic', 'ginger',
] as const;
const REGULAR_RARE_FOODS = ['mushroom', 'wood_ear', 'clam', 'yam', 'chicken_leg', 'oyster', 'lotus', 'broccoli'] as const;
const REGULAR_EPIC_FOODS = ['shrimp', 'ribs', 'pork_belly', 'yellowfish', 'beef', 'seabass'] as const;
const REGULAR_TOP_FOODS = ['matsutake', 'crab', 'dried_scallop', 'bamboo_shoot', 'squid'] as const;
const SECRET_PURPLE_FOODS = ['morel', 'abalone', 'truffle', 'sea_cucumber'] as const;
const SECRET_MYTHIC_FOODS = ['wagyu', 'lobster'] as const;

export interface SecretBasketPrize {
  kind: 'secret_food' | 'regular_food' | 'dud';
  defId?: string;
  coins?: number;
  label: string;
}

export interface SecretStallBoard {
  baskets: SecretBasketPrize[]; // 3 只盲篓，洗牌藏好
  extraCostGold: number;
}

/** 盲盖山珍篓：1 只精选好货（4% 极品 / 22% 秘境珍品 / 34% 常规上品 / 40% 常规良品）+ 1 只普通菜场鲜货 + 1 只受潮空篓。 */
export function rollSecretStallBoard(run: SecretMarketRun, nodeId: string): SecretStallBoard {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, 0x57A12)) >>> 0);
  const r = rng();
  let topPrize: SecretBasketPrize;
  if (r < 0.04) {
    const fid = rngPick(rng, [...SECRET_MYTHIC_FOODS]);
    topPrize = { kind: 'secret_food', defId: fid, label: `秘境极品·${getItem(fid).name}` };
  } else if (r < 0.26) {
    const fid = rngPick(rng, [...SECRET_PURPLE_FOODS]);
    topPrize = { kind: 'secret_food', defId: fid, label: `秘境珍品·${getItem(fid).name}` };
  } else if (r < 0.60) {
    const fid = rngPick(rng, [...REGULAR_EPIC_FOODS]);
    topPrize = { kind: 'regular_food', defId: fid, label: `山海好货·${getItem(fid).name}` };
  } else {
    const fid = rngPick(rng, [...REGULAR_RARE_FOODS]);
    topPrize = { kind: 'regular_food', defId: fid, label: `市集鲜货·${getItem(fid).name}` };
  }

  const midFid = rng() < 0.72
    ? rngPick(rng, [...REGULAR_COMMON_FOODS])
    : rngPick(rng, [...REGULAR_RARE_FOODS]);
  const midPrize: SecretBasketPrize = {
    kind: 'regular_food',
    defId: midFid,
    label: `寻常菜品·${getItem(midFid).name}`,
  };
  const dudPrize: SecretBasketPrize = {
    kind: 'dud',
    coins: 0,
    label: '受潮空篓（扑了个空）',
  };

  const baskets = [topPrize, midPrize, dudPrize];
  for (let i = baskets.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = baskets[i];
    baskets[i] = baskets[j];
    baskets[j] = tmp;
  }
  return { baskets, extraCostGold: SECRET_STALL_EXTRA_COST };
}

export interface BlackMerchantDeal {
  id: string;
  kind: 'direct_secret' | 'mystery_gamble';
  label: string;
  desc: string;
  costGold: number;
  defId?: string;
}

const BLACK_MARKET_DIRECT_COST: Record<string, number> = {
  matsutake: 520,
  crab: 560,
  dried_scallop: 540,
  morel: 740,
  abalone: 820,
  truffle: 980,
  sea_cucumber: 1080,
  wagyu: 1380,
  lobster: 1520,
};

/** 古集黑市商：绝不白送！1 件暗标直拍（55% 秘境珍品 / 15% 极品 / 30% 常规珍品）+ 1 件 320 金迷雾赌袋。 */
export function rollBlackMerchantDeals(run: SecretMarketRun, nodeId: string): BlackMerchantDeal[] {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, 0xB1AC5)) >>> 0);
  const r = rng();
  const fid = r < 0.15
    ? rngPick(rng, [...SECRET_MYTHIC_FOODS])
    : r < 0.70
      ? rngPick(rng, [...SECRET_PURPLE_FOODS])
      : rngPick(rng, ['matsutake', 'crab', 'dried_scallop']);
  return [
    {
      id: `${nodeId}_direct`,
      kind: 'direct_secret',
      label: `暗标直收·${getItem(fid).name} ×1`,
      desc: '买定离手，品质越稀占格越大',
      costGold: BLACK_MARKET_DIRECT_COST[fid] ?? 900,
      defId: fid,
    },
    {
      id: `${nodeId}_gamble`,
      kind: 'mystery_gamble',
      label: '迷雾盲赌袋',
      desc: '20% 秘境珍极品 / 42% 通宝 / 38% 寻常小菜',
      costGold: 320,
    },
  ];
}

export interface MysteryGambleResult {
  tier: 'jackpot' | 'coins' | 'bust';
  defId?: string;
  coins?: number;
  toast: string;
}

export function resolveMerchantGamble(run: SecretMarketRun, nodeId: string): MysteryGambleResult {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, 0x6A3B1E)) >>> 0);
  const r = rng();
  if (r < 0.04) {
    const fid = rngPick(rng, [...SECRET_MYTHIC_FOODS]);
    return { tier: 'jackpot', defId: fid, toast: `逆天手气！盲袋开出秘境极品「${getItem(fid).name}」！` };
  }
  if (r < 0.20) {
    const fid = rngPick(rng, [...SECRET_PURPLE_FOODS]);
    return { tier: 'jackpot', defId: fid, toast: `手气爆棚！盲袋摸出秘境珍品「${getItem(fid).name}」！` };
  }
  if (r < 0.62) {
    const coins = 5 + Math.floor(rng() * 5);
    return { tier: 'coins', coins, toast: `盲袋摇出 ${coins} 枚古集通宝！` };
  }
  const fid = rng() < 0.72
    ? rngPick(rng, [...REGULAR_COMMON_FOODS])
    : rngPick(rng, [...REGULAR_RARE_FOODS]);
  return { tier: 'bust', defId: fid, toast: `看走眼了，袋里只是寻常${getItem(fid).name}…` };
}

export interface ShrineFortuneResult {
  grade: 'great' | 'good' | 'bad';
  title: string;
  desc: string;
  clearFog: boolean;
  coins: number;
  defId?: string;
}

/** 晨雾签筒亭随机抽签（上上签 15% / 中吉签 50% / 雾迷下签 35%）；上上签 40% 秘境珍品 / 60% 常规上品。 */
export function rollShrineFortune(
  run: SecretMarketRun,
  nodeId: string,
  forcedGreat = false,
): ShrineFortuneResult {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, forcedGreat ? 0x9999 : 0x541E1)) >>> 0);
  const r = forcedGreat ? 0.05 : rng();
  if (r < 0.15) {
    const fid = rng() < 0.40
      ? rngPick(rng, ['morel', 'abalone'])
      : rngPick(rng, [...REGULAR_EPIC_FOODS]);
    return {
      grade: 'great',
      title: '上上签 · 雾散得珍',
      desc: `驱散前方 2 排迷雾 + ${getItem(fid).name}×1 + 2 通宝`,
      clearFog: true,
      coins: 2,
      defId: fid,
    };
  }
  if (r < 0.65) {
    return {
      grade: 'good',
      title: '中吉签 · 拨云见路',
      desc: '驱散前方 2 排迷雾 + 2 枚古集通宝',
      clearFog: true,
      coins: 2,
    };
  }
  return {
    grade: 'bad',
    title: '雾迷下签 · 难辨前路',
    desc: '浓雾未散，空手而回（看广告可诚心重摇必中上上签）',
    clearFog: false,
    coins: 0,
  };
}

export interface MistDetourOutcome {
  kind: 'empty' | 'regular_food' | 'lucky';
  title: string;
  desc: string;
  coins: number;
  defId?: string;
}

/** 迷雾深巷（未知岔路）：48% 扑空迷路 / 42% 捡到普通~良品菜场鲜货 / 10% 意外小横财。 */
export function rollMistDetourOutcome(run: SecretMarketRun, nodeId: string): MistDetourOutcome {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, 0xDE7008)) >>> 0);
  const r = rng();
  if (r < 0.48) {
    return {
      kind: 'empty',
      title: '空雾迷途',
      desc: '浓雾里绕了一大圈没见摊影，两手空空折返主路。',
      coins: 0,
    };
  }
  if (r < 0.90) {
    const fid = rng() < 0.65
      ? rngPick(rng, [...REGULAR_COMMON_FOODS])
      : rngPick(rng, [...REGULAR_RARE_FOODS]);
    return {
      kind: 'regular_food',
      title: '雾中拾遗',
      desc: `路边遗落着一份新鲜${getItem(fid).name}，顺手收进行囊。`,
      coins: 0,
      defId: fid,
    };
  }
  if (rng() < 0.65) {
    return {
      kind: 'lucky',
      title: '暗巷钱袋',
      desc: '踩到一只旧布荷包，里头竟藏着 3 枚古集通宝！',
      coins: 3,
    };
  }
  return {
    kind: 'lucky',
    title: '雾露山菌',
    desc: '青石缝里撞见一朵水灵羊肚菌（+1 通宝）！',
    coins: 1,
    defId: 'morel',
  };
}

export interface VaultChestDrop {
  coins: number;
  food?: { defId: string; qty: number; isSecret: boolean };
  recipeId?: RecipeId;
}

/** 终点御膳暗库单箱掉落：3~5 通宝 + 1 件战利品（5% 御膳谱 / 10% 秘境极品 / 24% 秘境珍品 / 31% 常规上品~珍品 / 30% 常规普通~良品）。 */
export function rollSecretVaultChest(
  run: SecretMarketRun,
  nodeId: string,
  save: Pick<KitchenSave, 'recipesFound'>,
  chestIndex = 0,
): VaultChestDrop {
  const rng = mulberry32((run.seed ^ hashStr(`${nodeId}#${chestIndex}`, 0xFA028)) >>> 0);
  const coins = 3 + Math.floor(rng() * 3);
  const r = rng();
  const missing = unownedSecretRecipes(save).filter((id) => !run.earnedRecipes.includes(id));

  if (r < 0.05 && missing.length > 0) {
    return { coins, recipeId: rngPick(rng, missing) };
  }
  if (r < 0.15) {
    const fid = rngPick(rng, [...SECRET_MYTHIC_FOODS]);
    return { coins, food: { defId: fid, qty: 1, isSecret: true } };
  }
  if (r < 0.39) {
    const fid = rngPick(rng, [...SECRET_PURPLE_FOODS]);
    return { coins, food: { defId: fid, qty: 1, isSecret: true } };
  }
  if (r < 0.70) {
    const fid = rng() < 0.45
      ? rngPick(rng, [...REGULAR_TOP_FOODS])
      : rngPick(rng, [...REGULAR_EPIC_FOODS]);
    return { coins, food: { defId: fid, qty: 1, isSecret: false } };
  }
  const fid = rng() < 0.55
    ? rngPick(rng, [...REGULAR_COMMON_FOODS])
    : rngPick(rng, [...REGULAR_RARE_FOODS]);
  return { coins, food: { defId: fid, qty: 1, isSecret: false } };
}

export interface SecretRunSettlement {
  save: KitchenSave;
  coinsGained: number;
  stagingCoins: number;
  foodsInFridge: Array<{ defId: string; name: string; qty: number }>;
  /** 篮内带回但当前厨房冰箱已满的食材，交由玩家「冰箱腾格子」决定保留哪些，绝不静默折金销毁。 */
  needsFridgeUnpack: boolean;
  pendingHaul: ExtractedItem[];
  /** 收工时仍留在暂存木案、实在装不下篮子的鲜货（折算为古集通宝）。 */
  stagingFolded: Array<{ defId: string; name: string; qty: number; coins: number }>;
  unlockedRecipes: Array<{ id: RecipeId; name: string }>;
}

/**
 * 将整趟晨雾秘境的收获（古集通宝 + 干湿竹篮食材 + 新御膳菜谱）统一结算进玩家存档：
 * - 先把暂存木案里仍装不进篮子的鲜货按品阶折成古集通宝；
 * - 篮内所有食材通过与普通菜场完全一致的 `ingestExtract` 写入厨房冰箱并点亮图鉴；
 * - 若厨房冰箱已满，绝不静默折金丢失，而是返回 `needsFridgeUnpack: true` + `pendingHaul`，
 *   由玩家通过「冰箱腾格子」手动或 1.5 倍包圆低价老菜后安全入库！
 */
export function settleSecretMarketToSave(save: KitchenSave, run: SecretMarketRun): SecretRunSettlement {
  // 1. 结算前先再自动尝试把暂存木案的货码进篮子一次，确保不错过任何空位
  if (run.staging.length > 0) {
    repackSecretSatchelInPlace(run);
  }

  // 2. 仍装不进篮子的暂存货按品阶折算成古集通宝
  let stagingCoins = 0;
  const stagingMap = new Map<string, { qty: number; coins: number }>();
  for (const st of run.staging) {
    const c = overflowCoinsForItem(st.defId);
    stagingCoins += c;
    const prev = stagingMap.get(st.defId);
    if (prev) {
      prev.qty += 1;
      prev.coins += c;
    } else {
      stagingMap.set(st.defId, { qty: 1, coins: c });
    }
  }
  const stagingFolded = [...stagingMap.entries()].map(([defId, v]) => ({
    defId,
    name: getItem(defId).name,
    qty: v.qty,
    coins: v.coins,
  }));

  const totalCoins = run.earnedCoins + stagingCoins;
  let next: KitchenSave = {
    ...save,
    secretCoins: Math.max(0, Math.floor(save.secretCoins ?? 0)) + totalCoins,
    secretBestMerge: Math.max(save.secretBestMerge ?? 0, run.bestMergeThisRun),
    secretBestDice: Math.max(save.secretBestDice ?? 0, run.bestDiceThisRun),
  };

  // 3. 御膳菜谱入库
  const unlockedRecipes: Array<{ id: RecipeId; name: string }> = [];
  const foundSet = new Set(next.recipesFound);
  for (const rid of run.earnedRecipes) {
    if (!foundSet.has(rid)) {
      foundSet.add(rid);
      unlockedRecipes.push({ id: rid, name: recipeById(rid)?.name ?? rid });
    }
  }
  next = { ...next, recipesFound: [...foundSet] };

  // 4. 篮内全部鲜货转成标准 ExtractedItem（与普通菜场完全一致）
  syncSatchelSummary(run);
  const extracted: ExtractedItem[] = run.basket.items.map((it) => ({
    uid: nextUid('f'),
    defId: it.defId,
    name: getItem(it.defId).name,
    quality: it.quality,
    inspected: true,
    sell: sellPrice(it.defId, it.quality, true),
    freshness: it.freshness,
  }));

  const groupedBasket = run.satchel.map((e) => ({
    defId: e.defId,
    name: getItem(e.defId).name,
    qty: e.qty,
  }));

  if (extracted.length === 0) {
    return {
      save: next,
      coinsGained: totalCoins,
      stagingCoins,
      foodsInFridge: [],
      needsFridgeUnpack: false,
      pendingHaul: [],
      stagingFolded,
      unlockedRecipes,
    };
  }

  if (fridgeCanFit(next, extracted)) {
    next = ingestExtract(next, extracted);
    return {
      save: next,
      coinsGained: totalCoins,
      stagingCoins,
      foodsInFridge: groupedBasket,
      needsFridgeUnpack: false,
      pendingHaul: [],
      stagingFolded,
      unlockedRecipes,
    };
  }

  // 厨房冰箱满格：绝不静默折金销毁！交由「冰箱腾格子」让玩家自己挑旧菜腾出空位
  return {
    save: next,
    coinsGained: totalCoins,
    stagingCoins,
    foodsInFridge: [],
    needsFridgeUnpack: true,
    pendingHaul: extracted,
    stagingFolded,
    unlockedRecipes,
  };
}
