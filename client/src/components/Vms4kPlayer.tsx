import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { fetchVms4kPlay, type Vms4kPlayData } from '../services/vms4k';
import type { PlayProgress } from '../types';
import { RotateCw, ShieldAlert } from 'lucide-react';

interface Props {
  animeId: string;
  playlistId: string;
  episode: number;
  sourceId?: string;
  title?: string;
  cover?: string;
  onReady?: () => void;
  onProgress?: (progress: PlayProgress) => void;
  controlsVisible?: boolean;
  initialSeek?: number;
}

export default function Vms4kPlayer({
  animeId,
  playlistId,
  episode,
  sourceId,
  title,
  cover,
  onReady,
  onProgress,
  controlsVisible = true,
  initialSeek,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const aliveRef = useRef(true);
  const lastSec = useRef(-1);
  const initialSeekRef = useRef(initialSeek || 0);
  const onReadyRef = useRef(onReady);
  useEffect(() => { onReadyRef.current = onReady; }, [onReady]);
  const [playData, setPlayData] = useState<Vms4kPlayData | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [checking4k, setChecking4k] = useState(false);

  const destroyHls = useCallback(() => {
    try {
      hlsRef.current?.destroy();
    } catch {}
    hlsRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }, []);

  const applyUrl = useCallback(
    (url: string, seekTo = 0) =>
      new Promise<void>((resolve) => {
        const video = videoRef.current;
        if (!video) return resolve();
        destroyHls();
        const done = () => resolve();

        if (url.includes('.m3u8') && Hls.isSupported()) {
          const hls = new Hls();
          hlsRef.current = hls;
          hls.loadSource(url);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (seekTo > 0) video.currentTime = seekTo;
            video.play().catch(() => {});
            done();
          });
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (data.fatal) {
              setError('视频流加载失败');
              setStatus('error');
              done();
            }
          });
        } else {
          video.src = url;
          if (seekTo > 0) {
            const trySeek = () => { if (video.currentTime <= 0) video.currentTime = seekTo; };
            trySeek();
            video.addEventListener('loadedmetadata', trySeek, { once: true });
          }
          video.play().catch(() => {});
          done();
        }
      }),
    [destroyHls]
  );

  const loadPlay = useCallback(
    async (quality = '1080', seekTo = 0) => {
      if (!aliveRef.current) return;
      setStatus('loading');
      setError('');
      setNotice('');
      try {
        const result = await fetchVms4kPlay(animeId, playlistId, episode, sourceId, quality);
        if (!aliveRef.current) return;
        const data = result.data;
        if (!data.qualityUrls?.length) throw new Error('无可用播放地址');
        const idx = Math.max(0, Math.min(data.currentQuality || 0, data.qualityUrls.length - 1));
        setPlayData(data);
        setCurrentIndex(idx);
        console.log('[Ablaze] vms4k play data', JSON.stringify({ animeId, playlistId, episode, quality, fallback: !!result.fallback, urls: data.qualityUrls.map((q) => q.title) }));
        await applyUrl(data.qualityUrls[idx].url, seekTo);
        if (!aliveRef.current) return;
        if (result.fallback) setNotice('4K 仅客户端支持，已切换到 1080p');
        setStatus('ready');
        onReadyRef.current?.();
      } catch (e: any) {
        if (!aliveRef.current) return;
        console.error('[Ablaze] vms4k load failed', e?.message || e, e?.stack || '');
        setError(e.message || '播放地址获取失败');
        setStatus('error');
      }
    },
    [animeId, playlistId, episode, sourceId, applyUrl]
  );

  useEffect(() => {
    aliveRef.current = true;
    lastSec.current = -1;
    loadPlay('1080', initialSeekRef.current > 3 ? initialSeekRef.current : 0);
    return () => {
      aliveRef.current = false;
      destroyHls();
    };
  }, [loadPlay, destroyHls]);

  const switchQuality = async (idx: number) => {
    if (!playData || idx === currentIndex) return;
    const seekTo = videoRef.current?.currentTime || 0;
    setCurrentIndex(idx);
    setNotice('');
    await applyUrl(playData.qualityUrls[idx].url, seekTo);
  };

  const try4k = async () => {
    if (checking4k) return;
    setChecking4k(true);
    const seekTo = videoRef.current?.currentTime || 0;
    try {
      const result = await fetchVms4kPlay(animeId, playlistId, episode, sourceId, '4k');
      if (!aliveRef.current) return;
      if (result.data.qualityUrls?.length) {
        setPlayData(result.data);
        setCurrentIndex(0);
        await applyUrl(result.data.qualityUrls[0].url, seekTo);
        setNotice(result.fallback ? '4K 仅客户端支持，已切换到 1080p' : '已切换到 4K 清晰度');
      }
    } catch (e: any) {
      if (aliveRef.current) setNotice(e.message || '4K 获取失败，保持当前清晰度');
    } finally {
      if (aliveRef.current) setChecking4k(false);
    }
  };

  // 进度上报（节流到 1 秒一次），退出时由父页面兜底保存
  useEffect(() => {
    const video = videoRef.current;
    if (!video || status !== 'ready') return;
    const onTime = () => {
      const currentTime = video.currentTime;
      const duration = video.duration;
      const sec = Math.floor(currentTime);
      if (!isFinite(currentTime) || !isFinite(duration) || currentTime <= 0 || duration <= 0) return;
      if (sec === lastSec.current) return;
      lastSec.current = sec;
      onProgress?.({
        animeId,
        playlistId,
        episode,
        currentTime,
        duration,
        updatedAt: Date.now(),
        title: title || animeId,
        episodeTitle: `第${episode}集`,
        cover: cover || '',
        source: sourceId,
      });
    };
    const onEnded = () => {
      onProgress?.({
        animeId,
        playlistId,
        episode,
        currentTime: video.currentTime,
        duration: video.duration,
        updatedAt: Date.now(),
        title: title || animeId,
        episodeTitle: `第${episode}集`,
        cover: cover || '',
        source: sourceId,
      });
    };
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('ended', onEnded);
    return () => {
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('ended', onEnded);
    };
  }, [animeId, playlistId, episode, sourceId, title, cover, onProgress, status]);

  const has4k = !!playData?.qualityUrls.some((q) => /4k|2160|uhd/i.test(`${q.title} ${q.description}`));

  return (
    <div className="absolute inset-0 bg-black overflow-hidden">
      <video
        ref={videoRef}
        className="w-full h-full"
        playsInline
        autoPlay
        crossOrigin="anonymous"
        onClick={() => { if (status === 'ready') { if (videoRef.current?.paused) videoRef.current.play().catch(() => {}); else videoRef.current?.pause(); } }}
      />

      {status === 'loading' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/70 pointer-events-none">
          <div className="w-11 h-11 border-2 border-white/20 border-t-ablaze-accent rounded-full animate-spin" />
          <span className="text-white/80 text-xs">正在获取高清播放地址...</span>
        </div>
      )}

      {status === 'error' && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/85 px-8">
          <ShieldAlert size={30} className="text-ablaze-accent" />
          <p className="text-white text-sm">播放地址获取失败</p>
          <p className="text-white/50 text-xs break-all max-w-xs">{error}</p>
          <button onClick={() => loadPlay('1080')} className="btn-primary">
            <RotateCw size={15} />
            重试
          </button>
        </div>
      )}

      {status === 'ready' && playData && playData.qualityUrls.length > 0 && (
        <div className={`absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-black/55 backdrop-blur rounded-full px-2 py-1 border border-white/10 transition-opacity duration-300 ${controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
          {playData.qualityUrls.map((q, i) => (
            <button
              key={`${q.url}-${i}`}
              onClick={() => switchQuality(i)}
              className={`px-2.5 py-1 rounded-full text-[10px] font-medium transition-colors ${
                i === currentIndex ? 'bg-ablaze-accent text-white' : 'text-white/70'
              }`}
            >
              {q.description || q.title || `${q.bitrate}p`}
            </button>
          ))}
          {!has4k && (
            <button
              onClick={try4k}
              className="px-2.5 py-1 rounded-full text-[10px] font-bold border border-ablaze-accent/60 text-ablaze-accent"
            >
              {checking4k ? '检查中' : '4K'}
            </button>
          )}
        </div>
      )}

      {notice && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-30 bg-black/70 border border-white/10 rounded-full px-3 py-1.5 text-[10px] text-white/85">
          {notice}
        </div>
      )}
    </div>
  );
}
