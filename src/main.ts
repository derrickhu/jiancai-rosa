import '@/core/pixiUnsafeEvalPatch';
import { analytics, initAnalytics, setAnalyticsUserId } from '@/analytics';
import { SAVE_KEY } from '@/config/CloudConfig';
import { EV } from '@/config/events';
import { EventBus } from '@/core/EventBus';
import { Game } from '@/core/Game';
import { type CloudImportInfo, PersistService } from '@/core/PersistService';
import { Platform } from '@/core/PlatformService';
import { SceneManager } from '@/core/SceneManager';
import { BackendService } from '@/core/BackendService';
import { CloudSyncManager } from '@/managers/CloudSyncManager';
import { RunManager } from '@/managers/RunManager';
import { SaveManager } from '@/managers/SaveManager';
import { TutorialManager } from '@/managers/TutorialManager';
import { DestinationScene } from '@/scenes/DestinationScene';
import { HomeRoomScene } from '@/scenes/HomeRoomScene';
import { KitchenScene } from '@/scenes/KitchenScene';
import { LoadingScene } from '@/scenes/LoadingScene';
import { MarketScene } from '@/scenes/MarketScene';
import { SecretMarketScene } from '@/scenes/SecretMarketScene';
import { SpecialMarketScene } from '@/scenes/SpecialMarketScene';
import { AudioManager } from '@/core/AudioManager';
import { CdnAssetService } from '@/core/CdnAssetService';
import { TutorialOverlay } from '@/gameobjects/ui/TutorialOverlay';
import { pruneMapSlotCache } from '@/gameobjects/market/MapView';
import {
  gameTexture,
  getTextureCacheStats,
  isTextureReady,
  preloadTextures,
  retryTexture,
  setPersistentKeepPathsProvider,
  trimSceneTextures,
} from '@/utils/assets';
import { kitchenBootPaths, kitchenCriticalPaths, kitchenResidentKeepPaths } from '@/utils/bootAssets';
import { marketBootPaths } from '@/utils/outingAssets';
import { ensureBootSubpackages } from '@/utils/bootSubpackages';
import { DouyinWelfareManager } from '@/managers/DouyinWelfareManager';

const BOOT_HOLD_MS = 480;
const BOOT_HANG_MS = 40000;

CloudSyncManager.prewarm();

function handleCloudSaveReload(info: CloudImportInfo): void {
  console.warn(
    `[jiancai] 云端核心存档已覆盖本地，准备刷新 reason=${info.reason}, updatedAt=${info.updatedAt}`,
  );
  PersistService.clearOutingCheckpoint();
  Platform.showToast('已恢复云端存档，正在刷新', 'none');
  if (Platform.restartMiniProgram()) return;
  SaveManager.load();
  EventBus.emit(EV.kitchenChanged);
}

async function main(): Promise<void> {
  initAnalytics();
  analytics.trackBootMilestone('boot_start', 0);
  DouyinWelfareManager.init();
  if (typeof GameGlobal !== 'undefined') {
    const prevError = GameGlobal.onError;
    const prevReject = GameGlobal.onUnhandledRejection;
    GameGlobal.onError = (msg: string) => {
      console.error('[GlobalError]', msg);
      try { prevError?.(msg); } catch { /* */ }
      analytics.trackAppError(msg, { source: 'GameGlobal.onError' });
    };
    GameGlobal.onUnhandledRejection = (ev: any) => {
      console.error('[UnhandledRejection]', ev?.reason || ev);
      try { prevReject?.(ev); } catch { /* */ }
      analytics.trackAppError(ev?.reason || ev, { source: 'unhandledRejection' });
    };
  }

  const canvas = (typeof GameGlobal !== 'undefined' && GameGlobal.canvas)
    ? GameGlobal.canvas
    : (globalThis as any).canvas;
  if (!canvas) {
    console.error('[jiancai] 找不到主 canvas');
    return;
  }

  Game.init(canvas);
  AudioManager.init();

  const loading = new LoadingScene();
  SceneManager.register(loading);
  SceneManager.switchTo('loading');

  let initialSaveLoaded = false;
  PersistService.subscribeCloudImport((info) => {
    if (!info.changedKeys.includes(SAVE_KEY)) return;
    if (!initialSaveLoaded) return;
    handleCloudSaveReload(info);
  });

  CloudSyncManager.prewarm();
  const bootPacks = ensureBootSubpackages((done, total) => {
    loading.setProgress(0.02 + done / Math.max(1, total) * 0.06);
  });
  const startupSync = await CloudSyncManager.awaitStartupSync();
  console.log(
    `[jiancai] 云同步启动结果: ${startupSync.status}, reason=${startupSync.reason}, userId=${CloudSyncManager.userId || 'none'}`,
  );

  let resolvedUserId = CloudSyncManager.userId;
  if (!resolvedUserId && BackendService.available) {
    try {
      await BackendService.ensureToken();
      resolvedUserId = BackendService.userId;
    } catch (error) {
      console.warn('[jiancai] 启动后补登失败', error);
    }
  }
  if (resolvedUserId) {
    setAnalyticsUserId(resolvedUserId);
    analytics.trackBootMilestone('login_ok');
  } else {
    console.warn('[jiancai] 未拿到登录 userId，经分仅以 anonymous_id 上报');
  }

  SaveManager.load();
  setPersistentKeepPathsProvider(() => kitchenResidentKeepPaths(SaveManager.data));
  const bootRecovery = RunManager.prepareBootRecovery();
  initialSaveLoaded = true;

  const started = Date.now();
  const enterKitchen = (): void => {
    if (SceneManager.current !== loading) return;
    loading.setProgress(1);
    analytics.trackBootMilestone('home_ready');
    SceneManager.register(new KitchenScene());
    SceneManager.register(new DestinationScene());
    SceneManager.register(new MarketScene());
    SceneManager.register(new SpecialMarketScene());
    SceneManager.register(new SecretMarketScene());
    SceneManager.register(new HomeRoomScene());

    if (bootRecovery.type === 'resume_market' && RunManager.active) {
      TutorialManager.start();
      TutorialOverlay.mount();
      SceneManager.switchTo('market');
      RunManager.recheckAfterRestore();
      const lootCount = bootRecovery.lootCount;
      globalThis.setTimeout(() => {
        Platform.showToast(
          lootCount > 0
            ? `已续上刚才的赶集，篮里 ${lootCount} 件鲜货都在！`
            : '已为你续上刚才的赶集进度！',
          'success',
        );
      }, 180);
      return;
    }

    SceneManager.switchTo('kitchen');
    if (bootRecovery.type === 'kitchen_toast' && bootRecovery.message) {
      const msg = bootRecovery.message;
      globalThis.setTimeout(() => {
        Platform.showToast(msg, 'success');
      }, 220);
    }
  };

  await CdnAssetService.fetchManifest();
  await bootPacks;
  const save = SaveManager.data;
  const resumePaths = bootRecovery.type === 'resume_market' && RunManager.run
    ? marketBootPaths(RunManager.run.marketId, RunManager.run)
    : [];
  const paths = [...new Set([...kitchenBootPaths(save), ...resumePaths])];
  const critical = kitchenCriticalPaths(save);
  const loaded = preloadTextures(paths, (done, total) => {
    loading.setProgress(0.08 + done / Math.max(1, total) * 0.82);
  });
  const audioReady = AudioManager.preloadSfx();
  const hang = new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, BOOT_HANG_MS);
  });
  await Promise.race([Promise.all([loaded, audioReady]), hang]);
  for (const path of critical) {
    if (!isTextureReady(gameTexture(path))) retryTexture(path);
  }
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (critical.every((path) => isTextureReady(gameTexture(path)))) break;
    await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 200));
  }
  loading.setProgress(1);
  const wait = Math.max(0, BOOT_HOLD_MS - (Date.now() - started));
  globalThis.setTimeout(enterKitchen, wait);

  analytics.trackSessionStart({
    entry: 'main_boot',
    with_user_id: !!resolvedUserId,
    cloud_sync_status: startupSync.status,
  });

  let lastHideAt = 0;
  Platform.onHide(() => {
    RunManager.flushCheckpoint();
    SaveManager.flush();
    void CloudSyncManager.flushNow('hide');
    analytics.trackSessionEnd('app-hide');
    lastHideAt = Date.now();
  });
  Platform.onShow((showRes) => {
    if (lastHideAt > 0 || showRes) {
      analytics.trackAppShow(
        {
          from_background: lastHideAt > 0,
          background_ms: lastHideAt > 0 ? Math.max(0, Date.now() - lastHideAt) : 0,
        },
        showRes && typeof showRes === 'object' ? showRes : null,
      );
    }
  });
  Platform.onMemoryWarning((res) => {
    const level = Number(res?.level ?? 0);
    RunManager.flushCheckpoint();
    SaveManager.flush();
    const before = getTextureCacheStats();
    pruneMapSlotCache(false);
    const evicted = trimSceneTextures({ aggressive: true });
    if (level >= 10) {
      CdnAssetService.clearCache();
    }
    Platform.triggerGC();
    const after = getTextureCacheStats();
    console.warn(
      `[jiancai] 收到内存告警 level=${level}, 卸载闲置纹理=${evicted}张, 显存估算 ${before.approxMB}MB -> ${after.approxMB}MB`,
    );
  });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const flushBeforeUnload = () => {
      RunManager.flushCheckpoint();
      SaveManager.flush();
    };
    window.addEventListener('pagehide', flushBeforeUnload);
    window.addEventListener('beforeunload', flushBeforeUnload);
  }

  console.log(`[jiancai] 启动完成 v${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}`);
}

void main().catch((e) => {
  console.error('[jiancai] 启动失败:', e);
  analytics.trackAppError(e, { source: 'main.catch' });
});
