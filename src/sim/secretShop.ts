import { getItem, initialFreshness, SECRET_ITEM_LIST, sellPrice, type SecretItemId } from './items';
import {
  canUseDailyAd,
  fridgeCanFit,
  ingestExtract,
  markDailyAdUsed,
  recipeMasteryNeeds,
  recipeTotalCooked,
  sameDayKey,
  todayKey,
  type KitchenSave,
} from './kitchen';
import { nextUid, type ExtractedItem } from './run';
import { rarityRank } from './rarity';
import {
  RECIPES,
  SECRET_RECIPE_IDS,
  isRecipeUnlocked,
  recipeById,
  recipeMinStoveLv,
  recipeUnlockView,
  type RecipeDef,
  type RecipeId,
} from './recipes';
import { mulberry32, rngPick } from './rng';

export type SecretGoldOfferKind =
  | 'secret_food'
  | 'recipe_ticket'
  | 'mastery_scroll'
  | 'secret_chest';

export interface SecretGoldOffer {
  id: string;
  kind: SecretGoldOfferKind;
  title: string;
  subtitle: string;
  costGold: number;
  defId?: string;
  qty?: number;
  pots?: number;
  purchased: boolean;
}

export interface SecretShopState {
  date: string;
  refreshes: number;
  offers: SecretGoldOffer[];
}

export type SecretCoinOfferKind = 'secret_recipe' | 'secret_food' | 'mastery_scroll' | 'recipe_ticket';

export interface SecretCoinOffer {
  id: string;
  kind: SecretCoinOfferKind;
  title: string;
  subtitle: string;
  costCoins: number;
  recipeId?: RecipeId;
  defId?: string;
  qty?: number;
  pots?: number;
}

/** 每日金币暗标行刷新价（最多刷 3 次金币 + 每日 1 次看广告免费刷新）。 */
export const SECRET_SHOP_REFRESH_COSTS = [300, 700, 1400] as const;
export const SECRET_SHOP_MAX_REFRESH = SECRET_SHOP_REFRESH_COSTS.length;

/** 通宝兑珍阁常驻兑换目录（拉长中后期收集纵深，保证御膳与秘境食材珍稀感）。 */
export const SECRET_COIN_CATALOG: readonly SecretCoinOffer[] = [
  {
    id: 'coin_recipe_morel_chicken',
    kind: 'secret_recipe',
    title: '菜谱·羊肚菌炖鸡',
    subtitle: '灶台 Lv.10 · 食效：下趟秘境迷雾全开',
    costCoins: 60,
    recipeId: 'morel_chicken',
  },
  {
    id: 'coin_recipe_abalone_pork',
    kind: 'secret_recipe',
    title: '菜谱·鲍鱼红烧肉',
    subtitle: '灶台 Lv.11 · 食效：下趟进场不收钱',
    costCoins: 80,
    recipeId: 'abalone_pork',
  },
  {
    id: 'coin_recipe_truffle_wagyu',
    kind: 'secret_recipe',
    title: '菜谱·黑松露和牛粒',
    subtitle: '灶台 Lv.12 · 食效：下一锅熟练度 ×2',
    costCoins: 110,
    recipeId: 'truffle_wagyu',
  },
  {
    id: 'coin_recipe_scallion_sea_cucumber',
    kind: 'secret_recipe',
    title: '菜谱·葱烧海参',
    subtitle: '灶台 Lv.12 · 食效：下一锅经验 ×1.5',
    costCoins: 120,
    recipeId: 'scallion_sea_cucumber',
  },
  {
    id: 'coin_recipe_garlic_lobster',
    kind: 'secret_recipe',
    title: '菜谱·蒜蓉开背龙虾',
    subtitle: '灶台 Lv.13 · 食效：下一锅出两份',
    costCoins: 150,
    recipeId: 'garlic_lobster',
  },
  {
    id: 'coin_recipe_buddha_jumps',
    kind: 'secret_recipe',
    title: '菜谱·佛跳墙',
    subtitle: '灶台 Lv.14 · 御膳镇席 · 售价 ×1.5',
    costCoins: 200,
    recipeId: 'buddha_jumps',
  },
  {
    id: 'coin_food_morel',
    kind: 'secret_food',
    title: '羊肚菌 ×1',
    subtitle: '秘境珍品山菌，炖鸡提鲜',
    costCoins: 24,
    defId: 'morel',
    qty: 1,
  },
  {
    id: 'coin_food_abalone',
    kind: 'secret_food',
    title: '鲜鲍鱼 ×1',
    subtitle: '秘境珍品海鲜，红烧佛跳墙必备',
    costCoins: 28,
    defId: 'abalone',
    qty: 1,
  },
  {
    id: 'coin_food_truffle',
    kind: 'secret_food',
    title: '黑松露 ×1',
    subtitle: '古集珍品黑金，配和牛一绝',
    costCoins: 36,
    defId: 'truffle',
    qty: 1,
  },
  {
    id: 'coin_food_sea_cucumber',
    kind: 'secret_food',
    title: '海参 ×1',
    subtitle: '古集珍品黑参，葱烧与佛跳墙主料',
    costCoins: 40,
    defId: 'sea_cucumber',
    qty: 1,
  },
  {
    id: 'coin_food_wagyu',
    kind: 'secret_food',
    title: '雪花和牛 ×1',
    subtitle: '古集极品肉案头牌 · 占 3×2 格',
    costCoins: 48,
    defId: 'wagyu',
    qty: 1,
  },
  {
    id: 'coin_food_lobster',
    kind: 'secret_food',
    title: '锦绣龙虾 ×1',
    subtitle: '古集极品海味头牌 · 占 3×2 格',
    costCoins: 55,
    defId: 'lobster',
    qty: 1,
  },
  {
    id: 'coin_mastery_scroll',
    kind: 'mastery_scroll',
    title: '御厨火候秘籍',
    subtitle: '未满金勺菜谱熟练度直接 +5 锅',
    costCoins: 40,
    pots: 5,
  },
  {
    id: 'coin_recipe_tickets',
    kind: 'recipe_ticket',
    title: '秘传菜谱券 ×2',
    subtitle: '可前往菜谱盲盒机开箱',
    costCoins: 45,
    qty: 2,
  },
];

const GOLD_FOOD_PRICING: Record<SecretItemId, { qty: number; cost: number }> = {
  morel: { qty: 1, cost: 950 },
  abalone: { qty: 1, cost: 1150 },
  truffle: { qty: 1, cost: 1450 },
  sea_cucumber: { qty: 1, cost: 1580 },
  wagyu: { qty: 1, cost: 1780 },
  lobster: { qty: 1, cost: 1980 },
};

function hashSeed(str: string, salt = 0): number {
  let h = (0x811C9DC5 ^ salt) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function buildDailySecretGoldOffers(date: string, refreshes: number): SecretGoldOffer[] {
  const rng = mulberry32(hashSeed(`${date}#${refreshes}`, 0x5EC7E7));
  const pool = [...SECRET_ITEM_LIST];
  const firstPool: SecretItemId[] = ['morel', 'abalone', 'truffle', 'sea_cucumber'];
  const f1 = rngPick(rng, firstPool);
  const f2Pool = pool.filter((id) => id !== f1 && (id === 'truffle' || id === 'sea_cucumber' || id === 'wagyu' || id === 'lobster'));
  const f2 = rngPick(rng, f2Pool.length ? f2Pool : pool.filter((id) => id !== f1));

  const p1 = GOLD_FOOD_PRICING[f1];
  const p2 = GOLD_FOOD_PRICING[f2];
  const slot4Ticket = rng() < 0.52;

  return [
    {
      id: `g0_${date}_${refreshes}_${f1}`,
      kind: 'secret_food',
      title: `${getItem(f1).name} ×${p1.qty}`,
      subtitle: '暗标直供秘境珍味，立入冰箱',
      costGold: p1.cost,
      defId: f1,
      qty: p1.qty,
      purchased: false,
    },
    {
      id: `g1_${date}_${refreshes}_${f2}`,
      kind: 'secret_food',
      title: `${getItem(f2).name} ×${p2.qty}`,
      subtitle: '古集稀缺镇摊货，售完即止',
      costGold: p2.cost,
      defId: f2,
      qty: p2.qty,
      purchased: false,
    },
    {
      id: `g2_${date}_${refreshes}_scroll`,
      kind: 'mastery_scroll',
      title: '御厨火候秘籍',
      subtitle: '任一未满金勺菜谱熟练度 +5 锅',
      costGold: 1800,
      pots: 5,
      purchased: false,
    },
    slot4Ticket
      ? {
        id: `g3_${date}_${refreshes}_ticket`,
        kind: 'recipe_ticket',
        title: '私房菜谱券 ×2',
        subtitle: '省去攒券，直接去盲盒机开箱',
        costGold: 1400,
        qty: 2,
        purchased: false,
      }
      : {
        id: `g3_${date}_${refreshes}_chest`,
        kind: 'secret_chest',
        title: '古集暗标珍匣',
        subtitle: '随机开出 1 份秘境珍稀食材 + 4 通宝',
        costGold: 1350,
        qty: 1,
        purchased: false,
      },
  ];
}

export function migrateSecretShop(raw: unknown): SecretShopState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Partial<SecretShopState>;
  if (typeof rec.date !== 'string' || !rec.date || !Array.isArray(rec.offers)) return undefined;
  const refreshes = typeof rec.refreshes === 'number' && Number.isFinite(rec.refreshes)
    ? Math.max(0, Math.min(SECRET_SHOP_MAX_REFRESH + 2, Math.floor(rec.refreshes)))
    : 0;
  const offers: SecretGoldOffer[] = [];
  for (const row of rec.offers) {
    if (!row || typeof row !== 'object') continue;
    const o = row as Partial<SecretGoldOffer>;
    if (typeof o.id !== 'string' || typeof o.title !== 'string' || typeof o.costGold !== 'number') continue;
    if (
      o.kind !== 'secret_food'
      && o.kind !== 'recipe_ticket'
      && o.kind !== 'mastery_scroll'
      && o.kind !== 'secret_chest'
    ) continue;
    offers.push({
      id: o.id,
      kind: o.kind,
      title: o.title,
      subtitle: typeof o.subtitle === 'string' ? o.subtitle : '',
      costGold: Math.max(1, Math.floor(o.costGold)),
      defId: typeof o.defId === 'string' ? o.defId : undefined,
      qty: typeof o.qty === 'number' && Number.isFinite(o.qty) ? Math.max(1, Math.floor(o.qty)) : undefined,
      pots: typeof o.pots === 'number' && Number.isFinite(o.pots) ? Math.max(1, Math.floor(o.pots)) : undefined,
      purchased: o.purchased === true,
    });
  }
  if (!offers.length) return undefined;
  return { date: rec.date, refreshes, offers };
}

export function ensureSecretShop(save: KitchenSave, now = Date.now()): KitchenSave {
  const date = todayKey(now);
  if (save.secretShop && sameDayKey(save.secretShop.date, date) && save.secretShop.offers.length > 0) {
    return save;
  }
  return {
    ...save,
    secretShop: {
      date,
      refreshes: 0,
      offers: buildDailySecretGoldOffers(date, 0),
    },
  };
}

export function secretShopRefreshCost(shop?: SecretShopState): number | null {
  const used = Math.max(0, Math.floor(shop?.refreshes ?? 0));
  if (used >= SECRET_SHOP_REFRESH_COSTS.length) return null;
  return SECRET_SHOP_REFRESH_COSTS[used];
}

export function refreshSecretGoldShop(
  save: KitchenSave,
  now = Date.now(),
): { save: KitchenSave; cost: number; error?: string } {
  const ensured = ensureSecretShop(save, now);
  const shop = ensured.secretShop!;
  const cost = secretShopRefreshCost(shop);
  if (cost === null) {
    return { save: ensured, cost: 0, error: '今日金币换货次数已用完，明日再来' };
  }
  if (ensured.money < cost) {
    return { save: ensured, cost, error: `差 ${cost - ensured.money} 金币` };
  }
  const nextRefreshes = shop.refreshes + 1;
  return {
    save: {
      ...ensured,
      money: ensured.money - cost,
      secretShop: {
        date: shop.date,
        refreshes: nextRefreshes,
        offers: buildDailySecretGoldOffers(shop.date, nextRefreshes),
      },
    },
    cost,
  };
}

/** 看广告免费换一批暗标货架（每日限 3 次，每次刷新均切换全新货架批次）。 */
export function refreshSecretGoldShopByAd(
  save: KitchenSave,
  now = Date.now(),
): { save: KitchenSave; error?: string } {
  const ensured = ensureSecretShop(save, now);
  if (!canUseDailyAd(ensured, 'secret_shop_refresh', now)) {
    return { save: ensured, error: '今日免费广告换货已用完' };
  }
  const shop = ensured.secretShop!;
  const nextRefresh = shop.refreshes + 1;
  const salt = nextRefresh + 101;
  const marked = markDailyAdUsed(ensured, 'secret_shop_refresh', now);
  return {
    save: {
      ...marked,
      secretShop: {
        date: shop.date,
        refreshes: nextRefresh,
        offers: buildDailySecretGoldOffers(shop.date, salt),
      },
    },
  };
}

export function eligibleMasteryScrollRecipes(save: KitchenSave): RecipeDef[] {
  const view = recipeUnlockView(save);
  return RECIPES
    .filter((r) => {
      if (!isRecipeUnlocked(view, r.id)) return false;
      const cooked = recipeTotalCooked(save, r.id);
      const goldNeed = recipeMasteryNeeds(r.rarity)[2];
      return cooked < goldNeed;
    })
    .sort((a, b) => {
      const ra = rarityRank(a.rarity);
      const rb = rarityRank(b.rarity);
      if (ra !== rb) return rb - ra;
      const leftA = recipeMasteryNeeds(a.rarity)[2] - recipeTotalCooked(save, a.id);
      const leftB = recipeMasteryNeeds(b.rarity)[2] - recipeTotalCooked(save, b.id);
      return leftA - leftB;
    });
}

export function applyMasteryScrollToRecipe(
  save: KitchenSave,
  pots: number,
  targetRecipeId?: RecipeId,
): {
  save: KitchenSave;
  recipeId?: RecipeId;
  recipeName?: string;
  afterCooked: number;
  bonusTickets: number;
  fallbackGold: number;
} {
  const candidates = eligibleMasteryScrollRecipes(save);
  const chosen = (targetRecipeId && candidates.find((r) => r.id === targetRecipeId))
    ?? candidates[0];
  if (!chosen) {
    return {
      save: { ...save, recipeTickets: save.recipeTickets + 2, money: save.money + 120 },
      afterCooked: 0,
      bonusTickets: 2,
      fallbackGold: 120,
    };
  }
  const prev = recipeTotalCooked(save, chosen.id);
  const after = prev + Math.max(1, Math.floor(pots));
  const counts = { ...(save.recipeCookCounts ?? {}), [chosen.id]: after };
  const cookedList = save.recipesCooked.includes(chosen.id)
    ? save.recipesCooked
    : [...save.recipesCooked, chosen.id];
  const claimed = save.recipeMasteryClaimed ?? [];
  const goldNeed = recipeMasteryNeeds(chosen.rarity)[2];
  const hitGold = prev < goldNeed && after >= goldNeed && !claimed.includes(chosen.id);
  return {
    save: {
      ...save,
      recipeCookCounts: counts,
      recipesCooked: cookedList,
      recipeTickets: save.recipeTickets + (hitGold ? 1 : 0),
      recipeMasteryClaimed: hitGold ? [...claimed, chosen.id] : claimed,
    },
    recipeId: chosen.id,
    recipeName: chosen.name,
    afterCooked: after,
    bonusTickets: hitGold ? 1 : 0,
    fallbackGold: 0,
  };
}

export interface SecretShopBuyResult {
  save: KitchenSave;
  toast: string;
  error?: string;
  recipeUnlock?: RecipeId;
  gainedFoods?: Array<{ defId: string; name: string; qty: number; folded: boolean; foldGold: number }>;
  masteryRecipeId?: RecipeId;
  bonusTickets?: number;
}

export function buySecretGoldOffer(
  save: KitchenSave,
  offerId: string,
  now = Date.now(),
  targetRecipeId?: RecipeId,
): SecretShopBuyResult {
  const ensured = ensureSecretShop(save, now);
  const shop = ensured.secretShop!;
  const offer = shop.offers.find((o) => o.id === offerId);
  if (!offer) return { save: ensured, toast: '', error: '这件暗标货已经撤摊了' };
  if (offer.purchased) return { save: ensured, toast: '', error: '这格今日已拍下，刷新货架可看新货' };
  if (ensured.money < offer.costGold) {
    return { save: ensured, toast: '', error: `差 ${offer.costGold - ensured.money} 金币` };
  }

  let next: KitchenSave = {
    ...ensured,
    money: ensured.money - offer.costGold,
    secretShop: {
      ...shop,
      offers: shop.offers.map((o) => (o.id === offer.id ? { ...o, purchased: true } : o)),
    },
  };

  if (offer.kind === 'secret_food' && offer.defId) {
    const qty = offer.qty ?? 1;
    const name = getItem(offer.defId).name;
    const sell = sellPrice(offer.defId, 'common', true);
    const batch: ExtractedItem[] = Array.from({ length: qty }, () => ({
      uid: nextUid('f'),
      defId: offer.defId!,
      name,
      quality: 'common',
      inspected: true,
      sell,
      freshness: initialFreshness('common'),
    }));
    if (!fridgeCanFit(ensured, batch)) {
      return { save: ensured, toast: '', error: '厨房冰箱已满，请先回小厨清理空位再拍下！' };
    }
    next = ingestExtract(next, batch);
    return {
      save: next,
      toast: `拍下秘境珍味：${name}×${qty}，已存入冰箱！`,
      gainedFoods: [{ defId: offer.defId, name, qty, folded: false, foldGold: 0 }],
    };
  }

  if (offer.kind === 'recipe_ticket') {
    const qty = offer.qty ?? 2;
    next = { ...next, recipeTickets: next.recipeTickets + qty };
    return {
      save: next,
      toast: `拍下私房菜谱券 ×${qty}！`,
      bonusTickets: qty,
    };
  }

  if (offer.kind === 'mastery_scroll') {
    const applied = applyMasteryScrollToRecipe(next, offer.pots ?? 5, targetRecipeId);
    const toast = applied.recipeName
      ? `研读《御厨火候秘籍》：「${applied.recipeName}」熟练度 +${offer.pots ?? 5} 锅${applied.bonusTickets > 0 ? '（晋升金勺送菜谱券×1！）' : ''}`
      : `所有菜谱皆已金勺！折赠菜谱券 ×${applied.bonusTickets} + ${applied.fallbackGold} 金`;
    return {
      save: applied.save,
      toast,
      masteryRecipeId: applied.recipeId,
      bonusTickets: applied.bonusTickets,
    };
  }

  // secret_chest: 1 random secret ingredient + 4 古集通宝
  const rng = mulberry32((now ^ hashSeed(offer.id, 0xC4E57)) >>> 0);
  const fid = rngPick(rng, [...SECRET_ITEM_LIST]);
  const name = getItem(fid).name;
  const chestBatch: ExtractedItem[] = [{
    uid: nextUid('f'),
    defId: fid,
    name,
    quality: 'common',
    inspected: true,
    sell: sellPrice(fid, 'common', true),
    freshness: initialFreshness('common'),
  }];
  if (!fridgeCanFit(ensured, chestBatch)) {
    return { save: ensured, toast: '', error: '厨房冰箱已满，请先回小厨清理空位再开珍匣！' };
  }
  next = ingestExtract(next, chestBatch);
  next = { ...next, secretCoins: (next.secretCoins ?? 0) + 4 };
  return {
    save: next,
    toast: `开启古集暗标珍匣：获 ${name}×1（已入冰箱）+ 4 通宝！`,
    gainedFoods: [{ defId: fid, name, qty: 1, folded: false, foldGold: 0 }],
  };
}

export function buySecretCoinOffer(
  save: KitchenSave,
  catalogId: string,
  targetRecipeId?: RecipeId,
): SecretShopBuyResult {
  const item = SECRET_COIN_CATALOG.find((c) => c.id === catalogId);
  if (!item) return { save, toast: '', error: '柜台里没有这件珍品' };
  const coins = Math.max(0, Math.floor(save.secretCoins ?? 0));
  if (item.kind === 'secret_recipe' && item.recipeId) {
    if (isRecipeUnlocked(recipeUnlockView(save), item.recipeId)) {
      return { save, toast: '', error: '这道御膳菜谱已经收录啦' };
    }
  }
  if (coins < item.costCoins) {
    return { save, toast: '', error: `古集通宝不足（差 ${item.costCoins - coins} 枚）` };
  }

  let next: KitchenSave = { ...save, secretCoins: coins - item.costCoins };

  if (item.kind === 'secret_recipe' && item.recipeId) {
    const rec = recipeById(item.recipeId);
    next = {
      ...next,
      recipesFound: next.recipesFound.includes(item.recipeId)
        ? next.recipesFound
        : [...next.recipesFound, item.recipeId],
    };
    const needStove = recipeMinStoveLv(item.recipeId);
    return {
      save: next,
      recipeUnlock: item.recipeId,
      toast: `兑换秘传御膳「${rec?.name ?? item.title}」（Lv.${needStove} 灶台可开火）！`,
    };
  }

  if (item.kind === 'secret_food' && item.defId) {
    const qty = item.qty ?? 1;
    const name = getItem(item.defId).name;
    const sell = sellPrice(item.defId, 'common', true);
    const batch: ExtractedItem[] = Array.from({ length: qty }, () => ({
      uid: nextUid('f'),
      defId: item.defId!,
      name,
      quality: 'common',
      inspected: true,
      sell,
      freshness: initialFreshness('common'),
    }));
    if (!fridgeCanFit(save, batch)) {
      return { save, toast: '', error: '厨房冰箱已满，请先回小厨清理空位再兑换！' };
    }
    next = ingestExtract(next, batch);
    return {
      save: next,
      toast: `兑换成功：${name}×${qty} 已存入冰箱！`,
      gainedFoods: [{ defId: item.defId, name, qty, folded: false, foldGold: 0 }],
    };
  }

  if (item.kind === 'recipe_ticket') {
    const qty = item.qty ?? 2;
    next = { ...next, recipeTickets: next.recipeTickets + qty };
    return {
      save: next,
      toast: `兑换成功：秘传菜谱券 ×${qty}！`,
      bonusTickets: qty,
    };
  }

  const applied = applyMasteryScrollToRecipe(next, item.pots ?? 5, targetRecipeId);
  const toast = applied.recipeName
    ? `兑换《御厨火候秘籍》：「${applied.recipeName}」熟练度 +${item.pots ?? 5} 锅${applied.bonusTickets > 0 ? '（晋升金勺送菜谱券×1！）' : ''}`
    : `所有菜谱皆已金勺！折赠菜谱券 ×${applied.bonusTickets} + ${applied.fallbackGold} 金`;
  return {
    save: applied.save,
    toast,
    masteryRecipeId: applied.recipeId,
    bonusTickets: applied.bonusTickets,
  };
}

export function unownedSecretRecipes(save: Pick<KitchenSave, 'recipesFound'>): RecipeId[] {
  return SECRET_RECIPE_IDS.filter((id) => !save.recipesFound.includes(id));
}

export function secretFoodEstimatedGold(defId: string, qty = 1): number {
  return sellPrice(defId, 'common', true) * Math.max(1, Math.floor(qty));
}
