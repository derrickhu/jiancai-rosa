/**
 * 烟火家园 — 房屋切换列表弹窗（当前固定首栋「橡树小屋」，后续扩充多套房屋直接在此一键切换）
 */
import * as PIXI from 'pixi.js';
import { AudioManager } from '@/core/AudioManager';
import { OverlayManager } from '@/core/OverlayManager';
import { KitchenManager } from '@/managers/KitchenManager';
import { HOME_HOUSES, getHomeSave } from '@/sim';
import { fitSpriteInBox, gameTexture, isTextureReady, watchTextures } from '@/utils/assets';
import { destroyDisplayChildren } from '@/utils/destroy';
import { fitTextWidth, makeSlicedButton, makeText } from '@/utils/ui';
import {
  SCENE_ART,
  SCENE_INK,
  drawPlaqueTitle,
  drawSceneClose,
  drawSceneWall,
  drawStretchSheet,
  makeSceneRoot,
  makeSealStamp,
  sceneArtPaths,
} from '@/gameobjects/ui/scenePanel';

const WALL_WOOD = 'subpkg_images/scene_pk_cellar_wall.png';

export class HomeHouseListPanel {
  readonly root = new PIXI.Container();
  _isOpen = false;
  private _onSwitch?: (houseId: string) => void;

  constructor() {
    this.root.zIndex = 56;
    this.root.visible = false;
    this.root.eventMode = 'static';
  }

  open(opts?: { onSwitch?: (houseId: string) => void }): void {
    this._onSwitch = opts?.onSwitch;
    if (!this.root.parent) OverlayManager.container.addChild(this.root);
    this.root.visible = true;
    this._isOpen = true;
    OverlayManager.bringToFront();
    AudioManager.play('ui_open');
    this.relayout();
  }

  close(silent = false): void {
    if (!this._isOpen && !this.root.visible) return;
    if (!silent) AudioManager.play('ui_close');
    this._isOpen = false;
    this.root.visible = false;
    destroyDisplayChildren(this.root);
  }

  relayout(): void {
    if (!this._isOpen) return;
    destroyDisplayChildren(this.root);

    const home = getHomeSave(KitchenManager.save);
    const onReady = () => {
      if (this._isOpen) this.relayout();
    };
    watchTextures([
      WALL_WOOD,
      ...sceneArtPaths(),
      ...HOME_HOUSES.map((h) => h.shellPath),
    ], onReady);

    const pw = 620;
    const ph = 560;
    const { scene } = makeSceneRoot({
      parent: this.root,
      designW: pw,
      panelH: ph,
      topBleed: 44,
      dimAlpha: 0.68,
      onDimTap: () => this.close(),
    });

    drawSceneWall(scene, WALL_WOOD, pw, ph, 120, 100, 0x5C381F);
    drawPlaqueTitle(scene, '我的房屋', pw / 2, -44, 280);
    drawSceneClose(scene, pw - 52, 8, () => this.close(), onReady);

    drawStretchSheet(scene, SCENE_ART.sheet, 28, 92, pw - 56, ph - 126, 48, 48);

    let y = 114;
    for (const house of HOME_HOUSES) {
      const owned = home.unlockedHouses.includes(house.id);
      const active = home.activeHouseId === house.id;
      const placed = home.rooms[house.id]?.placements.length ?? 0;

      const cardW = pw - 96;
      const cardH = 196;
      const card = new PIXI.Container();
      card.position.set(48, y);

      const bg = new PIXI.Graphics();
      bg.lineStyle(2.4, active ? 0xC88A2E : 0xB89B74, 1);
      bg.beginFill(active ? 0xFFF9E6 : 0xFAF2DF, 1);
      bg.drawRoundedRect(0, 0, cardW, cardH, 16);
      bg.endFill();
      card.addChild(bg);

      const tex = gameTexture(house.shellPath);
      if (isTextureReady(tex)) {
        const sp = new PIXI.Sprite(tex);
        sp.anchor.set(0.5);
        fitSpriteInBox(sp, 152, 164);
        sp.position.set(88, cardH / 2);
        card.addChild(sp);
      }

      const title = makeText('heading', house.name, SCENE_INK.ink, { size: 26 });
      title.position.set(174, 22);
      card.addChild(title);

      const desc = makeText('body', house.desc, SCENE_INK.soft, {
        size: 18,
        wordWrap: true,
        wordWrapWidth: cardW - 196,
      });
      desc.position.set(174, 62);
      card.addChild(desc);

      const countTxt = makeText('caption', `已摆放 ${placed} 件家具`, SCENE_INK.muted, {
        size: 17,
        fontWeight: '700',
      });
      countTxt.position.set(174, cardH - 46);
      card.addChild(countTxt);

      if (active) {
        const seal = makeSealStamp('入住中', 64, -0.08);
        seal.position.set(cardW - 48, 42);
        card.addChild(seal);
      } else if (owned) {
        const swBtn = makeSlicedButton({
          label: '切换到此屋',
          width: 146,
          height: 46,
          skin: 'gold',
          textColor: 0x3B1F08,
          fontSize: 20,
          onReady,
        });
        swBtn.position.set(cardW - 162, cardH - 58);
        swBtn.on('pointertap', () => {
          KitchenManager.homeSwitchHouse(house.id);
          this._onSwitch?.(house.id);
          this.close(true);
        });
        card.addChild(swBtn);
      }

      scene.addChild(card);
      y += cardH + 18;
    }

    const moreBox = new PIXI.Graphics();
    moreBox.lineStyle(2, 0xC6B49A, 0.85);
    moreBox.beginFill(0xEFE6D4, 0.72);
    moreBox.drawRoundedRect(48, y, pw - 96, 118, 14);
    moreBox.endFill();
    scene.addChild(moreBox);

    const moreTxt = makeText(
      'body',
      '更多风格宅邸筹建中～\n后续开放新房屋后，可在此列表一键自由切换每栋房子的独立布置！',
      SCENE_INK.muted,
      { size: 19, wordWrap: true, wordWrapWidth: pw - 136, align: 'center' },
    );
    moreTxt.anchor.set(0.5);
    fitTextWidth(moreTxt, pw - 128);
    moreTxt.position.set(pw / 2, y + 59);
    scene.addChild(moreTxt);
  }
}
