/**
 * 烟火家园 — 房屋与首批 50 件精选纯家居目录（零星级、纯审美布置）
 *
 * 贴图全部走 `subpkg_images/home_*` CDN 前缀，零包体膨胀。
 * 透视统一为 45° 等距 2.5D，与双层「橡树小屋」房壳严丝合缝。
 */

export type HomeCategoryId =
  | 'seating'
  | 'tables'
  | 'lighting'
  | 'plants'
  | 'decor'
  | 'plush';

export interface HomeCategoryTab {
  id: 'all' | HomeCategoryId;
  label: string;
}

export const HOME_CATEGORY_TABS: readonly HomeCategoryTab[] = [
  { id: 'all', label: '全部' },
  { id: 'seating', label: '坐卧' },
  { id: 'tables', label: '桌柜' },
  { id: 'lighting', label: '灯炉' },
  { id: 'plants', label: '花盆' },
  { id: 'decor', label: '窗毯' },
  { id: 'plush', label: '公仔' },
] as const;

export type HomeFacing4 = 'front_right' | 'back_right' | 'back_left' | 'front_left';

export interface HomeLightSpec {
  /** 相对家具显示宽度的归一化 X 偏移（默认 0，翻转时自动镜像） */
  offsetX?: number;
  /** 相对家具显示高度的归一化 Y 偏移（锚点在 0.8，灯罩约 -0.48，壁炉约 -0.22） */
  offsetY: number;
  /** 房间本地坐标照亮半径（px） */
  radius: number;
  /** 主光色（Hex） */
  color: number;
  /** 光强 0.25 ~ 1.0 */
  intensity: number;
  /** 烛火/炉火/灯笼摇曳呼吸 */
  flicker?: boolean;
  /** 顶部光晕倍率 */
  haloScale?: number;
  /** 按交互状态覆盖或熄灭（null 表示不发光） */
  stateOverrides?: Record<string, {
    intensity: number;
    radius?: number;
    color?: number;
    flicker?: boolean;
  } | null>;
}

export interface HomeInteractionDef {
  /** 两个状态顺序与 2×1 雪碧图列 0 / 列 1 一一对应 */
  states: readonly [string, string];
  defaultState: string;
  hint: string;
}

export interface HomeFurnDef {
  id: string;
  name: string;
  category: HomeCategoryId;
  /** CDN 图片路径（`subpkg_images/home_furn_*.png`） */
  assetPath: string;
  /** 雪碧图横向列数：1=单图；2=2×1（四向旋转前/背 或 双态交互） */
  cols: 1 | 2;
  /** 暖居币售价 */
  price: number;
  /** 校准后的房间内初始缩放（基于 117px 基准盒，对齐 huahua 实测比例） */
  defaultScale: number;
  /** 四向旋转（列 0 正面、列 1 背面 + 水平翻转 = 四角度） */
  fourFacing?: boolean;
  /** 点击切换状态（列 0 / 列 1 对应双态） */
  interaction?: HomeInteractionDef;
  /** 夜晚自动发光配置 */
  light?: HomeLightSpec;
  /** 贴地地毯：固定排在房壳之上、一切家具之下 */
  isFloorMat?: boolean;
  /** 桌几/柜架顶面可摆小物主机 */
  isTopSurfaceHost?: boolean;
  /** 台面小物（小花盆、台灯、毛绒公仔、留声机等，摆在桌柜上时自动抬升避免穿模） */
  isSurfaceItem?: boolean;
  /** 每日 3 槽商店抽选分组 */
  shopPool: 'small' | 'main' | 'feature';
}

export interface HomeHouseLightAnchor {
  /** 相对房壳显示宽高（锚点 0.5, 0.5）的归一化偏移 */
  nx: number;
  ny: number;
  radius: number;
  color: number;
  intensity: number;
  flicker?: boolean;
  haloScale?: number;
}

export interface HomeHouseDef {
  id: string;
  name: string;
  desc: string;
  shellPath: string;
  bgPath: string;
  /** 房壳相对屏幕宽基础拟合的放大倍率（对齐 huahua forest_treehouse = 1.4） */
  buildingScaleMultiplier: number;
  /** 房间内家具相对 130px 基准盒的统一缩放倍率 */
  furnitureScaleMul: number;
  /** 浏览态默认视图缩放 */
  browseViewScale: number;
  editViewScaleMin: number;
  editViewScaleMax: number;
  editViewScaleDefault: number;
  /** 可摆放设计坐标边界（相对房壳中心） */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** 轻点家具自动落点（一楼地板空位，相对房壳中心） */
  defaultSpawn: { x: number; y: number };
  /** 房屋自带夜景光源（例如橡树小屋右侧屋檐小木灯笼） */
  builtInLights?: readonly HomeHouseLightAnchor[];
}

export const HOME_COIN_ICON_PATH = 'subpkg_images/home_coin_icon.png';
export const HUD_HOME_ENTRY_PATH = 'subpkg_images/hud_home_entry.png';
export const DEFAULT_HOME_HOUSE_ID = 'oak_treehouse';

/** 房间内家具归一化参考基准边长（px） */
export const HOME_FURN_TEX_BASE_PX = 130;
/** 家具显示整体系数（与 huahua 一致：130 * 0.9 = 117px） */
export const HOME_FURN_DISPLAY_MUL = 0.9;

export const HOME_HOUSES: readonly HomeHouseDef[] = [
  {
    id: DEFAULT_HOME_HOUSE_ID,
    name: '橡树小屋',
    desc: '一楼敞亮木地板 + 顺梯可上二楼树干阁楼的温馨小家。',
    shellPath: 'subpkg_images/home_house_oak.png',
    bgPath: 'subpkg_images/home_bg_grass.jpg',
    buildingScaleMultiplier: 1.36,
    furnitureScaleMul: 0.78,
    browseViewScale: 1.14,
    editViewScaleMin: 0.82,
    editViewScaleMax: 2.2,
    editViewScaleDefault: 1.12,
    bounds: { minX: -410, maxX: 410, minY: -270, maxY: 360 },
    defaultSpawn: { x: -20, y: 180 },
  },
] as const;

export const HOME_HOUSE_MAP = new Map<string, HomeHouseDef>(
  HOME_HOUSES.map((h) => [h.id, h]),
);

export function getHomeHouse(id: string): HomeHouseDef {
  return HOME_HOUSE_MAP.get(id) ?? HOME_HOUSES[0];
}

export const HOME_FURN_CATALOG: readonly HomeFurnDef[] = [
  // ── 一、沙发与坐卧（12 件） ───────────────────────────────────────────────
  {
    id: 'sofa_green',
    name: '弧翼绿沙发',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_sofa_green.png',
    cols: 1,
    price: 140,
    defaultScale: 1.85,
    shopPool: 'main',
  },
  {
    id: 'sofa_puffy',
    name: '泡芙拼块沙发',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_sofa_puffy.png',
    cols: 2,
    price: 160,
    defaultScale: 1.78,
    fourFacing: true,
    shopPool: 'main',
  },
  {
    id: 'sofa_tulip',
    name: '郁金香沙发',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_sofa_tulip.png',
    cols: 2,
    price: 150,
    defaultScale: 1.38,
    fourFacing: true,
    shopPool: 'main',
  },
  {
    id: 'chair_wing',
    name: '奶油木框椅',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_chair_wing.png',
    cols: 2,
    price: 85,
    defaultScale: 1.05,
    fourFacing: true,
    shopPool: 'main',
  },
  {
    id: 'chair_dining',
    name: '实木餐椅',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_chair_dining.png',
    cols: 2,
    price: 60,
    defaultScale: 0.85,
    fourFacing: true,
    shopPool: 'main',
  },
  {
    id: 'chair_hearth',
    name: '围炉单椅',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_chair_hearth.png',
    cols: 2,
    price: 90,
    defaultScale: 1.08,
    fourFacing: true,
    shopPool: 'main',
  },
  {
    id: 'chair_rocking',
    name: '竹木摇椅',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_chair_rocking.png',
    cols: 1,
    price: 75,
    defaultScale: 1.12,
    shopPool: 'main',
  },
  {
    id: 'bean_bag',
    name: '珊瑚懒人豆袋',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_bean_bag.png',
    cols: 1,
    price: 55,
    defaultScale: 1.02,
    shopPool: 'main',
  },
  {
    id: 'bed_nest',
    name: '圆窝软床',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_bed_nest.png',
    cols: 1,
    price: 170,
    defaultScale: 1.65,
    shopPool: 'main',
  },
  {
    id: 'bed_daybed',
    name: '蜜语软榻',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_bed_daybed.png',
    cols: 1,
    price: 180,
    defaultScale: 1.62,
    shopPool: 'main',
  },
  {
    id: 'bed_lace',
    name: '铁艺单人床',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_bed_lace.png',
    cols: 1,
    price: 190,
    defaultScale: 1.82,
    shopPool: 'feature',
  },
  {
    id: 'swing_bell',
    name: '铃兰吊椅',
    category: 'seating',
    assetPath: 'subpkg_images/home_furn_swing_bell.png',
    cols: 1,
    price: 160,
    defaultScale: 1.48,
    shopPool: 'feature',
  },

  // ── 二、桌几与柜架（8 件） ────────────────────────────────────────────────
  {
    id: 'tv_cabinet',
    name: '超薄电视柜',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_tv_cabinet.png',
    cols: 2,
    price: 150,
    defaultScale: 1.56,
    fourFacing: true,
    isTopSurfaceHost: true,
    shopPool: 'main',
  },
  {
    id: 'bookcase_honey',
    name: '蜂巢木书柜',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_bookcase_honey.png',
    cols: 1,
    price: 135,
    defaultScale: 1.50,
    isTopSurfaceHost: true,
    shopPool: 'main',
  },
  {
    id: 'table_cocoa',
    name: '围炉圆几',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_table_cocoa.png',
    cols: 1,
    price: 95,
    defaultScale: 1.25,
    isTopSurfaceHost: true,
    shopPool: 'main',
  },
  {
    id: 'vanity_rose',
    name: '雕花梳妆台',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_vanity_rose.png',
    cols: 1,
    price: 140,
    defaultScale: 1.40,
    isTopSurfaceHost: true,
    shopPool: 'feature',
  },
  {
    id: 'table_dining',
    name: '橡木长餐桌',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_table_dining.png',
    cols: 1,
    price: 130,
    defaultScale: 1.44,
    isTopSurfaceHost: true,
    shopPool: 'main',
  },
  {
    id: 'table_wood_tea',
    name: '原木茶几',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_table_wood_tea.png',
    cols: 1,
    price: 80,
    defaultScale: 1.22,
    isTopSurfaceHost: true,
    shopPool: 'main',
  },
  {
    id: 'table_zen_tea',
    name: '禅意矮茶台',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_table_zen_tea.png',
    cols: 1,
    price: 95,
    defaultScale: 1.15,
    isTopSurfaceHost: true,
    shopPool: 'main',
  },
  {
    id: 'sideboard',
    name: '实木餐边柜',
    category: 'tables',
    assetPath: 'subpkg_images/home_furn_sideboard.png',
    cols: 1,
    price: 110,
    defaultScale: 1.42,
    isTopSurfaceHost: true,
    shopPool: 'main',
  },

  // ── 三、灯饰与暖炉（7 件，夜晚全部自带动态暖光！）──────────────────────────
  {
    id: 'fireplace',
    name: '暖焰壁炉架',
    category: 'lighting',
    assetPath: 'subpkg_images/home_furn_fireplace.png',
    cols: 2,
    price: 210,
    defaultScale: 1.65,
    isTopSurfaceHost: true,
    interaction: {
      states: ['lit', 'ember'],
      defaultState: 'lit',
      hint: '点击切换旺火与余烬',
    },
    light: {
      offsetY: -0.22,
      radius: 220,
      color: 0xff8c3a,
      intensity: 0.80,
      flicker: true,
      haloScale: 0.96,
      stateOverrides: {
        lit: { intensity: 0.80, radius: 220, color: 0xff8c3a, flicker: true },
        ember: { intensity: 0.36, radius: 125, color: 0xff692b, flicker: true },
      },
    },
    shopPool: 'feature',
  },
  {
    id: 'lamp_arc',
    name: '弧光落地灯',
    category: 'lighting',
    assetPath: 'subpkg_images/home_furn_lamp_arc.png',
    cols: 1,
    price: 100,
    defaultScale: 1.32,
    light: {
      offsetY: -0.56,
      radius: 190,
      color: 0xffda8c,
      intensity: 0.72,
      haloScale: 0.88,
    },
    shopPool: 'feature',
  },
  {
    id: 'lamp_balloon',
    name: '热气球落地灯',
    category: 'lighting',
    assetPath: 'subpkg_images/home_furn_lamp_balloon.png',
    cols: 2,
    price: 145,
    defaultScale: 1.48,
    interaction: {
      states: ['off', 'on'],
      defaultState: 'on',
      hint: '点击开灯/关灯',
    },
    light: {
      offsetY: -0.50,
      radius: 195,
      color: 0xffd078,
      intensity: 0.74,
      haloScale: 0.88,
      stateOverrides: {
        off: null,
        on: { intensity: 0.74, radius: 195, color: 0xffd078 },
      },
    },
    shopPool: 'feature',
  },
  {
    id: 'lantern_red',
    name: '大红灯笼',
    category: 'lighting',
    assetPath: 'subpkg_images/home_furn_lantern_red.png',
    cols: 1,
    price: 90,
    defaultScale: 1.24,
    light: {
      offsetY: -0.42,
      radius: 180,
      color: 0xff8247,
      intensity: 0.76,
      flicker: true,
      haloScale: 0.92,
    },
    shopPool: 'feature',
  },
  {
    id: 'lamp_desk',
    name: '暖黄小台灯',
    category: 'lighting',
    assetPath: 'subpkg_images/home_furn_lamp_desk.png',
    cols: 1,
    price: 40,
    defaultScale: 0.72,
    isSurfaceItem: true,
    light: {
      offsetY: -0.48,
      radius: 150,
      color: 0xffdb8f,
      intensity: 0.68,
      haloScale: 0.84,
    },
    shopPool: 'small',
  },
  {
    id: 'lamp_cream_floor',
    name: '奶油弧木落地灯',
    category: 'lighting',
    assetPath: 'subpkg_images/home_furn_lamp_cream_floor.png',
    cols: 1,
    price: 95,
    defaultScale: 1.46,
    light: {
      offsetY: -0.56,
      radius: 185,
      color: 0xffdc92,
      intensity: 0.72,
      haloScale: 0.86,
    },
    shopPool: 'feature',
  },
  {
    id: 'lantern_paper',
    name: '和纸落地行灯',
    category: 'lighting',
    assetPath: 'subpkg_images/home_furn_lantern_paper.png',
    cols: 1,
    price: 65,
    defaultScale: 0.96,
    light: {
      offsetY: -0.44,
      radius: 170,
      color: 0xffcf7d,
      intensity: 0.72,
      flicker: true,
      haloScale: 0.86,
    },
    shopPool: 'feature',
  },

  // ── 四、花盆与绿植（10 件） ───────────────────────────────────────────────
  {
    id: 'bonsai_boug',
    name: '三角梅古桩',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_bonsai_boug.png',
    cols: 2,
    price: 110,
    defaultScale: 1.56,
    interaction: {
      states: ['leaves', 'bloom'],
      defaultState: 'bloom',
      hint: '点击切换绿叶与盛放',
    },
    shopPool: 'feature',
  },
  {
    id: 'pot_daisy',
    name: '雏菊小盆栽',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_daisy.png',
    cols: 1,
    price: 25,
    defaultScale: 0.54,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'pot_sunflower',
    name: '向日葵小盆栽',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_sunflower.png',
    cols: 1,
    price: 25,
    defaultScale: 0.56,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'pot_rose',
    name: '玫瑰小盆栽',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_rose.png',
    cols: 1,
    price: 30,
    defaultScale: 0.48,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'pot_hydrangea',
    name: '绣球小盆栽',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_hydrangea.png',
    cols: 1,
    price: 35,
    defaultScale: 0.56,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'pot_orchid',
    name: '蝴蝶兰小盆栽',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_orchid.png',
    cols: 1,
    price: 35,
    defaultScale: 0.58,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'pot_cactus',
    name: '开花仙人球',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_cactus.png',
    cols: 1,
    price: 25,
    defaultScale: 0.54,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'pot_fiddle',
    name: '琴叶榕大绿植',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_fiddle.png',
    cols: 1,
    price: 65,
    defaultScale: 1.15,
    shopPool: 'small',
  },
  {
    id: 'pot_fern',
    name: '波士顿蕨盆栽',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_fern.png',
    cols: 1,
    price: 55,
    defaultScale: 0.78,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'pot_pachira',
    name: '落地发财树',
    category: 'plants',
    assetPath: 'subpkg_images/home_furn_pot_pachira.png',
    cols: 1,
    price: 75,
    defaultScale: 1.18,
    shopPool: 'feature',
  },

  // ── 五、窗景、地毯与墙饰（6 件） ──────────────────────────────────────────
  {
    id: 'window_bay',
    name: '暖阳木飘窗',
    category: 'decor',
    assetPath: 'subpkg_images/home_furn_window_bay.png',
    cols: 1,
    price: 135,
    defaultScale: 1.95,
    shopPool: 'feature',
  },
  {
    id: 'window_moon',
    name: '月纱长窗',
    category: 'decor',
    assetPath: 'subpkg_images/home_furn_window_moon.png',
    cols: 2,
    price: 155,
    defaultScale: 2.05,
    interaction: {
      states: ['sheer', 'open'],
      defaultState: 'open',
      hint: '点击切换遮月轻纱与全开',
    },
    light: {
      offsetY: -0.44,
      radius: 190,
      color: 0xcde2ff,
      intensity: 0.64,
      haloScale: 0.88,
      stateOverrides: {
        sheer: { intensity: 0.36, radius: 145, color: 0xb5d0ff },
        open: { intensity: 0.68, radius: 200, color: 0xd8ebff },
      },
    },
    shopPool: 'feature',
  },
  {
    id: 'rug_oval',
    name: '花边流苏地毯',
    category: 'decor',
    assetPath: 'subpkg_images/home_furn_rug_oval.png',
    cols: 1,
    price: 70,
    defaultScale: 1.72,
    isFloorMat: true,
    shopPool: 'small',
  },
  {
    id: 'rug_round',
    name: '素雅圆地毯',
    category: 'decor',
    assetPath: 'subpkg_images/home_furn_rug_round.png',
    cols: 1,
    price: 65,
    defaultScale: 1.32,
    isFloorMat: true,
    shopPool: 'small',
  },
  {
    id: 'clock_star',
    name: '星芒挂毯钟',
    category: 'decor',
    assetPath: 'subpkg_images/home_furn_clock_star.png',
    cols: 1,
    price: 85,
    defaultScale: 1.25,
    shopPool: 'feature',
  },
  {
    id: 'scroll_bamboo',
    name: '水墨竹影挂轴',
    category: 'decor',
    assetPath: 'subpkg_images/home_furn_scroll_bamboo.png',
    cols: 1,
    price: 50,
    defaultScale: 1.25,
    shopPool: 'small',
  },

  // ── 六、毛绒公仔与爱宠小物（7 件） ────────────────────────────────────────
  {
    id: 'plush_capybara',
    name: '卡皮巴拉公仔',
    category: 'plush',
    assetPath: 'subpkg_images/home_furn_plush_capybara.png',
    cols: 1,
    price: 40,
    defaultScale: 0.72,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'plush_cloud_pile',
    name: '毛绒云朵玩偶堆',
    category: 'plush',
    assetPath: 'subpkg_images/home_furn_plush_cloud_pile.png',
    cols: 1,
    price: 55,
    defaultScale: 0.90,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'plush_jade_rabbit',
    name: '软萌玉兔公仔',
    category: 'plush',
    assetPath: 'subpkg_images/home_furn_plush_jade_rabbit.png',
    cols: 1,
    price: 35,
    defaultScale: 0.70,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'cat_bed',
    name: '奶油猫窝',
    category: 'plush',
    assetPath: 'subpkg_images/home_furn_cat_bed.png',
    cols: 1,
    price: 60,
    defaultScale: 0.80,
    shopPool: 'small',
  },
  {
    id: 'cat_tower',
    name: '樱桃猫爬架',
    category: 'plush',
    assetPath: 'subpkg_images/home_furn_cat_tower.png',
    cols: 1,
    price: 95,
    defaultScale: 1.02,
    shopPool: 'feature',
  },
  {
    id: 'phonograph',
    name: '古董留声机',
    category: 'plush',
    assetPath: 'subpkg_images/home_furn_phonograph.png',
    cols: 1,
    price: 80,
    defaultScale: 0.68,
    isSurfaceItem: true,
    shopPool: 'small',
  },
  {
    id: 'mirror_floor',
    name: '拱形落地全身镜',
    category: 'plush',
    assetPath: 'subpkg_images/home_furn_mirror_floor.png',
    cols: 1,
    price: 85,
    defaultScale: 1.44,
    shopPool: 'feature',
  },
] as const;

export const HOME_FURN_MAP = new Map<string, HomeFurnDef>(
  HOME_FURN_CATALOG.map((f) => [f.id, f]),
);

export function getHomeFurn(id: string): HomeFurnDef | undefined {
  return HOME_FURN_MAP.get(id);
}

export function homeNextFacing(facing: HomeFacing4 | undefined): HomeFacing4 {
  switch (facing) {
    case 'front_right': return 'back_right';
    case 'back_right': return 'back_left';
    case 'back_left': return 'front_left';
    case 'front_left': return 'front_right';
    default: return 'front_right';
  }
}

export function resolveHomeFurnLight(
  furn: HomeFurnDef,
  interactionState?: string,
): {
  offsetX: number;
  offsetY: number;
  radius: number;
  color: number;
  intensity: number;
  flicker: boolean;
  haloScale: number;
} | null {
  const spec = furn.light;
  if (!spec) return null;
  const st = interactionState ?? furn.interaction?.defaultState;
  if (st && spec.stateOverrides && Object.prototype.hasOwnProperty.call(spec.stateOverrides, st)) {
    const ov = spec.stateOverrides[st];
    if (ov === null) return null;
    if (ov) {
      return {
        offsetX: spec.offsetX ?? 0,
        offsetY: spec.offsetY,
        radius: ov.radius ?? spec.radius,
        color: ov.color ?? spec.color,
        intensity: ov.intensity,
        flicker: ov.flicker ?? !!spec.flicker,
        haloScale: spec.haloScale ?? 0.88,
      };
    }
  }
  return {
    offsetX: spec.offsetX ?? 0,
    offsetY: spec.offsetY,
    radius: spec.radius,
    color: spec.color,
    intensity: spec.intensity,
    flicker: !!spec.flicker,
    haloScale: spec.haloScale ?? 0.88,
  };
}

/** 根据 2×1 雪碧图与朝向/交互态解析要显示的列下标与水平翻转标记。 */
export function resolveHomeFurnVisual(
  furn: HomeFurnDef,
  opts: { facing?: HomeFacing4; flipped?: boolean; interactionState?: string },
): { col: 0 | 1; flipped: boolean } {
  if (furn.fourFacing && furn.cols === 2) {
    const f = opts.facing ?? 'front_right';
    const useBack = f === 'back_right' || f === 'back_left';
    const flip = f === 'front_left' || f === 'back_left';
    return { col: useBack ? 1 : 0, flipped: flip };
  }
  if (furn.interaction && furn.cols === 2) {
    const st = opts.interactionState ?? furn.interaction.defaultState;
    const col: 0 | 1 = st === furn.interaction.states[1] ? 1 : 0;
    return { col, flipped: !!opts.flipped };
  }
  return { col: 0, flipped: !!opts.flipped };
}
