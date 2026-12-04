/**
 * 烟火家园 — 昼夜天色与动态暖光照系统（零 FBO / 逐像素柔光纹理全平台稳定版）
 *
 * 摒弃在部分小游戏 WebGL1 环境下不稳定的 RenderTexture + MULTIPLY 光图，也彻底摒弃会有明显同心圆色带的
 * 矢量多层圆叠加，改用纯 `Uint8Array` 预乘 Alpha 硬件纹理 + `SCREEN`/`ADD` 双层光学柔光：
 * 1. 背景草地与房壳/家具硬件顶点染色（`sprite.tint` 平滑插值）：
 *    - 白天原色 `0xFFFFFF`，夜晚平滑过渡为静谧月夜蓝（对齐花花环境光）；
 *    - 靠近光源的家具随距离平滑受暖，发光灯具/壁炉本体保持暖亮色。
 * 2. 窗外/屋外夜空层：连续 4×128 硬件平滑渐变夜空 + 真实月牙轮廓 + 逐像素高斯月晕 + 34 颗闪烁星点。
 * 3. 动态暖光晕层（挂在房间之上、HUD 之下）：
 *    - 轻薄月夜氛围幕布 + 128×128 逐像素平滑高斯 `SCREEN` 宽幅暖光池（提亮暗木不发白、零硬边色带）
 *      + 轻柔 `ADD` 灯芯漫反射暖光与烛火摇曳呼吸。
 */
import * as PIXI from 'pixi.js';
import { Game } from '@/core/Game';
import { Ease, TweenManager } from '@/core/TweenManager';
import {
  getHomeFurn,
  resolveHomeFurnLight,
  type HomeHouseDef,
} from '@/sim/homeCatalog';
import type { HomePlacement, HomeTimeMode } from '@/sim/home';

const TRANSITION_DURATION = 0.48;
const RADIAL_TEX_SIZE = 128;

// 夜晚目标染色（对齐花花黑夜环境光 92/106/162，房壳与未亮灯家具统一压暗成静谧月夜蓝）
const BG_NIGHT_RGB: readonly [number, number, number] = [68, 86, 140];
const SHELL_NIGHT_RGB: readonly [number, number, number] = [104, 120, 170];
const FURN_DARK_RGB: readonly [number, number, number] = [96, 112, 162];
const FURN_WARM_NEAR_RGB: readonly [number, number, number] = [232, 212, 174];
const FURN_LIT_RGB: readonly [number, number, number] = [255, 242, 212];

interface ActiveLightSource {
  key: string;
  sx: number;
  sy: number;
  radius: number;
  color: number;
  intensity: number;
  flicker: boolean;
  haloScale: number;
  phase: number;
}

interface StarDot {
  sp: PIXI.Sprite;
  baseAlpha: number;
  speed: number;
  phase: number;
}

function lerpTint(targetRgb: readonly [number, number, number], nf: number): number {
  const t = Math.max(0, Math.min(1, nf));
  const r = Math.round(255 + (targetRgb[0] - 255) * t);
  const g = Math.round(255 + (targetRgb[1] - 255) * t);
  const b = Math.round(255 + (targetRgb[2] - 255) * t);
  return (r << 16) | (g << 8) | b;
}

/** 零数组分配：直接计算暗蓝与暖光色按权重 w 融合并按昼夜系数 nf 插值后的硬件染色值。 */
function lerpBlendedTint(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  w: number,
  nf: number,
): number {
  const tw = Math.max(0, Math.min(1, w));
  const tn = Math.max(0, Math.min(1, nf));
  const br = a[0] + (b[0] - a[0]) * tw;
  const bg = a[1] + (b[1] - a[1]) * tw;
  const bb = a[2] + (b[2] - a[2]) * tw;
  const r = Math.round(255 + (br - 255) * tn);
  const g = Math.round(255 + (bg - 255) * tn);
  const bl = Math.round(255 + (bb - 255) * tn);
  return (r << 16) | (g << 8) | bl;
}

/** 微型 16×16 柔边星光精灵纹理（34 颗星共享同一纹理，合并为 1 次 WebGL Batch Draw Call）。 */
function createStarSpriteTexture(size = 16): PIXI.Texture {
  const buf = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  const invHalf = 1 / Math.max(1, half);
  for (let y = 0; y < size; y++) {
    const dy = (y - half) * invHalf;
    for (let x = 0; x < size; x++) {
      const dx = (x - half) * invHalf;
      const r = Math.hypot(dx, dy);
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      // 柔和圆芯 + 轻盈四角星芒
      const core = r < 0.72 ? Math.pow(1 - r / 0.72, 1.8) : 0;
      const cross = Math.max(0, 1 - ax * 4.4) * Math.max(0, 1 - ay * 1.15)
        + Math.max(0, 1 - ay * 4.4) * Math.max(0, 1 - ax * 1.15);
      const v = Math.min(1, Math.max(core, cross * 0.75));
      const a = Math.max(0, Math.min(255, Math.round(v * 255)));
      const idx = (y * size + x) * 4;
      buf[idx] = a;
      buf[idx + 1] = a;
      buf[idx + 2] = a;
      buf[idx + 3] = a;
    }
  }
  return PIXI.Texture.fromBuffer(buf, size, size, {
    scaleMode: PIXI.SCALE_MODES.LINEAR,
    alphaMode: PIXI.ALPHA_MODES.PMA,
    mipmap: PIXI.MIPMAP_MODES.OFF,
  });
}

/** 暖光源宽幅溢光偏琥珀金（中和冷夜蓝，避免 SCREEN/ADD 叠出灰白色块）；冷月光源保持原色。 */
function richSpillTint(hex: number): number {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  if (r > b + 20) {
    const ng = Math.round(g * 0.88);
    const nb = Math.round(b * 0.48);
    return (r << 16) | (ng << 8) | nb;
  }
  return hex;
}

/** 连续逐像素径向柔光纹理（128×128，预乘 Alpha + 线性过滤，零 FBO / 零 DOM 依赖，彻底杜绝同心圆色带）。 */
function createSmoothRadialTexture(size: number, power: number, mode: 'gaussian' | 'lamp'): PIXI.Texture {
  const buf = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  const invHalf = 1 / Math.max(1, half);
  for (let y = 0; y < size; y++) {
    const dy = (y - half) * invHalf;
    for (let x = 0; x < size; x++) {
      const dx = (x - half) * invHalf;
      const r = Math.hypot(dx, dy);
      let v = 0;
      if (r < 1) {
        if (mode === 'gaussian') {
          // 丝滑高斯窗：(1 - r²)^p，圆心与边缘一阶导均为 0，过渡极其绵柔
          v = Math.pow(1 - r * r, power);
        } else {
          // 柔和灯芯高斯柔光：圆心圆润无尖点、外缘顺滑归零
          v = Math.pow(1 - r * r, power + 1.2);
        }
      }
      const a = Math.max(0, Math.min(255, Math.round(v * 255)));
      const idx = (y * size + x) * 4;
      buf[idx] = a;
      buf[idx + 1] = a;
      buf[idx + 2] = a;
      buf[idx + 3] = a;
    }
  }
  return PIXI.Texture.fromBuffer(buf, size, size, {
    scaleMode: PIXI.SCALE_MODES.LINEAR,
    alphaMode: PIXI.ALPHA_MODES.PMA,
    mipmap: PIXI.MIPMAP_MODES.OFF,
  });
}

/** 连续逐像素垂直暮夜天空渐变纹理（4×128，消除水平阶梯条纹）。 */
function createSkyGradientTexture(height = 128): PIXI.Texture {
  const width = 4;
  const buf = new Uint8Array(width * height * 4);
  const baseR = 0x07;
  const baseG = 0x10;
  const baseB = 0x30;
  for (let y = 0; y < height; y++) {
    const t = y / Math.max(1, height - 1);
    const falloff = Math.max(0, 1 - t);
    const alpha = 0.80 * Math.pow(falloff, 1.55);
    const a = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    const pr = Math.round(baseR * alpha);
    const pg = Math.round(baseG * alpha);
    const pb = Math.round(baseB * alpha);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      buf[idx] = pr;
      buf[idx + 1] = pg;
      buf[idx + 2] = pb;
      buf[idx + 3] = a;
    }
  }
  return PIXI.Texture.fromBuffer(buf, width, height, {
    scaleMode: PIXI.SCALE_MODES.LINEAR,
    alphaMode: PIXI.ALPHA_MODES.PMA,
    mipmap: PIXI.MIPMAP_MODES.OFF,
  });
}

/** 构造真实镂空月牙多边形（不盖黑圆补丁，让丝滑月晕自然透过月牙凹口）。 */
function buildCrescentPolygon(cx: number, cy: number, r1: number, ox: number, oy: number, r2: number): number[] {
  const d = Math.hypot(ox, oy);
  const baseAng = Math.atan2(oy, ox);
  const cosA1 = Math.max(-1, Math.min(1, (r1 * r1 + d * d - r2 * r2) / (2 * r1 * d)));
  const alpha1 = Math.acos(cosA1);
  const start1 = baseAng + alpha1;
  const end1 = baseAng + Math.PI * 2 - alpha1;

  const cosA2 = Math.max(-1, Math.min(1, (r2 * r2 + d * d - r1 * r1) / (2 * r2 * d)));
  const alpha2 = Math.acos(cosA2);
  const invBase = baseAng + Math.PI;
  const start2 = invBase + alpha2;
  const end2 = invBase - alpha2;

  const pts: number[] = [];
  const seg1 = 26;
  for (let i = 0; i <= seg1; i++) {
    const a = start1 + ((end1 - start1) * i) / seg1;
    pts.push(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
  }
  const seg2 = 20;
  for (let i = 1; i < seg2; i++) {
    const a = start2 + ((end2 - start2) * i) / seg2;
    pts.push(cx + ox + Math.cos(a) * r2, cy + oy + Math.sin(a) * r2);
  }
  return pts;
}

function hashPhase(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 6283) / 1000;
}

export class HomeDayNightSystem {
  private _mode: HomeTimeMode = 'day';
  private _anim = { nf: 0 };
  private _targetNightFactor = 0;
  private _elapsed = 0;

  private _bgSprite: PIXI.Sprite | null = null;
  private _shellSprite: PIXI.Sprite | null = null;
  private _roomContainer: PIXI.Container | null = null;
  private _spriteMap: ReadonlyMap<string, PIXI.Sprite> | null = null;
  private _getHouse: (() => HomeHouseDef) | null = null;
  private _getPlacements: (() => readonly HomePlacement[]) | null = null;
  private _bgSkyRoot: PIXI.Container | null = null;
  private _stars: StarDot[] = [];

  private _overlayRoot: PIXI.Container | null = null;
  private _nightVeil: PIXI.Graphics | null = null;
  private _haloLayer: PIXI.Container | null = null;
  private _spillPool: PIXI.Sprite[] = [];
  private _bloomPool: PIXI.Sprite[] = [];

  private _softWideTex: PIXI.Texture | null = null;
  private _radialTex: PIXI.Texture | null = null;
  private _skyGradTex: PIXI.Texture | null = null;
  private _starTex: PIXI.Texture | null = null;

  private _activeLights: ActiveLightSource[] = [];
  private _hasFlickerLights = false;
  private _litIds = new Set<string>();
  private _visitedSprites = new Set<PIXI.Sprite>();
  private _forceDirty = true;
  private _lastAppliedNf = -1;

  private _viewW = 750;
  private _viewH = 1334;

  get mode(): HomeTimeMode { return this._mode; }
  get isNight(): boolean { return this._mode === 'night'; }
  get nightFactor(): number { return this._anim.nf; }

  setMode(mode: HomeTimeMode, immediate = false): void {
    this._mode = mode;
    const target = mode === 'night' ? 1 : 0;
    this._targetNightFactor = target;
    TweenManager.cancelTarget(this._anim);

    if (immediate) {
      this._anim.nf = target;
      this._forceDirty = true;
      this._applyStaticLayers(target);
      return;
    }

    // 使用全局 TweenManager 平滑驱动昼夜渐变，并在每帧立刻同步天空与底图染色
    TweenManager.to({
      target: this._anim,
      props: { nf: target },
      duration: TRANSITION_DURATION,
      ease: Ease.easeInOutQuad,
      onUpdate: () => {
        this._forceDirty = true;
        this._applyStaticLayers(this._anim.nf);
      },
      onComplete: () => {
        this._anim.nf = target;
        this._forceDirty = true;
        this._applyStaticLayers(target);
      },
    });
    this._forceDirty = true;
  }

  /** 绑定背景底图与房壳 Sprite，用于硬件级昼夜染色。 */
  setBackgroundSprite(sp: PIXI.Sprite | null): void {
    this._bgSprite = sp;
    this._applyStaticLayers(this._anim.nf);
  }

  setShellSprite(sp: PIXI.Sprite | null): void {
    this._shellSprite = sp;
    this._applyStaticLayers(this._anim.nf);
  }

  /** 绑定房间容器与家具精灵映射，确保 setMode / Tween / 新摆家具均立即同步夜晚压暗染色。 */
  bindRoom(
    roomContainer: PIXI.Container | null,
    spriteMap: ReadonlyMap<string, PIXI.Sprite> | null,
    getHouse: (() => HomeHouseDef) | null,
    getPlacements: (() => readonly HomePlacement[]) | null,
  ): void {
    this._roomContainer = roomContainer;
    this._spriteMap = spriteMap;
    this._getHouse = getHouse;
    this._getPlacements = getPlacements;
    this.syncFurnitureTints();
  }

  /** 立即按当前昼夜系数同步一次全部家具染色（供新摆放、拖拽、切昼夜瞬间调用，零闪白）。 */
  syncFurnitureTints(): void {
    const nf = Math.max(0, Math.min(1, this._anim.nf));
    if (this._roomContainer && !this._roomContainer.destroyed && this._spriteMap && this._getHouse && this._getPlacements) {
      const house = this._getHouse();
      const placements = this._getPlacements();
      this._collectLights(this._roomContainer, house, this._shellSprite, placements, this._spriteMap);
      this._applyRoomTints(nf, this._roomContainer, this._shellSprite, placements, this._spriteMap);
    } else if (this._roomContainer && !this._roomContainer.destroyed) {
      this._applyRoomTints(nf, this._roomContainer, this._shellSprite, [], this._spriteMap ?? new Map());
    }
  }

  /** 确保 4 张逐像素平滑纹理已创建（仅占约 131 KB 显存，退出场景时统一销毁）。 */
  private _ensureTextures(): void {
    if (!this._softWideTex || this._softWideTex.destroyed) {
      this._softWideTex = createSmoothRadialTexture(RADIAL_TEX_SIZE, 2.6, 'gaussian');
    }
    if (!this._radialTex || this._radialTex.destroyed) {
      this._radialTex = createSmoothRadialTexture(RADIAL_TEX_SIZE, 2.0, 'lamp');
    }
    if (!this._skyGradTex || this._skyGradTex.destroyed) {
      this._skyGradTex = createSkyGradientTexture(128);
    }
    if (!this._starTex || this._starTex.destroyed) {
      this._starTex = createStarSpriteTexture(16);
    }
  }

  /** 挂载外景夜空层（放在背景草地之后、房壳之前，确保星月绝不穿墙）。 */
  attachBackgroundSky(bgLayer: PIXI.Container, w: number, h: number): void {
    this._viewW = w;
    this._viewH = h;
    this._ensureTextures();
    if (this._bgSkyRoot && !this._bgSkyRoot.destroyed) {
      this._bgSkyRoot.parent?.removeChild(this._bgSkyRoot);
      this._bgSkyRoot.destroy({ children: true });
    }
    this._stars = [];

    const sky = new PIXI.Container();
    sky.eventMode = 'none';
    sky.interactiveChildren = false;

    const safeTop = Math.max(46, Number.isFinite(Game.safeTop) ? Game.safeTop + 4 : 96);

    // 1. 顶部深靛蓝暮夜天穹（4×128 连续硬件线性渐变，零水平色带）
    if (this._skyGradTex) {
      const gradSp = new PIXI.Sprite(this._skyGradTex);
      gradSp.width = w;
      gradSp.height = h * 0.62;
      gradSp.eventMode = 'none';
      sky.addChild(gradSp);
    }

    // 2. 左上方柔和弯月 + 丝滑高斯月晕（零同心圆色带，真实镂空月牙）
    const moonX = Math.round(w * 0.25);
    const moonY = Math.max(176, safeTop + 114);
    if (this._softWideTex) {
      const outerAura = new PIXI.Sprite(this._softWideTex);
      outerAura.anchor.set(0.5);
      outerAura.position.set(moonX, moonY);
      outerAura.width = 250;
      outerAura.height = 250;
      outerAura.tint = 0xDCE8FF;
      outerAura.alpha = 0.26;
      outerAura.blendMode = PIXI.BLEND_MODES.SCREEN;
      outerAura.eventMode = 'none';
      sky.addChild(outerAura);

      const innerAura = new PIXI.Sprite(this._softWideTex);
      innerAura.anchor.set(0.5);
      innerAura.position.set(moonX, moonY);
      innerAura.width = 112;
      innerAura.height = 112;
      innerAura.tint = 0xFFF3C8;
      innerAura.alpha = 0.30;
      innerAura.blendMode = PIXI.BLEND_MODES.SCREEN;
      innerAura.eventMode = 'none';
      sky.addChild(innerAura);
    }

    const moon = new PIXI.Graphics();
    moon.beginFill(0xFFF6D4, 0.96);
    moon.drawPolygon(buildCrescentPolygon(moonX, moonY, 21, 8.5, -3.5, 17.5));
    moon.endFill();
    sky.addChild(moon);

    // 3. 确定性 34 颗闪烁星点（共享 1 张 16×16 柔光星芒纹理，合批为 1 次 Draw Call）
    let seed = 42917;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    if (this._starTex) {
      for (let i = 0; i < 34; i++) {
        const rx = 0.05 + nextRand() * 0.90;
        const ry = 0.04 + nextRand() * 0.34;
        const sparkle = i % 3 === 0;
        const sizePx = sparkle ? (12 + nextRand() * 7) : (6 + nextRand() * 5);
        const tint = i % 5 === 0 ? 0xFFE9A8 : i % 2 === 0 ? 0xD8EEFF : 0xFFFFFF;
        const sp = new PIXI.Sprite(this._starTex);
        sp.anchor.set(0.5);
        sp.width = sizePx;
        sp.height = sizePx;
        sp.tint = tint;
        sp.eventMode = 'none';
        sp.position.set(rx * w, ry * h);
        sky.addChild(sp);
        this._stars.push({
          sp,
          baseAlpha: 0.55 + nextRand() * 0.45,
          speed: 1.4 + nextRand() * 2.2,
          phase: nextRand() * Math.PI * 2,
        });
      }
    }

    this._bgSkyRoot = sky;
    bgLayer.addChild(sky);
    this._applyStaticLayers(this._anim.nf);
  }

  /** 挂载全屏氛围幕布与双层柔光池（置于房间层之上、所有 HUD 之下）。 */
  attachOverlay(overlayHost: PIXI.Container, w: number, h: number): void {
    this._viewW = w;
    this._viewH = h;
    this._ensureTextures();
    if (this._overlayRoot && !this._overlayRoot.destroyed) {
      this._overlayRoot.parent?.removeChild(this._overlayRoot);
      this._overlayRoot.destroy({ children: true });
    }
    this._spillPool = [];
    this._bloomPool = [];

    const root = new PIXI.Container();
    root.eventMode = 'none';
    root.interactiveChildren = false;

    // 轻薄月夜氛围幕布（常规 alpha 混合，全设备 100% 生效）
    const veil = new PIXI.Graphics();
    veil.eventMode = 'none';
    veil.beginFill(0x0A1436, 1);
    veil.drawRect(0, 0, w, h);
    veil.endFill();
    veil.alpha = 0;
    this._nightVeil = veil;
    root.addChild(veil);

    // 逐像素平滑暖光容器（由 SCREEN 宽幅暖光池 + 轻柔 ADD 灯芯漫反射组成，零硬边色带）
    const haloLayer = new PIXI.Container();
    haloLayer.eventMode = 'none';
    haloLayer.interactiveChildren = false;
    this._haloLayer = haloLayer;
    root.addChild(haloLayer);

    this._overlayRoot = root;
    overlayHost.addChild(root);
    this._forceDirty = true;
    this._applyStaticLayers(this._anim.nf);
  }

  markDirty(): void {
    this._forceDirty = true;
  }

  /** 每帧同步星空闪烁、昼夜过渡与发光家具暖光池（白天稳态 0 开销，夜晚稳态 0 对象分配）。 */
  tick(
    dt: number,
    roomContainer: PIXI.Container,
    house: HomeHouseDef,
    shellSprite: PIXI.Sprite | null,
    placements: readonly HomePlacement[],
    spriteMap: ReadonlyMap<string, PIXI.Sprite>,
  ): void {
    const transitioning = Math.abs(this._anim.nf - this._targetNightFactor) > 0.001;
    // 白天稳态快路径：无需过渡且无脏标记时 0 分配、0 遍历立刻返回
    if (!transitioning && !this._forceDirty && this._anim.nf <= 0.005) {
      return;
    }

    this._elapsed += dt;

    // 若 TweenManager 未接管，则兜底平滑收敛到目标昼夜值
    if (transitioning) {
      const dir = this._targetNightFactor > this._anim.nf ? 1 : -1;
      const step = (dir * dt) / TRANSITION_DURATION;
      const next = this._anim.nf + step;
      if ((dir > 0 && next >= this._targetNightFactor) || (dir < 0 && next <= this._targetNightFactor)) {
        this._anim.nf = this._targetNightFactor;
      }
      this._forceDirty = true;
    }

    const nf = Math.max(0, Math.min(1, this._anim.nf));
    const nfChanged = Math.abs(nf - this._lastAppliedNf) > 0.0005;

    if (this._forceDirty || nfChanged) {
      this._lastAppliedNf = nf;
      this._applyStaticLayers(nf, false);
      this._collectLights(roomContainer, house, shellSprite, placements, spriteMap);
      this._applyRoomTints(nf, roomContainer, shellSprite, placements, spriteMap);
    }

    if (nf > 0.005) {
      for (let i = 0; i < this._stars.length; i++) {
        const s = this._stars[i];
        if (!s.sp.destroyed) {
          s.sp.alpha = s.baseAlpha * (0.55 + 0.45 * Math.sin(this._elapsed * s.speed + s.phase));
        }
      }
    }

    if (!this._overlayRoot || this._overlayRoot.destroyed) {
      this._forceDirty = false;
      return;
    }
    if (nf <= 0.005) {
      this._overlayRoot.visible = false;
      this._forceDirty = false;
      return;
    }
    this._overlayRoot.visible = true;

    if (this._forceDirty || nfChanged || this._hasFlickerLights) {
      this._forceDirty = false;
      this._renderHalos(nf);
    }
  }

  destroy(): void {
    TweenManager.cancelTarget(this._anim);
    this._stars = [];
    this._activeLights = [];
    this._hasFlickerLights = false;
    this._litIds.clear();
    this._visitedSprites.clear();
    this._lastAppliedNf = -1;
    this._bgSprite = null;
    this._shellSprite = null;
    this._roomContainer = null;
    this._spriteMap = null;
    this._getHouse = null;
    this._getPlacements = null;
    if (this._bgSkyRoot && !this._bgSkyRoot.destroyed) {
      this._bgSkyRoot.destroy({ children: true });
    }
    this._bgSkyRoot = null;
    if (this._overlayRoot && !this._overlayRoot.destroyed) {
      this._overlayRoot.destroy({ children: true });
    }
    this._overlayRoot = null;
    this._nightVeil = null;
    this._haloLayer = null;
    this._spillPool = [];
    this._bloomPool = [];
    if (this._softWideTex && !this._softWideTex.destroyed) this._softWideTex.destroy(true);
    if (this._radialTex && !this._radialTex.destroyed) this._radialTex.destroy(true);
    if (this._skyGradTex && !this._skyGradTex.destroyed) this._skyGradTex.destroy(true);
    if (this._starTex && !this._starTex.destroyed) this._starTex.destroy(true);
    this._softWideTex = null;
    this._radialTex = null;
    this._skyGradTex = null;
    this._starTex = null;
  }

  private _applyStaticLayers(nf: number, syncFurniture = true): void {
    const t = Math.max(0, Math.min(1, nf));
    if (this._bgSprite && !this._bgSprite.destroyed) {
      this._bgSprite.tint = lerpTint(BG_NIGHT_RGB, t);
    }
    if (this._shellSprite && !this._shellSprite.destroyed) {
      this._shellSprite.tint = lerpTint(SHELL_NIGHT_RGB, t);
    }
    if (this._bgSkyRoot && !this._bgSkyRoot.destroyed) {
      this._bgSkyRoot.visible = t > 0.005;
      this._bgSkyRoot.alpha = t;
    }
    if (this._nightVeil && !this._nightVeil.destroyed) {
      this._nightVeil.alpha = 0.15 * t;
    }
    if (this._overlayRoot && !this._overlayRoot.destroyed) {
      this._overlayRoot.visible = t > 0.005;
    }
    // 每次昼夜插值推进时，立即同步全部家具与房壳染色（绝不依赖外部 tick 才压暗家具！）
    if (syncFurniture) {
      this.syncFurnitureTints();
    }
  }

  private _applyRoomTints(
    nf: number,
    roomContainer: PIXI.Container | null,
    shellSprite: PIXI.Sprite | null,
    placements: readonly HomePlacement[],
    spriteMap: ReadonlyMap<string, PIXI.Sprite>,
  ): void {
    if (shellSprite && !shellSprite.destroyed) {
      shellSprite.tint = lerpTint(SHELL_NIGHT_RGB, nf);
    }
    const darkTint = lerpTint(FURN_DARK_RGB, nf);
    const litTint = lerpTint(FURN_LIT_RGB, nf);
    const rs = roomContainer?.scale.x || 1;
    const rx = roomContainer?.x ?? 0;
    const ry = roomContainer?.y ?? 0;
    const visited = this._visitedSprites;
    visited.clear();

    for (const p of placements) {
      const sp = spriteMap.get(p.instanceId);
      if (!sp || sp.destroyed) continue;
      visited.add(sp);
      if (this._litIds.has(p.instanceId)) {
        sp.tint = litTint;
        continue;
      }
      if (nf > 0.005 && this._activeLights.length > 0) {
        const sx = rx + sp.x * rs;
        const sy = ry + (sp.y - Math.abs(sp.height) * 0.32) * rs;
        let warmth = 0;
        for (const l of this._activeLights) {
          const dist = Math.hypot(sx - l.sx, sy - l.sy);
          const reach = Math.max(40, l.radius * 1.15);
          if (dist < reach) {
            const w = Math.pow(1 - dist / reach, 1.4) * Math.min(1, l.intensity);
            if (w > warmth) warmth = w;
          }
        }
        sp.tint = warmth > 0.02
          ? lerpBlendedTint(FURN_DARK_RGB, FURN_WARM_NEAR_RGB, warmth * 0.78, nf)
          : darkTint;
      } else {
        sp.tint = darkTint;
      }
    }

    // 兜底扫一遍房间容器内其余家具精灵（如刚拖出托盘、或尚未入表的临时家具），保证零漏网亮白
    if (roomContainer && !roomContainer.destroyed) {
      for (const child of roomContainer.children) {
        if (child === shellSprite || !(child instanceof PIXI.Sprite) || child.destroyed) continue;
        if (!visited.has(child)) {
          child.tint = darkTint;
        }
      }
    }
  }

  private _collectLights(
    roomContainer: PIXI.Container,
    house: HomeHouseDef,
    shellSprite: PIXI.Sprite | null,
    placements: readonly HomePlacement[],
    spriteMap: ReadonlyMap<string, PIXI.Sprite>,
  ): void {
    const out: ActiveLightSource[] = [];
    this._litIds.clear();
    const rs = roomContainer.scale.x || 1;
    const rx = roomContainer.x;
    const ry = roomContainer.y;

    if (shellSprite && house.builtInLights?.length) {
      const sw = Math.abs(shellSprite.width);
      const sh = Math.abs(shellSprite.height);
      house.builtInLights.forEach((bl, idx) => {
        const lx = shellSprite.x + bl.nx * sw;
        const ly = shellSprite.y + bl.ny * sh;
        out.push({
          key: `house_light_${idx}`,
          sx: rx + lx * rs,
          sy: ry + ly * rs,
          radius: bl.radius * rs,
          color: bl.color,
          intensity: bl.intensity,
          flicker: !!bl.flicker,
          haloScale: bl.haloScale ?? 0.9,
          phase: hashPhase(`house_light_${idx}`),
        });
      });
    }

    for (const p of placements) {
      const def = getHomeFurn(p.furnId);
      if (!def) continue;
      const resolved = resolveHomeFurnLight(def, p.interactionState);
      if (!resolved) continue;
      const sp = spriteMap.get(p.instanceId);
      if (!sp || sp.destroyed) continue;

      this._litIds.add(p.instanceId);
      const spW = Math.abs(sp.width);
      const spH = Math.abs(sp.height);
      const flipSign = sp.scale.x < 0 ? -1 : 1;
      const lx = sp.x + resolved.offsetX * spW * flipSign;
      const ly = sp.y + resolved.offsetY * spH;
      const scaleFactor = Math.max(0.65, Math.min(1.5, Math.sqrt(Math.max(0.3, p.scale))));

      out.push({
        key: p.instanceId,
        sx: rx + lx * rs,
        sy: ry + ly * rs,
        radius: resolved.radius * scaleFactor * rs,
        color: resolved.color,
        intensity: resolved.intensity,
        flicker: resolved.flicker,
        haloScale: resolved.haloScale,
        phase: hashPhase(p.instanceId),
      });
    }

    this._activeLights = out;
    this._hasFlickerLights = out.some((l) => l.flicker);
  }

  private _renderHalos(nf: number): void {
    const layer = this._haloLayer;
    if (!layer || layer.destroyed || !this._softWideTex || !this._radialTex) return;

    for (let i = 0; i < this._activeLights.length; i++) {
      const l = this._activeLights[i];
      const flick = l.flicker
        ? 0.93 + 0.07 * Math.sin(this._elapsed * 5.2 + l.phase) + 0.03 * Math.sin(this._elapsed * 10.6 + l.phase)
        : 1;

      // 1. 宽幅高斯暖光池（SCREEN 混合：柔和提亮并暖化冷夜木墙与树干，且绝不把灯罩本身烧成死白）
      let spill = this._spillPool[i];
      if (!spill || spill.destroyed) {
        spill = new PIXI.Sprite(this._softWideTex);
        spill.anchor.set(0.5);
        spill.blendMode = PIXI.BLEND_MODES.SCREEN;
        spill.eventMode = 'none';
        layer.addChild(spill);
        this._spillPool[i] = spill;
      }
      const spillSize = l.radius * 2.65 * l.haloScale * flick;
      spill.visible = true;
      spill.position.set(l.sx, l.sy);
      spill.width = spillSize;
      spill.height = spillSize;
      spill.tint = richSpillTint(l.color);
      spill.alpha = Math.min(0.54, l.intensity * nf * 0.56 * flick);

      // 2. 轻柔灯芯漫反射光晕（ADD 混合：赋予灯罩/火苗一缕温润光感，边缘无任何硬圈）
      let bloom = this._bloomPool[i];
      if (!bloom || bloom.destroyed) {
        bloom = new PIXI.Sprite(this._radialTex);
        bloom.anchor.set(0.5);
        bloom.blendMode = PIXI.BLEND_MODES.ADD;
        bloom.eventMode = 'none';
        layer.addChild(bloom);
        this._bloomPool[i] = bloom;
      }
      const bloomSize = l.radius * 1.18 * l.haloScale * flick;
      bloom.visible = true;
      bloom.position.set(l.sx, l.sy);
      bloom.width = bloomSize;
      bloom.height = bloomSize;
      bloom.tint = l.color;
      bloom.alpha = Math.min(0.26, l.intensity * nf * 0.26 * flick);
    }

    for (let i = this._activeLights.length; i < this._spillPool.length; i++) {
      if (this._spillPool[i] && !this._spillPool[i].destroyed) this._spillPool[i].visible = false;
      if (this._bloomPool[i] && !this._bloomPool[i].destroyed) this._bloomPool[i].visible = false;
    }
  }
}
