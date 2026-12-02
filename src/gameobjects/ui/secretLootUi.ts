/**
 * 晨雾秘境通用无盘食材陈列 & 收获品质飘字瀑布流（视觉与常规菜场 ResultPanel / BasketPanel 保持 100% 一致）：
 * - 彻底去除青花瓷碟，直接放大呈现高清食材裸图 + 贴合剪影的品阶外轮廓光 + 左上品阶篆印；
 * - 收获瞬间在独立顶层飘出跟随品质色的「✦ 极品 · 锦绣龙虾 ×1 / ✦ 珍品 · 海参 ×1 / + 上品 · 排骨 ×1」等大字。
 */
import * as PIXI from 'pixi.js';
import { Ease, TweenManager } from '@/core/TweenManager';
import { Game } from '@/core/Game';
import {
  getItem,
  itemVisualTier,
  rarityStyleOf,
  rarityTierLabel,
  type RarityTier,
} from '@/sim';
import {
  fitSpriteInBox,
  isTextureReady,
  itemLookTexture,
  resolveItemAssetPath,
  whenTextureReady,
} from '@/utils/assets';
import { destroyDisplayNode } from '@/utils/destroy';
import { attachSpriteContour, fitTextWidth, makeText } from '@/utils/ui';
import { makeRaritySeal } from './scenePanel';

const DARK_STROKE = 0x22130A;
const LEGENDARY_FLOAT = 0xDF9BFF;
const FLOAT_X_OFFSETS = [-16, 16, -10, 10] as const;

export function secretTierFloatColor(tier: RarityTier): number {
  if (tier === 'legendary') return LEGENDARY_FLOAT;
  return rarityStyleOf(tier).float;
}

export function secretTierNameText(defId: string): string {
  const def = getItem(defId);
  const tier = itemVisualTier(defId);
  if (tier === 'common') return def.name;
  return `${rarityTierLabel(tier)} · ${def.name}`;
}

export function formatSecretFoodToast(defId: string, qty = 1): string {
  const def = getItem(defId);
  const tier = itemVisualTier(defId);
  const qStr = qty > 1 ? ` ×${qty}` : ' ×1';
  if (tier === 'common') return `${def.name}${qStr}`;
  return `【${rarityTierLabel(tier)}】${def.name}${qStr}`;
}

export interface SecretFoodDisplayOptions {
  defId: string;
  /** 裸图最大边长（默认 116px，显著大于旧瓷碟内小图） */
  size?: number;
  qty?: number;
  dim?: boolean;
  onDark?: boolean;
  showSeal?: boolean;
  showName?: boolean;
  /** 仅当 showName=true 时，在名字后附加如「(折金)」后缀 */
  nameSuffix?: string;
  /** 在名字下方补充占格尺寸如「占 3×2 格」 */
  showFootprint?: boolean;
  maxNameW?: number;
}

/**
 * 秘境无盘大尺寸食材展示节点（原点位于食材图标中心）。
 * 含底部柔和落影、放大裸图、贴合剪影品阶轮廓光、左上品阶方章、右下数量与下方品阶名。
 */
export function makeSecretFoodDisplay(opts: SecretFoodDisplayOptions): PIXI.Container {
  const def = getItem(opts.defId);
  const tier = itemVisualTier(opts.defId);
  const style = rarityStyleOf(tier);
  const size = opts.size ?? 116;
  const qty = opts.qty ?? 1;
  const onDark = !!opts.onDark;

  const root = new PIXI.Container();
  root.eventMode = 'none';

  // 1. 柔和地面椭圆落影（无瓷碟、无大圆灰底）
  const shadow = new PIXI.Graphics();
  shadow.beginFill(onDark ? 0x070402 : 0x2A1A0E, onDark ? 0.44 : 0.20);
  shadow.drawEllipse(0, Math.round(size * 0.41), Math.round(size * 0.36), Math.round(size * 0.105));
  shadow.endFill();
  root.addChild(shadow);

  // 2. 高清放大裸图（就地异步绑定尺寸，避免白块闪烁）
  const sp = new PIXI.Sprite(itemLookTexture(opts.defId, 'clean'));
  sp.anchor.set(0.5);
  sp.position.set(0, -2);
  sp.eventMode = 'none';
  root.addChild(sp);

  // 3. 贴合食材剪影的品阶外轮廓光（普通/良品绿/上品蓝/珍品紫/极品鎏金）
  attachSpriteContour(root, sp, tier, {
    onDark,
    selected: tier !== 'common',
    thicknessScale: 1.08,
  });

  const cleanPath = resolveItemAssetPath(opts.defId, false);
  const syncTex = (): void => {
    if (sp.destroyed) return;
    const tex = itemLookTexture(opts.defId, 'clean');
    if (!isTextureReady(tex)) {
      sp.visible = false;
      return;
    }
    sp.texture = tex;
    fitSpriteInBox(sp, size, size);
    sp.visible = true;
  };
  syncTex();
  whenTextureReady(cleanPath, syncTex);

  // 4. 左上角：品阶专属方章（良品绿 / 上品蓝 / 珍品紫 / 极品金）
  if (opts.showSeal !== false && tier !== 'common') {
    const sealSize = Math.max(30, Math.min(40, Math.round(size * 0.33)));
    const seal = makeRaritySeal(tier, sealSize, -0.08);
    seal.position.set(-Math.round(size * 0.44), -Math.round(size * 0.38));
    root.addChild(seal);
  }

  // 5. 右下角：数量角标
  if (qty > 1) {
    const qSize = size >= 112 ? 26 : 22;
    const qLbl = makeText('number', `×${qty}`, 0xFFF8EC, {
      size: qSize,
      fontWeight: '700',
      stroke: DARK_STROKE,
      strokeWidth: 5,
    });
    qLbl.anchor.set(1, 1);
    qLbl.position.set(Math.round(size * 0.48), Math.round(size * 0.46));
    root.addChild(qLbl);
  }

  // 6. 下方品阶名称 + 可选占格提示
  if (opts.showName) {
    const labelStr = `${tier !== 'common' ? `${rarityTierLabel(tier)}·` : ''}${def.name}${opts.nameSuffix ?? ''}`;
    const nameColor = onDark
      ? (tier === 'common' ? 0xFFF6E8 : secretTierFloatColor(tier))
      : style.ink;
    const nameLbl = makeText('heading', labelStr, nameColor, {
      size: size >= 112 ? 22 : 19,
      ...(onDark ? { stroke: DARK_STROKE, strokeWidth: 5 } : {}),
    });
    nameLbl.anchor.set(0.5, 0);
    fitTextWidth(nameLbl, opts.maxNameW ?? Math.max(136, size + 36));
    nameLbl.position.set(0, Math.round(size * 0.48) + 4);
    root.addChild(nameLbl);

    if (opts.showFootprint) {
      const fpTxt = makeText('caption', `占 ${def.w}×${def.h} 格`, onDark ? 0xE6D8C2 : 0x7A6048, {
        size: 16,
        fontWeight: '700',
      });
      fpTxt.anchor.set(0.5, 0);
      fpTxt.position.set(0, Math.round(size * 0.48) + 32);
      root.addChild(fpTxt);
    }
  }

  if (opts.dim) root.alpha = 0.46;
  return root;
}

function formatFloatSpec(defId: string, qty: number): { text: string; color: number; size: number } {
  const def = getItem(defId);
  const tier = itemVisualTier(defId);
  const qStr = `×${Math.max(1, qty)}`;
  switch (tier) {
    case 'god':
      return { text: `✦ 极鲜 · ${def.name} ${qStr}`, color: 0xFFD454, size: 42 };
    case 'mythic':
      return { text: `✦ 极品 · ${def.name} ${qStr}`, color: 0xFFD454, size: 42 };
    case 'legendary':
      return { text: `✦ 珍品 · ${def.name} ${qStr}`, color: LEGENDARY_FLOAT, size: 40 };
    case 'epic':
      return { text: `+ 上品 · ${def.name} ${qStr}`, color: 0x66C0FF, size: 38 };
    case 'rare':
      return { text: `+ 良品 · ${def.name} ${qStr}`, color: 0x6EE86A, size: 36 };
    case 'common':
    default:
      return { text: `+ ${def.name} ${qStr}`, color: 0xFFF8EC, size: 34 };
  }
}

/**
 * 与常规菜场收摊（ResultPanel）完全一致的品质色飘字瀑布流。
 */
export function playSecretLootFloats(
  host: PIXI.Container,
  items: ReadonlyArray<{ defId: string; qty: number }>,
  opts?: { startYRatio?: number },
): void {
  if (!items.length || host.destroyed) return;
  const sw = Game.designWidth;
  const sh = Game.logicHeight;
  const startY = Math.round(sh * (opts?.startYRatio ?? 0.50));
  const step = 0.28;

  items.slice(0, 8).forEach((row, i) => {
    const spec = formatFloatSpec(row.defId, row.qty);
    const wrap = new PIXI.Container();
    wrap.eventMode = 'none';

    const lab = makeText('title', spec.text, spec.color, {
      size: spec.size,
      fontWeight: '700',
      stroke: DARK_STROKE,
      strokeWidth: 7,
      dropShadow: true,
      dropShadowColor: '#120904',
      dropShadowAlpha: 0.65,
      dropShadowDistance: 2,
      dropShadowAngle: Math.PI / 2,
      dropShadowBlur: 2,
    });
    lab.anchor.set(0.5);
    const maxW = sw - 96;
    if (lab.width > maxW && maxW > 0) lab.scale.set(maxW / lab.width);
    wrap.addChild(lab);

    const startX = Math.round(sw / 2 + FLOAT_X_OFFSETS[i % FLOAT_X_OFFSETS.length]);
    wrap.position.set(startX, startY);
    wrap.alpha = 0;
    wrap.scale.set(0.65);
    host.addChild(wrap);

    const delay = 0.06 + i * step;

    TweenManager.to({
      target: wrap.scale,
      props: { x: 1.08, y: 1.08 },
      duration: 0.18,
      delay,
      ease: Ease.easeOutBack,
      onComplete: () => {
        if (wrap.destroyed) return;
        TweenManager.to({
          target: wrap.scale,
          props: { x: 1, y: 1 },
          duration: 0.12,
          ease: Ease.easeInOutQuad,
        });
      },
    });

    TweenManager.to({
      target: wrap,
      props: { y: startY - 220 },
      duration: 1.15,
      delay,
      ease: Ease.linear,
    });

    TweenManager.to({
      target: wrap,
      props: { alpha: 1 },
      duration: 0.16,
      delay,
      ease: Ease.easeOutQuad,
      onComplete: () => {
        if (wrap.destroyed) return;
        TweenManager.to({
          target: wrap,
          props: { alpha: 0 },
          duration: 0.34,
          delay: 0.65,
          ease: Ease.easeInQuad,
          onComplete: () => {
            if (!wrap.destroyed) destroyDisplayNode(wrap);
          },
        });
      },
    });
  });
}
