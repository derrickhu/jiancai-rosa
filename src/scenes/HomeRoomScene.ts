/**
 * 烟火家园 — 室内自由装修与昼夜观景主场景（直达「橡树小屋」双层空屋）
 *
 * 图层栈：
 * 1. _bgLayer      ：户外草地田园底图 + 夜晚窗外弯月星点与萤火（HomeDayNightSystem）
 * 2. _roomContainer：可缩放/拖拽的 2.5D 房间容器（橡树小屋房壳 z=0 + 2.5D 景深排序家具 + 选中圈）
 * 3. _lightLayer   ：动态昼夜光图 RenderTexture (MULTIPLY) + 发光家具 & 屋檐小灯笼暖光晕 (ADD)
 * 4. _hudLayer     ：顶部回厨房/金币/暖居币、右缘昼夜切换与房屋列表、底部家居铺/开始装修、编辑态托盘与工具栏
 */
import * as PIXI from 'pixi.js';
import { EV } from '@/config/events';
import { AudioManager } from '@/core/AudioManager';
import { CdnAssetService } from '@/core/CdnAssetService';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { Platform } from '@/core/PlatformService';
import { SceneManager, type Scene } from '@/core/SceneManager';
import { Ease, TweenManager } from '@/core/TweenManager';
import { KitchenManager } from '@/managers/KitchenManager';
import {
  DEFAULT_HOME_HOUSE_ID,
  HOME_COIN_ICON_PATH,
  HOME_PLACEMENT_SCALE_MAX,
  HOME_PLACEMENT_SCALE_MIN,
  getHomeFurn,
  getHomeHouse,
  getHomeSave,
  homeRoomPlacements,
  type HomeHouseDef,
  type HomePlacement,
} from '@/sim';
import { HomeDayNightSystem } from '@/systems/HomeDayNightSystem';
import { HomeDragSystem } from '@/systems/HomeDragSystem';
import { HomeEditToolbar } from '@/gameobjects/home/HomeEditToolbar';
import { HomeFurnitureTray } from '@/gameobjects/home/HomeFurnitureTray';
import { HomeHouseListPanel } from '@/gameobjects/home/HomeHouseListPanel';
import { HomeShopPanel } from '@/gameobjects/home/HomeShopPanel';
import { SCENE_INK, sceneSprite } from '@/gameobjects/ui/scenePanel';
import {
  applyFit,
  fitCover,
  gameTexture,
  isTextureReady,
  watchTextures,
} from '@/utils/assets';
import {
  attachCanvasMoveUp,
  federatedToDesign,
  type DesignPoint,
} from '@/utils/canvasInteraction';
import { destroyDisplayChildren } from '@/utils/destroy';
import {
  clearHomeSliceCache,
  homeFurnBaseScale,
  homeFurnPlacementTexture,
  homeSceneBootPaths,
  homeSceneSecondaryDiskPaths,
} from '@/utils/homeAssets';
import {
  HUD_ICON,
  UI_PALETTE,
  bindUiClick,
  fillRect,
  fitTextWidth,
  makeSlicedButton,
  makeText,
} from '@/utils/ui';

export class HomeRoomScene implements Scene {
  readonly name = 'home';
  readonly container = new PIXI.Container();

  private _bgLayer = new PIXI.Container();
  private _roomContainer = new PIXI.Container();
  private _lightLayer = new PIXI.Container();
  private _hudLayer = new PIXI.Container();

  private _shellSprite: PIXI.Sprite | null = null;
  private _spriteMap = new Map<string, PIXI.Sprite>();

  private _dayNight = new HomeDayNightSystem();
  private _drag: HomeDragSystem;
  private _tray: HomeFurnitureTray;
  private _toolbar: HomeEditToolbar;
  private _shopPanel = new HomeShopPanel();
  private _housePanel = new HomeHouseListPanel();

  private _editMode = false;
  private _viewScale = 1.14;
  private _panOffsetX = 0;
  private _panOffsetY = 0;

  private _panActive = false;
  private _panMoved = false;
  private _panStartDesign: DesignPoint = { x: 0, y: 0 };
  private _panStartOffset = { x: 0, y: 0 };
  private _detachPan: (() => void) | null = null;
  private _cachedHouse: HomeHouseDef = getHomeHouse(DEFAULT_HOME_HOUSE_ID);
  private _cachedPlacements: HomePlacement[] = [];
  private _prefetchEpoch = 0;

  private _refreshCachedState(): void {
    const save = KitchenManager.save;
    const home = save.home ?? getHomeSave(save);
    this._cachedHouse = getHomeHouse(home.activeHouseId);
    this._cachedPlacements = homeRoomPlacements(save, home.activeHouseId);
  }

  private _startSecondaryDiskPrefetch(): void {
    const epoch = ++this._prefetchEpoch;
    const paths = homeSceneSecondaryDiskPaths(KitchenManager.save);
    if (!paths.length) return;
    void (async () => {
      for (let i = 0; i < paths.length; i++) {
        if (epoch !== this._prefetchEpoch || !this.container.parent) return;
        try {
          await CdnAssetService.download(paths[i]);
        } catch { /* ignore */ }
        if (i + 1 < paths.length) {
          await new Promise<void>((r) => globalThis.setTimeout(r, 90));
        }
      }
    })();
  }

  constructor() {
    this.container.eventMode = 'static';
    this.container.addChild(this._bgLayer, this._roomContainer, this._lightLayer, this._hudLayer);

    this._drag = new HomeDragSystem({
      getHouseId: () => this._cachedHouse.id,
      getPlacements: () => this._cachedPlacements,
      onCommitMove: (instanceId, x, y) => {
        KitchenManager.homeUpdatePlacement(instanceId, { x, y }, true);
        this._dayNight.markDirty();
      },
      onDropNewFromTray: (furnId, x, y) => {
        const placed = KitchenManager.homeAddPlacement(furnId, { x, y });
        if (placed) {
          this._syncRoomFurniture();
          this._tray.refresh();
          this._dayNight.markDirty();
        }
        return placed;
      },
      onRemoveToTray: (instanceId) => {
        KitchenManager.homeRemovePlacement(instanceId);
        this._toolbar.hide();
        this._syncRoomFurniture();
        this._tray.refresh();
        this._dayNight.markDirty();
      },
      onSelectionChange: (instanceId) => this._syncToolbarForSelection(instanceId),
      onLightingDirty: () => this._dayNight.markDirty(),
    });

    this._tray = new HomeFurnitureTray({
      onTapPlace: (furnId) => {
        const placed = KitchenManager.homeAddPlacement(furnId);
        if (!placed) return;
        AudioManager.play('event_pop');
        this._syncRoomFurniture();
        this._tray.refresh();
        this._drag.select(placed.instanceId);
        const sp = this._spriteMap.get(placed.instanceId);
        if (sp) {
          const sx = sp.scale.x;
          const sy = sp.scale.y;
          sp.scale.set(sx * 1.12, sy * 0.90);
          TweenManager.to({ target: sp.scale, props: { x: sx, y: sy }, duration: 0.22, ease: Ease.easeOutBack });
        }
        this._dayNight.markDirty();
      },
      onPullOutDrag: (furnId, startPt) => {
        this._drag.startDragNewFromTray(furnId, startPt);
      },
      onOpenShop: () => {
        this._shopPanel.open({
          onClose: () => {
            if (this.container.parent) {
              this._rebuildHud();
              if (this._editMode) this._tray.refresh();
            }
          },
        });
      },
      onClearAll: () => {
        this._drag.select(null);
        this._toolbar.hide();
        KitchenManager.homeClearRoom();
        this._syncRoomFurniture();
        this._tray.refresh();
        this._dayNight.markDirty();
      },
      onDone: () => this._setEditMode(false),
    });

    this._toolbar = new HomeEditToolbar({
      onScale: (delta) => this._scaleSelected(delta),
      onRotate: () => this._rotateSelected(),
      onRemove: () => this._removeSelected(),
      onConfirm: () => {
        this._drag.select(null);
        this._toolbar.hide();
      },
    });
  }

  onEnter(): void {
    KitchenManager.ensureHome();
    KitchenManager.homeMarkVisited();
    this._refreshCachedState();
    const home = KitchenManager.save.home ?? getHomeSave(KitchenManager.save);
    const house = this._cachedHouse;

    this._editMode = false;
    this._viewScale = house.browseViewScale;
    this._panOffsetX = 0;
    this._panOffsetY = 0;
    this._panActive = false;
    this._dayNight.setMode(home.timeMode, true);

    EventBus.on(EV.kitchenChanged, this._onKitchenChanged);
    AudioManager.playBgm('kitchen');

    this._bindBackgroundPan();
    Game.ticker.remove(this._tick);
    Game.ticker.add(this._tick);
    this._startSecondaryDiskPrefetch();
    this.relayout();
  }

  onExit(): void {
    this._prefetchEpoch += 1;
    EventBus.off(EV.kitchenChanged, this._onKitchenChanged);
    Game.ticker.remove(this._tick);
    this._detachPan?.();
    this._detachPan = null;
    this._panActive = false;

    this._drag.disable();
    this._drag.setTrayDropZone(null);
    // 先将常驻复用的托盘与工具栏从 _hudLayer 摘出，避免再次进家园时因已销毁报 _parentID 错
    if (this._tray.parent === this._hudLayer) this._hudLayer.removeChild(this._tray);
    if (this._toolbar.parent === this._hudLayer) this._hudLayer.removeChild(this._toolbar);
    this._tray.close();
    this._toolbar.hide();
    this._shopPanel.close(true);
    this._housePanel.close(true);
    this._dayNight.destroy();
    clearHomeSliceCache();

    this._spriteMap.clear();
    this._shellSprite = null;
    this._cachedPlacements = [];
    destroyDisplayChildren(this._bgLayer);
    destroyDisplayChildren(this._roomContainer);
    destroyDisplayChildren(this._lightLayer);
    destroyDisplayChildren(this._hudLayer);
  }

  private _onKitchenChanged = (): void => {
    if (!this.container.parent) return;
    if (this._drag.isDragging) return;
    this._refreshCachedState();
    const savedMode = (KitchenManager.save.home ?? getHomeSave(KitchenManager.save)).timeMode;
    if (savedMode !== this._dayNight.mode) {
      this._dayNight.setMode(savedMode, false);
    }
    this._syncRoomFurniture();
    this._rebuildHud();
    if (this._editMode) {
      this._tray.refresh();
      this._syncToolbarForSelection(this._drag.selectedId);
    }
    this._dayNight.markDirty();
  };

  relayout(): void {
    const w = Game.designWidth;
    const h = Game.logicHeight;
    this.container.hitArea = new PIXI.Rectangle(0, 0, w, h);

    const save = KitchenManager.save;
    const home = getHomeSave(save);
    const house = getHomeHouse(home.activeHouseId);

    const onReady = () => {
      if (this.container.parent && !this._drag.isDragging) this.relayout();
    };
    watchTextures(homeSceneBootPaths(save), onReady);

    // 1. 户外庭院背景 + 窗外夜空星月层（挂在房壳之前）
    destroyDisplayChildren(this._bgLayer);
    const fallback = new PIXI.Graphics();
    fillRect(fallback, 0, 0, w, h, 0xECE1C8);
    this._bgLayer.addChild(fallback);
    const bgTex = gameTexture(house.bgPath);
    let bgSprite: PIXI.Sprite | null = null;
    if (isTextureReady(bgTex)) {
      const bg = new PIXI.Sprite(bgTex);
      applyFit(bg, fitCover(bgTex.width, bgTex.height, w, h));
      bg.eventMode = 'none';
      this._bgLayer.addChild(bg);
      bgSprite = bg;
    }
    this._dayNight.setBackgroundSprite(bgSprite);
    this._dayNight.attachBackgroundSky(this._bgLayer, w, h);

    // 2. 2.5D 橡树小屋容器（房壳 + 全部家具）
    this._rebuildRoomContainer(w, h);

    // 3. 昼夜光图层（紧贴房间之上、全部 HUD 之下）
    destroyDisplayChildren(this._lightLayer);
    this._dayNight.attachOverlay(this._lightLayer, w, h);

    // 4. HUD + 编辑态托盘/工具栏
    this._rebuildHud(onReady);
    this._dayNight.markDirty();
    // 立刻同步一帧天色与房壳/家具染色，避免首帧闪白
    this._dayNight.tick(0.001, this._roomContainer, house, this._shellSprite, homeRoomPlacements(save), this._spriteMap);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2.5D 房壳、家具同步与镜头缩放平移
  // ═══════════════════════════════════════════════════════════════════════════

  private _roomCenterY(h: number): number {
    return this._editMode ? Math.round(h * 0.40) : Math.round(h * 0.49);
  }

  private _applyCameraTransform(): void {
    const w = Game.designWidth;
    const h = Game.logicHeight;
    const maxPanX = Math.round(320 * this._viewScale);
    const maxPanY = Math.round(300 * this._viewScale);
    this._panOffsetX = Math.max(-maxPanX, Math.min(maxPanX, this._panOffsetX));
    this._panOffsetY = Math.max(-maxPanY, Math.min(maxPanY, this._panOffsetY));
    this._roomContainer.scale.set(this._viewScale);
    this._roomContainer.position.set(
      Math.round(w / 2 + this._panOffsetX),
      Math.round(this._roomCenterY(h) + this._panOffsetY),
    );
    this._dayNight.markDirty();
  }

  private _rebuildRoomContainer(w: number, _h: number): void {
    destroyDisplayChildren(this._roomContainer);
    this._spriteMap.clear();
    this._shellSprite = null;
    this._roomContainer.sortableChildren = true;

    const home = getHomeSave(KitchenManager.save);
    const house = getHomeHouse(home.activeHouseId);

    const shellTex = gameTexture(house.shellPath);
    if (isTextureReady(shellTex)) {
      const sp = new PIXI.Sprite(shellTex);
      sp.anchor.set(0.5);
      const fitScale = ((w * 0.94) / Math.max(1, shellTex.width)) * house.buildingScaleMultiplier;
      sp.scale.set(fitScale);
      sp.position.set(0, 0);
      sp.zIndex = 0;
      sp.eventMode = 'none';

      // 房壳底座柔和接地投影（随房壳同步缩放平移，消除「悬空感」）
      const sw = shellTex.width * fitScale;
      const sh = shellTex.height * fitScale;
      const shadow = new PIXI.Graphics();
      shadow.zIndex = -1;
      shadow.eventMode = 'none';
      const basePts: Array<[number, number]> = [
        [-0.452 * sw, 0.214 * sh],
        [-0.076 * sw, 0.439 * sh],
        [0.076 * sw, 0.439 * sh],
        [0.440 * sw, 0.250 * sh],
        [0, 0.04 * sh],
      ];
      const layers: Array<{ padX: number; dy: number; alpha: number }> = [
        { padX: 18, dy: 22, alpha: 0.05 },
        { padX: 10, dy: 14, alpha: 0.06 },
        { padX: 3, dy: 7, alpha: 0.08 },
      ];
      for (const layer of layers) {
        shadow.beginFill(0x3D4622, layer.alpha);
        const flat: number[] = [];
        for (const [px, py] of basePts) {
          const sx = px === 0 ? 0 : px + Math.sign(px) * layer.padX;
          flat.push(sx, py + layer.dy);
        }
        shadow.drawPolygon(flat);
        shadow.endFill();
      }
      this._roomContainer.addChild(shadow, sp);
      this._shellSprite = sp;
    }
    this._dayNight.setShellSprite(this._shellSprite);
    this._dayNight.bindRoom(
      this._roomContainer,
      this._spriteMap,
      () => this._cachedHouse,
      () => this._cachedPlacements,
    );

    this._applyCameraTransform();
    this._syncRoomFurniture();
  }

  private _syncRoomFurniture(): void {
    this._refreshCachedState();
    const house = this._cachedHouse;
    const placements = this._cachedPlacements;
    const aliveIds = new Set<string>();

    for (const p of placements) {
      aliveIds.add(p.instanceId);
      const def = getHomeFurn(p.furnId);
      if (!def) continue;
      const { texture, flipped } = homeFurnPlacementTexture(def, {
        facing: p.facing,
        flipped: p.flipped,
        interactionState: p.interactionState,
      });

      let sp = this._spriteMap.get(p.instanceId);
      if (!sp || sp.destroyed) {
        sp = new PIXI.Sprite(texture);
        sp.anchor.set(0.5, 0.8);
        this._roomContainer.addChild(sp);
        this._spriteMap.set(p.instanceId, sp);
      } else if (sp.texture !== texture) {
        sp.texture = texture;
      }

      const mag = homeFurnBaseScale(texture, house.furnitureScaleMul) * p.scale;
      sp.scale.set(flipped ? -mag : mag, mag);
      sp.position.set(p.x, p.y);
      sp.alpha = 1;

      if (!this._editMode) {
        sp.removeAllListeners();
        if (def.interaction) {
          sp.eventMode = 'static';
          sp.cursor = 'pointer';
          sp.on('pointertap', (e) => {
            if (this._panMoved || this._editMode) return;
            e.stopPropagation();
            this._onBrowseInteractFurniture(p.instanceId, def.name);
          });
        } else {
          sp.eventMode = 'none';
          sp.cursor = 'default';
        }
      }
    }

    for (const [id, sp] of [...this._spriteMap.entries()]) {
      if (!aliveIds.has(id)) {
        if (!sp.destroyed) {
          sp.parent?.removeChild(sp);
          sp.destroy();
        }
        this._spriteMap.delete(id);
      }
    }

    this._drag.bindRoom(this._roomContainer, this._spriteMap);
    this._drag.resortDepth();
    this._dayNight.syncFurnitureTints();
  }

  private _onBrowseInteractFurniture(instanceId: string, name: string): void {
    const nextState = KitchenManager.homeToggleInteraction(instanceId);
    if (!nextState) return;
    this._syncRoomFurniture();
    this._dayNight.markDirty();
    const sp = this._spriteMap.get(instanceId);
    if (sp && !sp.destroyed) {
      const sx = sp.scale.x;
      const sy = sp.scale.y;
      sp.scale.set(sx * 1.07, sy * 1.07);
      TweenManager.to({ target: sp.scale, props: { x: sx, y: sy }, duration: 0.18, ease: Ease.easeOutBack });
    }
    const labelMap: Record<string, string> = {
      lit: '已点旺炉火',
      ember: '已调成微暖余烬',
      on: '已点亮暖灯',
      off: '已关灯',
      open: '已拉开纱帘',
      sheer: '已放下柔光月纱',
      bloom: '花开满枝啦',
      leaves: '收起花枝换翠叶',
    };
    Platform.showToast(`${name}：${labelMap[nextState] ?? '已切换'}`, 'none');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 镜头拖拽平移 & 缩放
  // ═══════════════════════════════════════════════════════════════════════════

  private _bindBackgroundPan(): void {
    this.container.removeAllListeners('pointerdown');
    this.container.on('pointerdown', (e: PIXI.FederatedPointerEvent) => {
      if (this._shopPanel._isOpen || this._housePanel._isOpen) return;
      const pt = federatedToDesign(e);
      if (this._editMode && this._tray.isInDropZone(pt.x, pt.y)) return;
      this._panActive = true;
      this._panMoved = false;
      this._panStartDesign = pt;
      this._panStartOffset = { x: this._panOffsetX, y: this._panOffsetY };
    });

    this._detachPan?.();
    this._detachPan = attachCanvasMoveUp({
      onMove: (pt) => {
        if (!this._panActive || this._drag.isDragging) return;
        const dx = pt.x - this._panStartDesign.x;
        const dy = pt.y - this._panStartDesign.y;
        if (!this._panMoved && Math.hypot(dx, dy) > 8) this._panMoved = true;
        if (this._panMoved) {
          this._panOffsetX = this._panStartOffset.x + dx;
          this._panOffsetY = this._panStartOffset.y + dy;
          this._applyCameraTransform();
        }
      },
      onUp: () => {
        if (!this._panActive) return;
        const wasMoved = this._panMoved;
        this._panActive = false;
        this._panMoved = false;
        if (!wasMoved && this._editMode && !this._drag.isDragging && this._drag.selectedId) {
          this._drag.select(null);
          this._toolbar.hide();
        }
      },
    });
  }

  private _adjustZoom(delta: number): void {
    const house = getHomeHouse(getHomeSave(KitchenManager.save).activeHouseId);
    const next = Math.max(house.editViewScaleMin, Math.min(house.editViewScaleMax, this._viewScale + delta));
    if (Math.abs(next - this._viewScale) < 0.005) return;
    this._viewScale = Math.round(next * 100) / 100;
    this._applyCameraTransform();
  }

  private _resetView(): void {
    const house = getHomeHouse(getHomeSave(KitchenManager.save).activeHouseId);
    this._viewScale = this._editMode ? house.editViewScaleDefault : house.browseViewScale;
    this._panOffsetX = 0;
    this._panOffsetY = 0;
    this._applyCameraTransform();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 浏览 / 装修编辑态切换与选中工具操作
  // ═══════════════════════════════════════════════════════════════════════════

  private _setEditMode(edit: boolean): void {
    if (this._editMode === edit) return;
    this._editMode = edit;
    AudioManager.play(edit ? 'ui_open' : 'ui_close');

    const house = getHomeHouse(getHomeSave(KitchenManager.save).activeHouseId);
    this._viewScale = edit ? house.editViewScaleDefault : house.browseViewScale;
    this._panOffsetX = 0;
    this._panOffsetY = 0;
    this._applyCameraTransform();

    if (edit) {
      this._drag.enable();
      this._tray.open();
      this._drag.setTrayDropZone(
        (dx, dy) => this._tray.isInDropZone(dx, dy),
        (over, isNew) => this._tray.setDropHover(over, isNew),
      );
    } else {
      this._drag.disable();
      this._drag.setTrayDropZone(null);
      this._tray.close();
      this._toolbar.hide();
    }

    this._syncRoomFurniture();
    this._rebuildHud();
    this._dayNight.markDirty();
  }

  private _syncToolbarForSelection(instanceId: string | null): void {
    if (!this._editMode || !instanceId) {
      this._toolbar.hide();
      return;
    }
    const p = homeRoomPlacements(KitchenManager.save).find((x) => x.instanceId === instanceId);
    if (!p) {
      this._toolbar.hide();
      return;
    }
    const top = Math.max(46, Number.isFinite(Game.safeTop) ? Game.safeTop + 4 : 96);
    this._toolbar.show(p.instanceId, p.furnId, top + 64);
  }

  private _scaleSelected(delta: number): void {
    const id = this._drag.selectedId;
    if (!id) return;
    const p = homeRoomPlacements(KitchenManager.save).find((x) => x.instanceId === id);
    if (!p) return;
    const next = Math.max(HOME_PLACEMENT_SCALE_MIN, Math.min(HOME_PLACEMENT_SCALE_MAX, p.scale + delta));
    KitchenManager.homeUpdatePlacement(id, { scale: next });
    this._syncRoomFurniture();
    this._dayNight.markDirty();
  }

  private _rotateSelected(): void {
    const id = this._drag.selectedId;
    if (!id) return;
    KitchenManager.homeRotatePlacement(id);
    this._syncRoomFurniture();
    this._dayNight.markDirty();
  }

  private _removeSelected(): void {
    const id = this._drag.selectedId;
    if (!id) return;
    this._drag.select(null);
    this._toolbar.hide();
    KitchenManager.homeRemovePlacement(id);
    this._syncRoomFurniture();
    this._tray.refresh();
    this._dayNight.markDirty();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // HUD 绘制（顶部双货币栏 + 右缘昼夜/房屋/缩放钮 + 底部家居铺/装修双主钮）
  // ═══════════════════════════════════════════════════════════════════════════

  private _rebuildHud(onReady?: () => void): void {
    // 保留 tray & toolbar 实例不被 destroy，先从 hudLayer 摘出再重挂
    if (this._tray.parent === this._hudLayer) this._hudLayer.removeChild(this._tray);
    if (this._toolbar.parent === this._hudLayer) this._hudLayer.removeChild(this._toolbar);
    destroyDisplayChildren(this._hudLayer);

    const w = Game.designWidth;
    const h = Game.logicHeight;
    const safeTop = Math.max(46, Number.isFinite(Game.safeTop) ? Game.safeTop + 4 : 96);
    const safeBot = Math.max(20, Number.isFinite(Game.safeBottom) ? Game.safeBottom + 14 : 24);
    const save = KitchenManager.save;
    const home = getHomeSave(save);
    const placements = homeRoomPlacements(save);

    // ── 1. 顶部栏：回厨房 + 金币 & 暖居币双宣纸签 ──────────────────────────
    const backBtn = makeSlicedButton({
      label: this._editMode ? '退出装修' : '← 回厨房',
      width: 152,
      height: 50,
      skin: 'wood',
      textColor: 0xFFF6E2,
      fontSize: 21,
      onReady,
    });
    backBtn.position.set(18, safeTop);
    backBtn.on('pointerdown', (e) => e.stopPropagation());
    backBtn.on('pointertap', (e) => {
      e.stopPropagation();
      if (this._editMode) {
        this._setEditMode(false);
      } else {
        AudioManager.play('ui_close');
        SceneManager.switchTo('kitchen');
      }
    });
    this._hudLayer.addChild(backBtn);

    const openShop = () => {
      this._shopPanel.open({
        onClose: () => {
          if (this.container.parent) {
            this._rebuildHud();
            if (this._editMode) this._tray.refresh();
          }
        },
      });
    };

    const drawTopSlip = (x: number, sw: number, iconPath: string, text: string, showPlus: boolean) => {
      const slip = new PIXI.Container();
      slip.position.set(x, safeTop + 2);
      const g = new PIXI.Graphics();
      g.beginFill(0x160E08, 0.28);
      g.drawRoundedRect(14, 4, sw - 14, 46, 12);
      g.endFill();
      g.lineStyle(2.2, 0x2A2018, 0.96);
      g.beginFill(0xFAF0DA, 0.98);
      g.drawRoundedRect(14, 0, sw - 14, 46, 12);
      g.endFill();
      slip.addChild(g);

      const sp = sceneSprite(iconPath, 42, 42);
      if (sp) {
        sp.anchor.set(0.5);
        sp.position.set(22, 23);
        slip.addChild(sp);
      }

      const txt = makeText('number', text, SCENE_INK.ink, { size: 22 });
      txt.anchor.set(0.5);
      fitTextWidth(txt, sw - (showPlus ? 84 : 56));
      txt.position.set(showPlus ? 14 + (sw - 42) / 2 : 14 + (sw - 14) / 2 + 8, 23);
      slip.addChild(txt);

      if (showPlus) {
        const pg = new PIXI.Graphics();
        pg.lineStyle(2, 0x2A2018, 1);
        pg.beginFill(0xE09C28, 1);
        pg.drawCircle(sw - 18, 23, 14);
        pg.endFill();
        slip.addChild(pg);
        const pt = makeText('heading', '+', 0xFFF9EC, { size: 22 });
        pt.anchor.set(0.5);
        pt.position.set(sw - 18, 22);
        slip.addChild(pt);
      }

      slip.eventMode = 'static';
      slip.cursor = 'pointer';
      slip.on('pointerdown', (e) => e.stopPropagation());
      slip.on('pointertap', (e) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        openShop();
      });
      this._hudLayer.addChild(slip);
    };

    drawTopSlip(w - 374, 174, HUD_ICON.coin, `${save.money}`, false);
    drawTopSlip(w - 190, 174, HOME_COIN_ICON_PATH, `${home.coins}`, true);

    // ── 2. 右缘快捷圆章列（昼/夜切换 + 房屋列表 + 缩放微调） ─────────────────
    const sideX = w - 82;
    let sideY = safeTop + 72;

    // 昼/夜切换精绘圆章钮（浏览与编辑态都可随时试夜景灯光！）
    const isNight = home.timeMode === 'night';
    const timeBtn = this._makeSideIconBtn(
      isNight ? 'subpkg_images/home_btn_day.png' : 'subpkg_images/home_btn_night.png',
      isNight ? '切白天' : '切夜晚',
      () => {
        const curMode = getHomeSave(KitchenManager.save).timeMode;
        const nextMode = curMode === 'night' ? 'day' : 'night';
        this._dayNight.setMode(nextMode, false);
        KitchenManager.homeSetTimeMode(nextMode);
        Platform.showToast(nextMode === 'night' ? '已切换为月夜模式' : '已切换为晴日白天', 'none');
        this._rebuildHud(onReady);
      },
    );
    timeBtn.position.set(sideX, sideY);
    this._hudLayer.addChild(timeBtn);
    sideY += 98;

    if (!this._editMode) {
      // 房屋列表精绘圆章钮（当前橡树小屋，后续新增多栋房屋在此切换）
      const houseBtn = this._makeSideIconBtn(
        'subpkg_images/home_btn_house.png',
        '房屋',
        () => {
          this._housePanel.open({
            onSwitch: () => {
              this._resetView();
              this.relayout();
            },
          });
        },
      );
      houseBtn.position.set(sideX, sideY);
      this._hudLayer.addChild(houseBtn);
      sideY += 98;
    }

    // 缩放微调钮（+ / 复 / -，方便放大精摆二楼阁楼小花盆与毛绒公仔）
    const zoomHost = new PIXI.Container();
    zoomHost.position.set(16, safeTop + (this._editMode ? 196 : 78));
    const zoomItems: Array<{ txt: string; fn: () => void }> = [
      { txt: '＋', fn: () => this._adjustZoom(0.22) },
      { txt: '复', fn: () => this._resetView() },
      { txt: '－', fn: () => this._adjustZoom(-0.22) },
    ];
    zoomItems.forEach((zi, idx) => {
      const btn = new PIXI.Container();
      btn.position.set(0, idx * 54);
      btn.eventMode = 'static';
      btn.cursor = 'pointer';
      const g = new PIXI.Graphics();
      g.beginFill(0x160E08, 0.28);
      g.drawCircle(24, 27, 23);
      g.endFill();
      g.lineStyle(2.2, 0x2A2018, 0.95);
      g.beginFill(0xFAF0DA, 0.94);
      g.drawCircle(24, 24, 22);
      g.endFill();
      btn.addChild(g);
      const t = makeText('heading', zi.txt, SCENE_INK.ink, { size: idx === 1 ? 18 : 24 });
      t.anchor.set(0.5);
      t.position.set(24, 24);
      btn.addChild(t);
      bindUiClick(btn);
      btn.on('pointerdown', (e) => e.stopPropagation());
      btn.on('pointertap', (e) => {
        e.stopPropagation();
        AudioManager.play('ui_click');
        zi.fn();
      });
      zoomHost.addChild(btn);
    });
    this._hudLayer.addChild(zoomHost);

    // 开发者工具便捷 GM 钮：在家园内直接加暖居币，方便实时测买家具与装修
    if (Platform.isDevtools) {
      const gmBtn = makeSlicedButton({
        label: 'GM 暖居+500',
        width: 152,
        height: 44,
        skin: 'terracotta',
        fontSize: 18,
        onReady,
      });
      gmBtn.position.set(16, safeTop + (this._editMode ? 364 : 250));
      gmBtn.on('pointerdown', (e) => e.stopPropagation());
      gmBtn.on('pointertap', (e) => {
        e.stopPropagation();
        KitchenManager.gmAddHomeCoins(500);
      });
      this._hudLayer.addChild(gmBtn);
    }

    // ── 3. 空屋温馨提示条（尚未摆入任何家具且在浏览态时展示） ─────────────────
    if (!this._editMode && placements.length === 0) {
      const bw = 590;
      const bh = 60;
      const bx = Math.round((w - bw) / 2);
      const by = h - safeBot - 154;
      const bg = new PIXI.Graphics();
      bg.lineStyle(2, 0x7A4B24, 0.92);
      bg.beginFill(0xFAF0DA, 0.94);
      bg.drawRoundedRect(bx, by, bw, bh, 16);
      bg.endFill();
      this._hudLayer.addChild(bg);

      const tip = makeText(
        'body',
        '秘密基地还是空的～先去「今日家居铺」换暖居币装扮橡树小屋吧！',
        SCENE_INK.soft,
        { size: 20 },
      );
      tip.anchor.set(0.5);
      fitTextWidth(tip, bw - 32);
      tip.position.set(w / 2, by + bh / 2);
      this._hudLayer.addChild(tip);
    }

    // ── 4. 浏览态底部双主钮（今日家居铺 + 开始装修） ─────────────────────────
    if (!this._editMode) {
      const btnH = 72;
      const btnY = h - safeBot - btnH;
      const gap = 18;
      const bw = Math.floor((w - 48 - gap) / 2);

      const unboughtCount = (home.dailyShop?.offers ?? []).filter((o) => !o.purchased).length;
      const shopBtn = makeSlicedButton({
        label: '今日家居铺',
        width: bw,
        height: btnH,
        skin: 'wood',
        textColor: 0xFFF6E2,
        fontSize: 26,
        onReady,
      });
      shopBtn.position.set(24, btnY);
      shopBtn.on('pointerdown', (e) => e.stopPropagation());
      shopBtn.on('pointertap', (e) => {
        e.stopPropagation();
        openShop();
      });
      if (unboughtCount > 0) {
        const bg = new PIXI.Graphics();
        bg.lineStyle(2, 0x2A2018, 1);
        bg.beginFill(0xC93828, 1);
        bg.drawCircle(bw - 14, 8, 16);
        bg.endFill();
        shopBtn.addChild(bg);
        const bt = makeText('caption', `${unboughtCount}`, 0xFFF8EC, { size: 18, fontWeight: '700' });
        bt.anchor.set(0.5);
        bt.position.set(bw - 14, 8);
        shopBtn.addChild(bt);
      }
      this._hudLayer.addChild(shopBtn);

      const editBtn = makeSlicedButton({
        label: '开始装修',
        width: bw,
        height: btnH,
        skin: 'gold',
        textColor: 0x3B1F08,
        fontSize: 26,
        onReady,
      });
      editBtn.position.set(24 + bw + gap, btnY);
      editBtn.on('pointerdown', (e) => e.stopPropagation());
      editBtn.on('pointertap', (e) => {
        e.stopPropagation();
        this._setEditMode(true);
      });
      this._hudLayer.addChild(editBtn);
    }

    // ── 5. 挂载编辑态托盘与顶部悬浮工具栏 ────────────────────────────────────
    if (!this._tray.destroyed) this._hudLayer.addChild(this._tray);
    if (!this._toolbar.destroyed) this._hudLayer.addChild(this._toolbar);
    if (this._editMode) {
      this._tray.refresh(onReady);
      this._syncToolbarForSelection(this._drag.selectedId);
    }
  }

  private _makeSideIconBtn(iconPath: string, label: string, onTap: () => void): PIXI.Container {
    const root = new PIXI.Container();
    root.eventMode = 'static';
    root.cursor = 'pointer';

    const shadow = new PIXI.Graphics();
    shadow.beginFill(0x160E08, 0.30);
    shadow.drawCircle(34, 37, 33);
    shadow.endFill();
    root.addChild(shadow);

    const icon = sceneSprite(iconPath, 72, 72);
    if (icon) {
      icon.anchor.set(0.5);
      icon.position.set(34, 34);
      root.addChild(icon);
    } else {
      const fb = new PIXI.Graphics();
      fb.lineStyle(2.4, 0x2A2018, 1);
      fb.beginFill(0x5E4832, 1);
      fb.drawCircle(34, 34, 31);
      fb.endFill();
      root.addChild(fb);
    }

    const plate = new PIXI.Graphics();
    plate.lineStyle(1.8, 0x2A2018, 1);
    plate.beginFill(UI_PALETTE.walnutDark, 0.96);
    plate.drawRoundedRect(-2, 58, 72, 24, 8);
    plate.endFill();
    root.addChild(plate);

    const lTxt = makeText('caption', label, 0xFFF6E2, { size: 16, fontWeight: '700' });
    lTxt.anchor.set(0.5);
    lTxt.position.set(34, 70);
    root.addChild(lTxt);

    bindUiClick(root);
    root.on('pointerdown', (e) => e.stopPropagation());
    root.on('pointertap', (e) => {
      e.stopPropagation();
      onTap();
    });
    return root;
  }

  private _tick = (): void => {
    if (!this.container.parent) return;
    const dt = Math.min(0.05, Math.max(0.001, Game.ticker.deltaMS / 1000));
    this._dayNight.tick(dt, this._roomContainer, this._cachedHouse, this._shellSprite, this._cachedPlacements, this._spriteMap);
  };
}
