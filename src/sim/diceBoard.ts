import { getItem } from './items';
import { mulberry32, rngPick, type Rng } from './rng';
import type { RecipeId } from './recipes';

export type DiceTileKind =
  | 'start'
  | 'coins'
  | 'coins_mid'
  | 'mist_blank'
  | 'market_food'
  | 'secret_chance'
  | 'cat_dice'
  | 'double_next'
  | 'shortcut'
  | 'mystery'
  | 'vault'
  | 'toll_gamble';

export interface DiceTileDef {
  index: number;
  col: number;
  row: number;
  kind: DiceTileKind;
  name: string;
  shortLabel: string;
  tint: number;
  iconPath: string;
}

/** 16 格古集院落大富翁棋盘：平衡收支，含空雾扑空、市集鲜货、秘境盲抽与古集暗库大奖格。 */
export const DICE_BOARD_TILES: readonly DiceTileDef[] = [
  { index: 0, col: 0, row: 0, kind: 'start', name: '古集牌坊', shortLabel: '绕圈盲箱', tint: 0xB8462A, iconPath: 'subpkg_images/special_secret_chest.png' },
  { index: 1, col: 1, row: 0, kind: 'coins', name: '铜钱小摊', shortLabel: '+1 通宝', tint: 0xB88228, iconPath: 'subpkg_images/special_secret_coin.png' },
  { index: 2, col: 2, row: 0, kind: 'mist_blank', name: '晨雾空地', shortLabel: '雾深扑空', tint: 0x5E6F78, iconPath: 'subpkg_images/special_secret_fog.png' },
  { index: 3, col: 3, row: 0, kind: 'market_food', name: '山野菜篓', shortLabel: '市集鲜货', tint: 0x4E7C3E, iconPath: 'subpkg_images/mushroom.png' },
  { index: 4, col: 4, row: 0, kind: 'cat_dice', name: '阿橘送骰', shortLabel: '+1 骰子', tint: 0xC87A30, iconPath: 'subpkg_images/special_secret_dice_6.png' },
  { index: 5, col: 4, row: 1, kind: 'coins_mid', name: '茶寮赏钱', shortLabel: '+2 通宝', tint: 0xB88228, iconPath: 'subpkg_images/special_secret_coin.png' },
  { index: 6, col: 4, row: 2, kind: 'mystery', name: '雾中奇遇', shortLabel: '吉凶随机', tint: 0x6C568C, iconPath: 'subpkg_images/special_secret_lantern.png' },
  { index: 7, col: 4, row: 3, kind: 'double_next', name: '鸿运双签', shortLabel: '下格 ×2', tint: 0xB83E3E, iconPath: 'subpkg_images/special_secret_scroll.png' },
  { index: 8, col: 4, row: 4, kind: 'vault', name: '古集暗库', shortLabel: '稀货大奖', tint: 0x9C3A22, iconPath: 'subpkg_images/special_secret_chest.png' },
  { index: 9, col: 3, row: 4, kind: 'mist_blank', name: '青石空巷', shortLabel: '浓雾无货', tint: 0x5E6F78, iconPath: 'subpkg_images/special_secret_fog.png' },
  { index: 10, col: 2, row: 4, kind: 'shortcut', name: '暗巷捷径', shortLabel: '疾进 +3', tint: 0x3A7466, iconPath: 'subpkg_images/special_secret_pawn.png' },
  { index: 11, col: 1, row: 4, kind: 'coins', name: '古玩摊口', shortLabel: '+2 通宝', tint: 0xB88228, iconPath: 'subpkg_images/special_secret_coin.png' },
  { index: 12, col: 0, row: 4, kind: 'cat_dice', name: '橘猫衔骰', shortLabel: '+1 骰子', tint: 0xC87A30, iconPath: 'subpkg_images/special_secret_dice_5.png' },
  { index: 13, col: 0, row: 3, kind: 'secret_chance', name: '御厨暗摊', shortLabel: '概率稀货', tint: 0x8F3C2E, iconPath: 'subpkg_images/abalone.png' },
  { index: 14, col: 0, row: 2, kind: 'coins_mid', name: '掌柜钱柜', shortLabel: '+3 通宝', tint: 0xB88228, iconPath: 'subpkg_images/special_secret_coin.png' },
  { index: 15, col: 0, row: 1, kind: 'toll_gamble', name: '茶棚讨彩', shortLabel: '碰运气', tint: 0x8C582B, iconPath: 'subpkg_images/special_secret_lantern.png' },
];

export const DICE_START_ROLLS = 6;
export const DICE_DOUBLE_STAKE_COST = 750;
export const DICE_REMOTE_COST = 350;
export const DICE_REMOTE_MAX = 3;
export const DICE_BUY_COSTS = [500, 1000, 1800] as const;
export const DICE_BUY_PACK = 3;

const DICE_COMMON_FOODS = ['bokchoy', 'potato', 'tomato', 'carrot', 'scallion', 'egg', 'tofu', 'pork', 'smallfish'] as const;
const DICE_REGULAR_FOODS = ['mushroom', 'wood_ear', 'shrimp', 'ribs', 'pork_belly', 'clam', 'yellowfish'] as const;
const DICE_TOP_REGULAR = ['matsutake', 'crab', 'dried_scallop', 'squid'] as const;

export interface DiceBoardState {
  seed: number;
  rngCalls: number;
  pos: number;
  rollsLeft: number;
  rollsUsed: number;
  laps: number;
  coins: number;
  foods: Array<{ defId: string; qty: number }>;
  doubleNext: boolean;
  doubleStake: boolean;
  remoteUsed: number;
  adRemoteUsed: boolean;
  adExtraUsed: boolean;
  buyUsed: number;
  finished: boolean;
  logs: string[];
}

export interface DiceTileEffect {
  tileIndex: number;
  title: string;
  desc: string;
  coinsGained: number;
  diceGained: number;
  foodGained?: { defId: string; qty: number };
  armedDouble?: boolean;
  shortcutSteps?: number;
}

export interface DiceRollOutcome {
  face: 1 | 2 | 3 | 4 | 5 | 6;
  remote: boolean;
  path: number[];
  passedStart: boolean;
  lapCoins: number;
  lapFood?: { defId: string; qty: number };
  primary: DiceTileEffect;
  chained?: DiceTileEffect;
  chainedPath?: number[];
  finishedAfter: boolean;
}

export type DiceRank = 'C' | 'B' | 'A' | 'S';

export interface DiceRewardSummary {
  rank: DiceRank;
  laps: number;
  coins: number;
  bonusCoins: number;
  foods: Array<{ defId: string; qty: number }>;
  bonusRecipe?: RecipeId;
}

function nextDiceRng(state: DiceBoardState): Rng {
  state.rngCalls += 1;
  return mulberry32((state.seed + Math.imul(state.rngCalls, 0x9E3779B1)) >>> 0);
}

function addFood(list: Array<{ defId: string; qty: number }>, defId: string, qty = 1): void {
  const hit = list.find((f) => f.defId === defId);
  if (hit) hit.qty += qty;
  else list.push({ defId, qty });
}

export function createDiceBoardState(seed = Date.now() & 0x7fffffff): DiceBoardState {
  return {
    seed: (seed >>> 0) || 4242,
    rngCalls: 0,
    pos: 0,
    rollsLeft: DICE_START_ROLLS,
    rollsUsed: 0,
    laps: 0,
    coins: 0,
    foods: [],
    doubleNext: false,
    doubleStake: false,
    remoteUsed: 0,
    adRemoteUsed: false,
    adExtraUsed: false,
    buyUsed: 0,
    finished: false,
    logs: ['手握 6 颗雕花木骰，瞄准「古集暗库」与「牌坊绕圈箱」！'],
  };
}

export function nextBuyDiceCost(state: DiceBoardState): number | null {
  if (state.buyUsed >= DICE_BUY_COSTS.length) return null;
  return DICE_BUY_COSTS[state.buyUsed];
}

export function activateDoubleStake(state: DiceBoardState): { ok: boolean; error?: string } {
  if (state.finished) return { ok: false, error: '本局已结束' };
  if (state.doubleStake) return { ok: false, error: '本局已开启翻倍押注' };
  state.doubleStake = true;
  state.logs.unshift('开启「翻倍押注 ×2」：此后通宝收益全部双倍！');
  return { ok: true };
}

export function applyBuyExtraDice(
  state: DiceBoardState,
  viaAd = false,
): { ok: boolean; cost: number; error?: string } {
  if (viaAd) {
    if (state.adExtraUsed) return { ok: false, cost: 0, error: '本局广告续骰已用过' };
    state.adExtraUsed = true;
    state.rollsLeft += DICE_BUY_PACK;
    state.finished = false;
    state.logs.unshift(`看广告免费续领 ${DICE_BUY_PACK} 颗木骰！`);
    return { ok: true, cost: 0 };
  }
  const cost = nextBuyDiceCost(state);
  if (cost === null) return { ok: false, cost: 0, error: '本局金币买骰次数已用完' };
  state.buyUsed += 1;
  state.rollsLeft += DICE_BUY_PACK;
  state.finished = false;
  state.logs.unshift(`加买 ${DICE_BUY_PACK} 颗雕花木骰！`);
  return { ok: true, cost };
}

function resolveTileLanding(state: DiceBoardState, tileIndex: number, rng: Rng): DiceTileEffect {
  const tile = DICE_BOARD_TILES[tileIndex];
  const mul = (state.doubleNext ? 2 : 1) * (state.doubleStake ? 2 : 1);
  const consumedDouble = state.doubleNext && tile.kind !== 'double_next' && tile.kind !== 'shortcut';
  if (consumedDouble) state.doubleNext = false;

  const grantCoins = (base: number): number => {
    const total = base * mul;
    state.coins += total;
    return total;
  };
  const grantFood = (defId: string): { defId: string; qty: number } => {
    // 食材严控单格最多 1 份，防止膨胀；双倍签折成额外 +3 通宝
    addFood(state.foods, defId, 1);
    return { defId, qty: 1 };
  };

  switch (tile.kind) {
    case 'start': {
      const c = grantCoins(2);
      return { tileIndex, title: tile.name, desc: `正好落回牌坊，再赏 ${c} 通宝`, coinsGained: c, diceGained: 0 };
    }
    case 'coins': {
      const base = tileIndex === 11 ? 2 : 1;
      const c = grantCoins(base);
      return { tileIndex, title: tile.name, desc: `拾得 ${c} 枚古集通宝`, coinsGained: c, diceGained: 0 };
    }
    case 'coins_mid': {
      const base = tileIndex === 14 ? 3 : 2;
      const c = grantCoins(base);
      return { tileIndex, title: tile.name, desc: `收进 ${c} 枚古集通宝`, coinsGained: c, diceGained: 0 };
    }
    case 'mist_blank': {
      return { tileIndex, title: tile.name, desc: '浓雾空巷无人摆摊，两手空空…', coinsGained: 0, diceGained: 0 };
    }
    case 'market_food': {
      const f = grantFood(
        rng() < 0.65 ? rngPick(rng, [...DICE_COMMON_FOODS]) : rngPick(rng, [...DICE_REGULAR_FOODS]),
      );
      const extraC = mul > 1 ? grantCoins(1) : 0;
      return {
        tileIndex,
        title: tile.name,
        desc: `拎走市集鲜货 ${getItem(f.defId).name}${extraC > 0 ? ` + ${extraC}通宝` : ''}`,
        coinsGained: extraC,
        diceGained: 0,
        foodGained: f,
      };
    }
    case 'secret_chance': {
      const c = grantCoins(1);
      const p = rng();
      if (p < 0.02) {
        const f = grantFood(rngPick(rng, ['wagyu', 'lobster']));
        return {
          tileIndex,
          title: tile.name,
          desc: `爆棚手气！撞见秘境极品 ${getItem(f.defId).name} + ${c}通宝`,
          coinsGained: c,
          diceGained: 0,
          foodGained: f,
        };
      }
      if (p < 0.16) {
        const f = grantFood(rngPick(rng, ['morel', 'abalone', 'truffle', 'sea_cucumber']));
        return {
          tileIndex,
          title: tile.name,
          desc: `好手气！撞见秘境珍品 ${getItem(f.defId).name} + ${c}通宝`,
          coinsGained: c,
          diceGained: 0,
          foodGained: f,
        };
      }
      const f = grantFood(
        p < 0.50 ? rngPick(rng, [...DICE_REGULAR_FOODS]) : rngPick(rng, [...DICE_COMMON_FOODS]),
      );
      return {
        tileIndex,
        title: tile.name,
        desc: `摊上只剩寻常${getItem(f.defId).name}（+${c}通宝）`,
        coinsGained: c,
        diceGained: 0,
        foodGained: f,
      };
    }
    case 'cat_dice': {
      state.rollsLeft += 1;
      return { tileIndex, title: tile.name, desc: '阿橘叼来 +1 颗免费木骰！', coinsGained: 0, diceGained: 1 };
    }
    case 'double_next': {
      state.doubleNext = true;
      return { tileIndex, title: tile.name, desc: '抽中鸿运双签：下一格收益 ×2！', coinsGained: 0, diceGained: 0, armedDouble: true };
    }
    case 'shortcut': {
      return { tileIndex, title: tile.name, desc: '抄进暗巷捷径，疾步前进 +3 格！', coinsGained: 0, diceGained: 0, shortcutSteps: 3 };
    }
    case 'mystery': {
      const r = rng();
      if (r < 0.08) {
        const f = grantFood(rngPick(rng, ['morel', 'abalone']));
        return { tileIndex, title: tile.name, desc: `雾中奇遇！喜得秘境${getItem(f.defId).name}`, coinsGained: 0, diceGained: 0, foodGained: f };
      }
      if (r < 0.50) {
        const c = grantCoins(2);
        return { tileIndex, title: tile.name, desc: `雾中捡到荷包，得 ${c} 枚通宝`, coinsGained: c, diceGained: 0 };
      }
      if (r < 0.82) {
        const f = grantFood(
          rng() < 0.65 ? rngPick(rng, [...DICE_COMMON_FOODS]) : rngPick(rng, [...DICE_REGULAR_FOODS]),
        );
        return { tileIndex, title: tile.name, desc: `路人赠你一份${getItem(f.defId).name}`, coinsGained: 0, diceGained: 0, foodGained: f };
      }
      return { tileIndex, title: tile.name, desc: '雾浓绕远路，两手空空…', coinsGained: 0, diceGained: 0 };
    }
    case 'vault': {
      const c = grantCoins(3);
      const p = rng();
      if (p < 0.06) {
        const f = grantFood(rngPick(rng, ['wagyu', 'lobster']));
        return {
          tileIndex,
          title: tile.name,
          desc: `踏进古集暗库！得 ${c} 通宝 + 秘境极品${getItem(f.defId).name}！`,
          coinsGained: c,
          diceGained: 0,
          foodGained: f,
        };
      }
      if (p < 0.28) {
        const f = grantFood(rngPick(rng, ['morel', 'abalone', 'truffle', 'sea_cucumber']));
        return {
          tileIndex,
          title: tile.name,
          desc: `踏进古集暗库！得 ${c} 通宝 + 秘境珍品${getItem(f.defId).name}！`,
          coinsGained: c,
          diceGained: 0,
          foodGained: f,
        };
      }
      const f = grantFood(
        p < 0.60 ? rngPick(rng, [...DICE_TOP_REGULAR]) : rngPick(rng, [...DICE_REGULAR_FOODS]),
      );
      return {
        tileIndex,
        title: tile.name,
        desc: `古集暗库开出 ${c} 通宝 + ${getItem(f.defId).name}`,
        coinsGained: c,
        diceGained: 0,
        foodGained: f,
      };
    }
    case 'toll_gamble': {
      const r = rng();
      if (r < 0.10) {
        const f = grantFood(rngPick(rng, ['morel', 'abalone']));
        return { tileIndex, title: tile.name, desc: `茶棚讨得头彩：秘境${getItem(f.defId).name}×1！`, coinsGained: 0, diceGained: 0, foodGained: f };
      }
      if (r < 0.60) {
        const c = grantCoins(2);
        return { tileIndex, title: tile.name, desc: `茶棚讨得小彩：+${c} 枚通宝`, coinsGained: c, diceGained: 0 };
      }
      return { tileIndex, title: tile.name, desc: '茶棚歇脚喝了口热茶，平平安安无事发生', coinsGained: 0, diceGained: 0 };
    }
  }
}

export function rollDiceBoard(
  state: DiceBoardState,
  forcedFace?: 1 | 2 | 3 | 4 | 5 | 6,
  viaAdRemote = false,
): DiceRollOutcome | null {
  if (state.finished || state.rollsLeft <= 0) return null;
  const rng = nextDiceRng(state);
  const remote = forcedFace !== undefined;
  if (remote) {
    if (state.remoteUsed >= DICE_REMOTE_MAX) return null;
    state.remoteUsed += 1;
    if (viaAdRemote) state.adRemoteUsed = true;
  }
  const face: 1 | 2 | 3 | 4 | 5 | 6 = forcedFace ?? ((1 + Math.floor(rng() * 6)) as 1 | 2 | 3 | 4 | 5 | 6);
  state.rollsLeft = Math.max(0, state.rollsLeft - 1);
  state.rollsUsed += 1;

  const totalTiles = DICE_BOARD_TILES.length;
  const path: number[] = [];
  let passedStart = false;
  let cur = state.pos;
  for (let s = 0; s < face; s++) {
    cur = (cur + 1) % totalTiles;
    path.push(cur);
    if (cur === 0) passedStart = true;
  }
  state.pos = cur;

  let lapCoins = 0;
  let lapFood: { defId: string; qty: number } | undefined;
  if (passedStart) {
    state.laps += 1;
    const mul = state.doubleStake ? 2 : 1;
    lapCoins = 3 * mul;
    state.coins += lapCoins;
    const pLap = rng();
    const fid = pLap < 0.18
      ? rngPick(rng, ['morel', 'abalone', 'truffle', 'sea_cucumber'])
      : pLap < 0.50
        ? rngPick(rng, [...DICE_REGULAR_FOODS])
        : rngPick(rng, [...DICE_COMMON_FOODS]);
    addFood(state.foods, fid, 1);
    lapFood = { defId: fid, qty: 1 };
    state.logs.unshift(`绕完第 ${state.laps} 圈！牌坊盲箱：+${lapCoins} 通宝 & ${getItem(fid).name}`);
  }

  const primary = resolveTileLanding(state, state.pos, rng);
  state.logs.unshift(`掷出 ${face} 点 → ${primary.title}：${primary.desc}`);

  let chained: DiceTileEffect | undefined;
  let chainedPath: number[] | undefined;
  if (primary.shortcutSteps && primary.shortcutSteps > 0) {
    chainedPath = [];
    for (let s = 0; s < primary.shortcutSteps; s++) {
      state.pos = (state.pos + 1) % totalTiles;
      chainedPath.push(state.pos);
    }
    chained = resolveTileLanding(state, state.pos, rng);
    state.logs.unshift(`捷径落点 → ${chained.title}：${chained.desc}`);
  }

  const finishedAfter = state.rollsLeft <= 0;
  return {
    face,
    remote,
    path,
    passedStart,
    lapCoins,
    lapFood,
    primary,
    chained,
    chainedPath,
    finishedAfter,
  };
}

export function diceRankFromState(state: DiceBoardState): DiceRank {
  const score = state.coins + state.laps * 9 + state.foods.reduce((s, f) => s + f.qty * 3, 0);
  if (score >= 30 || state.laps >= 2) return 'S';
  if (score >= 18 || state.laps >= 1) return 'A';
  if (score >= 10) return 'B';
  return 'C';
}

export function settleDiceBoardRewards(
  state: DiceBoardState,
  unownedRecipes: readonly RecipeId[] = [],
  rng?: Rng,
): DiceRewardSummary {
  const r = rng ?? mulberry32((state.seed ^ (state.coins * 0x27D4EB2D)) >>> 0);
  const rank = diceRankFromState(state);
  const foods = state.foods.map((f) => ({ ...f }));
  let bonusCoins = 0;
  let bonusRecipe: RecipeId | undefined;

  if (rank === 'B') bonusCoins = 1;
  else if (rank === 'A') bonusCoins = 2;
  else if (rank === 'S') {
    bonusCoins = 4;
    if (unownedRecipes.length > 0 && r() < 0.08) {
      bonusRecipe = rngPick(r, [...unownedRecipes]);
    }
  }

  return {
    rank,
    laps: state.laps,
    coins: Math.max(2, state.coins + bonusCoins),
    bonusCoins,
    foods,
    bonusRecipe,
  };
}
