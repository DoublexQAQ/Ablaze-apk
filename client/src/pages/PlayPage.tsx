import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../utils/api';
import { canUseNativePlayer, getPlayerEngine } from '../utils/playerEngine';
import { launchNativePlayer, webPlaybackUrl } from '../utils/launchPlayer';
import { RotateCw, Globe, ChevronLeft, ListVideo, X } from 'lucide-react';
import type { VideoDetail, Playlist, PlayProgress } from '../types';
import { useUserStore } from '../stores/userStore';
import { shouldForceWeb } from '../utils/sources';
import { saveProgress, getProgress } from '../utils/storage';
import EpisodeGrid from '../components/EpisodeGrid';
import Vms4kPlayer from '../components/Vms4kPlayer';
import CmsPlayer from '../components/CmsPlayer';
import PlayerBoundary from '../components/PlayerBoundary';
import { getSourceById, isCms } from '../utils/sources';
import { fetchCmsLines } from '../services/cms';

/**
 * 播放页：APK 默认直接拉起原生播放器（ExoPlayer，与 clicli 的“原生内核优先”一致）。
 * 只有用户在设置里切到“网页播放器”，或原生播放器内明确选择网页回退时，才使用网页原生的 iframe 播放。
 */
export default function PlayPage() {
  const { animeId = '', playlistId = '', episode: epStr = '1' } = useParams();
  const ep = parseInt(epStr) || 1;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlSource = searchParams.get('source') || undefined;
  const playerUrl = searchParams.get('playerUrl') || undefined;

  const [detail, setDetail] = useState<VideoDetail | null>(null);
  const [iframeUrl, setIframeUrl] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'native' | 'native-error' | 'direct' | 'cms'>('loading');
  const [errorMsg, setErrorMsg] = useState('播放器加载失败');
  const [showEpisodes, setShowEpisodes] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const nativeStarted = useRef(false);
  const { addToHistory } = useUserStore();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const lastWebProgress = useRef<PlayProgress | null>(null);
  const hideControlsTimer = useRef<number | null>(null);
  const isVms4k = (() => { try { return getSourceById(urlSource).id === '4kvms'; } catch { return false; } })();
  const cmsMode = isCms(urlSource);
  /** 线路健康度（全屏页选集面板用，避免用户点到死线路） */
  const [lineHealth, setLineHealth] = useState<Record<string, { health: string; detail?: string; maxHeight?: number }>>({});

  useEffect(() => {
    if (!cmsMode || !animeId) return;
    let alive = true;
    fetchCmsLines(animeId)
      .then((r) => {
        if (!alive) return;
        const map: Record<string, { health: string; detail?: string; maxHeight?: number }> = {};
        for (const l of r.lines) map[l.id] = { health: l.health, detail: l.detail, maxHeight: l.maxHeight };
        setLineHealth(map);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [animeId, cmsMode]);

  const enterLandscape = () => {
    try {
      (window as any).NativeBridge?.setOrientation?.('landscape');
      (window as any).NativeBridge?.setImmersive?.(true);
    } catch {}
  };

  const restorePortrait = () => {
    try {
      (window as any).NativeBridge?.setOrientation?.('portrait');
      (window as any).NativeBridge?.setImmersive?.(false);
    } catch {}
  };

  const scheduleControlsHide = useCallback(() => {
    if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = window.setTimeout(() => setControlsVisible(false), 3500);
  }, []);

  /** 读当前播放位置：CmsPlayer 用 <video>，与观看页共享同一进度来源 */
  const videoCurrentTime = () => {
    try {
      const v = document.querySelector('video');
      return v && isFinite(v.currentTime) ? v.currentTime : 0;
    } catch {
      return 0;
    }
  };

  const showControls = useCallback(() => {
    setControlsVisible(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  const controlsShown = controlsVisible || showEpisodes;

  const activePlaylist: Playlist | null =
    detail?.playlists.find((p) => p.id === playlistId) || detail?.playlists[0] || null;

  const watchedEpisodes = new Set(
    detail ? useUserStore.getState().getAnimeProgresses(detail.id).map((p) => p.episode) : []
  );

const isQualityLine = (name: string) => /4k|4K|超清|高清|蓝光|hdr|uhd/i.test(name);

  const handleDirectProgress = (progress: PlayProgress) => {
    lastWebProgress.current = progress;
    saveProgress(progress);
    useUserStore.getState().addToHistory({
      animeId,
      title: progress.title,
      cover: progress.cover,
      lastPlaylistId: playlistId,
      lastEpisode: ep,
      lastEpisodeTitle: progress.episodeTitle,
      watchedAt: progress.updatedAt,
      progress: Math.max(1, Math.min(100, Math.round((progress.currentTime / progress.duration) * 100))),
      source: urlSource,
    });
    console.log('[Ablaze] vms4k progress saved', JSON.stringify({ animeId, episode: ep, currentTime: progress.currentTime, duration: progress.duration }));
  };

  const savedSeek = detail ? (getProgress(detail.id || animeId, playlistId, ep)?.currentTime || 0) : 0;

  const switchEpisode = (playlistIdToUse: string, episode: number) => {
    if (!detail) return;
    const pl = detail.playlists.find((p) => p.id === playlistIdToUse) || detail.playlists[0];
    if (!pl) return;
    const targetEp = pl.episodes.some((e) => e.index === episode) ? episode : (pl.episodes[0]?.index || 1);
    const epInfo = pl.episodes.find((e) => e.index === targetEp);
    setShowEpisodes(false);
    showControls();
    navigate(webPlaybackUrl(animeId, pl.id, targetEp, urlSource, epInfo?.playerUrl), { replace: true });
  };



  useEffect(() => {
    let alive = true;

    const loadWebPlayer = async (forcedUrl = '') => {
      if (!alive) return;
      setStatus('loading');
      try {
        const u = forcedUrl || await api.getCleanPlayerUrl(animeId, playlistId, ep, urlSource);
        if (!alive) return;
        setIframeUrl(u);
        setStatus('ready');
        console.log('[Ablaze] web player ready', JSON.stringify({ url: u, source: urlSource }));
      } catch {
        if (!alive) return;
        setErrorMsg('网页播放器加载失败，请重试或切换线路');
        setStatus('error');
      }
    };

    const start = async () => {
      let resolvedPlayerUrl = playerUrl;
      // 先取详情并写入历史，避免原生/网页内核都看不到观看记录
      try {
        const d = await api.getDetail(animeId, urlSource);
        if (alive && d) {
          if (!resolvedPlayerUrl) {
            const epInfo = d.playlists.find(p => p.id === playlistId)?.episodes.find(e => e.index === ep);
            if (epInfo?.playerUrl) resolvedPlayerUrl = epInfo.playerUrl;
          }
          setDetail(d);
          const total = d.playlists.find((p) => p.id === playlistId)?.episodes.length;
          addToHistory({
            animeId,
            title: d.title || animeId,
            cover: d.cover || '',
            lastPlaylistId: playlistId,
            lastEpisode: ep,
            lastEpisodeTitle: `第${ep}集`,
            watchedAt: Date.now(),
            progress: 1,
            source: urlSource,
            totalEpisodes: total,
          });
        }
      } catch (e: any) {
        console.error('[Ablaze] play detail failed', e?.message || e);
        setErrorMsg(`详情拉取失败: ${e?.message || e}`);
      }
      // 统一原生播放器：动漫/影视都先拉起 ExoPlayer（EasyBangumi 同款 UI）。
      if (canUseNativePlayer() && getPlayerEngine() === 'native' && !nativeStarted.current) {
        nativeStarted.current = true;
        setStatus('native');
        console.log('[Ablaze] native player start', JSON.stringify({ animeId, playlistId, episode: ep, source: urlSource }));
        const res = await launchNativePlayer({
          animeId,
          playlistId,
          episode: ep,
          sourceId: urlSource,
          onWeb: () => {},
        });
        if (!alive) return;
        if (res.launched && !res.fallbackToWeb) {
          useUserStore.getState().loadHistory();
          navigate(-1);
          return;
        }
        if (res.launched && res.fallbackToWeb) {
          useUserStore.getState().loadHistory();
          await loadWebPlayer();
          return;
        }
        // 原生播放器启动失败：4kvms 回退到本地直连播放器，其余交给用户显式选择。
        if (isVms4k) {
          if (alive) setStatus('direct');
          return;
        }
        setErrorMsg('原生播放器启动失败，请重试');
        setStatus('native-error');
        return;
      }

      // 4kvms 本地无广告播放器：通过 WASM 直连取源，支持选集与清晰度切换。
      if (isVms4k) {
        if (alive) setStatus('direct');
        return;
      }
      // CMS 采集源：服务端已代理直链，前端 hls.js 直连播放
      if (cmsMode) {
        if (alive) setStatus('cms');
        return;
      }
      if (shouldForceWeb(urlSource)) {
        await loadWebPlayer(resolvedPlayerUrl);
        return;
      }

      await loadWebPlayer(resolvedPlayerUrl);
    };

    start();
    return () => {
      alive = false;
    };
  }, [animeId, playlistId, ep, urlSource, navigate]);

  // 网页 iframe 播放时强制横屏，离开播放页恢复竖屏
  useEffect(() => {
    if (status === 'ready' || status === 'direct' || status === 'cms') {
      enterLandscape();
    } else {
      restorePortrait();
    }
  }, [status]);

  // 网页播放器进度桥：4kvms 等注入页面回传 timeupdate，父页面负责保存与续播
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as any;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'ablaze:progress') {
        const currentTime = Number(data.currentTime) || 0;
        const duration = Number(data.duration) || 0;
        if (currentTime <= 0 || duration <= 0) return;
        const progress: PlayProgress = {
          animeId,
          playlistId,
          episode: ep,
          currentTime,
          duration,
          updatedAt: Date.now(),
          title: detail?.title || animeId,
          episodeTitle: `第${ep}集`,
          cover: detail?.cover || '',
          source: urlSource,
        };
        lastWebProgress.current = progress;
        saveProgress(progress);
        useUserStore.getState().addToHistory({
          animeId,
          title: progress.title,
          cover: progress.cover,
          lastPlaylistId: playlistId,
          lastEpisode: ep,
          lastEpisodeTitle: progress.episodeTitle,
          watchedAt: progress.updatedAt,
          progress: Math.max(1, Math.min(100, Math.round((currentTime / duration) * 100))),
          source: urlSource,
        });
        console.log('[Ablaze] web player progress saved', JSON.stringify({ animeId, episode: ep, currentTime, duration }));
      }
      if (data.type === 'ablaze:ready') {
        const prog = getProgress(animeId, playlistId, ep);
        if (prog && prog.currentTime > 3 && iframeRef.current?.contentWindow) {
          iframeRef.current.contentWindow.postMessage({ type: 'ablaze:resume', position: prog.currentTime }, '*');
          console.log('[Ablaze] resume sent to web player', prog.currentTime);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [animeId, playlistId, ep, urlSource, detail]);

  // iframe 就绪后主动补发续播指令，兼容页面未主动上报 ready 的情况
  useEffect(() => {
    if (status !== 'ready' || !iframeUrl) return;
    const tryResume = () => {
      const prog = getProgress(animeId, playlistId, ep);
      if (prog && prog.currentTime > 3 && iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage({ type: 'ablaze:resume', position: prog.currentTime }, '*');
      }
    };
    tryResume();
    const interval = setInterval(tryResume, 1200);
    const stop = setTimeout(() => clearInterval(interval), 15000);
    return () => { clearInterval(interval); clearTimeout(stop); };
  }, [status, iframeUrl, animeId, playlistId, ep]);

  useEffect(() => () => {
    if (lastWebProgress.current) {
      saveProgress(lastWebProgress.current);
      console.log('[Ablaze] web player final progress saved');
    }
  }, []);

  useEffect(() => () => { restorePortrait(); console.log('[Ablaze] PlayPage unmounted, restore portrait'); }, []);

  // 选集面板打开时控制层保持常驻，关闭后恢复自动隐藏
  useEffect(() => {
    // 网页 iframe 播放器控制层保持常驻，仅 4kvms 直连播放器自动隐藏
    if (showEpisodes) {
      if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
      setControlsVisible(true);
    } else {
      scheduleControlsHide();
    }
  }, [showEpisodes, scheduleControlsHide, status]);

  useEffect(() => () => {
    if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
  }, []);

  return (
    <div
      className="bg-black h-screen w-screen fixed inset-0 z-40 select-none"
      onClick={() => { if (status === 'ready' || status === 'direct' || status === 'cms') showControls(); }}
    >
      {/* 网页原生 iframe 播放器 */}
      {status === 'ready' && iframeUrl && (
        <div className="absolute inset-0 overflow-hidden bg-black">
          <iframe
            src={iframeUrl}
            ref={iframeRef}
            className="absolute border-0"
            style={{ left: 0, top: 0, width: '100%', height: '100%' }}
            scrolling="no"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads"
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      )}

      {/* 选集 / 线路 / 返回控制 */}

      {status === 'direct' && detail && (
        <Vms4kPlayer
          key={`${playlistId}-${ep}`}
          animeId={animeId}
          playlistId={playlistId}
          episode={ep}
          sourceId={urlSource}
          title={detail.title}
          cover={detail.cover}
          onReady={enterLandscape}
          onProgress={handleDirectProgress}
          initialSeek={savedSeek}
          controlsVisible={controlsShown}
        />
      )}

      {status === 'cms' && detail && (
        <PlayerBoundary onError={(m) => setErrorMsg(m)}>
          <CmsPlayer
            key={`${animeId}-${playlistId}-${ep}`}
            animeId={animeId}
            playlistId={playlistId}
            episode={ep}
            title={detail.title}
            cover={detail.cover}
            initialSeek={savedSeek}
            onReady={enterLandscape}
            onProgress={handleDirectProgress}
            onOpenEpisodes={() => { showControls(); setShowEpisodes((v) => !v); }}
            controlsVisible={controlsShown}
            onEnded={() => {
              // 全屏里播完：自动连播下一集，保持在 /play
              const pl = detail.playlists.find((p) => p.id === playlistId) || detail.playlists[0];
              const total = pl?.episodes.length || 0;
              if (total > 0 && ep < total) {
                console.log('[Ablaze] 全屏连播', ep + 1, '/', total);
                navigate(webPlaybackUrl(animeId, pl.id, ep + 1, urlSource), { replace: true });
              }
            }}
            onSourceSwitched={(newId, newPl) => {
              // 服务端跨源替换：把 URL 同步到新源，避免刷新后又回到坏源
              console.log('[Ablaze] 跨源替换', JSON.stringify({ from: animeId, to: newId, playlist: newPl }));
              navigate(webPlaybackUrl(newId, newPl, ep, urlSource), { replace: true });
            }}
          />
        </PlayerBoundary>
      )}
      {(status === 'ready' || status === 'direct' || status === 'cms') && detail?.playlists && detail.playlists.length > 0 && (
        <>
          <button
            onClick={() => {
              restorePortrait();
              // CMS 源：退出全屏回到「观看页」，并带回当前播放位置，避免从头开始
              if (cmsMode) {
                const cur = Math.floor(videoCurrentTime() || 0);
                const qs = new URLSearchParams();
                qs.set('source', 'cms');
                if (cur > 5) qs.set('t', String(cur));
                navigate(`/watch/${animeId}/${activePlaylist?.id || playlistId}/${ep}?${qs.toString()}`, { replace: true });
              } else {
                navigate(-1);
              }
            }}
            className={`absolute top-3 left-3 z-40 w-10 h-10 rounded-full bg-black/55 border border-white/20 text-white flex items-center justify-center active:scale-90 transition-all duration-300 ${controlsShown ? 'opacity-100' : 'opacity-40'}`}
            title="退出全屏"
          >
            <ChevronLeft size={19} />
          </button>
          <button
            onClick={() => { showControls(); setShowEpisodes((v) => !v); }}
            className={`absolute top-3 right-3 z-40 h-10 pl-3 pr-3 rounded-full bg-black/55 border flex items-center gap-1.5 active:scale-95 transition-all duration-300 ${
              showEpisodes ? 'border-ablaze-accent text-ablaze-accent' : 'border-white/20 text-white'
            } ${controlsShown ? 'opacity-100' : 'opacity-40'}`}
            title="选集 / 线路"
          >
            <ListVideo size={17} />
            <span className="text-[11px] font-medium">{showEpisodes ? '收起' : '选集'}</span>
          </button>
          {showEpisodes && (
            <div className="absolute inset-x-0 bottom-0 z-40 max-h-[55%] overflow-y-auto bg-[#0B0E16]/95 backdrop-blur-xl border-t border-white/10 px-4 pt-3 pb-6">
              <div className="flex items-center justify-between mb-2">
                <div className="min-w-0 pr-3">
                  <p className="text-white text-sm font-bold truncate">{detail.title}</p>
                  <p className="text-ablaze-muted text-[10px] mt-0.5">当前：{activePlaylist?.name || ''} · 第{ep}集</p>
                </div>
                <button onClick={() => setShowEpisodes(false)} className="icon-btn flex-shrink-0" title="收起">
                  <X size={16} />
                </button>
              </div>
              {detail.playlists.length > 1 && (
                <div className="flex flex-wrap gap-2 mb-3">
                  {detail.playlists.map((pl) => {
                    const h = lineHealth[pl.id];
                    const ok = h?.health === 'ok';
                    const dead = h?.health === 'dead';
                    return (
                      <button
                        key={pl.id}
                        onClick={() => { if (!dead) switchEpisode(pl.id, ep); }}
                        disabled={dead}
                        title={h?.detail || ''}
                        className={`chip text-[11px] transition-all active:scale-95 flex items-center gap-1 ${
                          activePlaylist?.id === pl.id
                            ? 'chip-active'
                            : dead
                            ? 'glass opacity-40 line-through'
                            : 'glass'
                        }`}
                      >
                        {ok && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                        {dead && <span className="w-1.5 h-1.5 rounded-full bg-red-500" />}
                        {pl.name}
                        {ok && h?.maxHeight ? (
                          <span className={`text-[9px] font-bold ${h.maxHeight >= 1080 ? 'text-emerald-400' : 'text-amber-400/80'}`}>
                            {h.maxHeight}P
                          </span>
                        ) : null}
                        {isQualityLine(pl.name) && <span className="ml-1 px-1 rounded bg-black/25 text-[9px] font-bold">4K</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              {activePlaylist && activePlaylist.episodes.length > 0 && (
                <EpisodeGrid
                  episodes={activePlaylist.episodes}
                  currentEpisode={ep}
                  animeId={animeId}
                  playlistId={activePlaylist.id}
                  watchedEpisodes={watchedEpisodes}
                  onSelect={(n) => switchEpisode(activePlaylist.id, n)}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* 加载中 */}
      {status === 'loading' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-black/60 pointer-events-none">
          <div className="relative w-16 h-16">
            <div className="absolute inset-0 rounded-full border-2 border-white/15" />
            <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-ablaze-accent border-r-ablaze-cyan animate-spin" />
            <div className="absolute inset-0 flex items-center justify-center">
              <Globe size={22} className="text-ablaze-cyan/80" />
            </div>
          </div>
          <div className="flex items-end gap-1 h-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="w-1 rounded-full bg-ablaze-accent/80"
                style={{ height: '100%', animation: `equalize 0.9s ease-in-out ${i * 0.12}s infinite` }}
              />
            ))}
          </div>
          <span className="text-white/80 text-xs tracking-widest">正在加载播放地址...</span>
        </div>
      )}

      {/* 原生播放器拉起中 */}
      {status === 'native' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black pointer-events-none">
          <div className="w-11 h-11 border-2 border-white/20 border-t-ablaze-accent rounded-full animate-spin" />
          <span className="text-white text-xs">正在启动原生播放器...</span>
        </div>
      )}

      {/* 错误提示 */}
      {(status === 'error' || status === 'native-error') && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black/85 px-8">
          <div className="w-14 h-14 rounded-2xl glass gradient-border flex items-center justify-center">
            <span className="text-2xl">!</span>
          </div>
          <div className="text-center">
            <p className="text-white text-sm font-medium">播放器加载失败</p>
            <p className="text-white/50 text-xs mt-1.5 break-all">{errorMsg}</p>
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => {
                setStatus('loading');
                if (canUseNativePlayer() && getPlayerEngine() === 'native' && status === 'native-error') {
                  nativeStarted.current = false;
                  navigate(0);
                } else {
                  window.location.reload();
                }
              }}
              className="btn-primary"
            >
              <RotateCw size={16} />
              重试
            </button>
            <button
              onClick={() => { restorePortrait(); navigate(-1); }}
              className="btn-outline"
            >
              返回
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
