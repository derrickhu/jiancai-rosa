/**
 * 烟火家园 — 编辑态顶部悬浮工具栏（选中家具时弹出，居中于顶栏下方不挡手）
 *
 * 提供 5 项操作：放大 / 缩小 / 翻转(四向家具为旋转) / 收起 / 确认 ✓
 */
import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { Game } from '@/core/Game';
import { Ease, TweenManager } from '@/core/TweenManager';
import { getHomeFurn } from '@/sim';
import { bindUiClick, fitTextWidth, makeText, UI_PALETTE } from '@/utils/ui';
import { SCENE_INK } from '@/gameobjects/ui/scenePanel';

export interface HomeEditToolbarCallbacks {
  onScale: (delta: number) => void;
  onRotate: () => void;
  onRemove: () => void;
  onConfirm: () => void;
}

export class HomeEditToolbar extends PIXI.Container {
  private _instanceId: string | null = null;
  private _furnId: string | null = null;
  private readonly _cb: HomeEditToolbarCallbacks;

  constructor(callbacks: HomeEditToolbarCallbacks) {
    super();
    this._cb = callbacks;
    this.visible = false;
    this.eventMode = 'static';
    this.on('pointerdown', (e) => e.stopPropagation());
    this.on('pointertap', (e) => e.stopPropagation());
  }

  get currentInstanceId(): string | null {
    return this._instanceId;
  }

  show(instanceId: string, furnId: string, topY: number): void {
    const def = getHomeFurn(furnId);
    if (!def) {
      this.hide();
      return;
    }
    const wasHidden = !this.visible;
    this._instanceId = instanceId;
    this._furnId = furnId;
    this._rebuild(def.name, !!def.fourFacing);

    const w = Game.designWidth;
    this.position.set(Math.round((w - this._panelW) / 2), topY);
    this.visible = true;

    if (wasHidden) {
      TweenManager.cancelTarget(this);
      this.alpha = 0;
      this.y = topY - 12;
      TweenManager.to({ target: this, props: { alpha: 1, y: topY }, duration: 0.16, ease: Ease.easeOutQuad });
    } else {
      this.alpha = 1;
    }
  }

  hide(): void {
    if (!this.visible) return;
    this._instanceId = null;
    this._furnId = null;
    TweenManager.cancelTarget(this);
    this.visible = false;
  }

  private _panelW = 540;

  private _rebuild(name: string, isFourFacing: boolean): void {
    this.removeChildren().forEach((c) => c.destroy({ children: true }));

    const pw = 540;
    const ph = 114;
    this._panelW = pw;

    const bg = new PIXI.Graphics();
    bg.beginFill(0x160E08, 0.30);
    bg.drawRoundedRect(0, 5, pw, ph, 18);
    bg.endFill();
    bg.lineStyle(2.6, 0x2A2018, 1);
    bg.beginFill(UI_PALETTE.walnutDark, 1);
    bg.drawRoundedRect(0, 0, pw, ph, 18);
    bg.endFill();
    bg.lineStyle(1.4, 0xDFB870, 0.85);
    bg.beginFill(0xFAF0DA, 0.98);
    bg.drawRoundedRect(5, 5, pw - 10, ph - 10, 14);
    bg.endFill();
    this.addChild(bg);

    const title = makeText('heading', name, SCENE_INK.ink, { size: 22 });
    title.anchor.set(0.5, 0);
    fitTextWidth(title, pw - 40);
    title.position.set(pw / 2, 11);
    this.addChild(title);

    const btns: Array<{ sym: string; lbl: string; fill: number; textCol: number; onTap: () => void }> = [
      { sym: '＋', lbl: '放大', fill: 0xEFE1C4, textCol: SCENE_INK.ink, onTap: () => this._cb.onScale(0.12) },
      { sym: '－', lbl: '缩小', fill: 0xEFE1C4, textCol: SCENE_INK.ink, onTap: () => this._cb.onScale(-0.12) },
      { sym: isFourFacing ? '↻' : '⇄', lbl: isFourFacing ? '旋转' : '翻转', fill: 0xEFE1C4, textCol: SCENE_INK.ink, onTap: () => this._cb.onRotate() },
      { sym: '收', lbl: '收起', fill: 0xE6B9AE, textCol: 0x7A2418, onTap: () => this._cb.onRemove() },
      { sym: '✓', lbl: '确认', fill: 0x4E8240, textCol: 0xFFF9EC, onTap: () => this._cb.onConfirm() },
    ];

    const gap = 10;
    const padX = 16;
    const bw = Math.floor((pw - padX * 2 - gap * (btns.length - 1)) / btns.length);
    const bh = 60;
    const by = 43;

    btns.forEach((b, idx) => {
      const bx = padX + idx * (bw + gap);
      const cell = new PIXI.Container();
      cell.position.set(bx, by);
      cell.eventMode = 'static';
      cell.cursor = 'pointer';

      const g = new PIXI.Graphics();
      g.lineStyle(2, 0x3A2414, 0.92);
      g.beginFill(b.fill, 1);
      g.drawRoundedRect(0, 0, bw, bh, 12);
      g.endFill();
      cell.addChild(g);

      const sym = makeText('heading', b.sym, b.textCol, { size: 22 });
      sym.anchor.set(0.5);
      sym.position.set(bw / 2, 20);
      cell.addChild(sym);

      const lbl = makeText('caption', b.lbl, b.textCol, { size: 15, fontWeight: '700' });
      lbl.anchor.set(0.5);
      lbl.position.set(bw / 2, 44);
      cell.addChild(lbl);

      bindUiClick(cell);
      cell.on('pointertap', (e) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        b.onTap();
      });
      this.addChild(cell);
    });
  }
}
