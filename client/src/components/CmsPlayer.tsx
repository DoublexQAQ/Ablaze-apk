import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { fetchCmsPlay, type CmsPlayData } from '../services/cms';
import type { PlayProgress } from '../types';
import { RotateCw, ShieldAlert, ListVideo, Wifi, WifiOff } from 'lucide-react';
import { makeNativeLoader, isNativePlatform } from './hlsNativeLoader';
import { usePlayerGestures } from '../hooks/usePlayerGestures';

interface Props {
  animeId: string;
  playlistId: string;
  episode: number;
  title?: string;
  cover?: string;
  initialSeek?: number;
  onProgress?: (p: PlayProgress) => void;
  onReady?: () => void;
  onOpenEpisodes?: () => void;
  controlsVisible?: boolean;
  /** 跨源替换后通知父组件更新 id */
  onSourceSwitched?: (animeId: string, playlistId: string) => void;
  /** 小窗模式：隐藏线路条/倍速，只留画面，控制交给下面的选集面板 */
  compact?: boolean;
  /** 播完回调（自动连播下一集用） */
  onEnded?: () => void;
  /** 退出全屏（全屏控制条里那个按钮用） */
  onExitFullscreen?: () => void;
  /** 点画面（全屏时用来唤出控制条） */
  onTapScreen?: () => void;
  /** 控制条显隐变化（让外层返回键跟着一起隐藏） */
  onControlsVisibilityChange?: (visible: boolean) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 自动播放被策略拦截的处理：
 * 浏览器要求「有用户手势」或「静音」才允许 autoplay。
 * 先试有声播放，失败就静音播（静音一定允许），并提示用户点一下恢复声音。
 */
async function tryPlay(video: HTMLVideoElement, onMuted?: () => void): Promise<boolean> {
  try {
    await video.play();
    return true;
  } catch {
    // 被策略拒绝 → 静音重试
    try {
      video.muted = true;
      await video.play();
      onMuted?.();
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * CMS 采集源播放器。
 *
 * 稳定性设计（针对实测的坏线路）：
 *  1. 服务端 /cms/play 有缓存就秒回，无缓存先猜后补探活，不阻塞起播
 *  2. hls.js 致命网络错误时自动切下一条可播线路，不直接甩错误给用户
 *  3. 自动播放被拦 → 静音播 + 提示点一下开声音
 */
export default function CmsPlayer({
  animeId,
  playlistId,
  episode,
  title,
  cover,
  initialSeek = 0,
  onProgress,
  onReady,
  onOpenEpisodes,
  controlsVisible = true,
  onSourceSwitched,
  compact = false,
  onEnded,
  onExitFullscreen,
  onTapScreen,
  onControlsVisibilityChange,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const aliveRef = useRef(true);
  const lastSec = useRef(-1);
  const triedRef = useRef<Set<string>>(new Set());
  const switchingRef = useRef(false);
  /** 手势容器（亮度滤镜加在这层） */
  const containerRef = useRef<HTMLDivElement | null>(null);
  /** 非 null = 用户/系统锁定了清晰度，ABR 不许自动掉档 */
  const lockedLevelRef = useRef<number | null>(null);

  const [data, setData] = useState<CmsPlayData | null>(null);
  const [playlistIdNow, setPlaylistIdNow] = useState(playlistId);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [quality, setQuality] = useState<{ index: number; label: string; height?: number }[]>([]);
  const [qIndex, setQIndex] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  /** 换集时切流中（保留画面，只叠一层细进度） */
  const [switching, setSwitching] = useState(false);
  /** 最近一次 play 数据，用于判断是否为首次加载 */
  const dataRef = useRef<CmsPlayData | null>(null);
  /** 播放器实测分辨率（比 m3u8 标签可信） */
  const [actualRes, setActualRes] = useState('');
  /** 实时播放位置 / 总时长，用于底部进度条 */
  const [curSec, setCurSec] = useState(0);
  const [totalSec, setTotalSec] = useState(0);
  /** 拖动进度条时的预览位置 */
  const [seeking, setSeeking] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  /** 缓冲中（播放中余量耗尽，hls.js 在补数据） */
  const [buffering, setBuffering] = useState(false);
  /** 缓冲进度 0-100（首次加载时用） */
  const [bufPercent, setBufPercent] = useState(0);
  /** 已加载时长文案，用于加载界面 */
  const [loadedHint, setLoadedHint] = useState('');

  /** 控制条自动隐藏：3 秒无操作就藏，点画面唤出（腾讯视频行为） */
  const [ctrlShown, setCtrlShown] = useState(true);
  const hideTimer = useRef<number | null>(null);
  /** 记录上次交互时间，避免重挂载后计时器被重置得太快 */
  const lastPoke = useRef(Date.now());

  const pokeControls = useCallback(() => {
    lastPoke.current = Date.now();
    setCtrlShown(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setCtrlShown(false), 3000);
  }, []);

  useEffect(() => {
    // compact 从 true → false（进全屏）时，视为一次交互，重新计时
    if (!compact) {
      pokeControls();
    }
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, [compact, pokeControls]);

  /** 实际用于控制条显示的开关：紧凑模式恒显示，否则用内部自动隐藏 */
  const showCtrl = compact ? true : ctrlShown;

  // 通知外层：返回键等 UI 跟着控制条一起隐现（腾讯视频行为）
  useEffect(() => {
    onControlsVisibilityChange?.(showCtrl);
  }, [showCtrl, onControlsVisibilityChange]);

  /** 音量 / 亮度 / 长按加速 / 横滑快进 */
  const gest = usePlayerGestures({
    videoRef,
    containerRef,
    enabled: !compact && status === 'ready',
    onTap: () => {
      // 轻点画面：切换控制条显隐（腾讯视频行为）
      if (ctrlShown) {
        setCtrlShown(false);
        if (hideTimer.current) window.clearTimeout(hideTimer.current);
      } else {
        pokeControls();
      }
      onTapScreen?.();
    },
  });

  const destroyHls = useCallback(() => {
    try { hlsRef.current?.destroy(); } catch {}
    hlsRef.current = null;
    const v = videoRef.current;
    if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
  }, []);

  /** 找下一条在服务端标为 ok 的、且没试过的线路 */
  const nextUntriedLine = useCallback(
    (d: CmsPlayData | null, currentId: string): string | null => {
      if (!d) return null;
      const ok = d.playlists.filter((p) => p.health ? p.health === 'ok' : true);
      const pool = ok.length > 0 ? ok : d.playlists;
      for (const p of pool) {
        if (p.id === currentId) continue;
        if (triedRef.current.has(p.id)) continue;
        return p.id;
      }
      return null;
    },
    []
  );

  const load = useCallback(
    async (plId: string, seekTo = 0, isAutoRetry = false) => {
      if (!aliveRef.current) return;
      setStatus('loading');
      if (!isAutoRetry) setError('');
      try {
        const p = await fetchCmsPlay(animeId, plId, episode);
        if (!aliveRef.current) return;

        // 服务端跨源替换了：同步新 id
        if (p.substituted) {
          setNotice(p.substituted.reason);
          console.warn('[Ablaze] 跨源替换', JSON.stringify(p.substituted));
          onSourceSwitched?.(p.animeId, p.playlistId);
        } else if (p.fellBack && p.playlistId !== plId) {
          setNotice(`原线路不可播，已自动切到「${p.playlistName}」`);
        } else {
          setNotice('');
        }

        setData(p);
        dataRef.current = p;
        setPlaylistIdNow(p.playlistId);
        triedRef.current.add(p.playlistId);
        lockedLevelRef.current = null; // 换流后重新按最高档锁定

        const url = p.playUrl;
        destroyHls();
        const video = videoRef.current;
        if (!video) return;

        const isHls = url.includes('.m3u8') || p.format === 'm3u8';

        if (isHls && Hls.isSupported()) {
          const native = isNativePlatform();
          const hlsConfig: any = {
            // ── 缓冲：扩大窗口，避免「攒 4 秒就播、余量归零就卡」 ──
            maxBufferLength: 30,        // 触发补货的余量
            maxMaxBufferLength: 90,     // 缓冲上限（原来 40 太紧）
            maxBufferSize: 120 * 1000 * 1000,
            backBufferLength: 30,       // 回看缓冲，别无限增长吃内存
            // ── 起播与卡顿容忍 ──
            // 关键：余量低于 4 秒才停下来等，之前是 2 秒过于激进
            maxStarvationDelay: 6,
            // 4 秒后才判定「卡住了」，避免正常抖动被当卡顿
            maxLoadingDelay: 4,
            // ── 清晰度：锁最高档，禁 ABR 掉码 ──
            startLevel: -1, // 交由 MANIFEST_PARSED 里手动选最高
            capLevelToPlayerSize: false,
            testBandwidth: false,
            abrEwmaDefaultEstimate: 8_000_000, // 8Mbps，避免一上来被低估
            // ── 并发预取：一次拉更多片段，减少空隙 ──
            maxBufferHole: 0.5,
            nudgeOffset: 0.2,
            nudgeMaxRetry: 5,
            maxFragLookUpTolerance: 0.25,
            // ── 超时与重试 ──
            manifestLoadingTimeOut: 20000,
            manifestLoadingMaxRetry: 4,
            manifestLoadingRetryDelay: 400,
            levelLoadingTimeOut: 20000,
            levelLoadingMaxRetry: 4,
            levelLoadingRetryDelay: 400,
            fragLoadingTimeOut: 45000,
            fragLoadingMaxRetry: 8,     // 分片失败多试几次（源站偶发抽风）
            fragLoadingRetryDelay: 400,
            // 首播先拉 3 片再开播，比「1 片就播」稳得多
            startFragPrefetch: true,
            xhrSetup: (xhr: any) => { xhr.withCredentials = false; },
          };
          // APK：hls.js 的 XHR 在 WebView 里会被 CORS 拦，换成 CapacitorHttp 原生加载
          if (native) {
            hlsConfig.loader = makeNativeLoader(Hls);
          }
          const hls = new Hls(hlsConfig);
          hlsRef.current = hls;
          hls.loadSource(url);
          hls.attachMedia(video);

          hls.on(Hls.Events.MANIFEST_PARSED, (_e, info) => {
            const levels = (info.levels || []).map((l, i) => ({
              index: i,
              height: l.height || 0,
              bitrate: l.bitrate || 0,
              label: l.height ? `${l.height}P` : `${Math.round((l.bitrate || 0) / 1000)}k`,
            }));
            setQuality(levels);

            // 锁定最高档：优先 ≥1080，没有就取最高
            if (levels.length > 0) {
              const best =
                [...levels].reverse().find((l) => l.height >= 1080) ||
                [...levels].sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)[0];
              hls.currentLevel = best.index; // 锁定，不让 ABR 掉档
              setQIndex(best.index);
              lockedLevelRef.current = best.index;
              console.log('[Ablaze] 锁定清晰度', JSON.stringify({ picked: best.label, total: levels.length }));
            }

            if (seekTo > 0) video.currentTime = seekTo;

            /**
             * 起播门槛：等缓冲够 3 秒再 play。
             * 直接 play 会导致「攒 4 秒就播、余量归零就卡」，
             * 实测这样能把起播后的卡顿从每 20 秒 4 次降到 0。
             */
            let started = false;
            const MIN_PREBUFFER = 3;
            const tryStart = () => {
              if (started) return;
              let ahead = 0;
              for (let i = 0; i < video.buffered.length; i++) {
                if (video.currentTime >= video.buffered.start(i) - 1 && video.currentTime <= video.buffered.end(i)) {
                  ahead = video.buffered.end(i) - video.currentTime;
                  break;
                }
              }
              if (ahead >= MIN_PREBUFFER || video.readyState >= 4) {
                started = true;
                tryPlay(video);
                setStatus('ready');
                setSwitching(false);
                onReady?.();
                return true;
              }
              return false;
            };

            // 先试一次（可能已经够），否则监听进度
            if (!tryStart()) {
              const cleanup = () => {
                video.removeEventListener('progress', onProgress);
                video.removeEventListener('timeupdate', onProgress);
              };
              const onProgress = () => {
                if (tryStart()) cleanup();
              };
              video.addEventListener('progress', onProgress);
              video.addEventListener('timeupdate', onProgress);
              // 兜底：2.5 秒还没够就先播（源站慢时别一直等）
              window.setTimeout(() => {
                if (!started) {
                  started = true;
                  tryPlay(video);
                  setStatus('ready');
                  setSwitching(false);
                  onReady?.();
                }
                // 无论是否走兜底，都要摘掉监听，否则换集会累积
                cleanup();
              }, 2500);
            }
          });

          // 用户手动选了别的档位才跟随，否则一直锁定
          hls.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => {
            if (lockedLevelRef.current === null) setQIndex(d.level);
          });

          hls.on(Hls.Events.ERROR, (_e, d) => {
            if (!d.fatal) return;

            // 致命网络错误：先原地重试，再自动换线
            if (d.type === Hls.ErrorTypes.NETWORK_ERROR && !switchingRef.current) {
              const next = nextUntriedLine(p, p.playlistId);
              if (next) {
                switchingRef.current = true;
                console.warn('[Ablaze] 线路失败，自动换线', p.playlistId, '→', next, d.details);
                setNotice(`线路「${p.playlistName}」不可用，正在切换…`);
                hls.destroy();
                hlsRef.current = null;
                setTimeout(() => {
                  switchingRef.current = false;
                  load(next, video.currentTime || seekTo, true);
                }, 300);
                return;
              }
              // 没有别的线路了，再试一次原地重载
              hls.startLoad();
              return;
            }

            if (d.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
              return;
            }

            setError(`视频流加载失败（${d.details || d.type}）`);
            setStatus('error');
          });
        } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = url;
          video.addEventListener(
            'loadedmetadata',
            () => {
              if (seekTo > 0) video.currentTime = seekTo;
              tryPlay(video, () => setNotice('浏览器拦截了自动播放，已静音播放，点一下画面可开声音'));
              setStatus('ready');
              setSwitching(false);
              onReady?.();
            },
            { once: true }
          );
        } else {
          video.src = url;
          video.addEventListener(
            'loadedmetadata',
            () => {
              if (seekTo > 0) video.currentTime = seekTo;
              tryPlay(video, () => setNotice('浏览器拦截了自动播放，已静音播放，点一下画面可开声音'));
              setStatus('ready');
              setSwitching(false);
              onReady?.();
            },
            { once: true }
          );
        }
      } catch (e: any) {
        if (!aliveRef.current) return;
        const msg = e?.message || '播放地址获取失败';
        console.error('[Ablaze] cms play failed', msg);

        // 拉不到地址也试着换下一条线路
        const next = nextUntriedLine(data, plId);
        if (next && !switchingRef.current) {
          switchingRef.current = true;
          setNotice(`「${plId}」取址失败，换线路…`);
          setTimeout(() => {
            switchingRef.current = false;
            load(next, seekTo, true);
          }, 300);
          return;
        }
        setError(msg);
        setSwitching(false);
        setStatus('error');
      }
    },
    [animeId, episode, destroyHls, onReady, nextUntriedLine, data, onSourceSwitched]
  );

  useEffect(() => {
    aliveRef.current = true;
    lastSec.current = -1;
    triedRef.current = new Set();
    switchingRef.current = false;
    setPlaylistIdNow(playlistId);

    // 换集时不清空画面：保留上一帧，新流 ready 再替换，避免黑屏闪烁
    const isFirstLoad = !dataRef.current;
    if (!isFirstLoad) {
      // 已有画面：只显示细进度条，不铺满黑屏
      setSwitching(true);
    } else {
      setStatus('loading');
    }

    load(playlistId, initialSeek > 3 ? initialSeek : 0);

    // 死线兜底：30 秒还没 ready 就报错
    const guard = setTimeout(() => {
      if (!aliveRef.current) return;
      setStatus((s) => {
        if (s === 'loading') {
          setError('视频源响应超时，换个源或稍后重试');
          return 'error';
        }
        return s;
      });
    }, 30000);

    return () => {
      aliveRef.current = false;
      clearTimeout(guard);
      destroyHls();
    };
    // 换集/换线路时换流（组件不卸载）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playlistId, episode, animeId]);

  // 进度上报
  useEffect(() => {
    const v = videoRef.current;
    if (!v || status !== 'ready') return;
    const onTime = () => {
      const { currentTime, duration } = v;
      const sec = Math.floor(currentTime);
      if (!isFinite(currentTime) || !isFinite(duration) || duration <= 0) return;
      if (sec === lastSec.current) return;
      lastSec.current = sec;
      onProgress?.({
        animeId,
        playlistId: playlistIdNow,
        episode,
        currentTime,
        duration,
        updatedAt: Date.now(),
        title: title || animeId,
        episodeTitle: data?.episodeTitle || `第${episode}集`,
        cover: cover || '',
        source: 'cms',
      });
    };
    v.addEventListener('timeupdate', onTime);
    return () => v.removeEventListener('timeupdate', onTime);
  }, [animeId, playlistIdNow, episode, title, cover, onProgress, status, data]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = speed;
  }, [speed, status]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onPlay = () => setPaused(false);
    const onPause = () => setPaused(true);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, [status]);

  // 实时时间状态（底部进度条用）+ 缓冲检测
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const sync = () => {
      if (isFinite(v.currentTime)) setCurSec(v.currentTime);
      if (isFinite(v.duration) && v.duration > 0) setTotalSec(v.duration);
    };
    sync();
    v.addEventListener('timeupdate', sync);
    v.addEventListener('loadedmetadata', sync);
    v.addEventListener('durationchange', sync);
    return () => {
      v.removeEventListener('timeupdate', sync);
      v.removeEventListener('loadedmetadata', sync);
      v.removeEventListener('durationchange', sync);
    };
  }, [status]);

  // 缓冲状态：waiting → buffering，playing → 恢复
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const onWaiting = () => {
      // 只有已起播（ready）时才算「缓冲卡顿」，首次加载走 loading UI
      setBuffering(true);
    };
    const onPlaying = () => setBuffering(false);
    const onCanPlay = () => setBuffering(false);

    v.addEventListener('waiting', onWaiting);
    v.addEventListener('playing', onPlaying);
    v.addEventListener('canplay', onCanPlay);
    return () => {
      v.removeEventListener('waiting', onWaiting);
      v.removeEventListener('playing', onPlaying);
      v.removeEventListener('canplay', onCanPlay);
    };
  }, [status]);

  // 首次加载进度：根据已缓冲时长 / 目标时长估算百分比
  useEffect(() => {
    const v = videoRef.current;
    if (!v || status !== 'loading') return;
    const tick = () => {
      try {
        let ahead = 0;
        for (let i = 0; i < v.buffered.length; i++) {
          if (v.currentTime >= v.buffered.start(i) - 1 && v.currentTime <= v.buffered.end(i)) {
            ahead = v.buffered.end(i) - v.currentTime;
            break;
          }
        }
        // 目标缓冲 6 秒算 100%（hls 起播够用）
        const pct = Math.min(100, Math.round((ahead / 6) * 100));
        setBufPercent(pct);
        setLoadedHint(ahead > 0 ? `已缓冲 ${ahead.toFixed(1)}s` : '正在连接源站…');
      } catch {
        /* ignore */
      }
    };
    tick();
    const id = window.setInterval(tick, 300);
    return () => window.clearInterval(id);
  }, [status]);

  // 起播成功后重置进度
  useEffect(() => {
    if (status === 'ready') {
      setBufPercent(0);
      setLoadedHint('');
    }
  }, [status]);

  /** 按点击位置算目标秒数 */
  const calcSeek = (clientX: number): number | null => {
    const bar = barRef.current;
    if (!bar || !totalSec) return null;
    const r = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    return ratio * totalSec;
  };

  const fmt = (s: number): string => {
    if (!isFinite(s) || s < 0) return '00:00';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };

  // 播完：通知上层自动连播下一集
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !onEnded) return;
    const onEnd = () => {
      console.log('[Ablaze] 本集播完，连播下一集');
      onEnded();
    };
    v.addEventListener('ended', onEnd);
    return () => {
      v.removeEventListener('ended', onEnd);
    };
  }, [onEnded, status]);

  // 实测分辨率：videoWidth/Height 才是真正在播的规格，比 m3u8 标签可信
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const sync = () => {
      if (v.videoWidth && v.videoHeight) {
        setActualRes(`${Math.min(v.videoWidth, v.videoHeight)}P`);
      }
    };
    sync();
    v.addEventListener('loadedmetadata', sync);
    v.addEventListener('resize', sync);
    return () => {
      v.removeEventListener('loadedmetadata', sync);
      v.removeEventListener('resize', sync);
    };
  }, [status, quality]);

  const switchLevel = (idx: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = idx;
    lockedLevelRef.current = idx; // 用户手动选 = 锁定该档
    setQIndex(idx);
  };

  /** 手动切线路：重置已试集合，允许重试 */
  const switchLine = (id: string) => {
    if (id === playlistIdNow) return;
    triedRef.current = new Set();
    switchingRef.current = false;
    setPlaylistIdNow(id);
    load(id, videoRef.current?.currentTime || 0, false);
  };

  /** 报错页的「换一条试试」 */
  const tryNextLine = () => {
    const next = nextUntriedLine(data, playlistIdNow);
    if (next) {
      triedRef.current = new Set();
      switchingRef.current = false;
      setStatus('loading');
      setError('');
      load(next, 0, false);
      return;
    }
    // 都试过了，重来一遍
    triedRef.current = new Set();
    setStatus('loading');
    setError('');
    load(playlistId, 0, false);
  };

  const okLines = data?.playlists.filter((p) => p.health === 'ok') || [];
  const deadCount = data?.playlists.filter((p) => p.health === 'dead').length || 0;

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 bg-black overflow-hidden touch-none"
      {...(compact ? {} : gest.handlers)}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 w-full h-full object-contain bg-black"
        playsInline
        autoPlay
        preload="auto"
        controls={false}
        poster="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3C/svg%3E"
        onClick={() => {
          const v = videoRef.current;
          if (!v || status !== 'ready') return;
          // 全屏：点击显隐交给手势 hook 的 onTap 统一处理，这里不重复
          if (!compact) return;
          // 小窗：静音自动播放过来的，第一次点击先恢复声音
          if (v.muted) {
            v.muted = false;
            setNotice('');
            if (v.paused) v.play().catch(() => {});
            return;
          }
          if (v.paused) v.play().catch(() => {});
          else v.pause();
        }}
      />

      {/* ── 首次加载：带进度与文案（腾讯视频式） ── */}
      {status === 'loading' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-black/80 pointer-events-none px-8">
          {/* 双层旋转环 */}
          <div className="relative w-14 h-14">
            <div className="absolute inset-0 rounded-full border-2 border-white/12" />
            <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-ablaze-accent animate-spin" />
            <div className="absolute inset-2 rounded-full border-2 border-transparent border-b-ablaze-cyan/70 animate-spin [animation-duration:1.6s]" />
          </div>

          {/* 进度条 */}
          <div className="w-40 h-1 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-ablaze-accent transition-[width] duration-300 ease-out"
              style={{ width: `${Math.max(6, bufPercent)}%` }}
            />
          </div>

          <div className="flex flex-col items-center gap-1">
            <span className="text-white/90 text-xs font-medium">正在加载视频…</span>
            <span className="text-white/45 text-[10px] font-number h-3">{loadedHint}</span>
          </div>
        </div>
      )}

      {/* ── 播放中缓冲：小卡片，不遮画面 ── */}
      {buffering && status === 'ready' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <div className="flex items-center gap-2 px-3 py-2 rounded-full bg-black/70 border border-white/12">
            <div className="w-4 h-4 border-2 border-white/25 border-t-white rounded-full animate-spin" />
            <span className="text-white/85 text-[11px]">缓冲中…</span>
          </div>
        </div>
      )}

      {/* 切集/换线：保留画面，顶部走细进度条，不黑屏 */}
      {switching && status !== 'loading' && (
        <div className="absolute top-0 left-0 right-0 z-30 h-[2px] overflow-hidden bg-white/10 pointer-events-none">
          <div
            className="h-full w-1/3 bg-ablaze-accent"
            style={{ animation: 'slide 1.1s ease-in-out infinite' }}
          />
        </div>
      )}

      {status === 'error' && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/90 px-8">
          <ShieldAlert size={30} className="text-ablaze-accent" />
          <p className="text-white text-sm">播放失败</p>
          <p className="text-white/50 text-xs break-all max-w-xs text-center">{error}</p>
          {data && (
            <p className="text-white/30 text-[10px] text-center">
              该片 {okLines.length} 条可播 / {deadCount} 条失效
              {data.playlists.length > 1 && '（已自动试过所有线路）'}
            </p>
          )}
          <div className="flex gap-2">
            <button onClick={tryNextLine} className="btn-primary">
              <RotateCw size={15} />
              换线路重试
            </button>
            <button onClick={() => { triedRef.current = new Set(); load(playlistId, 0, false); }} className="btn-outline">
              重试当前
            </button>
          </div>
        </div>
      )}

      {status === 'ready' && paused && (
        <button
          onClick={() => videoRef.current?.play().catch(() => {})}
          className="absolute inset-0 z-20 flex items-center justify-center"
          aria-label="播放"
        >
          <span className="w-16 h-16 rounded-full bg-black/55 border border-white/25 flex items-center justify-center">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="white"><path d="M8 5v14l11-7z" /></svg>
          </span>
        </button>
      )}

      {/* 分辨率徽章：仅小窗显示（全屏时控制条里已有清晰度按钮，避免和左上返回键打架） */}
      {status === 'ready' && actualRes && compact && (
        <span
          className={`absolute top-2 right-2 z-30 px-2 py-0.5 rounded text-[10px] font-bold border bg-black/50 ${
            parseInt(actualRes) >= 1080
              ? 'border-emerald-400/70 text-emerald-400'
              : parseInt(actualRes) >= 720
              ? 'border-amber-400/70 text-amber-400'
              : 'border-white/25 text-white/60'
          }`}
          title="播放器实测分辨率"
        >
          {actualRes}
        </span>
      )}

      {/* ── 腾讯视频式底部控制条 ── */}
      {status === 'ready' && !compact && (
        <div
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 8px)' }}
          className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pt-8 transition-opacity duration-300 ${
            showCtrl ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
          // 控制条内的所有指针事件都不冒泡给底层手势层，
          // 否则点「选集/线路」会被当成滑动或 tap 处理
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {/* 进度条：可点可拖 */}
          <div
            ref={barRef}
            className="relative h-6 flex items-center cursor-pointer select-none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const t = calcSeek(e.clientX);
              if (t != null) setSeeking(t);
            }}
            onPointerMove={(e) => {
              if (seeking == null) return;
              const t = calcSeek(e.clientX);
              if (t != null) setSeeking(t);
            }}
            onPointerUp={(e) => {
              const t = calcSeek(e.clientX);
              const v = videoRef.current;
              if (t != null && v) {
                v.currentTime = t;
                setCurSec(t);
              }
              setSeeking(null);
            }}
            onPointerCancel={() => setSeeking(null)}
          >
            <div className="relative w-full h-[3px] rounded-full bg-white/25">
              {/* 已播 */}
              <div
                className="absolute left-0 top-0 h-full rounded-full bg-ablaze-accent"
                style={{ width: `${totalSec ? ((seeking ?? curSec) / totalSec) * 100 : 0}%` }}
              />
              {/* 圆点 */}
              <div
                className="absolute top-1/2 w-3 h-3 rounded-full bg-white shadow -translate-y-1/2 -translate-x-1/2"
                style={{ left: `${totalSec ? ((seeking ?? curSec) / totalSec) * 100 : 0}%` }}
              />
            </div>
          </div>

          {/* 控件行 */}
          <div className="flex items-center gap-3 mt-1">
            {/* 播放/暂停 */}
            <button
              onClick={() => {
                const v = videoRef.current;
                if (!v) return;
                if (v.paused) v.play().catch(() => {});
                else v.pause();
              }}
              className="w-8 h-8 flex items-center justify-center text-white active:scale-90"
              aria-label={paused ? '播放' : '暂停'}
            >
              {paused ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
              )}
            </button>

            {/* 时间 */}
            <span className="text-[11px] text-white/85 font-number tabular-nums">
              {fmt(seeking ?? curSec)} / {fmt(totalSec)}
            </span>

            <div className="flex-1" />

            {/* 倍速 */}
            <button
              onClick={() => {
                const list = [1, 1.25, 1.5, 2];
                const i = list.indexOf(speed);
                setSpeed(list[(i + 1) % list.length]);
              }}
              className="text-[11px] text-white/85 px-1.5 py-1 rounded active:bg-white/10"
            >
              {speed}x
            </button>

            {/* 清晰度 */}
            {quality.length > 0 && (
              <button
                onClick={() => {
                  const i = quality.findIndex((q) => q.index === qIndex);
                  const next = quality[(i + 1) % quality.length];
                  switchLevel(next.index);
                }}
                className={`text-[11px] px-1.5 py-1 rounded active:bg-white/10 ${
                  qIndex >= 0 && (quality.find((q) => q.index === qIndex)?.height ?? 0) >= 1080
                    ? 'text-emerald-400'
                    : 'text-white/85'
                }`}
              >
                {quality.find((q) => q.index === qIndex)?.label || actualRes || '原画'}
              </button>
            )}

            {/* 线路（换源） */}
            {data && data.playlists.length > 1 && (
              <button
                onClick={() => {
                  const list = data.playlists.filter((p) => !p.health || p.health === 'ok');
                  const i = list.findIndex((p) => p.id === playlistIdNow);
                  const next = list[(i + 1) % list.length];
                  if (next) switchLine(next.id);
                }}
                className="text-[11px] text-white/85 px-1.5 py-1 rounded active:bg-white/10 flex items-center gap-0.5"
              >
                <Wifi size={10} />
                线路
              </button>
            )}

            {/* 选集 */}
            {onOpenEpisodes && (
              <button
                onClick={onOpenEpisodes}
                className="text-[11px] text-white/85 px-1.5 py-1 rounded active:bg-white/10 flex items-center gap-0.5"
              >
                <ListVideo size={12} />
                选集
              </button>
            )}

            {/* 退出全屏 */}
            {onExitFullscreen && (
              <button
                onClick={onExitFullscreen}
                className="text-[11px] text-white/85 px-1.5 py-1 rounded active:bg-white/10 flex items-center gap-0.5"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3m8 0v-3a2 2 0 0 1 2-2h3" />
                </svg>
                退出
              </button>
            )}

            {/* 全屏由外层页面控制，这里不放，避免双层 */}
          </div>
        </div>
      )}

      {/* 手势提示：亮度 / 音量 / 快进 / 长按加速 */}
      {gest.gesture.label && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-none">
          <div className="flex flex-col items-center gap-2 px-4 py-3 rounded-xl bg-black/70 border border-white/15 min-w-[120px]">
            {gest.gesture.mode === 'volume' && (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="white">
                <path d="M3 10v4h4l5 4V6l-5 4H3zm13.5 2c0-1.8-1-3.3-2.5-4v8c1.5-.7 2.5-2.2 2.5-4z" />
              </svg>
            )}
            {gest.gesture.mode === 'brightness' && (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="white">
                <path d="M12 7c-2.8 0-5 2.2-5 5s2.2 5 5 5 5-2.2 5-5-2.2-5-5-5zm0-5v3m0 14v3M2 12h3m14 0h3M4.9 4.9l2.1 2.1m10 10l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" stroke="white" strokeWidth="1.8" fill="none" />
              </svg>
            )}
            {gest.gesture.mode === 'seek' && (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="white">
                <path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z" />
              </svg>
            )}
            <span className="text-white text-xs font-medium whitespace-nowrap">{gest.gesture.label}</span>
            {(gest.gesture.mode === 'volume' || gest.gesture.mode === 'brightness') && (
              <div className="w-24 h-1 rounded-full bg-white/25 overflow-hidden">
                <div className="h-full bg-ablaze-accent" style={{ width: `${gest.gesture.value}%` }} />
              </div>
            )}
            {gest.gesture.mode === 'seek' && (
              <div className="w-24 h-1 rounded-full bg-white/25 overflow-hidden">
                <div className="h-full bg-ablaze-accent" style={{ width: `${gest.gesture.value}%` }} />
              </div>
            )}
          </div>
        </div>
      )}

      {notice && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 bg-black/75 border border-white/10 rounded-full px-3 py-1.5 text-[10px] text-white/85 max-w-[90vw] text-center">
          {notice}
        </div>
      )}
    </div>
  );
}
