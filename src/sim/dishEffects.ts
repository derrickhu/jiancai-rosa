import { dexActiveBonuses } from './dex';
import { recipeById, RECIPES, type RecipeId } from './recipes';
import type { StallId } from './items';

/** 吃一口的效果。挂在菜上；前期共用基础招，新类型按解锁往后开。 */
export type DishEffectId =
  | 'stamina_1'
  | 'stamina_2'
  | 'steps_1'
  | 'steps_2'
  | 'luck_rare'
  | 'luck_epic'
  | 'fee_half'
  | 'fee_free'
  | 'bag_dry_1'
  | 'bag_wet_1'
  | 'bag_dry_row'
  | 'bag_wet_row'
  | 'stall_leaf'
  | 'stall_fish'
  | 'stall_meat'
  | 'sell_up'
  | 'sell_up_small'
  | 'cook_xp'
  | 'cook_xp_small'
  | 'cook_double'
  | 'cook_mastery_2x'
  | 'secret_vision'
  | 'fee_80'
  | 'order_soon';

export type DishTiming = 'instant' | 'kitchen' | 'outing';

export interface DishEffectDef {
  id: DishEffectId;
  timing: DishTiming;
  /** 详情卡：吃：…… */
  eatLabel: string;
  /** 选点页 / HUD 一行 */
  outingLine?: string;
  kitchenLine?: string;
}

export interface OutingBuff {
  kind: DishEffectId;
  recipeId: RecipeId;
}

export interface KitchenBuff {
  kind: DishEffectId;
  recipeId: RecipeId;
  until: number;
}

export interface OutingRunMods {
  extraSteps: number;
  luckRare: number;
  luckEpic: number;
  feeMul: number;
  stallBias?: StallId;
  extraDryCells: number;
  extraWetCells: number;
  extraDryRows: number;
  extraWetRows: number;
}

export const SELL_UP_MS = 30 * 60 * 1000;
export const SELL_UP_SMALL_MS = 15 * 60 * 1000;
export const SELL_UP_MUL = 1.5;
export const SELL_UP_SMALL_MUL = 1.25;
export const COOK_XP_MUL = 1.5;
export const COOK_XP_SMALL_MUL = 1.25;
export const FEE_80_MUL = 0.8;

export const DISH_EFFECTS: Record<DishEffectId, DishEffectDef> = {
  stamina_1: { id: 'stamina_1', timing: 'instant', eatLabel: '吃：垫一口，体力 +1' },
  stamina_2: { id: 'stamina_2', timing: 'instant', eatLabel: '吃：垫两口，体力 +2' },
  steps_1: {
    id: 'steps_1',
    timing: 'outing',
    eatLabel: '吃：下一趟天色 +1',
    outingLine: '这趟天色 +1',
  },
  steps_2: {
    id: 'steps_2',
    timing: 'outing',
    eatLabel: '吃：下一趟天色 +2',
    outingLine: '这趟天色 +2',
  },
  luck_rare: {
    id: 'luck_rare',
    timing: 'outing',
    eatLabel: '吃：下一趟良品更肯露头',
    outingLine: '这趟良品更肯露头',
  },
  luck_epic: {
    id: 'luck_epic',
    timing: 'outing',
    eatLabel: '吃：下一趟上品更肯露头',
    outingLine: '这趟上品更肯露头',
  },
  fee_80: {
    id: 'fee_80',
    timing: 'outing',
    eatLabel: '吃：下一趟进场费八折',
    outingLine: '这趟进场费八折',
  },
  fee_half: {
    id: 'fee_half',
    timing: 'outing',
    eatLabel: '吃：下一趟进场费减半',
    outingLine: '这趟进场费减半',
  },
  fee_free: {
    id: 'fee_free',
    timing: 'outing',
    eatLabel: '吃：下一趟进场不收钱',
    outingLine: '这趟进场不收钱',
  },
  bag_dry_1: {
    id: 'bag_dry_1',
    timing: 'outing',
    eatLabel: '吃：下一趟干区多塞 1 格',
    outingLine: '这趟干区多 1 格',
  },
  bag_wet_1: {
    id: 'bag_wet_1',
    timing: 'outing',
    eatLabel: '吃：下一趟湿区多塞 1 格',
    outingLine: '这趟湿区多 1 格',
  },
  bag_dry_row: {
    id: 'bag_dry_row',
    timing: 'outing',
    eatLabel: '吃：下一趟干区多 1 行',
    outingLine: '这趟干区多 1 行',
  },
  bag_wet_row: {
    id: 'bag_wet_row',
    timing: 'outing',
    eatLabel: '吃：下一趟湿区多 1 行',
    outingLine: '这趟湿区多 1 行',
  },
  stall_leaf: {
    id: 'stall_leaf',
    timing: 'outing',
    eatLabel: '吃：下一趟叶子摊更密',
    outingLine: '这趟叶子摊更密',
  },
  stall_fish: {
    id: 'stall_fish',
    timing: 'outing',
    eatLabel: '吃：下一趟鱼摊更密',
    outingLine: '这趟鱼摊更密',
  },
  stall_meat: {
    id: 'stall_meat',
    timing: 'outing',
    eatLabel: '吃：下一趟肉摊更密',
    outingLine: '这趟肉摊更密',
  },
  sell_up: {
    id: 'sell_up',
    timing: 'kitchen',
    eatLabel: '吃：半小时内售价 ×1.5',
    kitchenLine: '售价 ×1.5',
  },
  sell_up_small: {
    id: 'sell_up_small',
    timing: 'kitchen',
    eatLabel: '吃：十五分钟内售价 ×1.25',
    kitchenLine: '售价 ×1.25',
  },
  cook_xp: {
    id: 'cook_xp',
    timing: 'kitchen',
    eatLabel: '吃：下一锅厨艺经验 ×1.5',
    kitchenLine: '下一锅经验 ×1.5',
  },
  cook_xp_small: {
    id: 'cook_xp_small',
    timing: 'kitchen',
    eatLabel: '吃：下一锅厨艺经验 ×1.25',
    kitchenLine: '下一锅经验 ×1.25',
  },
  cook_double: {
    id: 'cook_double',
    timing: 'kitchen',
    eatLabel: '吃：下一锅出两份',
    kitchenLine: '下一锅出两份',
  },
  cook_mastery_2x: {
    id: 'cook_mastery_2x',
    timing: 'kitchen',
    eatLabel: '吃：下一锅熟练度双倍计锅',
    kitchenLine: '下一锅熟练度 ×2',
  },
  secret_vision: {
    id: 'secret_vision',
    timing: 'outing',
    eatLabel: '吃：下趟晨雾秘境迷雾全开',
    outingLine: '下趟晨雾秘境迷雾全开',
  },
  order_soon: { id: 'order_soon', timing: 'instant', eatLabel: '吃：街坊马上再来点菜' },
};

/**
 * 新类型按解锁往后滴，不要开局就把目录用光。
 *   巷口 / 烹饪台前四级：只有体力+1、天色+1、干区+1 格
 *   河沿：第一次湿区+1 格
 *   厨艺 4 / 烹饪台 5–6：叶子摊、练锅、良品运、限时售价
 *   厨艺 8 / 山坞：天色+2、进场半价、召街坊
 *   江边 / 南门：偏鱼摊、体力+2、偏肉摊
 *   上品台 / 老城：湿/干整行
 *   渡口 / 山珍 / 厨艺 13+：上品运、进场免费
 *   果园到埠头：不再发体力 +1、八折、单格。良品管再出门和田菜摊，
 *   上品管天色、整行、偏摊、上品运、半价、经验和双份。珍品才免费进场。
 */
export const RECIPE_EAT: Record<RecipeId, DishEffectId> = {
  // 开局三道：三种基础里选今晚要哪样
  stirfry: 'stamina_1',
  tomato_egg: 'steps_1',
  scallion_tofu: 'bag_dry_1',

  // 烹饪台前四级 + 巷口油纸 + 厨艺 2：还在三种基础里打转
  vinegar_potato: 'stamina_1',
  three_fresh: 'bag_dry_1',
  lettuce_salad: 'steps_1',
  candied_taro: 'stamina_1',
  mushroom_bokchoy: 'bag_dry_1',
  broccoli_garlic: 'bag_dry_1',

  // 河沿：第一次湿格
  tomato_fish: 'bag_wet_1',
  melon_kelp: 'steps_1',

  // 桥头：湿格 / 还是垫一口
  chive_shrimp: 'bag_wet_1',
  stir_liver: 'stamina_1',

  // 厨艺 4：第一次偏摊
  perilla_cucumber: 'stall_leaf',

  // 烹饪台 5–6：第一次厨房槽、第一次幸运
  harvard_veg_soup: 'cook_xp',
  oyster_egg: 'luck_rare',

  // 厨艺 6：第一次限时售价
  clam_soup: 'sell_up',

  // 厨艺 8：第一次天色 +2
  crucian_tofu: 'steps_2',

  // 山坞：召街坊、进场半价
  yam_chestnut: 'order_soon',
  chestnut_duck: 'fee_half',

  // 江边：幸运、偏鱼摊
  mixed_fish_pot: 'luck_rare',
  pan_hairtail: 'stall_fish',

  // 厨艺 10–11：体力 +2、半价荤
  potato_chicken: 'stamina_2',
  yuxiang_pork: 'fee_half',

  // 南门
  dried_tofu_pork: 'stall_meat',
  spinach_ham: 'steps_2',

  // 烹饪台上品：第一次整行湿区
  lotus_shrimp_box: 'bag_wet_row',
  celery_beef: 'fee_half',
  tremella_lily_soup: 'steps_2',

  // 厨艺 12 / 老城
  radish_ribs: 'cook_xp',
  cabbage_belly: 'sell_up',
  braised_beef: 'bag_dry_row',

  // 厨艺 13 / 渡口：上品运
  steam_yellowfish: 'luck_epic',
  garlic_shrimp: 'bag_wet_row',
  braised_eel: 'luck_epic',

  // 厨艺 14–15 / 山珍：进场免费
  matsutake_chicken: 'fee_free',
  melon_cup: 'bag_wet_row',
  ginger_crab: 'luck_epic',
  yandu_xian: 'steps_2',
  maoxuewang: 'stall_meat',

  // 隐藏：按稀有度对齐，不比同期可见菜更肥
  smashed_cucumber: 'cook_double',
  garlic_bokchoy: 'sell_up_small',
  vinegar_cabbage: 'sell_up_small',
  stir_beans: 'sell_up',
  blistered_pepper: 'bag_dry_1',
  spinach_egg_soup: 'cook_xp_small',
  qianlong_cabbage: 'cook_xp_small',
  celery_dried_tofu: 'cook_xp_small',
  ants_tree: 'cook_xp',
  garlic_water_spinach: 'bag_wet_1',
  rape_tofu: 'order_soon',
  corn_egg: 'fee_half',
  onion_wood_ear: 'cook_xp_small',
  lotus_pepper: 'bag_dry_1',
  carrot_mushroom: 'bag_dry_1',
  yuxiang_eggplant: 'sell_up_small',
  wood_ear_egg: 'fee_80',
  pepper_pork: 'fee_80',
  bamboo_pork: 'fee_80',
  ham_melon_soup: 'sell_up_small',
  wild_fish_soup: 'luck_epic',

  // 良品：材料好凑，吃了就再出门
  bitter_egg: 'stamina_2',
  loofah_soup: 'order_soon',
  garlic_okra: 'stall_leaf',
  // 上品：每道只管晚局的一件事
  pear_shrimp: 'steps_2',
  apple_ribs: 'cook_xp',
  asparagus_lamb: 'stall_meat',
  pea_shrimp: 'bag_wet_row',
  pear_tremella: 'luck_epic',
  lemon_bass: 'stall_fish',
  steam_bass: 'fee_half',
  pineapple_pork: 'sell_up',
  mango_shrimp: 'luck_epic',
  braised_lamb: 'cook_xp',
  lychee_ribs: 'steps_2',
  papaya_fish: 'bag_wet_row',
  orange_wings: 'cook_double',
  coconut_chicken: 'bag_dry_row',
  hawthorn_ribs: 'sell_up',
  // 珍品
  squid_stir: 'luck_epic',
  dragon_beef: 'fee_free',

  // 老坛私房大菜：开坛解锁，吃一口各有看家本事
  crispy_cucumber_egg: 'steps_1',
  jade_garlic_tofu: 'sell_up_small',
  sauerkraut_fish: 'stamina_2',
  chopped_chili_fish: 'sell_up',

  // 秘传抽谱扩充池：按稀有度与食材档次对齐
  chive_egg: 'stamina_1',
  cilantro_egg: 'bag_dry_1',
  onion_egg: 'steps_1',
  pepper_potato: 'sell_up_small',
  onion_potato: 'cook_xp_small',
  tomato_tofu: 'bag_wet_1',
  radish_tofu: 'stamina_1',
  sprout_chive: 'stall_leaf',
  braised_eggplant: 'sell_up_small',
  garlic_pumpkin: 'cook_xp_small',
  home_tofu: 'fee_80',
  garlic_clam: 'bag_wet_1',
  mushroom_yam_soup: 'stamina_2',
  shrimp_egg: 'luck_rare',
  shrimp_tofu: 'order_soon',
  braised_hairtail: 'stall_fish',
  bamboo_chicken: 'cook_xp',
  yellowfish_tofu: 'sell_up',
  crab_tofu: 'cook_double',

  // 晨雾秘境·古集御膳私房菜
  morel_chicken: 'secret_vision',
  abalone_pork: 'fee_free',
  truffle_wagyu: 'cook_mastery_2x',
  scallion_sea_cucumber: 'cook_xp',
  garlic_lobster: 'cook_double',
  buddha_jumps: 'sell_up',
};

{
  const missing = RECIPES.filter((r) => !RECIPE_EAT[r.id]).map((r) => r.id);
  if (missing.length) throw new Error(`菜谱缺少吃法：${missing.join('，')}`);
}

export function recipeEatEffect(id: RecipeId): DishEffectId {
  return RECIPE_EAT[id] ?? 'stamina_1';
}

export function recipeEatDef(id: RecipeId): DishEffectDef {
  return DISH_EFFECTS[recipeEatEffect(id)];
}

export function recipeEatLabel(id: RecipeId): string {
  return recipeEatDef(id).eatLabel;
}

export function recipeEatStaminaGain(id: RecipeId): number {
  const effect = recipeEatEffect(id);
  if (effect === 'stamina_1') return 1;
  if (effect === 'stamina_2') return 2;
  return 0;
}

export function dishEffectDef(id: DishEffectId): DishEffectDef {
  return DISH_EFFECTS[id];
}

export interface EatSaveSlice {
  stamina: number;
  staminaAt: number;
  outingBuffs?: OutingBuff[];
  kitchenBuffs?: KitchenBuff[];
  outingBuff?: OutingBuff;
  kitchenBuff?: KitchenBuff;
  neighborOfferAt: number;
}

type BuffFamily = 'steps' | 'fee' | 'bag_dry' | 'bag_wet' | 'stall' | DishEffectId;

function buffFamily(kind: DishEffectId): BuffFamily {
  if (kind === 'steps_1' || kind === 'steps_2') return 'steps';
  if (kind === 'fee_80' || kind === 'fee_half' || kind === 'fee_free') return 'fee';
  if (kind === 'bag_dry_1' || kind === 'bag_dry_row') return 'bag_dry';
  if (kind === 'bag_wet_1' || kind === 'bag_wet_row') return 'bag_wet';
  if (kind === 'stall_leaf' || kind === 'stall_fish' || kind === 'stall_meat') return 'stall';
  if (kind === 'sell_up' || kind === 'sell_up_small') return 'sell_up';
  if (kind === 'cook_xp' || kind === 'cook_xp_small') return 'cook_xp';
  return kind;
}

function buffTier(kind: DishEffectId): number | null {
  switch (kind) {
    case 'steps_1': return 1;
    case 'steps_2': return 2;
    case 'fee_80': return 1;
    case 'fee_half': return 2;
    case 'fee_free': return 3;
    case 'bag_dry_1': return 1;
    case 'bag_dry_row': return 2;
    case 'bag_wet_1': return 1;
    case 'bag_wet_row': return 2;
    case 'sell_up_small': return 1;
    case 'sell_up': return 2;
    case 'cook_xp_small': return 1;
    case 'cook_xp': return 2;
    default: return null;
  }
}

function readOutingBuffs<T extends EatSaveSlice | { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
): OutingBuff[] {
  if (Array.isArray(save.outingBuffs)) return save.outingBuffs;
  return save.outingBuff ? [save.outingBuff] : [];
}

function readKitchenBuffs<T extends EatSaveSlice | { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
): KitchenBuff[] {
  if (Array.isArray(save.kitchenBuffs)) return save.kitchenBuffs;
  return save.kitchenBuff ? [save.kitchenBuff] : [];
}

function isLiveKitchenBuff(buff: KitchenBuff, now: number): boolean {
  if (dishEffectDef(buff.kind).timing !== 'kitchen') return false;
  return !(buff.until > 0 && buff.until <= now);
}

export function liveOutingBuffs<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
): OutingBuff[] {
  return readOutingBuffs(save).filter((buff) => dishEffectDef(buff.kind).timing === 'outing');
}

export function liveKitchenBuffs<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): KitchenBuff[] {
  return readKitchenBuffs(save).filter((buff) => isLiveKitchenBuff(buff, now));
}

export function liveOutingBuff<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
): OutingBuff | undefined {
  return liveOutingBuffs(save)[0];
}

export function liveKitchenBuff<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): KitchenBuff | undefined {
  return liveKitchenBuffs(save, now)[0];
}

function formatOutingBuff(buff: OutingBuff): string | null {
  const line = dishEffectDef(buff.kind).outingLine;
  if (!line) return null;
  const name = recipeById(buff.recipeId)?.name;
  return name ? `${line}（${name}）` : line;
}

function formatKitchenBuff(buff: KitchenBuff, now: number): string | null {
  const line = dishEffectDef(buff.kind).kitchenLine;
  if (!line) return null;
  const name = recipeById(buff.recipeId)?.name;
  if ((buff.kind === 'sell_up' || buff.kind === 'sell_up_small') && buff.until > now) {
    const min = Math.max(1, Math.ceil((buff.until - now) / 60000));
    return name ? `${line} · 还剩 ${min} 分钟（${name}）` : `${line} · 还剩 ${min} 分钟`;
  }
  return name ? `${line}（${name}）` : line;
}

export function outingBuffLines<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
): string[] {
  return liveOutingBuffs(save).map(formatOutingBuff).filter((line): line is string => !!line);
}

export function kitchenBuffLines<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): string[] {
  return liveKitchenBuffs(save, now).map((buff) => formatKitchenBuff(buff, now))
    .filter((line): line is string => !!line);
}

export function outingBuffLine<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
): string | null {
  const lines = outingBuffLines(save);
  return lines.length ? lines.join('  ·  ') : null;
}

export function kitchenBuffLine<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): string | null {
  const lines = kitchenBuffLines(save, now);
  return lines.length ? lines.join('  ·  ') : null;
}

export type HudBuffIconKey =
  | 'steps'
  | 'luck_rare'
  | 'luck_epic'
  | 'fee'
  | 'bag_dry'
  | 'bag_wet'
  | 'stall_leaf'
  | 'stall_fish'
  | 'stall_meat'
  | 'sell_up'
  | 'cook_xp'
  | 'cook_double'
  | 'cook_mastery_2x'
  | 'secret_vision'
  | 'chef_fire';

export const CHEF_FIRE_MS = 15 * 60 * 1000;
export const CHEF_FIRE_XP_MUL = 1.3;
export const CHEF_FIRE_DOUBLE_CHANCE = 0.35;

export function formatChefFireRemain(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface HudBuff {
  kind: DishEffectId;
  icon: HudBuffIconKey;
  label: string;
  until?: number;
}

export function buffIconKey(kind: DishEffectId): HudBuffIconKey | null {
  if (dishEffectDef(kind).timing === 'instant') return null;
  if (kind === 'stall_leaf' || kind === 'stall_fish' || kind === 'stall_meat') return kind;
  if (
    kind === 'luck_rare'
    || kind === 'luck_epic'
    || kind === 'cook_double'
    || kind === 'cook_mastery_2x'
    || kind === 'secret_vision'
  ) return kind;
  const fam = buffFamily(kind);
  if (
    fam === 'steps'
    || fam === 'fee'
    || fam === 'bag_dry'
    || fam === 'bag_wet'
    || fam === 'sell_up'
    || fam === 'cook_xp'
  ) return fam;
  return null;
}

export function buffIconPath(icon: HudBuffIconKey): string {
  if (icon === 'chef_fire') return 'subpkg_kitchen/ui_chef_fire.png';
  if (icon === 'secret_vision') return 'subpkg_images/special_secret_lantern.png';
  if (icon === 'cook_mastery_2x') return 'subpkg_images/special_secret_scroll.png';
  return `subpkg_images/buff_${icon}.png`;
}

export const HUD_BUFF_ICON_KEYS: HudBuffIconKey[] = [
  'steps',
  'luck_rare',
  'luck_epic',
  'fee',
  'bag_dry',
  'bag_wet',
  'stall_leaf',
  'stall_fish',
  'stall_meat',
  'sell_up',
  'cook_xp',
  'cook_double',
  'cook_mastery_2x',
  'secret_vision',
  'chef_fire',
];

export function hudBuffPaths(): string[] {
  return HUD_BUFF_ICON_KEYS.map(buffIconPath);
}

export function liveHudBuffs<T extends {
  outingBuffs?: OutingBuff[];
  outingBuff?: OutingBuff;
  kitchenBuffs?: KitchenBuff[];
  kitchenBuff?: KitchenBuff;
  chefFireUntil?: number;
}>(save: T, now = Date.now()): HudBuff[] {
  const out: HudBuff[] = [];
  if (typeof save.chefFireUntil === 'number' && save.chefFireUntil > now) {
    out.push({
      kind: 'cook_double',
      icon: 'chef_fire',
      label: `大厨旺火：下锅经验 +30% · 35% 多出一份（剩 ${formatChefFireRemain(save.chefFireUntil - now)}）`,
      until: save.chefFireUntil,
    });
  }
  for (const buff of liveKitchenBuffs(save, now)) {
    const icon = buffIconKey(buff.kind);
    const label = formatKitchenBuff(buff, now);
    if (icon && label) out.push({ kind: buff.kind, icon, label, until: buff.until });
  }
  for (const buff of liveOutingBuffs(save)) {
    const icon = buffIconKey(buff.kind);
    const label = formatOutingBuff(buff);
    if (icon && label) out.push({ kind: buff.kind, icon, label });
  }
  return out;
}

export function kitchenSellMul<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): number {
  const kinds = liveKitchenBuffs(save, now).map((buff) => buff.kind);
  if (kinds.includes('sell_up')) return SELL_UP_MUL;
  if (kinds.includes('sell_up_small')) return SELL_UP_SMALL_MUL;
  return 1;
}

export function kitchenCookXpMul<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): number {
  const kinds = liveKitchenBuffs(save, now).map((buff) => buff.kind);
  if (kinds.includes('cook_xp')) return COOK_XP_MUL;
  if (kinds.includes('cook_xp_small')) return COOK_XP_SMALL_MUL;
  return 1;
}

export function kitchenHasCookDouble<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): boolean {
  return liveKitchenBuffs(save, now).some((buff) => buff.kind === 'cook_double');
}

export function kitchenHasMasteryDouble<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): boolean {
  return liveKitchenBuffs(save, now).some((buff) => buff.kind === 'cook_mastery_2x');
}

function dropKitchenKind<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  kind: DishEffectId,
  now = Date.now(),
): T {
  const live = liveKitchenBuffs(save, now);
  if (!live.some((buff) => buff.kind === kind)) return save;
  return { ...save, kitchenBuffs: live.filter((buff) => buff.kind !== kind) };
}

export function consumeCookXpBuff<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): T {
  const live = liveKitchenBuffs(save, now);
  const next = live.filter((buff) => buff.kind !== 'cook_xp' && buff.kind !== 'cook_xp_small');
  if (next.length === live.length) return save;
  return { ...save, kitchenBuffs: next };
}

export function consumeCookDoubleBuff<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): T {
  return dropKitchenKind(save, 'cook_double', now);
}

export function consumeMasteryDoubleBuff<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  now = Date.now(),
): T {
  return dropKitchenKind(save, 'cook_mastery_2x', now);
}

export function outingHasSecretVision<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
): boolean {
  return liveOutingBuffs(save).some((buff) => buff.kind === 'secret_vision');
}

export function consumeSecretVisionBuff<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
): T {
  const live = liveOutingBuffs(save);
  const next = live.filter((buff) => buff.kind !== 'secret_vision');
  if (next.length === live.length) return save;
  return { ...save, outingBuffs: next };
}

/**
 * 各加成什么时候消失（只在自己的场景触发后踩掉，别的路径不许顺手清）：
 * - 体力 / 街坊马上再来：吃下去当场结算，不入档
 * - 售价 ×：吃下去开始计时，窗口内每次卖菜都加成，到点自己过期
 * - 下一锅经验 / 下一锅出两份 / 下一锅熟练度 ×2：只在炒菜成功并真正套上后消耗
 * - 天色 / 运势 / 进场费 / 篮子格 / 偏摊：只在「正式出门」start 套进这趟 run 之后，收摊时消耗
 * - 晨雾秘境迷雾全开（secret_vision）：只在进入晨雾秘境并生效时消耗，逛普通菜场绝不误清
 */
export function consumeOutingBuffs<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(save: T): T {
  const live = liveOutingBuffs(save);
  if (!live.length) return save;
  const keep = live.filter((buff) => buff.kind === 'secret_vision');
  if (keep.length === live.length) return save;
  return { ...save, outingBuffs: keep };
}

/** @deprecated 用 consumeOutingBuffs；厨房加成绝不能走这条 */
export function clearOutingBuff<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(save: T): T {
  return consumeOutingBuffs(save);
}

export function outingRunMods<T extends {
  outingBuffs?: OutingBuff[];
  outingBuff?: OutingBuff;
  dexStampsClaimed?: readonly string[];
}>(
  save: T,
  roll01 = Math.random(),
): OutingRunMods {
  const kinds = liveOutingBuffs(save).map((buff) => buff.kind);
  const stampBonus = dexActiveBonuses(save);
  let extraSteps = 0;
  let luckRare = stampBonus.luckRare;
  let luckEpic = stampBonus.luckEpic;
  let feeMul = stampBonus.feeMul;
  let stallBias: OutingRunMods['stallBias'];
  let extraDryCells = 0;
  let extraWetCells = 0;
  let extraDryRows = 0;
  let extraWetRows = 0;
  for (const kind of kinds) {
    if (kind === 'steps_2') extraSteps = Math.max(extraSteps, 2);
    if (kind === 'steps_1') extraSteps = Math.max(extraSteps, 1);
    if (kind === 'luck_rare') luckRare += 0.08;
    if (kind === 'luck_epic') {
      luckRare += 0.03;
      luckEpic += 0.05;
    }
    if (kind === 'fee_free') feeMul = 0;
    else if (kind === 'fee_half') feeMul = Math.min(feeMul, 0.5 * stampBonus.feeMul);
    else if (kind === 'fee_80') feeMul = Math.min(feeMul, FEE_80_MUL * stampBonus.feeMul);
    if (kind === 'stall_leaf') stallBias = 'leaf';
    if (kind === 'stall_fish') stallBias = 'fish';
    if (kind === 'stall_meat') stallBias = 'meat';
    if (kind === 'bag_dry_1') extraDryCells += 1;
    if (kind === 'bag_wet_1') extraWetCells += 1;
    if (kind === 'bag_dry_row') extraDryRows += 1;
    if (kind === 'bag_wet_row') extraWetRows += 1;
  }
  if (stampBonus.extraStepChance > 0 && roll01 < stampBonus.extraStepChance) {
    extraSteps += 1;
  }
  return {
    extraSteps,
    luckRare,
    luckEpic,
    feeMul,
    stallBias,
    extraDryCells,
    extraWetCells,
    extraDryRows,
    extraWetRows,
  };
}

export function migrateOutingBuff(raw: unknown): OutingBuff | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as { kind?: unknown; recipeId?: unknown };
  if (typeof rec.kind !== 'string' || !(rec.kind in DISH_EFFECTS)) return undefined;
  if (typeof rec.recipeId !== 'string') return undefined;
  if (!RECIPES.some((r) => r.id === rec.recipeId)) return undefined;
  if (DISH_EFFECTS[rec.kind as DishEffectId].timing !== 'outing') return undefined;
  return { kind: rec.kind as DishEffectId, recipeId: rec.recipeId as RecipeId };
}

export function migrateKitchenBuff(raw: unknown): KitchenBuff | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as { kind?: unknown; recipeId?: unknown; until?: unknown };
  if (typeof rec.kind !== 'string' || !(rec.kind in DISH_EFFECTS)) return undefined;
  if (typeof rec.recipeId !== 'string') return undefined;
  if (!RECIPES.some((r) => r.id === rec.recipeId)) return undefined;
  if (DISH_EFFECTS[rec.kind as DishEffectId].timing !== 'kitchen') return undefined;
  const until = typeof rec.until === 'number' && Number.isFinite(rec.until) ? rec.until : 0;
  return { kind: rec.kind as DishEffectId, recipeId: rec.recipeId as RecipeId, until };
}

function compactBuffs<T extends { kind: DishEffectId }>(list: T[]): T[] {
  const out: T[] = [];
  for (const buff of list) {
    const fam = buffFamily(buff.kind);
    const idx = out.findIndex((row) => buffFamily(row.kind) === fam);
    if (idx < 0) {
      out.push(buff);
      continue;
    }
    const prev = out[idx];
    const prevTier = buffTier(prev.kind);
    const nextTier = buffTier(buff.kind);
    if (prevTier != null && nextTier != null && nextTier < prevTier) continue;
    out[idx] = buff;
  }
  return out;
}

export function migrateOutingBuffs(raw: unknown, legacy?: unknown): OutingBuff[] {
  const rows = Array.isArray(raw) ? raw : legacy !== undefined ? [legacy] : [];
  return compactBuffs(rows.map(migrateOutingBuff).filter((row): row is OutingBuff => !!row));
}

export function migrateKitchenBuffs(raw: unknown, legacy?: unknown): KitchenBuff[] {
  const rows = Array.isArray(raw) ? raw : legacy !== undefined ? [legacy] : [];
  return compactBuffs(rows.map(migrateKitchenBuff).filter((row): row is KitchenBuff => !!row));
}

function upsertBuff<T extends { kind: DishEffectId }>(
  list: T[],
  incoming: T,
): { list: T[]; replaced: boolean; ignored: boolean } {
  const fam = buffFamily(incoming.kind);
  const idx = list.findIndex((row) => buffFamily(row.kind) === fam);
  if (idx < 0) return { list: [...list, incoming], replaced: false, ignored: false };
  const prev = list[idx];
  const prevTier = buffTier(prev.kind);
  const nextTier = buffTier(incoming.kind);
  if (prevTier != null && nextTier != null && nextTier < prevTier) {
    return { list, replaced: false, ignored: true };
  }
  const next = [...list];
  next[idx] = incoming;
  return { list: next, replaced: true, ignored: false };
}

export function applyEatEffects<T extends EatSaveSlice>(
  save: T,
  recipeId: RecipeId,
  portions: number,
  cap: number,
  now = Date.now(),
): { save: T; stamina: number; toast: string; nudgeOffer: boolean; error?: string } {
  const recipe = recipeById(recipeId);
  const name = recipe?.name ?? '这道菜';
  const def = recipeEatDef(recipeId);
  const n = Math.max(1, Math.floor(portions));

  if (def.id === 'stamina_1' || def.id === 'stamina_2') {
    const gainEach = recipeEatStaminaGain(recipeId);
    const room = cap - save.stamina;
    if (room <= 0) {
      return { save, stamina: 0, toast: '', nudgeOffer: false, error: '体力满了，换盘有出门用的' };
    }
    const used = Math.min(n, Math.max(1, Math.floor(room / Math.max(1, gainEach))));
    const gained = used * gainEach;
    const stamina = Math.min(cap, save.stamina + gained);
    return {
      save: {
        ...save,
        stamina,
        staminaAt: stamina >= cap ? now : save.staminaAt,
      },
      stamina: gained,
      toast: `吃了${name}，体力 +${gained}`,
      nudgeOffer: false,
    };
  }

  if (def.id === 'order_soon') {
    return {
      save: { ...save, neighborOfferAt: 0 },
      stamina: 0,
      toast: `吃了${name}，街坊马上还来`,
      nudgeOffer: true,
    };
  }

  if (def.timing === 'kitchen') {
    const until = def.id === 'sell_up'
      ? now + SELL_UP_MS
      : def.id === 'sell_up_small'
        ? now + SELL_UP_SMALL_MS
        : 0;
    const incoming: KitchenBuff = { kind: def.id, recipeId, until };
    const put = upsertBuff(liveKitchenBuffs(save, now), incoming);
    const line = def.kitchenLine ?? def.eatLabel;
    return {
      save: { ...save, kitchenBuffs: put.list },
      stamina: 0,
      toast: put.ignored
        ? `已有更强的厨房加成，这口${name}没盖过去`
        : put.replaced
          ? `换了${name}，${line}`
          : `吃了${name}，${line}`,
      nudgeOffer: false,
    };
  }

  const incoming: OutingBuff = { kind: def.id, recipeId };
  const put = upsertBuff(liveOutingBuffs(save), incoming);
  const line = def.outingLine ?? def.eatLabel;
  return {
    save: { ...save, outingBuffs: put.list },
    stamina: 0,
    toast: put.ignored
      ? `已有更强的出门加成，这口${name}没盖过去`
      : put.replaced
        ? `换了${name}，${line}`
        : `吃了${name}，${line}`,
    nudgeOffer: false,
  };
}

export function grantDirectOutingBuff<T extends { outingBuffs?: OutingBuff[]; outingBuff?: OutingBuff }>(
  save: T,
  kind: DishEffectId,
  recipeId: RecipeId = 'stirfry',
): T {
  const put = upsertBuff(liveOutingBuffs(save), { kind, recipeId });
  return { ...save, outingBuffs: put.list };
}

export function grantDirectKitchenBuff<T extends { kitchenBuffs?: KitchenBuff[]; kitchenBuff?: KitchenBuff }>(
  save: T,
  kind: DishEffectId,
  recipeId: RecipeId = 'smashed_cucumber',
  now = Date.now(),
): T {
  const until = kind === 'sell_up'
    ? now + SELL_UP_MS
    : kind === 'sell_up_small'
      ? now + SELL_UP_SMALL_MS
      : 0;
  const put = upsertBuff(liveKitchenBuffs(save, now), { kind, recipeId, until });
  return { ...save, kitchenBuffs: put.list };
}
