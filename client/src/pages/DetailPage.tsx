import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../utils/api';
import { useUserStore } from '../stores/userStore';
import { launchPlayback, webPlaybackUrl } from '../utils/launchPlayer';
import EpisodeGrid from '../components/EpisodeGrid';
import {
  ChevronLeft,
  Heart,
  Play,
  Star,
  Calendar,
  MapPin,
  Users,
  Clock,
} from 'lucide-react';
import type { VideoDetail, Playlist } from '../types';
import { getSourceById, isCms } from '../utils/sources';
import { isEpisodeFinished } from '../utils/storage';
import { fetchCmsLines, prefetchSegment } from '../services/cms';
import { getCachedDetail, cacheDetail, getCachedLines, cacheLines } from '../services/playCache';

export default function DetailPage() {
  const { animeId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const source = searchParams.get('source') || undefined;
  const [detail, setDetail] = useState<VideoDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePlaylist, setActivePlaylist] = useState<Playlist | null>(null);
  const { isFavorited, toggleFavorite, getAnimeProgresses } = useUserStore();

  useEffect(() => {
    // 先吃内存缓存（从观看页/全屏返回时秒开，不重拉）
    const cachedDetail = getCachedDetail(animeId);
    if (cachedDetail) {
      setDetail(cachedDetail);
      setLoading(false);
      if (cachedDetail.playlists.length > 0) {
        const preferred =
          cachedDetail.playlists.find((p) => /4k|4K|超清|高清|蓝光|hdr|uhd|m3u8/i.test(p.name)) ||
          cachedDetail.playlists[0];
        setActivePlaylist(preferred);
      }
      const cl = getCachedLines(animeId);
      if (cl) {
        const map: Record<string, { health: string; detail?: string; maxHeight?: number }> = {};
        for (const l of cl) map[l.id] = { health: l.health, detail: l.detail, maxHeight: l.maxHeight };
        setLineHealth(map);
        setHealthLoading(false);
      }
      return;
    }

    setLoading(true);
    api
      .getDetail(animeId, source)
      .then((data) => {
        if (data) cacheDetail(animeId, data);
        setDetail(data);
        if (data && data.playlists.length > 0) {
          const preferred =
            data.playlists.find((p) => /4k|4K|超清|高清|蓝光|hdr|uhd|m3u8/i.test(p.name)) || data.playlists[0];
          setActivePlaylist(preferred);
        }
      })
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [animeId, source]);

  const alts = (() => {
    const raw = searchParams.get('alts');
    if (!raw) return [] as { id: string; name: string }[];
    return raw
      .split(',')
      .map((pair) => {
        const [id, name] = pair.split('@');
        return id ? { id, name: decodeURIComponent(name || '') } : null;
      })
      .filter((x): x is { id: string; name: string } => x !== null);
  })();

  // CMS：拉线路真伪健康度，只有实测可播的线路才让用户点
  const [lineHealth, setLineHealth] = useState<Record<string, { health: string; detail?: string; maxHeight?: number }>>({});
  const [healthLoading, setHealthLoading] = useState(false);

  useEffect(() => {
    if (!isCms(source) || !animeId) return;
    let alive = true;

    const cached = getCachedLines(animeId);
    if (cached) {
      const map: Record<string, { health: string; detail?: string; maxHeight?: number }> = {};
      for (const l of cached) map[l.id] = { health: l.health, detail: l.detail, maxHeight: l.maxHeight };
      setLineHealth(map);
      setHealthLoading(false);
      return;
    }

    setHealthLoading(true);
    setLineHealth({});
    fetchCmsLines(animeId)
      .then((r) => {
        if (!alive) return;
        cacheLines(animeId, r.lines);
        const map: Record<string, { health: string; detail?: string; maxHeight?: number }> = {};
        for (const l of r.lines) map[l.id] = { health: l.health, detail: l.detail, maxHeight: l.maxHeight };
        setLineHealth(map);
        // 默认选：可播 + 分辨率最高的一条
        const okLines = r.lines.filter((l) => l.health === 'ok');
        if (okLines.length > 0) {
          const best = [...okLines].sort((a, b) => (b.maxHeight || 0) - (a.maxHeight || 0))[0];
          setActivePlaylist((cur) => {
            if (cur && map[cur.id]?.health === 'ok') return cur;
            return detail?.playlists.find((p) => p.id === best.id) || cur;
          });
          // 后台预热首集首分片：用户点播放时直接命中缓存（仅 server 模式）
          prefetchSegment(animeId, best.id, 1);
        }
      })
      .catch(() => {})
      .finally(() => { if (alive) setHealthLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animeId, source, detail?.id]);

  const watchedEpisodes = new Set(
    detail ? getAnimeProgresses(detail.id).map((p) => p.episode) : []
  );

  const handlePlay = async (episode: number, startAt = 0) => {
    if (!activePlaylist) return;
    // CMS 源：进「观看页」（上播放器 / 下选集），不再直接跳全屏
    if (isCms(source)) {
      const qs = new URLSearchParams();
      qs.set('source', 'cms');
      const altsRaw = searchParams.get('alts');
      if (altsRaw) qs.set('alts', altsRaw);
      if (startAt > 5) qs.set('t', String(startAt));
      // 进观看页用 push（保留详情页在栈里，观看页返回键能回详情）
      navigate(`/watch/${animeId}/${activePlaylist.id}/${episode}?${qs.toString()}`);
      return;
    }
    const epInfo = activePlaylist.episodes.find(e => e.index === episode);
    await launchPlayback({
      animeId,
      playlistId: activePlaylist.id,
      episode,
      title: detail?.title,
      cover: detail?.cover,
      detail,
      sourceId: source,
      playerUrl: epInfo?.playerUrl,
      onWeb: () => navigate(webPlaybackUrl(animeId, activePlaylist.id, episode, source, epInfo?.playerUrl)),
    });
  };

  const favorited = isFavorited(animeId);

  if (loading) {
    return (
      <div className="p-4 space-y-4">
        <div className="aspect-[16/9] rounded-2xl skeleton gradient-border" />
        <div className="h-6 skeleton rounded w-2/3" />
        <div className="h-4 skeleton rounded w-1/2" />
        <div className="grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
            <div key={i} className="h-9 rounded-lg skeleton" />
          ))}
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-ablaze-muted">
        <div className="w-16 h-16 rounded-2xl glass gradient-border flex items-center justify-center mb-3">
          <span className="text-xl font-bold text-ablaze-accent">!</span>
        </div>
        <p className="text-sm">未找到视频信息</p>
        <Link to="/" className="chip chip-active mt-3">
          返回首页
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-y-auto page-enter">
      {/* 顶部封面区 */}
      <div className="relative">
        <div className="relative aspect-[16/9] bg-ablaze-card overflow-hidden scanline hud-corner">
          {detail.cover ? (
            <img
              src={detail.cover}
              alt={detail.title}
              className="w-full h-full object-cover"
            />
          ) : null}
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-[#05060B] via-[#05060B]/55 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/45 via-transparent to-black/20" />

        {/* 返回按钮 */}
        <button
          onClick={() => {
            // 统一回主页：详情页可能来自主页/分类/搜索/观看页，
            // 走 history.back() 会退到不确定的中间态（套壳）
            navigate('/cms', { replace: true });
          }}
          className="icon-btn absolute top-3 left-3"
        >
          <ChevronLeft size={19} />
        </button>

        {/* 收藏按钮 */}
        <button
          onClick={() =>
            toggleFavorite({
              animeId: detail.id,
              title: detail.title,
              cover: detail.cover,
              addedAt: Date.now(),
              source,
            })
          }
          className="icon-btn absolute top-3 right-3 w-10 h-10 active:scale-90 transition-transform"
        >
          <Heart
            size={19}
            className={favorited ? 'text-ablaze-accent fill-ablaze-accent' : 'text-white'}
          />
        </button>

        {/* 标题和信息 */}
        <div className="absolute bottom-4 left-4 right-4 z-10">
          <h1 className="text-2xl font-title font-bold text-white leading-tight line-clamp-2 drop-shadow-lg">
            {detail.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            {detail.year && (
              <span className="chip bg-black/45">
                <Calendar size={11} className="text-ablaze-cyan" /> {detail.year}
              </span>
            )}
            {detail.region && (
              <span className="chip bg-black/45">
                <MapPin size={11} className="text-ablaze-amber" /> {detail.region}
              </span>
            )}
            {detail.status && (
              <span className="chip bg-black/45">
                <span className="pulse-dot scale-75" />
                {detail.status}
              </span>
            )}
            {detail.updateDate && (
              <span className="chip bg-black/45">
                <Clock size={11} className="text-ablaze-violet" /> {detail.updateDate}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 信息区 */}
      <div className="px-4 py-4 space-y-4 pb-24">
        {/* 标题 + 封面缩略图 */}
        <div className="flex gap-3">
          <div className="w-20 h-28 rounded-lg overflow-hidden flex-shrink-0 bg-ablaze-card gradient-border">
            {detail.cover ? (
              <img
                src={detail.cover}
                alt={detail.title}
                className="w-full h-full object-cover"
              />
            ) : null}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-title font-bold text-white line-clamp-2">
              {detail.title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {detail.year && (
                <span className="chip text-[10px]">
                  <Calendar size={10} className="text-ablaze-cyan" /> {detail.year}
                </span>
              )}
              {detail.region && (
                <span className="chip text-[10px]">
                  <MapPin size={10} className="text-ablaze-amber" /> {detail.region}
                </span>
              )}
              {detail.status && (
                <span className="chip text-[10px]">{detail.status}</span>
              )}
            </div>
          </div>
        </div>

        {/* 类型标签 */}
        {detail.types.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {detail.types.map((t, i) => (
              <span
                key={i}
                className="chip glass text-[11px]"
              >
                {t}
              </span>
            ))}
          </div>
        )}

        {/* 播放按钮：对齐腾讯视频，看完自动指向下一集 */}
        {activePlaylist && activePlaylist.episodes.length > 0 && (() => {
          const progList = getAnimeProgresses(detail.id);
          const last = progList.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
          const inLine = last && activePlaylist.episodes.some((e) => e.index === last.episode);
          let resumeEp = 1;
          let label = '立即播放';
          let startAt = 0;

          if (inLine && last) {
            const finished = isEpisodeFinished(last.currentTime, last.duration);
            const total = activePlaylist.episodes.length;
            if (finished && last.episode < total) {
              resumeEp = last.episode + 1;
              label = `继续看第 ${resumeEp} 集`;
            } else if (!finished && last.currentTime > 5) {
              resumeEp = last.episode;
              startAt = Math.floor(last.currentTime);
              label = `继续看第 ${resumeEp} 集`;
            }
          }

          return (
            <button
              onClick={() => handlePlay(resumeEp, startAt)}
              className="btn-primary w-full py-3"
            >
              <Play size={18} fill="white" />
              {label}
            </button>
          );
        })()}

        {/* 简介 */}
        {detail.description && (
          <div className="glass rounded-card p-3.5">
            <h3 className="section-title text-sm text-white mb-2">简介</h3>
            <p className="text-xs text-ablaze-muted leading-relaxed line-clamp-4">
              {detail.description}
            </p>
          </div>
        )}

        {/* 导演 & 声优 */}
        {(detail.director && detail.director !== '未知' || detail.actors.length > 0) && (
          <div className="glass rounded-card p-3.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ablaze-muted">
            {detail.director && detail.director !== '未知' && (
              <span className="flex items-center gap-1.5">
                <Star size={12} className="text-ablaze-amber" />
                <span className="text-white/70">导演</span>
                {detail.director}
              </span>
            )}
            {detail.actors.length > 0 && (
              <span className="flex items-center gap-1.5">
                <Users size={12} className="text-ablaze-cyan" />
                <span className="text-white/70">{source ? getSourceById(source).group === 'movie' ? '主演' : '声优' : '声优'}</span>
                {detail.actors
                  .slice(0, 3)
                  .map((a) => a.name)
                  .join(' / ')}
              </span>
            )}
          </div>
        )}

        {/* CMS 多源候选：一键换源 */}
        {isCms(source) && alts.length > 1 && (
          <div>
            <h3 className="section-title text-sm text-white mb-2">同片其它源</h3>
            <div className="flex flex-wrap gap-2">
              {alts.map((a) => (
                <button
                  key={a.id}
                  onClick={() => {
                    const qs = new URLSearchParams();
                    qs.set('source', 'cms');
                    qs.set('alts', alts.map((x) => `${x.id}@${encodeURIComponent(x.name)}`).join(','));
                    navigate(`/detail/${a.id}?${qs.toString()}`);
                  }}
                  className={`chip text-xs transition-all active:scale-95 ${a.id === animeId ? 'chip-active' : 'glass'}`}
                >
                  {a.name || a.id}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 播放线路选择 */}
        {detail.playlists.length > 1 && (
          <div>
            <h3 className="section-title text-sm text-white mb-2">
              播放线路
              {healthLoading && <span className="text-[10px] text-ablaze-muted font-normal ml-2">检测中…</span>}
            </h3>
            <div className="flex flex-wrap gap-2">
              {detail.playlists.map((pl) => {
                const h = lineHealth[pl.id]?.health;
                const isOk = h === 'ok';
                const isDead = h === 'dead';
                return (
                  <button
                    key={pl.id}
                    onClick={() => { if (!isDead) setActivePlaylist(pl); }}
                    disabled={isDead}
                    title={lineHealth[pl.id]?.detail || ''}
                    className={`chip text-xs transition-all active:scale-95 flex items-center gap-1 ${
                      activePlaylist?.id === pl.id
                        ? 'chip-active'
                        : isDead
                        ? 'glass opacity-40 line-through'
                        : 'glass'
                    }`}
                  >
                    {isOk && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                    {isDead && <span className="w-1.5 h-1.5 rounded-full bg-red-500" />}
                    {pl.name}
                    {isOk && lineHealth[pl.id]?.maxHeight ? (
                      <span
                        className={`text-[9px] font-bold ${
                          (lineHealth[pl.id].maxHeight || 0) >= 1080 ? 'text-emerald-400' : 'text-amber-400/80'
                        }`}
                      >
                        {lineHealth[pl.id].maxHeight}P
                      </span>
                    ) : null}
                    {isOk && !lineHealth[pl.id]?.maxHeight && <span className="text-[9px] text-emerald-400/80">可播</span>}
                    {isDead && <span className="text-[9px] text-red-400/80">失效</span>}
                  </button>
                );
              })}
            </div>
            {Object.values(lineHealth).some((h) => h.health === 'dead') && (
              <p className="text-[10px] text-ablaze-muted mt-1.5">
                灰掉的是实测拉不到有效分片的线路，已自动隐藏
              </p>
            )}
          </div>
        )}

        {/* 剧集列表 */}
        {activePlaylist && activePlaylist.episodes.length > 0 && (
          <div>
            <h3 className="section-title text-sm text-white mb-2">
              剧集列表 · {activePlaylist.name}
              <span className="text-ablaze-muted text-xs ml-1 font-normal">
                (共{activePlaylist.episodes.length}集)
              </span>
            </h3>
            <EpisodeGrid
              episodes={activePlaylist.episodes}
              currentEpisode={-1}
              animeId={animeId}
              playlistId={activePlaylist.id}
              watchedEpisodes={watchedEpisodes}
              onSelect={handlePlay}
            />
          </div>
        )}
      </div>
    </div>
  );
}
