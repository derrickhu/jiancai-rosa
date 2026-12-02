import { getItem, SECRET_ITEM_LIST } from './items';
import {
  applyNeighborReward,
  canUseDailyAd,
  cookLevel,
  markDailyAdUsed,
  markSpecialVisit,
  specialVisitCount,
  spendStamina,
  todayKey,
  type KitchenSave,
} from './kitchen';
import { consumeSecretVisionBuff, outingHasSecretVision } from './dishEffects';
import { recipeById, type RecipeId } from './recipes';
import { mulberry32, rngPick } from './rng';
import { unownedSecretRecipes } from './secretShop';

export const SECRET_MARKET_ID = 'secret_mist';
export const SECRET_MARKET_UNLOCK_LEVEL = 8;
export const SECRET_DAILY_LIMIT = 4;
export const SECRET_ENTRY_STAMINA = 2;
/** 每日第 1/2/3/4 次入场门票金币（首趟免金币；第 2 趟起消耗金币，或每日 1 次看广告免门票）。 */
export const SECRET_ENTRY_GOLD_COSTS = [0, 800, 1800, 3800] as const;

export const SECRET_LANTERN_COST = 200;
export const SECRET_STALL_EXTRA_COST = 380;
export const SECRET_VAULT_EXTRA_COST = 850;
export const SECRET_SATCHEL_CAP = 10;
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

export interface SecretMarketRun {
  date: string;
  attempt: number;
  seed: number;
  nodes: SecretMazeNode[];
  currentNodeId: string | null;
  currentLayer: number; // -1 起点，0..5 已踏入层
  /** 走到第 6 层结束；余步 = SECRET_LAYERS - (currentLayer + 1)。 */
  satchel: SecretSatchelEntry[];
  satchelCap: number;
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

export function secretRunsLeftToday(save: KitchenSave, now = Date.now()): number {
  return Math.max(0, SECRET_DAILY_LIMIT - secretVisitsToday(save, now));
}

export function secretNextEntryGoldCost(save: KitchenSave, now = Date.now()): number | null {
  const used = secretVisitsToday(save, now);
  if (used >= SECRET_DAILY_LIMIT) return null;
  return SECRET_ENTRY_GOLD_COSTS[used] ?? SECRET_ENTRY_GOLD_COSTS[SECRET_ENTRY_GOLD_COSTS.length - 1];
}

export function canEnterSecretMarket(
  save: KitchenSave,
  now = Date.now(),
  opts?: { byAd?: boolean },
): { ok: boolean; goldCost: number; staminaCost: number; runsLeft: number; canAdFree: boolean; error?: string } {
  const runsLeft = secretRunsLeftToday(save, now);
  const rawGoldCost = secretNextEntryGoldCost(save, now) ?? 0;
  const canAdFree = rawGoldCost > 0 && canUseDailyAd(save, 'secret_entry', now);
  const goldCost = opts?.byAd ? 0 : rawGoldCost;

  if (!secretMarketUnlocked(save)) {
    return { ok: false, goldCost, staminaCost: SECRET_ENTRY_STAMINA, runsLeft, canAdFree: false, error: `厨艺 Lv.${SECRET_MARKET_UNLOCK_LEVEL} 开启晨雾秘境` };
  }
  if (runsLeft <= 0) {
    return { ok: false, goldCost: 0, staminaCost: SECRET_ENTRY_STAMINA, runsLeft: 0, canAdFree: false, error: '今日 4 趟晨雾秘境已逛完，明日晨雾再开' };
  }
  if (opts?.byAd && !canAdFree) {
    return { ok: false, goldCost: rawGoldCost, staminaCost: SECRET_ENTRY_STAMINA, runsLeft, canAdFree: false, error: '今日看广告免票次数已用完' };
  }
  if (save.stamina < SECRET_ENTRY_STAMINA) {
    return { ok: false, goldCost, staminaCost: SECRET_ENTRY_STAMINA, runsLeft, canAdFree, error: `入场需要 ${SECRET_ENTRY_STAMINA} 点体力` };
  }
  if (save.money < goldCost) {
    return { ok: false, goldCost, staminaCost: SECRET_ENTRY_STAMINA, runsLeft, canAdFree, error: `门票差 ${goldCost - save.money} 金币` };
  }
  return { ok: true, goldCost, staminaCost: SECRET_ENTRY_STAMINA, runsLeft, canAdFree };
}

export function paySecretMarketEntry(
  save: KitchenSave,
  now = Date.now(),
  opts?: { byAd?: boolean },
): { save: KitchenSave; run?: SecretMarketRun; goldCost: number; visionAll: boolean; error?: string } {
  const check = canEnterSecretMarket(save, now, opts);
  if (!check.ok) return { save, goldCost: check.goldCost, visionAll: false, error: check.error };
  const spent = spendStamina(save, SECRET_ENTRY_STAMINA, now);
  if (spent.error) return { save, goldCost: check.goldCost, visionAll: false, error: spent.error };

  const attempt = secretVisitsToday(save, now) + 1;
  const visionAll = outingHasSecretVision(spent.save);
  let nextSave: KitchenSave = {
    ...spent.save,
    money: spent.save.money - check.goldCost,
  };
  if (opts?.byAd) nextSave = markDailyAdUsed(nextSave, 'secret_entry', now);
  if (visionAll) nextSave = consumeSecretVisionBuff(nextSave);
  nextSave = markSpecialVisit(nextSave, SECRET_MARKET_ID, now);

  const date = todayKey(now);
  const seed = (now ^ (attempt * 0x9E3779B1)) >>> 0;
  const run = buildSecretMaze(date, attempt, seed, visionAll);
  return { save: nextSave, run, goldCost: check.goldCost, visionAll };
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

  return {
    date,
    attempt,
    seed,
    nodes,
    currentNodeId: null,
    currentLayer: -1,
    satchel: [],
    satchelCap: SECRET_SATCHEL_CAP,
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

export function satchelUsedUnits(run: SecretMarketRun): number {
  return run.satchel.reduce((sum, entry) => sum + entry.qty, 0);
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
): { addedFoods: number; overflowCoins: number } {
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
  let overflowCoins = 0;
  if (payload.foods?.length) {
    for (const f of payload.foods) {
      const qty = Math.max(0, Math.floor(f.qty));
      for (let i = 0; i < qty; i++) {
        if (satchelUsedUnits(run) < run.satchelCap) {
          const hit = run.satchel.find((e) => e.defId === f.defId);
          if (hit) hit.qty += 1;
          else run.satchel.push({ defId: f.defId, qty: 1 });
          addedFoods += 1;
        } else {
          overflowCoins += SECRET_OVERFLOW_COIN_EACH;
          run.earnedCoins += SECRET_OVERFLOW_COIN_EACH;
        }
      }
    }
  }
  return { addedFoods, overflowCoins };
}

// ── 强随机节点事件生成器（克制掉率，保留惊喜与扑空张力） ──────────────────────

const REGULAR_GOOD_FOODS = ['mushroom', 'wood_ear', 'shrimp', 'ribs', 'pork_belly', 'yellowfish', 'clam', 'yam'] as const;
const REGULAR_TOP_FOODS = ['matsutake', 'crab', 'dried_scallop', 'bamboo_shoot', 'squid'] as const;
const REGULAR_COMMON_FOODS = ['garlic', 'ginger', 'mushroom', 'egg', 'tofu'] as const;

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

/** 盲盖山珍篓：1 只大吉（32% 秘境稀货 / 68% 常规顶配山珍）+ 1 只常规鲜货 + 1 只受潮空篓（扑空）。 */
export function rollSecretStallBoard(run: SecretMarketRun, nodeId: string): SecretStallBoard {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, 0x57A12)) >>> 0);
  const hitSecret = rng() < 0.32;
  const topPrize: SecretBasketPrize = hitSecret
    ? (() => {
      const fid = rngPick(rng, ['morel', 'abalone', 'morel', 'abalone', 'truffle', 'sea_cucumber']);
      return { kind: 'secret_food', defId: fid, label: `秘境珍味·${getItem(fid).name}` };
    })()
    : (() => {
      const fid = rngPick(rng, [...REGULAR_TOP_FOODS]);
      return { kind: 'regular_food', defId: fid, label: `山海好货·${getItem(fid).name}` };
    })();

  const midFid = rngPick(rng, [...REGULAR_GOOD_FOODS]);
  const midPrize: SecretBasketPrize = {
    kind: 'regular_food',
    defId: midFid,
    label: `市集鲜货·${getItem(midFid).name}`,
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
  morel: 680,
  abalone: 780,
  truffle: 980,
  sea_cucumber: 1020,
  wagyu: 1120,
  lobster: 1220,
};

/** 古集黑市商：绝不白送！1 件高价秘境稀货直拍 + 1 件 320 金迷雾赌袋（高风险博传说）。 */
export function rollBlackMerchantDeals(run: SecretMarketRun, nodeId: string): BlackMerchantDeal[] {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, 0xB1AC5)) >>> 0);
  const fid = rngPick(rng, [...SECRET_ITEM_LIST]);
  return [
    {
      id: `${nodeId}_direct`,
      kind: 'direct_secret',
      label: `暗标直收·${getItem(fid).name} ×1`,
      desc: '低于城内暗标铺挂牌价，买定离手',
      costGold: BLACK_MARKET_DIRECT_COST[fid] ?? 900,
      defId: fid,
    },
    {
      id: `${nodeId}_gamble`,
      kind: 'mystery_gamble',
      label: '迷雾盲赌袋',
      desc: '30% 传说秘境货 / 45% 5~9通宝 / 25% 寻常小菜',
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
  if (r < 0.30) {
    const fid = rngPick(rng, ['truffle', 'sea_cucumber', 'wagyu', 'lobster']);
    return { tier: 'jackpot', defId: fid, toast: `手气爆棚！盲袋摸出秘境珍品「${getItem(fid).name}」！` };
  }
  if (r < 0.75) {
    const coins = 5 + Math.floor(rng() * 5);
    return { tier: 'coins', coins, toast: `盲袋摇出 ${coins} 枚古集通宝！` };
  }
  const fid = rngPick(rng, [...REGULAR_COMMON_FOODS]);
  return { tier: 'bust', defId: fid, toast: `哎呀看走眼了，袋里只是寻常${getItem(fid).name}…` };
}

export interface ShrineFortuneResult {
  grade: 'great' | 'good' | 'bad';
  title: string;
  desc: string;
  clearFog: boolean;
  coins: number;
  defId?: string;
}

/** 晨雾签筒亭随机抽签（上上签 18% / 中吉签 47% / 雾迷下签 35%）；看广告可重摇必中上上签。 */
export function rollShrineFortune(
  run: SecretMarketRun,
  nodeId: string,
  forcedGreat = false,
): ShrineFortuneResult {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, forcedGreat ? 0x9999 : 0x541E1)) >>> 0);
  const r = forcedGreat ? 0.05 : rng();
  if (r < 0.18) {
    const fid = rngPick(rng, ['morel', 'abalone']);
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

/** 迷雾深巷（未知岔路）：52% 扑空迷路 / 34% 捡到常规鲜货 / 14% 意外小横财。 */
export function rollMistDetourOutcome(run: SecretMarketRun, nodeId: string): MistDetourOutcome {
  const rng = mulberry32((run.seed ^ hashStr(nodeId, 0xDE7008)) >>> 0);
  const r = rng();
  if (r < 0.52) {
    return {
      kind: 'empty',
      title: '空雾迷途',
      desc: '浓雾里绕了一大圈没见摊影，两手空空折返主路。',
      coins: 0,
    };
  }
  if (r < 0.86) {
    const fid = rngPick(rng, [...REGULAR_GOOD_FOODS]);
    return {
      kind: 'regular_food',
      title: '雾中拾遗',
      desc: `路边遗落着一份新鲜${getItem(fid).name}，顺手收进袋中。`,
      coins: 0,
      defId: fid,
    };
  }
  if (rng() < 0.5) {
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

/** 终点御膳暗库单箱掉落：3~5 通宝 + 1 件珍宝（32% 秘境上品 / 47% 常规顶配 / 16% 秘境珍品 / 5% 御膳谱）。 */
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
  if (r < 0.21) {
    const fid = rngPick(rng, ['truffle', 'sea_cucumber', 'wagyu', 'lobster']);
    return { coins, food: { defId: fid, qty: 1, isSecret: true } };
  }
  if (r < 0.53) {
    const fid = rngPick(rng, ['morel', 'abalone']);
    return { coins, food: { defId: fid, qty: 1, isSecret: true } };
  }
  const fid = rngPick(rng, [...REGULAR_TOP_FOODS]);
  return { coins, food: { defId: fid, qty: 1, isSecret: false } };
}

export interface SecretRunSettlement {
  save: KitchenSave;
  coinsGained: number;
  foodsInFridge: Array<{ defId: string; name: string; qty: number }>;
  foodsFolded: Array<{ defId: string; name: string; qty: number; gold: number }>;
  foldGold: number;
  unlockedRecipes: Array<{ id: RecipeId; name: string }>;
}

/** 将整趟晨雾秘境的收获（古集通宝 + 行囊食材 + 新御膳菜谱）统一结算进玩家存档。 */
export function settleSecretMarketToSave(save: KitchenSave, run: SecretMarketRun): SecretRunSettlement {
  let next: KitchenSave = {
    ...save,
    secretCoins: Math.max(0, Math.floor(save.secretCoins ?? 0)) + run.earnedCoins,
    secretBestMerge: Math.max(save.secretBestMerge ?? 0, run.bestMergeThisRun),
    secretBestDice: Math.max(save.secretBestDice ?? 0, run.bestDiceThisRun),
  };

  const foodsInFridge: Array<{ defId: string; name: string; qty: number }> = [];
  const foodsFolded: Array<{ defId: string; name: string; qty: number; gold: number }> = [];
  let foldGold = 0;

  for (const entry of run.satchel) {
    const granted = applyNeighborReward(next, { gold: 0, food: { defId: entry.defId, qty: entry.qty } });
    next = granted.save;
    const name = getItem(entry.defId).name;
    if (granted.foodFolded) {
      foldGold += granted.foldGold;
      foodsFolded.push({ defId: entry.defId, name, qty: entry.qty, gold: granted.foldGold });
    } else {
      foodsInFridge.push({ defId: entry.defId, name, qty: entry.qty });
    }
  }

  const unlockedRecipes: Array<{ id: RecipeId; name: string }> = [];
  const foundSet = new Set(next.recipesFound);
  for (const rid of run.earnedRecipes) {
    if (!foundSet.has(rid)) {
      foundSet.add(rid);
      unlockedRecipes.push({ id: rid, name: recipeById(rid)?.name ?? rid });
    }
  }
  next = { ...next, recipesFound: [...foundSet] };

  return {
    save: next,
    coinsGained: run.earnedCoins,
    foodsInFridge,
    foodsFolded,
    foldGold,
    unlockedRecipes,
  };
}
