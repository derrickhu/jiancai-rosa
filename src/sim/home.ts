/**
 * 烟火家园 — 核心纯模拟逻辑（零 PIXI 依赖，全纯函数可单测）
 *
 * 规则：
 * - 厨艺 Lv.10 解锁，免费获得固定双层「橡树小屋」毛坯空屋；
 * - 专属货币「暖居币」：每日限兑 3 次金币换取（500→30 / 1200→45 / 2500→65），预留通用入账口；
 * - 纯审美装修，零星级零数值负担；
 * - 每日从 50 件总池随机上架 3 件可购买家具，单次限购 1 件；买过不剔除池子，可多次复购并同时摆多件；
 * - 每日可看激励视频广告免费刷新 1 次（避开刚展示的 3 件，并重置 3 格限购）。
 */
import {
  DEFAULT_HOME_HOUSE_ID,
  HOME_FURN_CATALOG,
  HOME_FURN_MAP,
  HOME_HOUSE_MAP,
  getHomeFurn,
  getHomeHouse,
  homeNextFacing,
  type HomeFacing4,
} from './homeCatalog';
import {
  canUseDailyAd,
  cookLevel,
  markDailyAdUsed,
  sameDayKey,
  todayKey,
  type KitchenSave,
} from './kitchen';
import { mulberry32, rngPick } from './rng';

export const HOME_UNLOCK_LEVEL = 10;
export const HOME_DAILY_SHOP_SLOTS = 3;
export const HOME_PLACEMENT_SCALE_MIN = 0.35;
export const HOME_PLACEMENT_SCALE_MAX = 2.6;

export interface HomeExchangeTier {
  goldCost: number;
  homeCoins: number;
}

/** 每日限次金币兑换「暖居币」阶梯（兼顾 Lv.10 起步与后期金币回收）。 */
export const HOME_EXCHANGE_TIERS: readonly HomeExchangeTier[] = [
  { goldCost: 500, homeCoins: 30 },
  { goldCost: 1200, homeCoins: 45 },
  { goldCost: 2500, homeCoins: 65 },
] as const;

export type HomeTimeMode = 'day' | 'night';

export interface HomePlacement {
  instanceId: string;
  furnId: string;
  x: number;
  y: number;
  scale: number;
  flipped: boolean;
  facing?: HomeFacing4;
  interactionState?: string;
  zLayer?: number;
}

export interface HomeRoomData {
  placements: HomePlacement[];
}

export interface HomeDailyOffer {
  furnId: string;
  price: number;
  purchased: boolean;
}

export interface HomeDailyShop {
  date: string;
  refreshCount: number;
  offers: HomeDailyOffer[];
}

export interface HomeSave {
  visited: boolean;
  coins: number;
  unlockedHouses: string[];
  activeHouseId: string;
  owned: Record<string, number>;
  rooms: Record<string, HomeRoomData>;
  timeMode: HomeTimeMode;
  exchangeDate: string;
  exchangeCount: number;
  dailyShop?: HomeDailyShop;
  lastShopSeenDate?: string;
  nextInstanceSeq?: number;
}

function hashStr(s: string, salt = 0): number {
  let h = (0x811C9DC5 ^ salt) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function clampHomePlacementScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.max(HOME_PLACEMENT_SCALE_MIN, Math.min(HOME_PLACEMENT_SCALE_MAX, Math.round(scale * 100) / 100));
}

export function homeUnlocked(save: Pick<KitchenSave, 'level'>): boolean {
  return cookLevel(save as KitchenSave) >= HOME_UNLOCK_LEVEL;
}

const _validatedHomeRefs = new WeakSet<HomeSave>();

function markHomeValidated(home: HomeSave): HomeSave {
  _validatedHomeRefs.add(home);
  return home;
}

export function defaultHomeSave(): HomeSave {
  return markHomeValidated({
    visited: false,
    coins: 0,
    unlockedHouses: [DEFAULT_HOME_HOUSE_ID],
    activeHouseId: DEFAULT_HOME_HOUSE_ID,
    owned: {},
    rooms: { [DEFAULT_HOME_HOUSE_ID]: { placements: [] } },
    timeMode: 'day',
    exchangeDate: '',
    exchangeCount: 0,
    dailyShop: undefined,
    lastShopSeenDate: '',
    nextInstanceSeq: 1,
  });
}

export function migrateHomeSave(raw: unknown): HomeSave {
  const base = defaultHomeSave();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;

  const unlockedHouses: string[] = [];
  if (Array.isArray(r.unlockedHouses)) {
    for (const h of r.unlockedHouses) {
      if (typeof h === 'string' && HOME_HOUSE_MAP.has(h) && !unlockedHouses.includes(h)) {
        unlockedHouses.push(h);
      }
    }
  }
  if (!unlockedHouses.includes(DEFAULT_HOME_HOUSE_ID)) {
    unlockedHouses.unshift(DEFAULT_HOME_HOUSE_ID);
  }
  const activeHouseId = typeof r.activeHouseId === 'string' && unlockedHouses.includes(r.activeHouseId)
    ? r.activeHouseId
    : DEFAULT_HOME_HOUSE_ID;

  const owned: Record<string, number> = {};
  if (r.owned && typeof r.owned === 'object') {
    for (const [k, v] of Object.entries(r.owned as Record<string, unknown>)) {
      if (HOME_FURN_MAP.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        owned[k] = Math.floor(v);
      }
    }
  }

  let maxSeq = typeof r.nextInstanceSeq === 'number' && Number.isFinite(r.nextInstanceSeq)
    ? Math.max(1, Math.floor(r.nextInstanceSeq))
    : 1;

  const rooms: Record<string, HomeRoomData> = {};
  if (r.rooms && typeof r.rooms === 'object') {
    for (const [hid, roomRaw] of Object.entries(r.rooms as Record<string, unknown>)) {
      if (!HOME_HOUSE_MAP.has(hid) || !roomRaw || typeof roomRaw !== 'object') continue;
      const arr = Array.isArray((roomRaw as Record<string, unknown>).placements)
        ? (roomRaw as Record<string, unknown>).placements as unknown[]
        : [];
      const placements: HomePlacement[] = [];
      for (const item of arr) {
        if (!item || typeof item !== 'object') continue;
        const p = item as Record<string, unknown>;
        const furnId = typeof p.furnId === 'string' && HOME_FURN_MAP.has(p.furnId) ? p.furnId : null;
        if (!furnId) continue;
        const instanceId = typeof p.instanceId === 'string' && p.instanceId
          ? p.instanceId
          : `hf_${maxSeq++}`;
        const facing = p.facing === 'front_right' || p.facing === 'back_right'
          || p.facing === 'back_left' || p.facing === 'front_left'
          ? p.facing
          : undefined;
        placements.push({
          instanceId,
          furnId,
          x: typeof p.x === 'number' && Number.isFinite(p.x) ? p.x : 0,
          y: typeof p.y === 'number' && Number.isFinite(p.y) ? p.y : 140,
          scale: clampHomePlacementScale(typeof p.scale === 'number' ? p.scale : (getHomeFurn(furnId)?.defaultScale ?? 1)),
          flipped: !!p.flipped,
          facing,
          interactionState: typeof p.interactionState === 'string' ? p.interactionState : undefined,
          zLayer: typeof p.zLayer === 'number' && Number.isFinite(p.zLayer) ? Math.floor(p.zLayer) : 0,
        });
      }
      rooms[hid] = { placements };
    }
  }
  for (const hid of unlockedHouses) {
    if (!rooms[hid]) rooms[hid] = { placements: [] };
  }

  let dailyShop: HomeDailyShop | undefined;
  if (r.dailyShop && typeof r.dailyShop === 'object') {
    const ds = r.dailyShop as Record<string, unknown>;
    if (typeof ds.date === 'string' && Array.isArray(ds.offers)) {
      const offers: HomeDailyOffer[] = [];
      for (const o of ds.offers) {
        if (!o || typeof o !== 'object') continue;
        const oo = o as Record<string, unknown>;
        const fid = typeof oo.furnId === 'string' ? oo.furnId : '';
        const def = getHomeFurn(fid);
        if (!def) continue;
        offers.push({
          furnId: def.id,
          price: def.price,
          purchased: !!oo.purchased,
        });
      }
      if (offers.length === HOME_DAILY_SHOP_SLOTS) {
        dailyShop = {
          date: ds.date,
          refreshCount: typeof ds.refreshCount === 'number' && Number.isFinite(ds.refreshCount)
            ? Math.max(0, Math.floor(ds.refreshCount))
            : 0,
          offers,
        };
      }
    }
  }

  return markHomeValidated({
    visited: !!r.visited,
    coins: typeof r.coins === 'number' && Number.isFinite(r.coins) ? Math.max(0, Math.floor(r.coins)) : 0,
    unlockedHouses,
    activeHouseId,
    owned,
    rooms,
    timeMode: r.timeMode === 'night' ? 'night' : 'day',
    exchangeDate: typeof r.exchangeDate === 'string' ? r.exchangeDate : '',
    exchangeCount: typeof r.exchangeCount === 'number' && Number.isFinite(r.exchangeCount)
      ? Math.max(0, Math.floor(r.exchangeCount))
      : 0,
    dailyShop,
    lastShopSeenDate: typeof r.lastShopSeenDate === 'string' ? r.lastShopSeenDate : '',
    nextInstanceSeq: maxSeq,
  });
}

/**
 * 从 50 件总池中每日确定性随机抽取 3 件可购家具：
 * - 槽位 0：小件/花盆/公仔/地毯（亲民好入手）
 * - 槽位 1：沙发/座椅/桌柜/软床（房间骨架）
 * - 槽位 2：夜光灯炉/飘窗/精选全池（氛围惊喜）
 * - 3 件互不重复，且广告刷新时优先避开刚展示过的 3 件；买过不踢出总池，支持跨日/刷新无限复购！
 */
export function rollDailyHomeShop(
  date: string,
  refreshCount: number,
  excludeIds: readonly string[] = [],
  salt = 0,
): HomeDailyShop {
  const rng = mulberry32(hashStr(`${date}#${refreshCount}#${salt}`, 0x40AE50));
  const pickedIds = new Set<string>();
  const excluded = new Set(excludeIds);

  const pickFrom = (pred: (f: typeof HOME_FURN_CATALOG[number]) => boolean): typeof HOME_FURN_CATALOG[number] => {
    const strict = HOME_FURN_CATALOG.filter((f) => pred(f) && !pickedIds.has(f.id) && !excluded.has(f.id));
    if (strict.length > 0) return rngPick(rng, strict);
    const relaxed = HOME_FURN_CATALOG.filter((f) => pred(f) && !pickedIds.has(f.id));
    if (relaxed.length > 0) return rngPick(rng, relaxed);
    const anyLeft = HOME_FURN_CATALOG.filter((f) => !pickedIds.has(f.id));
    return rngPick(rng, anyLeft.length > 0 ? anyLeft : [...HOME_FURN_CATALOG]);
  };

  const slot0 = pickFrom((f) => f.shopPool === 'small');
  pickedIds.add(slot0.id);
  const slot1 = pickFrom((f) => f.shopPool === 'main');
  pickedIds.add(slot1.id);
  const slot2 = pickFrom((f) => f.shopPool === 'feature' || !!f.light);
  pickedIds.add(slot2.id);

  return {
    date,
    refreshCount,
    offers: [slot0, slot1, slot2].map((f) => ({
      furnId: f.id,
      price: f.price,
      purchased: false,
    })),
  };
}

/** 保证 home 状态已初始化且每日兑换次数、每日 3 件家居铺已按本地日期对齐（已校验对象走 O(1) 零拷贝快路径）。 */
export function ensureHomeState(save: KitchenSave, now = Date.now()): KitchenSave {
  const today = todayKey(now);
  if (save.home && _validatedHomeRefs.has(save.home)) {
    const h = save.home;
    if (sameDayKey(h.exchangeDate, today) && h.dailyShop && sameDayKey(h.dailyShop.date, today)) {
      return save;
    }
  }
  const prev = save.home
    ? (_validatedHomeRefs.has(save.home) ? save.home : migrateHomeSave(save.home))
    : defaultHomeSave();
  let changed = !save.home;
  let next = prev;

  if (!sameDayKey(next.exchangeDate, today)) {
    next = markHomeValidated({ ...next, exchangeDate: today, exchangeCount: 0 });
    changed = true;
  }
  if (!next.dailyShop || !sameDayKey(next.dailyShop.date, today)) {
    next = markHomeValidated({ ...next, dailyShop: rollDailyHomeShop(today, 0) });
    changed = true;
  }

  return changed ? { ...save, home: next } : save;
}

export function getHomeSave(save: KitchenSave, now = Date.now()): HomeSave {
  return ensureHomeState(save, now).home!;
}

/** 通用「暖居币」入账接口（预留给后续任务/活动/秘境等新获取渠道）。 */
export function addHomeCoins(save: KitchenSave, amount: number, now = Date.now()): KitchenSave {
  const add = Math.max(0, Math.floor(amount));
  if (add <= 0) return save;
  const s = ensureHomeState(save, now);
  const home = s.home!;
  return {
    ...s,
    home: { ...home, coins: home.coins + add },
  };
}

export function homeExchangeRemaining(save: KitchenSave, now = Date.now()): number {
  const home = getHomeSave(save, now);
  return Math.max(0, HOME_EXCHANGE_TIERS.length - home.exchangeCount);
}

export function nextHomeExchangeTier(save: KitchenSave, now = Date.now()): HomeExchangeTier | null {
  const home = getHomeSave(save, now);
  if (home.exchangeCount >= HOME_EXCHANGE_TIERS.length) return null;
  return HOME_EXCHANGE_TIERS[home.exchangeCount] ?? null;
}

/** 每日限次金币兑换「暖居币」。 */
export function exchangeGoldForHomeCoins(
  save: KitchenSave,
  now = Date.now(),
): { save: KitchenSave; goldSpent: number; coinsGained: number; error?: string } {
  if (!homeUnlocked(save)) {
    return { save, goldSpent: 0, coinsGained: 0, error: `厨艺 ${HOME_UNLOCK_LEVEL} 级解锁家园` };
  }
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const tier = nextHomeExchangeTier(s, now);
  if (!tier) {
    return { save: s, goldSpent: 0, coinsGained: 0, error: '今日金币兑换次数已用完，明日再来' };
  }
  if (s.money < tier.goldCost) {
    return { save: s, goldSpent: 0, coinsGained: 0, error: `金币不足，还差 ${tier.goldCost - s.money} 金币` };
  }
  return {
    save: {
      ...s,
      money: s.money - tier.goldCost,
      home: {
        ...home,
        coins: home.coins + tier.homeCoins,
        exchangeDate: todayKey(now),
        exchangeCount: home.exchangeCount + 1,
      },
    },
    goldSpent: tier.goldCost,
    coinsGained: tier.homeCoins,
  };
}

/** 购买今日随机 3 件商店中的第 slotIndex 件（当次限购 1 件，累加到 owned 仓库）。 */
export function buyDailyHomeFurn(
  save: KitchenSave,
  slotIndex: number,
  now = Date.now(),
): { save: KitchenSave; furnId?: string; cost: number; newOwnedCount: number; error?: string } {
  if (!homeUnlocked(save)) {
    return { save, cost: 0, newOwnedCount: 0, error: `厨艺 ${HOME_UNLOCK_LEVEL} 级解锁家园` };
  }
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const shop = home.dailyShop!;
  const offer = shop.offers[slotIndex];
  if (!offer) return { save: s, cost: 0, newOwnedCount: 0, error: '商品不存在' };
  if (offer.purchased) return { save: s, cost: 0, newOwnedCount: home.owned[offer.furnId] ?? 0, error: '本轮已购买过该家具' };
  if (home.coins < offer.price) {
    return { save: s, cost: offer.price, newOwnedCount: home.owned[offer.furnId] ?? 0, error: `暖居币不足，还差 ${offer.price - home.coins}` };
  }

  const nextOwnedCount = (home.owned[offer.furnId] ?? 0) + 1;
  const nextOffers = shop.offers.map((o, idx) => (idx === slotIndex ? { ...o, purchased: true } : o));
  return {
    save: {
      ...s,
      home: {
        ...home,
        coins: home.coins - offer.price,
        owned: { ...home.owned, [offer.furnId]: nextOwnedCount },
        dailyShop: { ...shop, offers: nextOffers },
      },
    },
    furnId: offer.furnId,
    cost: offer.price,
    newOwnedCount: nextOwnedCount,
  };
}

export function canRefreshHomeShopByAd(save: KitchenSave, now = Date.now()): boolean {
  return homeUnlocked(save) && canUseDailyAd(save, 'home_shop_refresh', now);
}

/** 每日看广告免费刷新 1 次今日 3 件可购买家具（避开旧 3 件并重置限购）。 */
export function refreshDailyHomeShopByAd(
  save: KitchenSave,
  now = Date.now(),
): { save: KitchenSave; error?: string } {
  if (!homeUnlocked(save)) return { save, error: `厨艺 ${HOME_UNLOCK_LEVEL} 级解锁家园` };
  if (!canUseDailyAd(save, 'home_shop_refresh', now)) {
    return { save, error: '今日看广告刷新次数已用完，明日 0 点上新' };
  }
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const prevShop = home.dailyShop!;
  const prevIds = prevShop.offers.map((o) => o.furnId);
  const nextShop = rollDailyHomeShop(todayKey(now), prevShop.refreshCount + 1, prevIds, now & 0xffff);
  const marked = markDailyAdUsed(s, 'home_shop_refresh', now);
  return {
    save: {
      ...marked,
      home: {
        ...home,
        dailyShop: nextShop,
      },
    },
  };
}

// ── 仓库与多件摆放查询 / 编辑操作 ────────────────────────────────────────────

export function homeOwnedCount(save: KitchenSave, furnId: string): number {
  return Math.max(0, Math.floor(save.home?.owned?.[furnId] ?? 0));
}

export function homeRoomPlacements(save: KitchenSave, houseId?: string): HomePlacement[] {
  const hid = houseId ?? save.home?.activeHouseId ?? DEFAULT_HOME_HOUSE_ID;
  return save.home?.rooms?.[hid]?.placements ?? [];
}

/** 统计某款家具在全部已解锁房屋中一共已摆放了几件（确保同款多件不会超摆）。 */
export function homePlacedCount(save: KitchenSave, furnId: string): number {
  const rooms = save.home?.rooms;
  if (!rooms) return 0;
  let total = 0;
  for (const room of Object.values(rooms)) {
    for (const p of room.placements) {
      if (p.furnId === furnId) total += 1;
    }
  }
  return total;
}

export function homeAvailableCount(save: KitchenSave, furnId: string): number {
  return Math.max(0, homeOwnedCount(save, furnId) - homePlacedCount(save, furnId));
}

export function homeTotalOwnedItems(save: KitchenSave): number {
  const owned = save.home?.owned;
  if (!owned) return 0;
  return Object.values(owned).reduce((sum, n) => sum + Math.max(0, Math.floor(n)), 0);
}

export function homeUniqueOwnedCount(save: KitchenSave): number {
  const owned = save.home?.owned;
  if (!owned) return 0;
  return Object.values(owned).filter((n) => n > 0).length;
}

function clampToHouseBounds(houseId: string, x: number, y: number): { x: number; y: number } {
  const b = getHomeHouse(houseId).bounds;
  return {
    x: Math.round(Math.max(b.minX, Math.min(b.maxX, x))),
    y: Math.round(Math.max(b.minY, Math.min(b.maxY, y))),
  };
}

export function addHomePlacement(
  save: KitchenSave,
  furnId: string,
  pos?: { x: number; y: number },
  now = Date.now(),
): { save: KitchenSave; placement?: HomePlacement; error?: string } {
  const def = getHomeFurn(furnId);
  if (!def) return { save, error: '未知家具' };
  const s = ensureHomeState(save, now);
  if (homeAvailableCount(s, furnId) <= 0) {
    return { save: s, error: '该家具已全部摆出' };
  }
  const home = s.home!;
  const hid = home.activeHouseId;
  const house = getHomeHouse(hid);
  const existing = home.rooms[hid]?.placements ?? [];
  const rawPos = pos ?? {
    x: house.defaultSpawn.x + ((existing.length % 5) - 2) * 28,
    y: house.defaultSpawn.y + (Math.floor(existing.length / 5) % 3) * 22,
  };
  const clamped = clampToHouseBounds(hid, rawPos.x, rawPos.y);
  const maxZ = existing.reduce((m, p) => Math.max(m, p.zLayer ?? 0), 0);
  const seq = (home.nextInstanceSeq ?? existing.length + 1);
  const placement: HomePlacement = {
    instanceId: `hf_${seq}`,
    furnId,
    x: clamped.x,
    y: clamped.y,
    scale: clampHomePlacementScale(def.defaultScale),
    flipped: false,
    facing: def.fourFacing ? 'front_right' : undefined,
    interactionState: def.interaction?.defaultState,
    zLayer: maxZ + 1,
  };
  return {
    save: {
      ...s,
      home: {
        ...home,
        nextInstanceSeq: seq + 1,
        rooms: {
          ...home.rooms,
          [hid]: { placements: [...existing, placement] },
        },
      },
    },
    placement,
  };
}

export function updateHomePlacement(
  save: KitchenSave,
  instanceId: string,
  patch: Partial<Pick<HomePlacement, 'x' | 'y' | 'scale' | 'flipped' | 'facing' | 'interactionState' | 'zLayer'>>,
  now = Date.now(),
): KitchenSave {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const hid = home.activeHouseId;
  const existing = home.rooms[hid]?.placements ?? [];
  let hit = false;
  const nextList = existing.map((p) => {
    if (p.instanceId !== instanceId) return p;
    hit = true;
    const pos = clampToHouseBounds(hid, patch.x ?? p.x, patch.y ?? p.y);
    return {
      ...p,
      ...patch,
      x: pos.x,
      y: pos.y,
      scale: patch.scale !== undefined ? clampHomePlacementScale(patch.scale) : p.scale,
    };
  });
  if (!hit) return s;
  return {
    ...s,
    home: {
      ...home,
      rooms: { ...home.rooms, [hid]: { placements: nextList } },
    },
  };
}

export function rotateHomePlacement(save: KitchenSave, instanceId: string, now = Date.now()): KitchenSave {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const existing = home.rooms[home.activeHouseId]?.placements ?? [];
  const target = existing.find((p) => p.instanceId === instanceId);
  if (!target) return s;
  const def = getHomeFurn(target.furnId);
  if (def?.fourFacing) {
    return updateHomePlacement(s, instanceId, { facing: homeNextFacing(target.facing) }, now);
  }
  return updateHomePlacement(s, instanceId, { flipped: !target.flipped }, now);
}

export function toggleHomePlacementInteraction(
  save: KitchenSave,
  instanceId: string,
  now = Date.now(),
): { save: KitchenSave; nextState?: string } {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const existing = home.rooms[home.activeHouseId]?.placements ?? [];
  const target = existing.find((p) => p.instanceId === instanceId);
  if (!target) return { save: s };
  const def = getHomeFurn(target.furnId);
  if (!def?.interaction) return { save: s };
  const cur = target.interactionState ?? def.interaction.defaultState;
  const [s0, s1] = def.interaction.states;
  const nextState = cur === s0 ? s1 : s0;
  return {
    save: updateHomePlacement(s, instanceId, { interactionState: nextState }, now),
    nextState,
  };
}

export function removeHomePlacement(save: KitchenSave, instanceId: string, now = Date.now()): KitchenSave {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const hid = home.activeHouseId;
  const existing = home.rooms[hid]?.placements ?? [];
  const nextList = existing.filter((p) => p.instanceId !== instanceId);
  if (nextList.length === existing.length) return s;
  return {
    ...s,
    home: {
      ...home,
      rooms: { ...home.rooms, [hid]: { placements: nextList } },
    },
  };
}

export function clearHomeRoomPlacements(save: KitchenSave, now = Date.now()): KitchenSave {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  const hid = home.activeHouseId;
  return {
    ...s,
    home: {
      ...home,
      rooms: { ...home.rooms, [hid]: { placements: [] } },
    },
  };
}

export function setHomeTimeMode(save: KitchenSave, mode: HomeTimeMode, now = Date.now()): KitchenSave {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  if (home.timeMode === mode) return s;
  return {
    ...s,
    home: { ...home, timeMode: mode },
  };
}

export function switchHomeHouse(save: KitchenSave, houseId: string, now = Date.now()): KitchenSave {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  if (!home.unlockedHouses.includes(houseId) || home.activeHouseId === houseId) return s;
  const rooms = home.rooms[houseId]
    ? home.rooms
    : { ...home.rooms, [houseId]: { placements: [] } };
  return {
    ...s,
    home: { ...home, activeHouseId: houseId, rooms },
  };
}

export function markHomeVisited(save: KitchenSave, now = Date.now()): KitchenSave {
  const s = ensureHomeState(save, now);
  const home = s.home!;
  if (home.visited) return s;
  return { ...s, home: { ...home, visited: true } };
}

export function markHomeShopSeen(save: KitchenSave, now = Date.now()): KitchenSave {
  const today = todayKey(now);
  const s = ensureHomeState(save, now);
  const home = s.home!;
  if (sameDayKey(home.lastShopSeenDate, today)) return s;
  return { ...s, home: { ...home, lastShopSeenDate: today } };
}

/** 首页「家园」红点判定：满 10 级后首次未进过，或今日尚未看过每日 3 件家居铺。 */
export function homeEntryBadgeText(save: KitchenSave, now = Date.now()): string | undefined {
  if (!homeUnlocked(save)) return undefined;
  if (!save.home?.visited) return '新';
  if (!sameDayKey(save.home?.lastShopSeenDate, todayKey(now))) return '新';
  return undefined;
}
