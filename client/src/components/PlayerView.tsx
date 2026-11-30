import { useCallback, useEffect, useRef, useState } from 'react';
import type { VideoDetail, PlayProgress } from '../types';
import { useUserStore } from '../stores/userStore';
import { saveProgress, getProgress, getProgressByTitle } from '../utils/storage';
import { webPlaybackUrl } from '../utils/launchPlayer';
import CmsPlayer from './CmsPlayer';
import Vms4kPlayer from './Vms4kPlayer';
import PlayerBoundary from './PlayerBoundary';
import { RotateCw, Globe } from 'lucide-react';

export interface PlayerViewProps {
  animeId: string;
  playlistId: string;
  episode: number;
  detail: VideoDetail | null;
  /** 'cms' | '4kvms' | 'web' */
  engine: 'cms' | '4kvms' | 'web' | 'auto';
  onReady?: () => void;
  onEpisodeChange?: (ep: number) => void;
  onSourceSwitch?: (animeId: string, playlistId: string) => void;
  onOpenEpisodes?: () => void;
  controlsVisible?: boolean;
  className?: string;
  /** 小窗模式：播放器不显示线路条，交给页面下方面板 */
  compact?: boolean;
  /** 播完回调（用于自动连播下一集） */
  onEnded?: () => void;
  /** 退出全屏（全屏控制条用） */
  onExitFullscreen?: () => void;
  /** 点画面（全屏时唤出控制条） */
  onTapScreen?: () => void;
  /** 控制条显隐变化 */
  onControlsVisibilityChange?: (v: boolean) => void;
  /** 指定起播位置（秒），优先于本地进度 */
  startAt?: number;
}

/**
 * 播放器视图：只负责把画面放出来，不含页面级布局。
 * 详情页内嵌（小窗）和全屏播放页共用这一份，逻辑不重复。
 */
export default function PlayerView({
  animeId,
  playlistId,
  episode,
  detail,
  engine,
  onReady,
  onSourceSwitch,
  onOpenEpisodes,
  controlsVisible = true,
  className = '',
  compact = false,
  onEnded,
  onExitFullscreen,
  onTapScreen,
  onControlsVisibilityChange,
  startAt,
}: PlayerViewProps) {
  const plId = playlistId;
  const [iframeUrl, setIframeUrl] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastProgress = useRef<PlayProgress | null>(null);
  const aliveRef = useRef(true);

  const savedSeek = (() => {
    // 传入 startAt（从继续观看点进来）优先
    if (typeof startAt === 'number' && startAt > 0) return startAt;
    try {
      // 1. 同源同集进度
      const own = getProgress(animeId, playlistId, episode)?.currentTime || 0;
      if (own > 5) return own;

      /**
       * 2. 跨源续播：只有「换了采集站看同一集」才该续位置。
       * 必须同时匹配标题 + 集数，否则从第 1 集切到第 5 集时，
       * 会把第 1 集的进度套到第 5 集上（表现为「切集不从 0 开始」）。
       */
      const byTitle = getProgressByTitle(detail?.title || '');
      if (byTitle && byTitle.currentTime > 5 && byTitle.episode === episode) {
        console.log('[Ablaze] 跨源续播', byTitle.title, '第' + byTitle.episode + '集', byTitle.currentTime);
        return byTitle.currentTime;
      }
      return 0;
    } catch {
      return 0;
    }
  })();

  const handleProgress = useCallback(
    (p: PlayProgress) => {
      const total = detail?.playlists.find((pl) => pl.id === plId)?.episodes.length;
      const enriched: PlayProgress = { ...p, totalEpisodes: total };
      lastProgress.current = enriched;
      saveProgress(enriched);
      useUserStore.getState().addToHistory({
        animeId,
        title: p.title,
        cover: p.cover,
        lastPlaylistId: plId,
        lastEpisode: episode,
        lastEpisodeTitle: p.episodeTitle,
        watchedAt: p.updatedAt,
        progress: Math.max(1, Math.min(100, Math.round((p.currentTime / p.duration) * 100))),
        source: 'cms',
        currentTime: p.currentTime,
        duration: p.duration,
        totalEpisodes: total,
      });
    },
    [animeId, plId, episode, detail]
  );

  // web iframe 引擎：拉纯净播放页
  useEffect(() => {
    if (engine !== 'web') return;
    aliveRef.current = true;
    setStatus('loading');
    setErrorMsg('');
    (async () => {
      try {
        const { api } = await import('../utils/api');
        const u = await api.getCleanPlayerUrl(animeId, playlistId, episode, 'cms');
        if (!aliveRef.current) return;
        setIframeUrl(u);
        setStatus('ready');
      } catch (e: any) {
        if (!aliveRef.current) return;
        setErrorMsg(e?.message || '网页播放器加载失败');
        setStatus('error');
      }
    })();
    return () => {
      aliveRef.current = false;
    };
  }, [animeId, playlistId, episode, engine]);

  // iframe 进度桥
  useEffect(() => {
    if (engine !== 'web') return;
    const onMessage = (ev: MessageEvent) => {
      const d = ev.data as any;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'ablaze:progress') {
        const currentTime = Number(d.currentTime) || 0;
        const duration = Number(d.duration) || 0;
        if (currentTime <= 0 || duration <= 0) return;
        handleProgress({
          animeId,
          playlistId,
          episode,
          currentTime,
          duration,
          updatedAt: Date.now(),
          title: detail?.title || animeId,
          episodeTitle: `第${episode}集`,
          cover: detail?.cover || '',
          source: 'cms',
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [animeId, playlistId, episode, engine, detail, handleProgress]);

  useEffect(
    () => () => {
      if (lastProgress.current) saveProgress(lastProgress.current);
    },
    []
  );

  const retry = () => {
    if (engine === 'web') {
      setStatus('loading');
      setErrorMsg('');
      (async () => {
        try {
          const { api } = await import('../utils/api');
          const u = await api.getCleanPlayerUrl(animeId, playlistId, episode, 'cms');
          setIframeUrl(u);
          setStatus('ready');
        } catch (e: any) {
          setErrorMsg(e?.message || '重试失败');
          setStatus('error');
        }
      })();
    } else {
      setStatus('loading');
      setErrorMsg('');
    }
  };

  if (engine === 'web') {
    return (
      <div className={`relative bg-black overflow-hidden ${className}`}>
        {status === 'ready' && iframeUrl ? (
          <iframe
            ref={iframeRef}
            src={iframeUrl}
            className="absolute inset-0 w-full h-full border-0"
            scrolling="no"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : status === 'error' ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-white/80 text-xs">{errorMsg}</p>
            <button onClick={retry} className="btn-primary text-xs">
              <RotateCw size={13} />
              重试
            </button>
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Globe size={22} className="text-ablaze-cyan/70 animate-pulse" />
          </div>
        )}
      </div>
    );
  }

  if (engine === '4kvms') {
    return (
      <div className={`relative bg-black overflow-hidden ${className}`}>
        <Vms4kPlayer
          key={`${playlistId}-${episode}`}
          animeId={animeId}
          playlistId={playlistId}
          episode={episode}
          sourceId="4kvms"
          title={detail?.title}
          cover={detail?.cover}
          onReady={onReady}
          onProgress={handleProgress}
          initialSeek={savedSeek}
          controlsVisible={controlsVisible}
        />
      </div>
    );
  }

  return (
    <div className={`relative bg-black overflow-hidden ${className || 'w-full h-full'}`}>
      <PlayerBoundary>
        <CmsPlayer
          /**
           * key 只绑片 + 线路，不绑集数：
           * 换集时组件复用，只切流地址，避免重建播放器（腾讯视频那种零闪烁）
           */
          key={`${animeId}-${plId}`}
          animeId={animeId}
          playlistId={plId}
          episode={episode}
          title={detail?.title}
          cover={detail?.cover}
          initialSeek={savedSeek}
          onReady={onReady}
          onProgress={handleProgress}
          onOpenEpisodes={onOpenEpisodes}
          onEnded={onEnded}
          onExitFullscreen={onExitFullscreen}
          onTapScreen={onTapScreen}
          onControlsVisibilityChange={onControlsVisibilityChange}
          controlsVisible={controlsVisible}
          compact={compact}
          onSourceSwitched={(newId, newPl) => {
            onSourceSwitch?.(newId, newPl);
          }}
        />
      </PlayerBoundary>
    </div>
  );
}
