import * as PIXI from 'pixi.js';
import { Game } from '@/core/Game';
import { Ease, TweenManager } from '@/core/TweenManager';
import { applyFit, fitCover, gameTexture, isTextureReady, isTextureSettled, preloadTextures, watchTextures, whenTextureReady } from '@/utils/assets';
import { OUTING_CURTAIN } from '@/utils/outingAssets';
import { destroyDisplayChildren, destroyDisplayNode } from '@/utils/destroy';
import { fillRect, makeText } from '@/utils/ui';
import {
  SCENE_ART,
  SCENE_INK,
  drawInkDivider,
  drawPlaqueTitle,
  drawStretchSheet,
  makeSealStamp,
  sceneArtPaths,
} from './scenePanel';

const MAX_WAIT = 6;
const REVEAL_DURATION = 0.28;

/**
 * 出门/归家转场幕布：只在下一页贴图尚未就绪时遮挡过渡，已在缓存则零延迟直入；
 * 加载期间展示木牌匾 + 宣纸出行纸签与轻柔呼吸律动，就绪后零模板遮罩丝滑淡出，杜绝移动端掉帧与拖沓。
 */
class OutingCurtainClass {
  readonly container = new PIXI.Container();
  private _sheet = new PIXI.Container();
  private _centerCard: PIXI.Container | null = null;
  private _busy = false;
  private _revealT = -1;
  private _copy = {
    title: '市井烟火路',
    line1: '提着竹篮 · 寻味街巷',
    line2: '正在铺开热气腾腾的摊头…',
    seal: '赶集',
  };
  private _boundTick = () => this._tick(Game.ticker.deltaMS / 1000);

  get busy(): boolean {
    return this._busy;
  }

  play(opts: {
    paths: string[];
    then: () => void;
    title?: string;
    line1?: string;
    line2?: string;
    seal?: string;
  }): void {
    if (this._busy) return;
    const pending = [...new Set(opts.paths.filter(Boolean))].filter((path) => !isTextureSettled(path));
    if (!pending.length) {
      opts.then();
      return;
    }

    this._copy = {
      title: opts.title ?? '市井烟火路',
      line1: opts.line1 ?? '提着竹篮 · 寻味街巷',
      line2: opts.line2 ?? '正在铺开热气腾腾的摊头…',
      seal: opts.seal ?? '赶集',
    };
    this._busy = true;
    this._revealT = -1;
    this._mount();
    this._paint();
    this._lift();

    const timeout = new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, MAX_WAIT * 1000);
    });
    void Promise.race([preloadTextures(pending), timeout]).then(() => {
      try {
        opts.then();
      } catch (e) {
        console.warn('[OutingCurtain] then', e);
      }
      this._lift();
      this._revealT = 0;
    });
  }

  private _mount(): void {
    if (!this.container.parent && Game.stage) {
      this.container.zIndex = 20000;
      Game.stage.addChild(this.container);
    }
    Game.ticker.remove(this._boundTick);
    Game.ticker.add(this._boundTick);
  }

  private _lift(): void {
    const parent = this.container.parent;
    if (!parent) return;
    parent.removeChild(this.container);
    parent.addChild(this.container);
  }

  private _paint(): void {
    this._stopCardAnim();
    this.container.removeChildren();
    destroyDisplayChildren(this._sheet);
    this.container.alpha = 1;
    this.container.visible = true;
    this.container.eventMode = 'static';
    this.container.cursor = 'default';

    const w = Game.designWidth;
    const h = Game.logicHeight;
    this.container.hitArea = new PIXI.Rectangle(0, 0, w, h);
    this.container.removeAllListeners();
    this.container.on('pointertap', (e: PIXI.FederatedPointerEvent) => {
      e.stopPropagation();
    });

    const bgLayer = new PIXI.Container();
    const paper = new PIXI.Graphics();
    fillRect(paper, 0, 0, w, h, 0xF3E2C6);
    bgLayer.addChild(paper);
    this._sheet.addChild(bgLayer);

    const paintCover = (): void => {
      if (!this.container.visible || this.container.destroyed) return;
      const tex = gameTexture(OUTING_CURTAIN);
      if (!isTextureReady(tex)) return;
      const old = bgLayer.children.find((c) => c instanceof PIXI.Sprite);
      if (old) destroyDisplayNode(old);
      const sp = new PIXI.Sprite(tex);
      applyFit(sp, fitCover(tex.width, tex.height, w, h));
      bgLayer.addChild(sp);
    };
    whenTextureReady(OUTING_CURTAIN, paintCover);
    paintCover();

    // 中心木牌匾 + 宣纸路引签（带呼吸动效）
    const cardHost = new PIXI.Container();
    cardHost.position.set(w / 2, Math.round(h * 0.46));
    this._sheet.addChild(cardHost);
    this._centerCard = cardHost;

    const rebuildSign = (): void => {
      if (!this.container.visible || cardHost.destroyed) return;
      destroyDisplayChildren(cardHost);

      const noteW = 508;
      const noteH = 224;
      const noteTop = -32;
      const shadow = new PIXI.Graphics();
      shadow.beginFill(0x2A1A0E, 0.22);
      shadow.drawRoundedRect(-noteW / 2 + 6, noteTop + 6, noteW - 4, noteH + 4, 18);
      shadow.endFill();
      cardHost.addChild(shadow);

      drawStretchSheet(cardHost, SCENE_ART.sheet, -noteW / 2, noteTop, noteW, noteH, 86, 74);
      drawPlaqueTitle(cardHost, this._copy.title, 0, -228, 352);

      const line1 = makeText('title', this._copy.line1, SCENE_INK.ink, { size: 30 });
      line1.anchor.set(0.5);
      line1.position.set(0, noteTop + 68);
      cardHost.addChild(line1);

      drawInkDivider(cardHost, -noteW / 2 + 56, noteTop + 108, noteW - 112, 0.45, 9);

      const line2 = makeText('body', this._copy.line2, SCENE_INK.soft, { size: 24, fontWeight: '600' });
      line2.anchor.set(0.5);
      line2.position.set(0, noteTop + 152);
      cardHost.addChild(line2);

      const seal = makeSealStamp(this._copy.seal, 46, 0.09);
      seal.position.set(noteW / 2 - 76, noteTop + 68);
      cardHost.addChild(seal);
    };
    watchTextures(sceneArtPaths(), rebuildSign);
    rebuildSign();
    this._breatheCard(cardHost, cardHost.y);

    this._sheet.alpha = 1;
    this.container.addChild(this._sheet);
  }

  private _breatheCard(card: PIXI.Container, baseY: number): void {
    const floatUp = (): void => {
      if (!this._busy || card.destroyed) return;
      TweenManager.to({
        target: card,
        props: { y: baseY - 6 },
        duration: 0.9,
        ease: Ease.easeInOutQuad,
        onComplete: () => {
          if (!this._busy || card.destroyed) return;
          TweenManager.to({
            target: card,
            props: { y: baseY + 6 },
            duration: 0.9,
            ease: Ease.easeInOutQuad,
            onComplete: floatUp,
          });
        },
      });
    };
    floatUp();
  }

  private _stopCardAnim(): void {
    if (this._centerCard) {
      TweenManager.cancelTarget(this._centerCard);
      this._centerCard = null;
    }
  }

  private _tick(dt: number): void {
    if (this._revealT < 0 || !this.container.visible) return;
    this._revealT += Math.min(0.05, Math.max(0.001, dt));
    const p = Math.min(1, this._revealT / REVEAL_DURATION);
    const eased = 1 - (1 - p) * (1 - p);
    this.container.alpha = 1 - eased;
    if (this._centerCard && !this._centerCard.destroyed) {
      this._centerCard.scale.set(1 + eased * 0.04);
    }
    if (p >= 1) this._clear();
  }

  private _clear(): void {
    Game.ticker.remove(this._boundTick);
    this._stopCardAnim();
    this._revealT = -1;
    this.container.alpha = 1;
    this.container.removeAllListeners();
    this.container.removeChildren();
    destroyDisplayChildren(this._sheet);
    this.container.visible = false;
    this.container.eventMode = 'none';
    this._busy = false;
  }
}

export const OutingCurtain = new OutingCurtainClass();
