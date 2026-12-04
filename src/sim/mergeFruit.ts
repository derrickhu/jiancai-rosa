import { mulberry32, rngPick, type Rng } from './rng';
import type { RecipeId } from './recipes';

export interface MergeFruitTierDef {
  tier: number;
  id: string;
  name: string;
  radius: number;
  points: number;
  assetPath: string;
  accent: number;
}

/**
 * 9 阶饱满大果合成梯队：水果尺寸加大、竹筐紧凑，取消步数限制，
 * 靠空间摆放博弈合出硕大的第 9 阶「翠玉大西瓜」，撑满警戒线才结算！
 */
export const MERGE_FRUIT_TIERS: readonly MergeFruitTierDef[] = [
  { tier: 0, id: 'goji', name: '枸杞', radius: 24, points: 4, assetPath: 'subpkg_images/goji.png', accent: 0xD4523A },
  { tier: 1, id: 'lychee', name: '荔枝', radius: 33, points: 10, assetPath: 'subpkg_images/lychee.png', accent: 0xE25666 },
  { tier: 2, id: 'lemon', name: '柠檬', radius: 43, points: 22, assetPath: 'subpkg_images/lemon.png', accent: 0xE8C236 },
  { tier: 3, id: 'orange', name: '鲜橙', radius: 54, points: 42, assetPath: 'subpkg_images/orange.png', accent: 0xEC8622 },
  { tier: 4, id: 'apple', name: '红苹果', radius: 66, points: 75, assetPath: 'subpkg_images/apple.png', accent: 0xD63E38 },
  { tier: 5, id: 'pear', name: '雪梨', radius: 78, points: 125, assetPath: 'subpkg_images/pear.png', accent: 0xDFC96E },
  { tier: 6, id: 'mango', name: '芒果', radius: 90, points: 200, assetPath: 'subpkg_images/mango.png', accent: 0xF0AE24 },
  { tier: 7, id: 'coconut', name: '椰子', radius: 103, points: 320, assetPath: 'subpkg_images/coconut.png', accent: 0x8F6A44 },
  { tier: 8, id: 'jade_melon', name: '翠玉大西瓜', radius: 116, points: 560, assetPath: 'subpkg_images/special_secret_jade_melon.png', accent: 0x2F8B4A },
];

/** 紧凑黄金比例竹筐：一局节奏明快（45~90秒），大果视觉饱满。 */
export const MERGE_BOX_W = 400;
export const MERGE_BOX_H = 448;
export const MERGE_DANGER_Y = 74;
export const MERGE_DROP_COOLDOWN = 0.36;

export type MergeBoosterId = 'shake' | 'clear_small' | 'reroll_next';

export const MERGE_BOOSTERS: Record<MergeBoosterId, {
  label: string;
  costGold: number;
  maxUses: number;
  allowAdFree: boolean;
  desc: string;
}> = {
  shake: { label: '摇竹筐', costGold: 180, maxUses: 2, allowAdFree: true, desc: '晃动竹筐促成贴边连消' },
  clear_small: { label: '挑小果', costGold: 280, maxUses: 2, allowAdFree: true, desc: '清掉筐内所有枸杞与荔枝' },
  reroll_next: { label: '换下颗', costGold: 120, maxUses: 3, allowAdFree: false, desc: '换一颗更顺手的果子' },
};

export interface MergeBall {
  id: number;
  tier: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  rot: number;
  vrot: number;
  /** 新合成弹入时的缩放动画计时（0 → 1）。 */
  popAnim: number;
}

export interface MergePopEvent {
  x: number;
  y: number;
  tier: number;
  points: number;
  superHarvest?: boolean;
}

export interface MergeFruitState {
  seed: number;
  nextId: number;
  balls: MergeBall[];
  score: number;
  dropsUsed: number;
  currentTier: number;
  nextTier: number;
  maxTierReached: number;
  mergesCount: number;
  jadeMelonsHarvested: number;
  cooldown: number;
  comboWindow: number;
  comboCount: number;
  dangerTimer: number;
  /** 首次撑满警戒线时触发濒危救场（可看广告清走最顶 3 颗果子续命 1 次）。 */
  pendingRevive: boolean;
  revivedOnce: boolean;
  finished: boolean;
  finishReason?: 'overflow' | 'manual';
  boosterUses: Record<MergeBoosterId, number>;
  adBoosterUsed: boolean;
  recentPops: MergePopEvent[];
  rngCallCount: number;
}

export type MergeRank = 'C' | 'B' | 'A' | 'S';

export interface MergeRewardSummary {
  rank: MergeRank;
  score: number;
  maxTier: number;
  coins: number;
  foods: Array<{ defId: string; qty: number }>;
  bonusRecipe?: RecipeId;
}

function nextRandom(state: MergeFruitState): number {
  state.rngCallCount += 1;
  const r = mulberry32((state.seed + Math.imul(state.rngCallCount, 0x9E3779B1)) >>> 0);
  return r();
}

function rollDropTier(state: MergeFruitState): number {
  const roll = nextRandom(state);
  if (state.maxTierReached >= 4) {
    if (roll < 0.28) return 0;
    if (roll < 0.56) return 1;
    if (roll < 0.80) return 2;
    return 3;
  }
  if (roll < 0.36) return 0;
  if (roll < 0.68) return 1;
  if (roll < 0.90) return 2;
  return 3;
}

export function createMergeFruitState(seed = Date.now() & 0x7fffffff): MergeFruitState {
  const st: MergeFruitState = {
    seed: (seed >>> 0) || 1337,
    nextId: 1,
    balls: [],
    score: 0,
    dropsUsed: 0,
    currentTier: 0,
    nextTier: 1,
    maxTierReached: 0,
    mergesCount: 0,
    jadeMelonsHarvested: 0,
    cooldown: 0,
    comboWindow: 0,
    comboCount: 0,
    dangerTimer: 0,
    pendingRevive: false,
    revivedOnce: false,
    finished: false,
    boosterUses: { shake: 0, clear_small: 0, reroll_next: 0 },
    adBoosterUsed: false,
    recentPops: [],
    rngCallCount: 0,
  };
  st.currentTier = rollDropTier(st);
  st.nextTier = rollDropTier(st);
  return st;
}

export function canDropFruit(state: MergeFruitState): boolean {
  return !state.finished && !state.pendingRevive && state.cooldown <= 0;
}

export function dropMergeFruit(state: MergeFruitState, targetX: number): MergeBall | null {
  if (!canDropFruit(state)) return null;
  const def = MERGE_FRUIT_TIERS[state.currentTier] ?? MERGE_FRUIT_TIERS[0];
  const pad = def.radius + 4;
  const x = Math.max(pad, Math.min(MERGE_BOX_W - pad, targetX));
  const jitter = (nextRandom(state) - 0.5) * 12;
  const ball: MergeBall = {
    id: state.nextId++,
    tier: def.tier,
    x,
    y: Math.max(def.radius + 2, MERGE_DANGER_Y - 20),
    vx: jitter,
    vy: 80,
    radius: def.radius,
    age: 0,
    rot: (nextRandom(state) - 0.5) * 0.35,
    vrot: jitter * 0.02,
    popAnim: 1,
  };
  state.balls.push(ball);
  state.dropsUsed += 1;
  state.maxTierReached = Math.max(state.maxTierReached, def.tier);
  state.currentTier = state.nextTier;
  state.nextTier = rollDropTier(state);
  state.cooldown = MERGE_DROP_COOLDOWN;
  return ball;
}

export function canUseMergeBooster(state: MergeFruitState, id: MergeBoosterId): { ok: boolean; error?: string } {
  if (state.finished || state.pendingRevive) return { ok: false, error: '当前无法使用道具' };
  const def = MERGE_BOOSTERS[id];
  if (state.boosterUses[id] >= def.maxUses) {
    return { ok: false, error: `本局「${def.label}」次数已用完` };
  }
  if (id === 'clear_small' && !state.balls.some((b) => b.tier <= 1)) {
    return { ok: false, error: '筐里现在没有枸杞或荔枝' };
  }
  if (id === 'shake' && state.balls.length === 0) {
    return { ok: false, error: '先往筐里投几颗果子吧' };
  }
  return { ok: true };
}

export function applyMergeBooster(
  state: MergeFruitState,
  id: MergeBoosterId,
  viaAd = false,
): { ok: boolean; removed?: number; error?: string } {
  const check = canUseMergeBooster(state, id);
  if (!check.ok) return check;
  state.boosterUses[id] += 1;
  if (viaAd) state.adBoosterUsed = true;

  if (id === 'shake') {
    for (const b of state.balls) {
      b.vx += (nextRandom(state) - 0.5) * 480;
      b.vy -= 170 + nextRandom(state) * 250;
      b.vrot += (nextRandom(state) - 0.5) * 4;
    }
    state.dangerTimer = Math.max(0, state.dangerTimer - 0.9);
    return { ok: true };
  }

  if (id === 'clear_small') {
    const before = state.balls.length;
    state.balls = state.balls.filter((b) => b.tier > 1);
    const removed = before - state.balls.length;
    state.dangerTimer = 0;
    return { ok: true, removed };
  }

  // reroll_next: 优先换成与筐顶果子同阶的果子（帮玩家精准连消！）
  const topBall = [...state.balls]
    .filter((b) => b.tier <= 3 && b.tier !== state.currentTier)
    .sort((a, b) => a.y - b.y)[0];
  if (topBall) {
    state.currentTier = topBall.tier;
  } else {
    state.currentTier = (state.currentTier + 1) % 4;
  }
  return { ok: true };
}

/** 濒危救场（看广告续命）：清掉位置最高的 3 颗果子，清零警戒计时并恢复游玩！ */
export function reviveMergeFruit(state: MergeFruitState): number {
  if (!state.pendingRevive || state.revivedOnce) return 0;
  const sorted = [...state.balls].sort((a, b) => (a.y - a.radius) - (b.y - b.radius));
  const dropIds = new Set(sorted.slice(0, 3).map((b) => b.id));
  const before = state.balls.length;
  state.balls = state.balls.filter((b) => !dropIds.has(b.id));
  state.pendingRevive = false;
  state.revivedOnce = true;
  state.dangerTimer = 0;
  return before - state.balls.length;
}

export function confirmOverflowFinish(state: MergeFruitState): void {
  state.pendingRevive = false;
  state.finished = true;
  state.finishReason = 'overflow';
}

const GRAVITY = 1320;
const DAMPING = 0.993;
const RESTITUTION = 0.2;
const SUBSTEPS = 4;

export function stepMergeFruit(state: MergeFruitState, rawDt: number): MergePopEvent[] {
  state.recentPops = [];
  if (state.finished || state.pendingRevive) return state.recentPops;

  const dt = Math.max(0.001, Math.min(0.05, rawDt));
  if (state.cooldown > 0) state.cooldown = Math.max(0, state.cooldown - dt);
  if (state.comboWindow > 0) {
    state.comboWindow = Math.max(0, state.comboWindow - dt);
    if (state.comboWindow === 0) state.comboCount = 0;
  }

  const subDt = dt / SUBSTEPS;
  const pops: MergePopEvent[] = [];

  for (let step = 0; step < SUBSTEPS; step++) {
    for (const b of state.balls) {
      b.age += subDt;
      if (b.popAnim < 1) b.popAnim = Math.min(1, b.popAnim + subDt * 6.5);
      b.vy += GRAVITY * subDt;
      b.vx *= Math.pow(DAMPING, subDt * 60);
      b.vy *= Math.pow(DAMPING, subDt * 60);
      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.rot += b.vrot * subDt;
      b.vrot *= 0.96;

      if (b.x - b.radius < 0) {
        b.x = b.radius;
        if (b.vx < 0) b.vx = -b.vx * RESTITUTION;
      } else if (b.x + b.radius > MERGE_BOX_W) {
        b.x = MERGE_BOX_W - b.radius;
        if (b.vx > 0) b.vx = -b.vx * RESTITUTION;
      }
      if (b.y + b.radius > MERGE_BOX_H) {
        b.y = MERGE_BOX_H - b.radius;
        if (b.vy > 0) b.vy = -b.vy * RESTITUTION;
        b.vx *= 0.90;
        b.vrot = b.vx / Math.max(14, b.radius);
      }
    }

    let removed: Set<number> | null = null;
    let spawned: MergeBall[] | null = null;

    for (let i = 0; i < state.balls.length; i++) {
      const a = state.balls[i];
      if (removed?.has(a.id)) continue;
      for (let j = i + 1; j < state.balls.length; j++) {
        const b = state.balls[j];
        if (removed?.has(b.id)) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist) continue;

        if (a.tier === b.tier) {
          if (!removed) removed = new Set<number>();
          removed.add(a.id);
          removed.add(b.id);
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          state.mergesCount += 1;
          state.comboCount = state.comboWindow > 0 ? state.comboCount + 1 : 1;
          state.comboWindow = 0.95;
          const comboBonus = state.comboCount >= 2 ? Math.min(0.6, (state.comboCount - 1) * 0.15) : 0;

          if (a.tier >= MERGE_FRUIT_TIERS.length - 1) {
            const pts = Math.round(900 * (1 + comboBonus));
            state.score += pts;
            state.jadeMelonsHarvested += 1;
            pops.push({ x: mx, y: my, tier: a.tier, points: pts, superHarvest: true });
          } else {
            const nextDef = MERGE_FRUIT_TIERS[a.tier + 1];
            const pts = Math.round(nextDef.points * (1 + comboBonus));
            state.score += pts;
            state.maxTierReached = Math.max(state.maxTierReached, nextDef.tier);
            const clampedX = Math.max(nextDef.radius, Math.min(MERGE_BOX_W - nextDef.radius, mx));
            const clampedY = Math.min(MERGE_BOX_H - nextDef.radius, my);
            if (!spawned) spawned = [];
            spawned.push({
              id: state.nextId++,
              tier: nextDef.tier,
              x: clampedX,
              y: clampedY,
              vx: (a.vx + b.vx) * 0.32,
              vy: Math.min(-65, (a.vy + b.vy) * 0.32 - 60),
              radius: nextDef.radius,
              age: 0.3,
              rot: 0,
              vrot: (a.vx - b.vx) * 0.008,
              popAnim: 0.25,
            });
            pops.push({ x: clampedX, y: clampedY, tier: nextDef.tier, points: pts });
          }
          break;
        }

        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        const massA = a.radius * a.radius;
        const massB = b.radius * b.radius;
        const invSum = 1 / (massA + massB);
        a.x -= nx * overlap * (massB * invSum);
        a.y -= ny * overlap * (massB * invSum);
        b.x += nx * overlap * (massA * invSum);
        b.y += ny * overlap * (massA * invSum);

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVel = rvx * nx + rvy * ny;
        if (relVel < 0) {
          const jImp = (-(1 + RESTITUTION) * relVel) / (1 / massA + 1 / massB);
          a.vx -= (jImp / massA) * nx;
          a.vy -= (jImp / massA) * ny;
          b.vx += (jImp / massB) * nx;
          b.vy += (jImp / massB) * ny;
        }
      }
    }

    if (removed && removed.size > 0) {
      const rem = removed;
      state.balls = state.balls.filter((b) => !rem.has(b.id));
    }
    if (spawned && spawned.length > 0) {
      state.balls.push(...spawned);
    }
  }

  // 顶部满溢警戒线检测（撑满 1.6 秒 -> 首次弹广告救场，否则直接结算）
  const overflowing = state.balls.some((b) => b.age > 1.15 && (b.y - b.radius) < MERGE_DANGER_Y);
  if (overflowing) {
    state.dangerTimer += dt;
    if (state.dangerTimer >= 1.6) {
      if (!state.revivedOnce) {
        state.pendingRevive = true;
      } else {
        state.finished = true;
        state.finishReason = 'overflow';
      }
    }
  } else {
    state.dangerTimer = Math.max(0, state.dangerTimer - dt * 1.6);
  }

  state.recentPops = pops;
  return pops;
}

export function mergeRankFromScore(score: number, maxTier: number): MergeRank {
  if (score >= 3800 || maxTier >= 8) return 'S';
  if (score >= 1800 || maxTier >= 6) return 'A';
  if (score >= 700 || maxTier >= 4) return 'B';
  return 'C';
}

const MERGE_REGULAR_COMMON = ['bokchoy', 'potato', 'tomato', 'carrot', 'scallion', 'egg', 'tofu', 'cucumber'] as const;
const MERGE_REGULAR_RARE = ['mushroom', 'wood_ear', 'clam', 'yam', 'chicken_leg', 'apple', 'orange'] as const;
const MERGE_REGULAR_EPIC = ['shrimp', 'ribs', 'pork_belly', 'yellowfish', 'pear', 'mango'] as const;
const MERGE_REGULAR_TOP = ['matsutake', 'crab', 'dried_scallop', 'squid'] as const;

/**
 * 克制收敛奖励曲线（混入普通菜场食材，秘境珍/极品凭高评级概率搏出）：
 * - C 级（新手/早退）：2~3 通宝 + 40% 普通菜场家常菜
 * - B 级（苹果/雪梨）：5~6 通宝 + 70% 普通~良品常规菜 / 18% 上品 / 12% 秘境珍品
 * - A 级（芒果/椰子）：9~11 通宝 + 62% 常规良品~上品 / 12% 常规珍品 / 22% 秘境珍品 / 4% 秘境极品
 * - S 级（合出翠玉大西瓜或 3800+）：14~18 通宝 + 24% 常规上品 / 16% 常规珍品 / 42% 秘境珍品 / 18% 秘境极品 + 8% 御膳谱
 */
export function settleMergeFruitRewards(
  state: MergeFruitState,
  unownedRecipes: readonly RecipeId[] = [],
  rng?: Rng,
): MergeRewardSummary {
  const r = rng ?? mulberry32((state.seed ^ (state.score * 0x45D9F3B)) >>> 0);
  const rank = mergeRankFromScore(state.score, state.maxTierReached);

  let coins = 2;
  const foods: Array<{ defId: string; qty: number }> = [];
  let bonusRecipe: RecipeId | undefined;

  const pushFood = (defId: string): void => {
    const hit = foods.find((f) => f.defId === defId);
    if (hit) hit.qty += 1;
    else foods.push({ defId, qty: 1 });
  };

  if (rank === 'C') {
    coins = 2 + Math.min(1, Math.floor(state.score / 220));
    if (r() < 0.40) pushFood(rngPick(r, [...MERGE_REGULAR_COMMON]));
  } else if (rank === 'B') {
    coins = 5 + Math.min(1, Math.floor((state.score - 700) / 360));
    const p = r();
    if (p < 0.12) pushFood(rngPick(r, ['morel', 'abalone']));
    else if (p < 0.30) pushFood(rngPick(r, [...MERGE_REGULAR_EPIC]));
    else if (p < 0.65) pushFood(rngPick(r, [...MERGE_REGULAR_RARE]));
    else pushFood(rngPick(r, [...MERGE_REGULAR_COMMON]));
  } else if (rank === 'A') {
    coins = 9 + Math.min(2, Math.floor((state.score - 1800) / 500));
    const p = r();
    if (p < 0.04) pushFood(rngPick(r, ['wagyu', 'lobster']));
    else if (p < 0.26) pushFood(rngPick(r, ['morel', 'abalone', 'truffle', 'sea_cucumber']));
    else if (p < 0.38) pushFood(rngPick(r, [...MERGE_REGULAR_TOP]));
    else if (p < 0.70) pushFood(rngPick(r, [...MERGE_REGULAR_EPIC]));
    else pushFood(rngPick(r, [...MERGE_REGULAR_RARE]));
  } else {
    coins = 14 + Math.min(4, Math.floor((state.score - 3800) / 500)) + state.jadeMelonsHarvested * 3;
    const p = r();
    if (p < 0.18) pushFood(rngPick(r, ['wagyu', 'lobster']));
    else if (p < 0.60) pushFood(rngPick(r, ['morel', 'abalone', 'truffle', 'sea_cucumber']));
    else if (p < 0.76) pushFood(rngPick(r, [...MERGE_REGULAR_TOP]));
    else pushFood(rngPick(r, [...MERGE_REGULAR_EPIC]));
    if (unownedRecipes.length > 0 && r() < 0.08) {
      bonusRecipe = rngPick(r, [...unownedRecipes]);
    }
  }

  return {
    rank,
    score: state.score,
    maxTier: state.maxTierReached,
    coins,
    foods,
    bonusRecipe,
  };
}
