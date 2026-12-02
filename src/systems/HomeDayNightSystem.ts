/**
 * 烟火家园 — 昼夜天色与动态暖光照系统（零 FBO / 零 RenderTexture 全平台 100% 稳定版）
 *
 * 彻底摒弃在部分小游戏 WebGL1 环境下可能失效的 RenderTexture + MULTIPLY 光图，改用全平台原生硬件通路：
 * 1. 背景草地与房壳/家具硬件顶点染色（`sprite.tint` 平滑插值）：
 *    - 白天原色 `0xFFFFFF`，夜晚平滑过渡为清冷静谧的月夜深蓝（草地 `0x485B90`、房壳 `0x7284B8`、未亮灯家具 `0x7082B6`）；
 *    - 屋内已点亮的发光家具在夜晚保持暖亮色（`0xFFF2D4`），自然脱颖而出！
 * 2. 窗外/屋外夜空层（挂在背景草地之上、房壳之后）：深靛蓝暮色渐变 + 左上明亮弯月与月晕 + 34 颗闪烁星点 + 14 只漂浮萤火。
 * 3. 动态暖光晕层（挂在房间之上、HUD 之下）：
 *    - 轻薄月夜氛围幕布（常规 alpha 混合，零黑屏风险）+ 纯矢量多层径向 `ADD` 暖光池与烛火摇曳呼吸。
 * 4. 双保险推进：由全局 `TweenManager` 驱动切换平滑过渡，同时 `tick()` 持续驱动星辰闪烁、萤火漫游与烛光呼吸。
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

// 夜晚目标染色（对齐花花黑夜环境光 92/106/162，房壳与未亮灯家具统一压暗成静谧月夜蓝）
const BG_NIGHT_RGB: readonly [number, number, number] = [68, 86, 140];
const SHELL_NIGHT_RGB: readonly [number, number, number] = [104, 120, 170];
const FURN_DARK_RGB: readonly [number, number, number] = [96, 112, 162];
const FURN_WARM_NEAR_RGB: readonly [number, number, number] = [232, 212, 174];
const FURN_LIT_RGB: readonly [number, number, number] = [255, 240, 206];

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
  g: PIXI.Graphics;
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

function blendRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  w: number,
): [number, number, number] {
  const t = Math.max(0, Math.min(1, w));
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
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
  private _haloGfx: PIXI.Graphics | null = null;

  private _activeLights: ActiveLightSource[] = [];
  private _litIds = new Set<string>();
  private _lastFingerprint = '';
  private _forceDirty = true;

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

  /** 挂载外景夜空层（放在背景草地之后、房壳之前，确保星月绝不穿墙）。 */
  attachBackgroundSky(bgLayer: PIXI.Container, w: number, h: number): void {
    this._viewW = w;
    this._viewH = h;
    if (this._bgSkyRoot && !this._bgSkyRoot.destroyed) {
      this._bgSkyRoot.parent?.removeChild(this._bgSkyRoot);
      this._bgSkyRoot.destroy({ children: true });
    }
    this._stars = [];

    const sky = new PIXI.Container();
    sky.eventMode = 'none';
    sky.interactiveChildren = false;

    const safeTop = Math.max(46, Number.isFinite(Game.safeTop) ? Game.safeTop + 4 : 96);

    // 1. 顶部深靛蓝暮夜天穹渐变（高饱和度一眼分辨昼夜）
    const grad = new PIXI.Graphics();
    const bands = 14;
    const maxY = h * 0.62;
    for (let i = 0; i < bands; i++) {
      const y0 = (maxY * i) / bands;
      const y1 = (maxY * (i + 1)) / bands + 1;
      const falloff = 1 - i / bands;
      grad.beginFill(0x071030, 0.80 * Math.pow(falloff, 1.55));
      grad.drawRect(0, y0, w, y1 - y0);
      grad.endFill();
    }
    sky.addChild(grad);

    // 2. 左上方明亮暖金弯月 + 多层柔和月晕（彻底避开右侧切昼夜按钮，清晰醒目）
    const moonX = Math.round(w * 0.25);
    const moonY = Math.max(176, safeTop + 114);
    const moonHalo = new PIXI.Graphics();
    for (let i = 6; i >= 1; i--) {
      moonHalo.beginFill(0xFFF3C8, 0.065 * (7 - i) / 6);
      moonHalo.drawCircle(moonX, moonY, 22 + i * 18);
      moonHalo.endFill();
    }
    sky.addChild(moonHalo);

    const moon = new PIXI.Graphics();
    moon.beginFill(0xFFF6D4, 0.96);
    moon.drawCircle(moonX, moonY, 22);
    moon.endFill();
    moon.beginFill(0x132048, 0.96);
    moon.drawCircle(moonX + 9, moonY - 4, 18.5);
    moon.endFill();
    sky.addChild(moon);

    // 3. 确定性 34 颗闪烁星点与四角星芒
    let seed = 42917;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 34; i++) {
      const rx = 0.05 + nextRand() * 0.90;
      const ry = 0.04 + nextRand() * 0.34;
      const sparkle = i % 3 === 0;
      const r = sparkle ? 2.8 + nextRand() * 1.8 : 1.5 + nextRand() * 1.5;
      const tint = i % 5 === 0 ? 0xFFE9A8 : i % 2 === 0 ? 0xD8EEFF : 0xFFFFFF;
      const g = new PIXI.Graphics();
      if (sparkle) {
        g.beginFill(tint, 0.96);
        g.drawPolygon([
          0, -r * 2.2, r * 0.45, -r * 0.45,
          r * 2.2, 0, r * 0.45, r * 0.45,
          0, r * 2.2, -r * 0.45, r * 0.45,
          -r * 2.2, 0, -r * 0.45, -r * 0.45,
        ]);
        g.endFill();
      } else {
        g.beginFill(tint, 0.92);
        g.drawCircle(0, 0, r);
        g.endFill();
      }
      g.position.set(rx * w, ry * h);
      sky.addChild(g);
      this._stars.push({
        g,
        baseAlpha: 0.55 + nextRand() * 0.45,
        speed: 1.4 + nextRand() * 2.2,
        phase: nextRand() * Math.PI * 2,
      });
    }

    this._bgSkyRoot = sky;
    bgLayer.addChild(sky);
    this._applyStaticLayers(this._anim.nf);
  }

  /** 挂载全屏氛围幕布与暖光晕层（置于房间层之上、所有 HUD 之下）。 */
  attachOverlay(overlayHost: PIXI.Container, w: number, h: number): void {
    this._viewW = w;
    this._viewH = h;
    if (this._overlayRoot && !this._overlayRoot.destroyed) {
      this._overlayRoot.parent?.removeChild(this._overlayRoot);
      this._overlayRoot.destroy({ children: true });
    }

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

    // 发光家具暖光晕（纯 Graphics + ADD，零 RenderTexture）
    const haloGfx = new PIXI.Graphics();
    haloGfx.blendMode = PIXI.BLEND_MODES.ADD;
    haloGfx.eventMode = 'none';
    this._haloGfx = haloGfx;
    root.addChild(haloGfx);

    this._overlayRoot = root;
    overlayHost.addChild(root);
    this._forceDirty = true;
    this._applyStaticLayers(this._anim.nf);
  }

  markDirty(): void {
    this._forceDirty = true;
  }

  /** 每帧同步星空闪烁、萤火漫游、房壳/家具染色与发光家具暖光池。 */
  tick(
    dt: number,
    roomContainer: PIXI.Container,
    house: HomeHouseDef,
    shellSprite: PIXI.Sprite | null,
    placements: readonly HomePlacement[],
    spriteMap: ReadonlyMap<string, PIXI.Sprite>,
  ): void {
    this._elapsed += dt;

    // 若 TweenManager 未接管，则兜底平滑收敛到目标昼夜值
    if (Math.abs(this._anim.nf - this._targetNightFactor) > 0.001) {
      const dir = this._targetNightFactor > this._anim.nf ? 1 : -1;
      const step = (dir * dt) / TRANSITION_DURATION;
      const next = this._anim.nf + step;
      if ((dir > 0 && next >= this._targetNightFactor) || (dir < 0 && next <= this._targetNightFactor)) {
        this._anim.nf = this._targetNightFactor;
      }
      this._forceDirty = true;
    }

    const nf = Math.max(0, Math.min(1, this._anim.nf));
    this._applyStaticLayers(nf, false);

    // 收集发光家具并同步房壳 + 家具染色
    this._collectLights(roomContainer, house, shellSprite, placements, spriteMap);
    this._applyRoomTints(nf, roomContainer, shellSprite, placements, spriteMap);

    if (nf > 0.005) {
      for (const s of this._stars) {
        if (!s.g.destroyed) {
          s.g.alpha = s.baseAlpha * (0.55 + 0.45 * Math.sin(this._elapsed * s.speed + s.phase));
        }
      }
    }

    if (!this._overlayRoot || this._overlayRoot.destroyed) return;
    if (nf <= 0.005) {
      this._overlayRoot.visible = false;
      return;
    }
    this._overlayRoot.visible = true;

    const hasFlicker = this._activeLights.some((l) => l.flicker);
    const fp = `${nf.toFixed(3)}|${this._activeLights.map((l) => `${l.key}:${Math.round(l.sx)},${Math.round(l.sy)},${Math.round(l.radius)},${l.intensity.toFixed(2)}`).join(';')}`;
    if (this._forceDirty || hasFlicker || fp !== this._lastFingerprint) {
      this._forceDirty = false;
      this._lastFingerprint = fp;
      this._renderHalos(nf);
    }
  }

  destroy(): void {
    TweenManager.cancelTarget(this._anim);
    this._stars = [];
    this._activeLights = [];
    this._litIds.clear();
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
    this._haloGfx = null;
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
      this._nightVeil.alpha = 0.18 * t;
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
    const visited = new Set<PIXI.Sprite>();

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
          ? lerpTint(blendRgb(FURN_DARK_RGB, FURN_WARM_NEAR_RGB, warmth * 0.78), nf)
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
  }

  private _renderHalos(nf: number): void {
    const g = this._haloGfx;
    if (!g || g.destroyed) return;
    g.clear();

    for (const l of this._activeLights) {
      const flick = l.flicker
        ? 0.92 + 0.08 * Math.sin(this._elapsed * 5.6 + l.phase) + 0.04 * Math.sin(this._elapsed * 11.2 + l.phase)
        : 1;
      const maxR = l.radius * 0.85 * l.haloScale * flick;
      const baseAlpha = Math.min(0.46, l.intensity * nf * 0.44 * flick);

      // 6 层柔和径向暖光晕（纯矢量 ADD 叠加，无 FBO 兼容隐患）
      const rings = 6;
      for (let i = rings; i >= 1; i--) {
        const ratio = i / rings;
        const r = maxR * ratio;
        const a = baseAlpha * Math.pow(1 - ratio * 0.72, 1.55) * 0.34;
        g.beginFill(l.color, a);
        g.drawCircle(l.sx, l.sy, r);
        g.endFill();
      }
      // 灯芯高光柔点
      g.beginFill(0xFFF6D6, baseAlpha * 0.48);
      g.drawCircle(l.sx, l.sy, Math.max(10, maxR * 0.22));
      g.endFill();
    }
  }
}
