// ─────────────────────────────────────────────────────────────────────────────
// 微信端广告单元 ID（WeChat Mini Game）
// ─────────────────────────────────────────────────────────────────────────────

// 已独立接入的激励视频广告单元
const WX_BASKET = 'adunit-fde283ee5c313801';
const WX_STAMINA = 'adunit-5029a65d9338bf20';
const WX_SPECIAL = 'adunit-d17e790a3032b27a';
const WX_DUSK_FLASHLIGHT = 'adunit-c716fa86fcfc0f51';
const WX_GACHA_BOX = 'adunit-071f43ffabdbfa6f';
const WX_CHEF_BUFF = 'adunit-a15a4083328545e7';
const WX_ORDER_AND_DAILY = 'adunit-5631ddd46fe29b86'; // 街坊订单和小饭桌共用
const WX_ACTIVITY = 'adunit-8426642edee27748';        // 活动标签页全部广告点（晨雾秘境及后续新活动）
const WX_PICKLE_AND_CAT = 'adunit-77fdf93257f7ec57';  // 老坛秘方和橘猫共用
const WX_HOME = 'adunit-af2459538ecccca4';            // 家园（我的秘密基地）全部广告点

/**
 * 微信端场景映射常量（按业务模块归口至上方已开启的独立广告单元）：
 * - 老坛腌制坊 & 阿橘小窝 → WX_PICKLE_AND_CAT
 * - 街坊订单 & 小饭桌（今日菜单） → WX_ORDER_AND_DAILY
 * - 家园（含今日家居铺刷新及后续家园扩展广告点） → WX_HOME
 * - 活动标签页（晨雾秘境全部玩法/暗标铺及后续新活动） → WX_ACTIVITY
 */
const WX_STALL_FAVOR = WX_BASKET;            // 赶集摊位互动（老杆秤免单+2件 / 神秘盲袋全收）
const WX_UNPACK_VIP = WX_BASKET;             // 普通菜场满柜结算街坊 1.5 倍高价包圆余菜
const WX_GACHA_TOPUP = WX_GACHA_BOX;         // 寻味抽签差 1 券补齐开匣
const WX_ORDER_REFRESH = WX_ORDER_AND_DAILY; // 街坊点单免冷却立即换单
const WX_DAILY_EXTRA = WX_ORDER_AND_DAILY;   // 小饭桌（今日菜单）加开晚市再赠券
const WX_PICKLE_BOOST = WX_PICKLE_AND_CAT;   // 老坛腌制坊催熟完成+产量加1
const WX_CAT_TREAT = WX_PICKLE_AND_CAT;      // 阿橘小窝喂鲜鱼罐头 / 巡街摇铃唤回
const WX_SECRET_ENTRY = WX_ACTIVITY;         // 活动页：晨雾秘境广告加次 / 暗标铺免费换货
const WX_SECRET_GAME = WX_ACTIVITY;          // 活动页：秘境叠鲜果 / 掷骰巡街广告道具与续命
const WX_SECRET_BONUS = WX_ACTIVITY;         // 活动页：秘境提灯探雾 / 盲篓加拆 / 签筒重摇 / 暗库加开
const WX_HOME_SHOP_REFRESH = WX_HOME;        // 家园：今日家居铺每日免费刷新

/**
 * 微信端回家插屏广告位预留：
 * - 当前留空自动静默跳过；在微信后台新建插屏广告位后填入 'adunit-xxxxxxxxxxxxxxxx' 即自动开启。
 */
const WX_INTERSTITIAL_GO_HOME = '';

// ─────────────────────────────────────────────────────────────────────────────
// 抖音端广告单元 ID（Douyin Mini Game）
// ─────────────────────────────────────────────────────────────────────────────

// 已有的 3 个基础激励视频广告单元
const DY_BASKET = '10ggdbfh2701d4bmge';
const DY_STAMINA = 'ge896cb3h3d9bpacnp';
const DY_SPECIAL = 'f52322inh00d036hji';

/**
 * 抖音端场景映射常量（与微信端保持一致的模块归口，后续抖音新建独立位直接替换对应主常量即可）：
 */
const DY_DUSK_FLASHLIGHT = DY_BASKET;        // 赶集天黑借手电筒 +3 步
const DY_STALL_FAVOR = DY_BASKET;            // 赶集摊位互动（老杆秤免单+2件 / 神秘盲袋全收）
const DY_UNPACK_VIP = DY_BASKET;             // 普通菜场满柜结算街坊 1.5 倍高价包圆余菜
const DY_GACHA_FREE = DY_SPECIAL;            // 寻味抽签每日免费开一匣
const DY_GACHA_TOPUP = DY_SPECIAL;           // 寻味抽签差 1 券补齐开匣
const DY_CHEF_BUFF = DY_STAMINA;             // 烟火灶台点燃大厨旺火（经验加成+概率双份）
const DY_ORDER_AND_DAILY = DY_STAMINA;       // 街坊订单和小饭桌共用
const DY_ORDER_DOUBLE = DY_ORDER_AND_DAILY;  // 街坊点单双倍交菜领谢礼
const DY_ORDER_REFRESH = DY_ORDER_AND_DAILY; // 街坊点单免冷却立即换单
const DY_DAILY_EXTRA = DY_ORDER_AND_DAILY;   // 小饭桌（今日菜单）加开晚市再赠券
const DY_PICKLE_AND_CAT = DY_STAMINA;        // 老坛秘方和橘猫共用
const DY_PICKLE_BOOST = DY_PICKLE_AND_CAT;   // 老坛腌制坊催熟完成+产量加1
const DY_CAT_TREAT = DY_PICKLE_AND_CAT;      // 阿橘小窝喂鲜鱼罐头 / 巡街摇铃唤回
const DY_ACTIVITY = DY_SPECIAL;              // 活动标签页全部广告点（晨雾秘境及后续新活动）
const DY_SECRET_ENTRY = DY_ACTIVITY;         // 活动页：晨雾秘境广告加次 / 暗标铺免费换货
const DY_SECRET_GAME = DY_ACTIVITY;          // 活动页：秘境叠鲜果 / 掷骰巡街广告道具与续命
const DY_SECRET_BONUS = DY_ACTIVITY;         // 活动页：秘境提灯探雾 / 盲篓加拆 / 签筒重摇 / 暗库加开
const DY_HOME = DY_SPECIAL;                  // 家园（我的秘密基地）全部广告点
const DY_HOME_SHOP_REFRESH = DY_HOME;        // 家园：今日家居铺每日免费刷新

/** 抖音端回家插屏广告单元（从菜场/选集市页返回厨房时触发） */
export const DOUYIN_INTERSTITIAL_AD_UNIT = '426pdmecklv18c4k1l';

/**
 * 激励视频广告位，按宿主与业务场景严格映射。
 * - 后续新增「活动」页新活动直接传 `'activity'` 即可；
 * - 后续新增「家园」新广告点直接传 `'home'` 即可。
 */
export const REWARDED_AD_UNITS_BY_PLATFORM = {
  wechat: {
    basket: WX_BASKET,
    stamina: WX_STAMINA,
    special: WX_SPECIAL,
    dusk_steps: WX_DUSK_FLASHLIGHT,
    gacha_free: WX_GACHA_BOX,
    gacha_topup: WX_GACHA_TOPUP,
    chef_buff: WX_CHEF_BUFF,
    order_double: WX_ORDER_AND_DAILY,
    order_refresh: WX_ORDER_REFRESH,
    daily_extra: WX_DAILY_EXTRA,
    pickle_boost: WX_PICKLE_BOOST,
    cat_treat: WX_CAT_TREAT,
    stall_favor: WX_STALL_FAVOR,
    unpack_vip: WX_UNPACK_VIP,
    activity: WX_ACTIVITY,
    secret_entry: WX_SECRET_ENTRY,
    secret_game: WX_SECRET_GAME,
    secret_bonus: WX_SECRET_BONUS,
    home: WX_HOME,
    home_shop_refresh: WX_HOME_SHOP_REFRESH,
  },
  douyin: {
    basket: DY_BASKET,
    stamina: DY_STAMINA,
    special: DY_SPECIAL,
    dusk_steps: DY_DUSK_FLASHLIGHT,
    gacha_free: DY_GACHA_FREE,
    gacha_topup: DY_GACHA_TOPUP,
    chef_buff: DY_CHEF_BUFF,
    order_double: DY_ORDER_DOUBLE,
    order_refresh: DY_ORDER_REFRESH,
    daily_extra: DY_DAILY_EXTRA,
    pickle_boost: DY_PICKLE_BOOST,
    cat_treat: DY_CAT_TREAT,
    stall_favor: DY_STALL_FAVOR,
    unpack_vip: DY_UNPACK_VIP,
    activity: DY_ACTIVITY,
    secret_entry: DY_SECRET_ENTRY,
    secret_game: DY_SECRET_GAME,
    secret_bonus: DY_SECRET_BONUS,
    home: DY_HOME,
    home_shop_refresh: DY_HOME_SHOP_REFRESH,
  },
} as const;

/**
 * 插屏广告位，按宿主区分（微信留空时自动跳过，填号即生效）。
 */
export const INTERSTITIAL_AD_UNITS_BY_PLATFORM = {
  wechat: WX_INTERSTITIAL_GO_HOME,
  douyin: DOUYIN_INTERSTITIAL_AD_UNIT,
} as const;

export type RewardedAdScene = keyof typeof REWARDED_AD_UNITS_BY_PLATFORM.wechat;
