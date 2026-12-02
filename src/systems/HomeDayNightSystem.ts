/**
 * 烟火家园 — 昼夜天色与动态暖光照系统（精简移植自 game2D_huahua RoomDayNightSystem.ts）
 *
 * 零美术重绘、全平台兼容：
 * 1. 窗外/屋外夜空层（挂在背景草地之上、房壳之后）：深蓝暮色渐变 + 柔和弯月 + 26 颗闪烁星点 + 漂浮萤火。
 * 2. 动态光图层（挂在房间之上、HUD 之下）：
 *    - 使用 256×512 `PIXI.RenderTexture`（`MULTIPLY` 混合模式）将整屏平滑压暗为温馨童话夜色；
 *    - 屋内每盏发光家具与橡树小屋自带的屋檐小木灯笼，以 `ADD` 模式在光图上刷出柔和径向暖光池，
 *      同时叠加顶部 `ADD` 暖光晕与微光摇曳呼吸；
 *    - 若个别低端设备 FBO 异常，自动降级为半透明暮色幕布 + `ADD` 暖光晕，绝不黑屏报错。
 */
import * as PIXI from 'pixi.js';
import { Game } from '@/core/Game';
import {
  getHomeFurn,
  resolveHomeFurnLight,
  type HomeHouseDef,
} from '@/sim/homeCatalog';
import type { HomePlacement, HomeTimeMode } from '@/sim/home';

const LIGHTMAP_W = 256;
const LIGHTMAP_H = 512;
const RADIAL_TEX_SIZE = 128;
const TRANSITION_DURATION = 0.56;

const NIGHT_AMBIENT_R = 92;
const NIGHT_AMBIENT_G = 106;
const NIGHT_AMBIENT_B = 162;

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

interface FireflyDot {
  g: PIXI.Graphics;
  baseX: number;
  baseY: number;
  ampX: number;
  ampY: number;
  speed: number;
  phase: number;
}

function rgbToHex(r: number, g: number, b: number): number {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return (cr << 16) | (cg << 8) | cb;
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
  private _nightFactor = 0;
  private _targetNightFactor = 0;
  private _elapsed = 0;

  private _bgSkyRoot: PIXI.Container | null = null;
  private _stars: StarDot[] = [];
  private _fireflies: FireflyDot[] = [];

  private _overlayRoot: PIXI.Container | null = null;
  private _lightmapSprite: PIXI.Sprite | null = null;
  private _fallbackWash: PIXI.Graphics | null = null;
  private _haloLayer: PIXI.Container | null = null;

  private _useLightmapRt = true;
  private _lightmapRt: PIXI.RenderTexture | null = null;
  private _lightmapStage: PIXI.Container | null = null;
  private _lightmapAmbientBg: PIXI.Graphics | null = null;
  private _lightmapStampPool: PIXI.Sprite[] = [];
  private _radialTex: PIXI.RenderTexture | null = null;

  private _haloPool: PIXI.Sprite[] = [];
  private _corePool: PIXI.Sprite[] = [];
  private _fallbackHaloGfx: PIXI.Graphics | null = null;

  private _activeLights: ActiveLightSource[] = [];
  private _lastFingerprint = '';
  private _forceDirty = true;

  private _viewW = 750;
  private _viewH = 1334;

  get mode(): HomeTimeMode { return this._mode; }
  get isNight(): boolean { return this._mode === 'night'; }

  setMode(mode: HomeTimeMode, immediate = false): void {
    this._mode = mode;
    this._targetNightFactor = mode === 'night' ? 1 : 0;
    if (immediate) this._nightFactor = this._targetNightFactor;
    this._forceDirty = true;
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
    this._fireflies = [];

    const sky = new PIXI.Container();
    sky.eventMode = 'none';
    sky.interactiveChildren = false;

    // 1. 顶部深蓝暮色渐变
    const grad = new PIXI.Graphics();
    const bands = 10;
    const maxY = h * 0.66;
    for (let i = 0; i < bands; i++) {
      const y0 = (maxY * i) / bands;
      const y1 = (maxY * (i + 1)) / bands + 1;
      const falloff = 1 - i / bands;
      grad.beginFill(0x0c1438, 0.48 * falloff * falloff);
      grad.drawRect(0, y0, w, y1 - y0);
      grad.endFill();
    }
    sky.addChild(grad);

    // 2. 右上柔和弯月 + 月晕
    const moonX = w * 0.80;
    const moonY = Math.max(150, h * 0.145);
    const moonHalo = new PIXI.Graphics();
    for (let i = 5; i >= 1; i--) {
      moonHalo.beginFill(0xfff5d6, 0.045 * (6 - i) / 5);
      moonHalo.drawCircle(moonX, moonY, 18 + i * 16);
      moonHalo.endFill();
    }
    sky.addChild(moonHalo);

    const moon = new PIXI.Graphics();
    moon.beginFill(0xfff7dc, 0.90);
    moon.drawCircle(moonX, moonY, 18);
    moon.endFill();
    moon.beginFill(0x1a2654, 0.92);
    moon.drawCircle(moonX + 7.5, moonY - 3.5, 15);
    moon.endFill();
    sky.addChild(moon);

    // 3. 确定性 26 颗闪烁星点
    let seed = 42917;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 26; i++) {
      const rx = 0.05 + nextRand() * 0.90;
      const ry = 0.05 + nextRand() * 0.42;
      const sparkle = i % 4 === 0;
      const r = sparkle ? 2.5 + nextRand() * 1.5 : 1.3 + nextRand() * 1.3;
      const tint = i % 5 === 0 ? 0xffe9b5 : i % 3 === 0 ? 0xd9eeff : 0xffffff;
      const g = new PIXI.Graphics();
      if (sparkle) {
        g.beginFill(tint, 0.95);
        g.drawPolygon([
          0, -r * 2.1, r * 0.45, -r * 0.45,
          r * 2.1, 0, r * 0.45, r * 0.45,
          0, r * 2.1, -r * 0.45, r * 0.45,
          -r * 2.1, 0, -r * 0.45, -r * 0.45,
        ]);
        g.endFill();
      } else {
        g.beginFill(tint, 0.9);
        g.drawCircle(0, 0, r);
        g.endFill();
      }
      g.position.set(rx * w, ry * h);
      sky.addChild(g);
      this._stars.push({
        g,
        baseAlpha: 0.45 + nextRand() * 0.5,
        speed: 1.2 + nextRand() * 2.0,
        phase: nextRand() * Math.PI * 2,
      });
    }

    // 4. 草地周边漂浮萤火（10 只）
    for (let i = 0; i < 10; i++) {
      const g = new PIXI.Graphics();
      g.beginFill(0xffe988, 0.25);
      g.drawCircle(0, 0, 8);
      g.endFill();
      g.beginFill(0xfff9c4, 0.92);
      g.drawCircle(0, 0, 2.5);
      g.endFill();
      const bx = (0.08 + nextRand() * 0.84) * w;
      const by = (0.58 + nextRand() * 0.34) * h;
      g.position.set(bx, by);
      sky.addChild(g);
      this._fireflies.push({
        g,
        baseX: bx,
        baseY: by,
        ampX: 12 + nextRand() * 20,
        ampY: 8 + nextRand() * 14,
        speed: 0.6 + nextRand() * 0.9,
        phase: nextRand() * Math.PI * 2,
      });
    }

    sky.alpha = this._nightFactor;
    sky.visible = this._nightFactor > 0.005;
    this._bgSkyRoot = sky;
    bgLayer.addChild(sky);
  }

  /** 挂载全屏动态光图层（置于房间层之上、所有 HUD 之下）。 */
  attachOverlay(overlayHost: PIXI.Container, w: number, h: number): void {
    this._viewW = w;
    this._viewH = h;
    if (this._overlayRoot && !this._overlayRoot.destroyed) {
      this._overlayRoot.parent?.removeChild(this._overlayRoot);
      this._overlayRoot.destroy({ children: true });
    }
    this._haloPool = [];
    this._corePool = [];
    this._fallbackHaloGfx = null;

    this._initRenderResources();

    const root = new PIXI.Container();
    root.eventMode = 'none';
    root.interactiveChildren = false;

    if (this._useLightmapRt && this._lightmapRt) {
      const sp = new PIXI.Sprite(this._lightmapRt);
      sp.blendMode = PIXI.BLEND_MODES.MULTIPLY;
      sp.eventMode = 'none';
      sp.width = w;
      sp.height = h;
      this._lightmapSprite = sp;
      root.addChild(sp);
    } else {
      const wash = new PIXI.Graphics();
      wash.eventMode = 'none';
      this._fallbackWash = wash;
      root.addChild(wash);
    }

    const haloLayer = new PIXI.Container();
    haloLayer.eventMode = 'none';
    haloLayer.interactiveChildren = false;
    this._haloLayer = haloLayer;
    root.addChild(haloLayer);

    if (!this._radialTex) {
      const g = new PIXI.Graphics();
      g.blendMode = PIXI.BLEND_MODES.ADD;
      g.eventMode = 'none';
      this._fallbackHaloGfx = g;
      haloLayer.addChild(g);
    }

    this._overlayRoot = root;
    overlayHost.addChild(root);
    this._forceDirty = true;
  }

  markDirty(): void {
    this._forceDirty = true;
  }

  /** 每帧推进昼夜插值、星空闪烁、摇曳暖光并按需重绘光图。 */
  tick(
    dt: number,
    roomContainer: PIXI.Container,
    house: HomeHouseDef,
    shellSprite: PIXI.Sprite | null,
    placements: readonly HomePlacement[],
    spriteMap: ReadonlyMap<string, PIXI.Sprite>,
  ): void {
    this._elapsed += dt;

    if (Math.abs(this._nightFactor - this._targetNightFactor) > 0.001) {
      const dir = this._targetNightFactor > this._nightFactor ? 1 : -1;
      this._nightFactor = Math.max(0, Math.min(1, this._nightFactor + (dir * dt) / TRANSITION_DURATION));
      this._forceDirty = true;
    } else if (this._nightFactor !== this._targetNightFactor) {
      this._nightFactor = this._targetNightFactor;
      this._forceDirty = true;
    }

    const nf = this._nightFactor;
    if (this._bgSkyRoot && !this._bgSkyRoot.destroyed) {
      this._bgSkyRoot.visible = nf > 0.005;
      this._bgSkyRoot.alpha = nf;
      if (nf > 0.005) {
        for (const s of this._stars) {
          s.g.alpha = s.baseAlpha * (0.55 + 0.45 * Math.sin(this._elapsed * s.speed + s.phase));
        }
        for (const f of this._fireflies) {
          f.g.x = f.baseX + Math.sin(this._elapsed * f.speed + f.phase) * f.ampX;
          f.g.y = f.baseY + Math.cos(this._elapsed * f.speed * 0.8 + f.phase) * f.ampY;
          f.g.alpha = 0.35 + 0.65 * Math.abs(Math.sin(this._elapsed * f.speed * 1.4 + f.phase));
        }
      }
    }

    if (!this._overlayRoot || this._overlayRoot.destroyed) return;
    if (nf <= 0.005) {
      this._overlayRoot.visible = false;
      return;
    }
    this._overlayRoot.visible = true;

    // 收集屏幕设计坐标下的全部有效光源（房屋屋檐灯 + 屋内发光家具）
    this._collectLights(roomContainer, house, shellSprite, placements, spriteMap);

    const hasFlicker = this._activeLights.some((l) => l.flicker);
    const fp = `${nf.toFixed(3)}|${this._activeLights.map((l) => `${l.key}:${Math.round(l.sx)},${Math.round(l.sy)},${Math.round(l.radius)},${l.intensity.toFixed(2)}`).join(';')}`;
    if (this._forceDirty || hasFlicker || fp !== this._lastFingerprint) {
      this._forceDirty = false;
      this._lastFingerprint = fp;
      this._renderLighting(nf);
    }
  }

  destroy(): void {
    this._stars = [];
    this._fireflies = [];
    this._activeLights = [];
    this._haloPool = [];
    this._corePool = [];
    this._lightmapStampPool = [];
    if (this._bgSkyRoot && !this._bgSkyRoot.destroyed) {
      this._bgSkyRoot.destroy({ children: true });
    }
    this._bgSkyRoot = null;
    if (this._overlayRoot && !this._overlayRoot.destroyed) {
      this._overlayRoot.destroy({ children: true });
    }
    this._overlayRoot = null;
    if (this._lightmapStage && !this._lightmapStage.destroyed) {
      this._lightmapStage.destroy({ children: true });
    }
    this._lightmapStage = null;
    if (this._lightmapRt && !this._lightmapRt.destroyed) {
      this._lightmapRt.destroy(true);
    }
    this._lightmapRt = null;
    if (this._radialTex && !this._radialTex.destroyed) {
      this._radialTex.destroy(true);
    }
    this._radialTex = null;
  }

  private _initRenderResources(): void {
    const renderer = Game.app?.renderer as PIXI.Renderer | undefined;
    if (!renderer) {
      this._useLightmapRt = false;
      return;
    }

    if (!this._radialTex || this._radialTex.destroyed) {
      try {
        const g = new PIXI.Graphics();
        const half = RADIAL_TEX_SIZE / 2;
        const steps = 22;
        for (let i = steps; i >= 1; i--) {
          const t = i / steps;
          const r = half * t;
          const fall = Math.pow(1 - t, 1.85);
          const alpha = Math.max(0.01, Math.min(0.24, fall * 0.28 + 0.015));
          g.beginFill(0xffffff, alpha);
          g.drawCircle(half, half, r);
          g.endFill();
        }
        const rt = PIXI.RenderTexture.create({ width: RADIAL_TEX_SIZE, height: RADIAL_TEX_SIZE, resolution: 1 });
        renderer.render(g, { renderTexture: rt, clear: true });
        g.destroy();
        this._radialTex = rt;
      } catch {
        this._radialTex = null;
      }
    }

    if (!this._lightmapRt || this._lightmapRt.destroyed) {
      try {
        this._lightmapRt = PIXI.RenderTexture.create({ width: LIGHTMAP_W, height: LIGHTMAP_H, resolution: 1 });
        this._lightmapStage = new PIXI.Container();
        this._lightmapAmbientBg = new PIXI.Graphics();
        this._lightmapStage.addChild(this._lightmapAmbientBg);
        this._useLightmapRt = true;
      } catch {
        this._useLightmapRt = false;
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
    const rs = roomContainer.scale.x || 1;
    const rx = roomContainer.x;
    const ry = roomContainer.y;

    // 1. 橡树小屋屋檐小木灯笼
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

    // 2. 屋内所有发光家具
    for (const p of placements) {
      const def = getHomeFurn(p.furnId);
      if (!def) continue;
      const resolved = resolveHomeFurnLight(def, p.interactionState);
      if (!resolved) continue;
      const sp = spriteMap.get(p.instanceId);
      if (!sp || sp.destroyed) continue;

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

  private _renderLighting(nf: number): void {
    const renderer = Game.app?.renderer as PIXI.Renderer | undefined;
    const ambR = 255 + (NIGHT_AMBIENT_R - 255) * nf;
    const ambG = 255 + (NIGHT_AMBIENT_G - 255) * nf;
    const ambB = 255 + (NIGHT_AMBIENT_B - 255) * nf;
    const ambHex = rgbToHex(ambR, ambG, ambB);

    // 1. 离屏 Lightmap 渲染（MULTIPLY 叠色 + 暖光池打亮）
    if (this._useLightmapRt && this._lightmapRt && this._lightmapStage && this._lightmapAmbientBg && renderer) {
      const bg = this._lightmapAmbientBg;
      bg.clear();
      bg.beginFill(ambHex, 1);
      bg.drawRect(0, 0, LIGHTMAP_W, LIGHTMAP_H);
      bg.endFill();

      const scaleX = LIGHTMAP_W / Math.max(1, this._viewW);
      const scaleY = LIGHTMAP_H / Math.max(1, this._viewH);

      for (let i = 0; i < this._activeLights.length; i++) {
        const l = this._activeLights[i];
        let stamp = this._lightmapStampPool[i];
        if (!stamp && this._radialTex) {
          stamp = new PIXI.Sprite(this._radialTex);
          stamp.anchor.set(0.5);
          stamp.blendMode = PIXI.BLEND_MODES.ADD;
          this._lightmapStage.addChild(stamp);
          this._lightmapStampPool[i] = stamp;
        }
        if (!stamp) continue;
        const flick = l.flicker ? 0.90 + 0.10 * Math.sin(this._elapsed * 5.2 + l.phase) : 1;
        stamp.visible = true;
        stamp.position.set(l.sx * scaleX, l.sy * scaleY);
        stamp.width = l.radius * 2 * scaleX * flick;
        stamp.height = l.radius * 2 * scaleY * flick;
        stamp.tint = l.color;
        stamp.alpha = Math.min(1, l.intensity * nf * 0.95 * flick);
      }
      for (let i = this._activeLights.length; i < this._lightmapStampPool.length; i++) {
        this._lightmapStampPool[i].visible = false;
      }

      try {
        renderer.render(this._lightmapStage, { renderTexture: this._lightmapRt, clear: true });
      } catch {
        this._useLightmapRt = false;
      }
    } else if (this._fallbackWash) {
      const w = this._fallbackWash;
      w.clear();
      w.beginFill(0x18224a, 0.42 * nf);
      w.drawRect(0, 0, this._viewW, this._viewH);
      w.endFill();
    }

    // 2. 顶部 ADD 暖光晕 + 灯芯柔和光点
    if (this._haloLayer && this._radialTex) {
      for (let i = 0; i < this._activeLights.length; i++) {
        const l = this._activeLights[i];
        let halo = this._haloPool[i];
        let core = this._corePool[i];
        if (!halo) {
          halo = new PIXI.Sprite(this._radialTex);
          halo.anchor.set(0.5);
          halo.blendMode = PIXI.BLEND_MODES.ADD;
          this._haloLayer.addChild(halo);
          this._haloPool[i] = halo;
        }
        if (!core) {
          core = new PIXI.Sprite(this._radialTex);
          core.anchor.set(0.5);
          core.blendMode = PIXI.BLEND_MODES.ADD;
          this._haloLayer.addChild(core);
          this._corePool[i] = core;
        }
        const flick = l.flicker
          ? 0.92 + 0.08 * Math.sin(this._elapsed * 5.8 + l.phase) + 0.04 * Math.sin(this._elapsed * 11.3 + l.phase)
          : 1;
        halo.visible = true;
        halo.position.set(l.sx, l.sy);
        const hSize = l.radius * 1.15 * l.haloScale * flick;
        halo.width = hSize;
        halo.height = hSize;
        halo.tint = l.color;
        halo.alpha = Math.min(0.46, l.intensity * nf * 0.42 * flick);

        core.visible = true;
        core.position.set(l.sx, l.sy);
        const cSize = l.radius * 0.36 * flick;
        core.width = cSize;
        core.height = cSize;
        core.tint = 0xfff8df;
        core.alpha = Math.min(0.52, l.intensity * nf * 0.48 * flick);
      }
      for (let i = this._activeLights.length; i < this._haloPool.length; i++) {
        this._haloPool[i].visible = false;
        if (this._corePool[i]) this._corePool[i].visible = false;
      }
    } else if (this._fallbackHaloGfx) {
      const g = this._fallbackHaloGfx;
      g.clear();
      for (const l of this._activeLights) {
        g.beginFill(l.color, 0.16 * l.intensity * nf);
        g.drawCircle(l.sx, l.sy, l.radius * 0.65);
        g.endFill();
      }
    }
  }
}
