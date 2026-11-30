import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Play, Wifi, WifiOff, ListVideo, X } from 'lucide-react';
import { useUserStore } from '../stores/userStore';
import {
  fetchCmsDetail,
  fetchCmsLines,
  fetchCmsSources,
  fetchCmsSearch,
  prefetchSegment,
  type CmsLineHealth,
  type CmsSourceInfo,
} from '../services/cms';
import { getCachedDetail, cacheDetail, getCachedLines, cacheLines } from '../services/playCache';
import PlayerView from '../components/PlayerView';
import type { VideoDetail } from '../types';

type Tab = 'episodes' | 'sources';

/**
 * 观看页（对齐腾讯视频）：
 *  上半屏 = 播放器，点一下进横屏全屏
 *  下半屏 = 选集 / 选源，两个 tab
 * 默认不停在「选源」，进来直接播第一集；要换源才点源 tab。
 */
export default function WatchPage() {
  const { animeId = '', playlistId = '', episode: epStr = '1' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const ep = parseInt(epStr, 10) || 1;

  const [detail, setDetail] = useState<VideoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('episodes');
  const [lines, setLines] = useState<CmsLineHealth['lines']>([]);
  const [linesLoading, setLinesLoading] = useState(false);
  const [plId, setPlId] = useState(playlistId);
  const [expandedDesc, setExpandedDesc] = useState(false);
  /** 从「继续观看」带进来的起播秒数 */
  const [startAt, setStartAt] = useState<number>(() => {
    const t = Number(searchParams.get('t'));
    return Number.isFinite(t) && t > 0 ? t : 0;
  });
  const [epEnded, setEpEnded] = useState(false);
  /** 全屏用浮层，不跳路由 —— 播放器组件全程不卸载，切全屏零加载 */
  const [fullscreen, setFullscreen] = useState(false);
  /** 采集站清单（源切换放这里，不放主页） */
  const [allSources, setAllSources] = useState<CmsSourceInfo[]>([]);
  const [srcSwitching, setSrcSwitching] = useState<string | null>(null);
  const [srcMsg, setSrcMsg] = useState('');
  /** 全屏时的选集/选源浮层 */
  const [showFsPanel, setShowFsPanel] = useState(false);
  const [fsPanelTab, setFsPanelTab] = useState<'episodes' | 'sources'>('episodes');
  /** 播放器控制条是否可见（返回键等跟着一起隐现） */
  const [ctrlVisible, setCtrlVisible] = useState(true);
  /**
   * 当前集用内部 state 管，不靠路由参数。
   * 换集时只 setEp，不 navigate → 组件不卸载 → 详情/线路不重拉 → 零加载。
   * URL 用 replaceState 同步（刷新可复现），不用 router 的 navigate。
   */
  const [curEp, setCurEp] = useState(ep);

  const { getAnimeProgresses, addToHistory } = useUserStore();

  // 详情：先吃缓存（从全屏返回时不用重拉）
  useEffect(() => {
    let alive = true;
    const cached = getCachedDetail(animeId);
    if (cached) {
      setDetail(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setErr('');
    fetchCmsDetail(animeId)
      .then((d) => {
        if (!alive) return;
        cacheDetail(animeId, d);
        setDetail(d);
        addToHistory({
          animeId,
          title: d.title || animeId,
          cover: d.cover || '',
          lastPlaylistId: plId,
          lastEpisode: ep,
          lastEpisodeTitle: `第${ep}集`,
          watchedAt: Date.now(),
          progress: 1,
          source: 'cms',
          totalEpisodes: d.playlists.find((p) => p.id === plId)?.episodes.length,
        });
      })
      .catch((e) => {
        if (alive && !cached) setErr(e?.message || '详情加载失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animeId]);

  // 线路健康度（后台，不阻塞播放；有缓存直接用）
  useEffect(() => {
    if (!animeId) return;
    let alive = true;
    const cached = getCachedLines(animeId);
    if (cached) setLines(cached);
    else setLinesLoading(true);

    fetchCmsLines(animeId)
      .then((r) => {
        if (!alive) return;
        cacheLines(animeId, r.lines);
        setLines(r.lines);
        const cur = r.lines.find((l) => l.id === plId);
        if (!cur || cur.health !== 'ok') {
          const best = r.lines.find((l) => l.health === 'ok');
          if (best) setPlId(best.id);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLinesLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animeId]);

  const activePlaylist = useMemo(
    () => detail?.playlists.find((p) => p.id === plId) || detail?.playlists[0] || null,
    [detail, plId]
  );

  const watched = useMemo(
    () => (detail ? new Set(getAnimeProgresses(detail.id).map((p) => p.episode)) : new Set<number>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detail?.id, curEp]
  );

  // 当前集预热：换集/换源时后台先拉首分片，减小起播等待（仅 server 模式生效）
  useEffect(() => {
    if (!animeId || !plId) return;
    prefetchSegment(animeId, plId, curEp);
  }, [animeId, plId, curEp]);

  // 采集站清单：源切换只在观看页用
  useEffect(() => {
    fetchCmsSources().then(setAllSources).catch(() => setAllSources([]));
  }, []);

  /** 换采集站：在该站搜同名片，返回可播的 animeId */
  const findSameTitleOnSource = async (srcKey: string, title: string): Promise<string | null> => {
    if (!title) return null;
    try {
      const r = await fetchCmsSearch(title, 1);
      const norm = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
      const target = norm(title);
      const pool = (r.list || []) as any[];
      const pickWithSrc = (strict: boolean) =>
        pool.find((it) => {
          const alts = (it.sources || []) as { id: string }[];
          const hitAlt = alts.find((a) => a.id.startsWith(`${srcKey}__`));
          if (!hitAlt) return false;
          return strict ? norm(it.title) === target : true;
        });
      const hit = pickWithSrc(true) || pickWithSrc(false);
      if (!hit) return null;
      const alt = ((hit.sources || []) as { id: string }[]).find((a) => a.id.startsWith(`${srcKey}__`));
      return alt?.id || null;
    } catch {
      return null;
    }
  };

  const lineHealthOf = (id: string) => lines.find((l) => l.id === id);

  /** 换集：只更新内部 state + replaceState 同步 URL，不触发路由重挂载 */
  const goEpisode = (n: number) => {
    setStartAt(0);
    setEpEnded(false);
    setCurEp(n);
    try {
      window.history.replaceState(null, '', `/watch/${animeId}/${plId}/${n}?source=cms`);
    } catch {}
  };

  /** 换线路：同理，只换 state */
  const switchLine = (id: string) => {
    if (id === plId) return;
    setPlId(id);
    try {
      window.history.replaceState(null, '', `/watch/${animeId}/${id}/${curEp}?source=cms`);
    } catch {}
  };

  const goFullscreen = () => {
    // 先同步标记，避免 App 的路由 effect 在下一帧把沉浸模式打回 false
    (window as any).__ablazeFullscreen = true;
    setFullscreen(true);
    try {
      (window as any).NativeBridge?.setOrientation?.('landscape');
      (window as any).NativeBridge?.setImmersive?.(true);
    } catch {}
    // 方向切换有延迟，200ms 后补一次，确保系统栏真的隐藏
    setTimeout(() => {
      try {
        (window as any).NativeBridge?.setOrientation?.('landscape');
        (window as any).NativeBridge?.setImmersive?.(true);
      } catch {}
    }, 250);
  };

  const exitFullscreen = () => {
    (window as any).__ablazeFullscreen = false;
    setFullscreen(false);
    try {
      (window as any).NativeBridge?.setOrientation?.('portrait');
      (window as any).NativeBridge?.setImmersive?.(false);
    } catch {}
  };

  // Android 返回键：全屏时先退全屏，不退出页面
  useEffect(() => {
    (window as any).__ablazeFullscreen = fullscreen;
    const onExitFs = () => {
      if (fullscreen) exitFullscreen();
    };
    window.addEventListener('ablaze:exit-fullscreen', onExitFs);
    return () => {
      window.removeEventListener('ablaze:exit-fullscreen', onExitFs);
      (window as any).__ablazeFullscreen = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  /** 一集播完 → 自动连播下一集（腾讯视频默认行为） */
  const handleEnded = () => {
    const total = activePlaylist?.episodes.length || 0;
    if (total > 0 && curEp < total) {
      console.log('[Ablaze] 连播下一集', curEp + 1, '/', total);
      setStartAt(0);
      setCurEp(curEp + 1);
      try {
        window.history.replaceState(null, '', `/watch/${animeId}/${plId}/${curEp + 1}?source=cms`);
      } catch {}
      return;
    }
    // 已是最后一集
    setEpEnded(true);
  };

  /** 在别处点了「同片其它源」会带 alts，这里保持 URL 同步给详情页用 */
  const altsParam = searchParams.get('alts') || '';

  if (loading) {
    return (
      <div className="min-h-screen bg-ablaze-bg">
        <div className="relative aspect-video bg-black flex items-center justify-center">
          <div className="w-10 h-10 border-2 border-white/15 border-t-ablaze-accent rounded-full animate-spin" />
        </div>
        <div className="p-4 space-y-3">
          <div className="h-6 skeleton rounded w-2/3" />
          <div className="h-4 skeleton rounded w-1/2" />
        </div>
      </div>
    );
  }

  if (err || !detail) {
    return (
      <div className="min-h-screen bg-ablaze-bg flex flex-col items-center justify-center gap-3 px-8">
        <p className="text-red-400 text-sm">{err || '加载失败'}</p>
        <button onClick={() => navigate(-1)} className="chip chip-active text-xs">返回</button>
      </div>
    );
  }

  return (
    <div className={`bg-ablaze-bg page-enter ${fullscreen ? 'h-screen overflow-hidden' : 'min-h-screen pb-24'}`}>
      {/* ── 播放器：只渲染一次，全屏/半屏靠 CSS 切换，组件不卸载 ── */}
      <div
        className={
          fullscreen
            ? 'fixed inset-0 z-[60] bg-black fs-enter'
            : 'sticky top-0 z-30 bg-black'
        }
        style={fullscreen ? { width: '100vw', height: '100dvh' } : undefined}
      >
        <div
          className={fullscreen ? 'relative w-full h-full' : 'relative w-full aspect-video'}
          style={fullscreen ? { height: '100dvh' } : undefined}
        >
          <PlayerView
            key={animeId}
            animeId={animeId}
            playlistId={plId}
            episode={curEp}
            detail={detail}
            engine="cms"
            compact={!fullscreen}
            startAt={startAt}
            onEnded={handleEnded}
            className="absolute inset-0 w-full h-full"
            onSourceSwitch={(newId, newPl) => {
              // 跨源替换真的换了片（animeId 变了），必须重新拉详情，走 SPA 路由
              navigate(`/watch/${newId}/${newPl}/${curEp}?source=cms`, { replace: true });
            }}
            onOpenEpisodes={() => {
              // 全屏时开浮层选集；半屏时切到下方 tab
              if (fullscreen) setShowFsPanel(true);
              else setTab('episodes');
            }}
            onExitFullscreen={fullscreen ? exitFullscreen : undefined}
            onTapScreen={() => {}}
            onControlsVisibilityChange={setCtrlVisible}
          />

          {/* 返回：观看页 → 详情页。
              全屏时跟随控制条一起隐现（腾讯视频行为） */}
          <button
            onClick={() => {
              if (fullscreen) {
                exitFullscreen();
              } else {
                navigate(`/detail/${animeId}?source=cms${altsParam ? `&alts=${altsParam}` : ''}`, { replace: true });
              }
            }}
            style={fullscreen ? { top: 'calc(env(safe-area-inset-top, 0px) + 10px)', left: '12px' } : undefined}
            className={`absolute top-3 left-3 z-40 w-9 h-9 rounded-full bg-black/55 border border-white/20 text-white flex items-center justify-center active:scale-90 transition-opacity duration-300 ${
              fullscreen && !ctrlVisible && !showFsPanel ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
            aria-label={fullscreen ? '退出全屏' : '返回详情'}
          >
            <ChevronLeft size={18} />
          </button>

          {/* 全屏 / 退出全屏：只在半屏模式显示，全屏时用控制条里的「退出」 */}
          {!fullscreen && (
            <button
              onClick={goFullscreen}
              className="absolute bottom-3 right-3 z-40 h-8 px-3 rounded-full bg-black/60 border border-white/20 text-white text-[11px] flex items-center gap-1 active:scale-95"
              aria-label="全屏播放"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3" />
              </svg>
              全屏
            </button>
          )}

          {/* 当前集水印：只在小窗显示。全屏时完全隐藏，顶部不留任何文字 */}
          {!fullscreen && (
            <div className="absolute bottom-3 left-3 z-30 text-[11px] text-white/80 bg-black/45 rounded-full px-2 py-0.5 pointer-events-none">
              {detail.title} · 第{curEp}集
            </div>
          )}

          {/* ── 全屏选集/选源浮层（腾讯视频式：右侧滑出） ── */}
          {fullscreen && showFsPanel && (
            <div
              className="absolute inset-0 z-50 bg-black/40"
              onClick={() => setShowFsPanel(false)}
            >
              <div
                className="absolute right-0 top-0 bottom-0 w-[62%] max-w-[340px] bg-[#0B0E16]/96 backdrop-blur-xl border-l border-white/10 flex flex-col"
                style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)' }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* 头部 */}
                <div className="flex items-center justify-between px-3 pb-2 border-b border-white/10">
                  <div className="min-w-0 pr-2">
                    <p className="text-white text-xs font-bold truncate">{detail.title}</p>
                    <p className="text-ablaze-muted text-[10px] mt-0.5">全 {activePlaylist?.episodes.length || 0} 集</p>
                  </div>
                  <button
                    onClick={() => setShowFsPanel(false)}
                    className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-white flex-shrink-0"
                    aria-label="关闭"
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* tab：选集 / 线路 */}
                <div className="flex gap-1 px-3 pt-2 pb-1">
                  <button
                    onClick={() => setFsPanelTab('episodes')}
                    className={`px-2.5 py-1 rounded-full text-[11px] ${
                      fsPanelTab === 'episodes' ? 'bg-ablaze-accent text-white' : 'text-ablaze-muted'
                    }`}
                  >
                    选集
                  </button>
                  <button
                    onClick={() => setFsPanelTab('sources')}
                    className={`px-2.5 py-1 rounded-full text-[11px] ${
                      fsPanelTab === 'sources' ? 'bg-ablaze-accent text-white' : 'text-ablaze-muted'
                    }`}
                  >
                    线路 {lines.filter((l) => l.health === 'ok').length}/{lines.length}
                  </button>
                </div>

                {/* 内容 */}
                <div className="flex-1 overflow-y-auto px-3 py-2">
                  {fsPanelTab === 'episodes' ? (
                    <div className="grid grid-cols-5 gap-1.5">
                      {activePlaylist?.episodes.map((e) => {
                        const isCur = e.index === curEp;
                        return (
                          <button
                            key={e.index}
                            onClick={() => {
                              goEpisode(e.index);
                              setShowFsPanel(false);
                            }}
                            className={`py-1.5 rounded text-[11px] font-number ${
                              isCur ? 'bg-ablaze-accent text-white' : 'bg-white/8 text-white/80'
                            }`}
                          >
                            {e.index}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {lines.map((l) => {
                        const isOk = l.health === 'ok';
                        const isCur = l.id === plId;
                        return (
                          <button
                            key={l.id}
                            disabled={!isOk}
                            onClick={() => {
                              setPlId(l.id);
                              setShowFsPanel(false);
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left ${
                              isCur ? 'bg-ablaze-accent/20 border border-ablaze-accent' : isOk ? 'bg-white/8' : 'bg-white/3 opacity-40'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              {isOk ? (
                                <Wifi size={11} className={isCur ? 'text-ablaze-accent' : 'text-emerald-400'} />
                              ) : (
                                <WifiOff size={11} className="text-red-400" />
                              )}
                              <span className="text-[11px] text-white truncate">{l.name}</span>
                              {l.maxHeight ? (
                                <span className={`text-[9px] font-bold ${(l.maxHeight || 0) >= 1080 ? 'text-emerald-400' : 'text-amber-400/80'}`}>
                                  {l.maxHeight}P
                                </span>
                              ) : null}
                            </span>
                            <span className="text-[9px] text-ablaze-muted flex-shrink-0">{isOk ? `${l.count}集` : '失效'}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 全部看完提示 */}
          {epEnded && (
            <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-black/85">
              <p className="text-white text-sm font-medium">已看完全部 {activePlaylist?.episodes.length || 0} 集</p>
              <div className="flex gap-2">
                <button onClick={() => goEpisode(1)} className="btn-primary text-xs">
                  重看第 1 集
                </button>
                <button
                  onClick={() => navigate(`/detail/${animeId}?source=cms`)}
                  className="btn-outline text-xs"
                >
                  返回详情
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 全屏时隐藏下半部分 */}
      {!fullscreen && (
      <>
      {/* ── 标题 + 简介 ── */}
      <div className="px-4 pt-3">
        <h1 className="text-lg font-title font-bold text-white leading-snug">{detail.title}</h1>
        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-ablaze-muted">
          {detail.year && <span>{detail.year}</span>}
          {detail.region && <span>{detail.region}</span>}
          {detail.types.slice(0, 3).map((t) => (
            <span key={t} className="chip text-[10px]">{t}</span>
          ))}
          {detail.status && <span className="text-ablaze-cyan">{detail.status}</span>}
        </div>
        {detail.description && (
          <p
            onClick={() => setExpandedDesc((v) => !v)}
            className={`text-xs text-ablaze-muted leading-relaxed mt-2 ${expandedDesc ? '' : 'line-clamp-2'}`}
          >
            {detail.description}
          </p>
        )}
      </div>

      {/* ── 下半屏：选集 / 选源 ── */}
      <div className="mt-4">
        <div className="px-4 flex items-center gap-1">
          <button
            onClick={() => setTab('episodes')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              tab === 'episodes' ? 'bg-ablaze-accent text-white' : 'text-ablaze-muted'
            }`}
          >
            选集 {activePlaylist ? `· ${activePlaylist.episodes.length}` : ''}
          </button>
          <button
            onClick={() => setTab('sources')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors flex items-center gap-1 ${
              tab === 'sources' ? 'bg-ablaze-accent text-white' : 'text-ablaze-muted'
            }`}
          >
            <ListVideo size={12} />
            线路 {lines.length > 0 ? `· ${lines.filter((l) => l.health === 'ok').length}/${lines.length}` : ''}
          </button>
          {linesLoading && <span className="text-[10px] text-ablaze-muted">检测中…</span>}
        </div>

        <div className="px-4 pt-3">
          {tab === 'episodes' ? (
            <div className="grid grid-cols-6 gap-2">
              {activePlaylist?.episodes.map((e) => {
                const isCur = e.index === curEp;
                const isWatched = watched.has(e.index);
                return (
                  <button
                    key={e.index}
                    onClick={() => goEpisode(e.index)}
                    className={`py-2 px-1 rounded-lg text-xs font-number font-medium transition-all active:scale-90 border ${
                      isCur
                        ? 'bg-ablaze-accent text-white border-ablaze-accent'
                        : isWatched
                        ? 'bg-ablaze-card text-ablaze-muted border-transparent'
                        : 'bg-ablaze-card text-white border-white/5'
                    }`}
                  >
                    {e.index}
                  </button>
                );
              })}
            </div>
) : (
            <div className="space-y-3">
              {/* 采集站切换：换站 = 换片库，重新找同名片 */}
              {allSources.length > 1 && (
                <div>
                  <p className="text-[10px] text-ablaze-muted mb-1.5">播放源（换站会重新找同名片）</p>
                  <div className="flex flex-wrap gap-1.5">
                    {allSources.map((s) => {
                      const isCurSrc = animeId.startsWith(`${s.key}__`);
                      return (
                        <button
                          key={s.key}
                          onClick={async () => {
                            if (isCurSrc) return;
                            setSrcSwitching(s.key);
                            setSrcMsg('');
                            const target = await findSameTitleOnSource(s.key, detail?.title || '');
                            setSrcSwitching(null);
                            if (target) {
                              // 换源保留当前集（新源集数可能更少，交给播放器兜底取第一集）
                              navigate(`/watch/${target}/p0/${curEp}?source=cms`, { replace: true });
                            } else {
                              setSrcMsg(`「${s.name}」没找到同名资源`);
                            }
                          }}
                          className={`chip text-[11px] active:scale-95 flex items-center gap-1 ${
                            isCurSrc ? 'chip-active' : 'glass'
                          }`}
                        >
                          {isCurSrc && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                          {s.name}
                          {srcSwitching === s.key && <span className="text-[9px] opacity-70">搜索中</span>}
                        </button>
                      );
                    })}
                  </div>
                  {srcMsg && <p className="text-[10px] text-amber-400/80 mt-1">{srcMsg}</p>}
                </div>
              )}

              <div>
                <p className="text-[10px] text-ablaze-muted mb-1.5">该片线路（实测可用性）</p>
                <div className="space-y-2">
                  {lines.length === 0 && !linesLoading && (
                    <p className="text-xs text-ablaze-muted py-6 text-center">没有可用线路</p>
                  )}
                  {lines.map((l) => {
                    const isOk = l.health === 'ok';
                    const isCur = l.id === plId;
                    const hd = (l.maxHeight || 0) >= 1080;
                    return (
                      <button
                        key={l.id}
                        disabled={!isOk}
                        onClick={() => setPlId(l.id)}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border transition-all ${
                          isCur
                            ? 'bg-ablaze-accent/15 border-ablaze-accent'
                            : isOk
                            ? 'bg-white/5 border-white/10'
                            : 'bg-white/3 border-transparent opacity-40'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {isOk ? (
                            <Wifi size={13} className={isCur ? 'text-ablaze-accent' : 'text-emerald-400'} />
                          ) : (
                            <WifiOff size={13} className="text-red-400" />
                          )}
                          <span className="text-sm text-white truncate">{l.name}</span>
                          {l.maxHeight ? (
                            <span className={`text-[10px] font-bold ${hd ? 'text-emerald-400' : 'text-amber-400/80'}`}>
                              {l.maxHeight}P
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[10px] text-ablaze-muted flex-shrink-0 ml-2">
                          {isOk ? `${l.count} 集` : '失效'}
                          {isCur && ' · 当前'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 同片其它源入口 */}
      <div className="px-4 mt-5">
        <button
          onClick={() => navigate(`/detail/${animeId}?source=cms${altsParam ? `&alts=${altsParam}` : ''}`, { replace: true })}
          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 active:scale-[0.99]"
        >
          <span className="text-xs text-white">查看剧集详情 / 换同片其它源</span>
          <ChevronRight size={14} className="text-ablaze-muted" />
        </button>
      </div>
      </>
      )}
    </div>
  );
}
