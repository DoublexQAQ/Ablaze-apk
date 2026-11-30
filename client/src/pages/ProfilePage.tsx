import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useUserStore } from '../stores/userStore';
import { getVersion } from '../utils/api';
import { getProgress } from '../utils/storage';
import { clearPlayCache } from '../services/playCache';
import { clearMasterCache } from '../services/m3u8Cache';

import { checkForUpdate, openDownload } from '../utils/updater';
import type { UpdateCheckResult } from '../utils/updater';
import { THEMES as themes, applyTheme, getThemeId } from '../utils/theme';
import {
  Play,
  Clock,
  Heart,
  Settings,
  Trash2,
  ChevronRight,
  Flame,
  Info,
  X,
  Download,
} from 'lucide-react';

// 观看进度显示：优先真实播放进度（时间+百分比），否则用集数占比
function fmtT(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function watchProgress(item: { animeId: string; lastPlaylistId: string; lastEpisode: number; progress: number }) {
  const prog = getProgress(item.animeId, item.lastPlaylistId, item.lastEpisode);
  const hasTime = !!prog && prog.duration > 3 && prog.currentTime > 3;
  const pct = hasTime ? Math.min(100, (prog!.currentTime / prog!.duration) * 100) : (item.progress || 0);
  return { hasTime, pct, prog };
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const {
    history,
    favorites,
    loadHistory,
    loadFavorites,
    loadSearchHistory,
    removeFromHistory,
    clearAllHistory,
    clearCache,
  } = useUserStore();
  const [showAbout, setShowAbout] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'latest' | 'update' | 'error'>('idle');
  const autoChecked = useRef(false);

  const [theme, setTheme] = useState(() => getThemeId());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);


  useEffect(() => {
    loadHistory();
    loadFavorites();
    loadSearchHistory();
  }, [loadHistory, loadFavorites, loadSearchHistory]);

  useEffect(() => {
    loadHistory();
    loadFavorites();
  }, [loadHistory, loadFavorites]);

  // 进入设置页时自动检查一次 GitHub 最新版本
  useEffect(() => {
    if (autoChecked.current || !showSettings) return;
    autoChecked.current = true;
    (async () => {
      setCheckingUpdate(true);
      setUpdateStatus('checking');
      const info = await checkForUpdate();
      setCheckingUpdate(false);
      if (!info.ok) {
        setUpdateStatus('error');
        setUpdateError(info.error || '检查更新失败');
      } else if (info.hasUpdate) {
        setUpdateStatus('update');
        setUpdateInfo(info);
      } else {
        setUpdateStatus('latest');
        setUpdateInfo(null);
      }
    })();
  }, [showSettings]);

  // 原生播放器进度同步或外部备份恢复后，重新读取观看记录
  useEffect(() => {
    const reload = () => {
      loadHistory();
      loadFavorites();
      loadSearchHistory();
    };
    window.addEventListener('ablaze:data-synced', reload);
    return () => window.removeEventListener('ablaze:data-synced', reload);
  }, [loadHistory, loadFavorites, loadSearchHistory]);

  const totalWatched = history.length;
  const totalFavorites = favorites.length;

  return (
    <div className="safe-bottom">
      {/* 用户卡片 */}
      <div className="px-4 pt-5 pb-5">
        <div className="glass gradient-border rounded-2xl p-4 relative overflow-hidden">
          <div className="absolute inset-x-0 top-0 h-0.5 accent-gradient" />
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl accent-gradient flex items-center justify-center shadow-[0_10px_28px_rgba(255,77,46,0.35)]">
              <Flame size={30} className="text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-title font-bold text-white">Ablaze 用户</h1>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                <span className="chip glass text-[10px]">
                  <span className="text-white font-number font-bold">{totalWatched}</span> 看过
                </span>
                <span className="chip glass text-[10px]">
                  <span className="text-white font-number font-bold">{totalFavorites}</span> 收藏
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 继续观看 */}
      {history.length > 0 && (
        <div className="mb-4">
          <h2 className="section-title text-sm text-white px-4 mb-2">
            <Play size={16} className="text-ablaze-accent" />
            继续观看
          </h2>
          <div className="flex gap-3 overflow-x-auto px-4 hide-scrollbar">
            {history.slice(0, 10).map((item) => {
              const wp = watchProgress(item);
              return (
              <button
                key={item.animeId}
                onClick={() => {
                  // CMS 源统一走观看页（新播放器），不再调旧 /play
                  const qs = new URLSearchParams();
                  qs.set('source', item.source || 'cms');
                  if (wp.hasTime && wp.prog && wp.prog.currentTime > 5) {
                    qs.set('t', String(Math.floor(wp.prog.currentTime)));
                  }
                  navigate(`/watch/${item.animeId}/${item.lastPlaylistId}/${item.lastEpisode}?${qs.toString()}`);
                }}
                className="flex-shrink-0 w-32 text-left"
              >
                <div className="aspect-video rounded-lg bg-ablaze-card overflow-hidden mb-1.5 relative">
                  {item.cover ? (
                    <img src={item.cover} alt={item.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Play size={20} className="text-ablaze-muted" />
                    </div>
                  )}
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/20">
                    <div
                      className="h-full bg-ablaze-accent"
                      style={{ width: `${wp.pct}%` }}
                    />
                  </div>
                </div>
                <p className="text-xs text-white line-clamp-1">{item.title}</p>
                <p className="text-[10px] text-ablaze-muted">
                  {wp.hasTime
                    ? `看到 ${item.lastEpisodeTitle} · ${fmtT(wp.prog!.currentTime)} / ${fmtT(wp.prog!.duration)}`
                    : `看到 ${item.lastEpisodeTitle} · ${Math.round(wp.pct)}%`}
                </p>
              </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 观看历史 */}
      <div className="mb-4">
        <div className="flex items-center justify-between px-4 mb-2">
          <h2 className="section-title text-sm text-white">
            <Clock size={16} className="text-ablaze-accent" />
            观看历史
          </h2>
          {history.length > 0 && (
            <button
              onClick={clearAllHistory}
              className="text-xs text-ablaze-muted flex items-center gap-1"
            >
              <Trash2 size={12} />
              清空
            </button>
          )}
        </div>
        {history.length > 0 ? (
          <div className="px-4 space-y-2">
            {history.map((item) => {
              const wp = watchProgress(item);
              return (
              <div
                key={item.animeId}
                className="glass rounded-card p-2 flex items-center gap-3"
              >
                <button
                  onClick={() => {
                    const qs = new URLSearchParams();
                    qs.set('source', item.source || 'cms');
                    if (wp.hasTime && wp.prog && wp.prog.currentTime > 5) {
                      qs.set('t', String(Math.floor(wp.prog.currentTime)));
                    }
                    navigate(`/watch/${item.animeId}/${item.lastPlaylistId}/${item.lastEpisode}?${qs.toString()}`);
                  }}
                  className="flex-1 flex items-center gap-3 min-w-0 text-left"
                >
                  <div className="w-14 h-20 rounded-lg bg-ablaze-border overflow-hidden flex-shrink-0">
                    {item.cover ? (
                      <img
                        src={item.cover}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Play size={16} className="text-ablaze-muted" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm text-white line-clamp-1 font-medium">{item.title}</p>
                    <p className="text-xs text-ablaze-muted mt-0.5">
                      {wp.hasTime
                        ? `看到 ${item.lastEpisodeTitle} · ${fmtT(wp.prog!.currentTime)} / ${fmtT(wp.prog!.duration)}`
                        : `看到 ${item.lastEpisodeTitle} · ${Math.round(wp.pct)}%`}
                    </p>
                    <div className="w-full h-0.5 bg-ablaze-border rounded-full mt-1.5 overflow-hidden">
                      <div
                        className="h-full bg-ablaze-accent rounded-full"
                        style={{ width: `${wp.pct}%` }}
                      />
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => removeFromHistory(item.animeId)}
                  className="p-2 flex-shrink-0"
                >
                  <Trash2 size={15} className="text-ablaze-muted" />
                </button>
              </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-ablaze-muted text-center py-6">暂无观看记录</p>
        )}
      </div>

      {/* 我的收藏 */}
      <div className="mb-4">
        <h2 className="section-title text-sm text-white px-4 mb-2">
          <Heart size={16} className="text-ablaze-accent" />
          我的收藏
        </h2>
        {favorites.length > 0 ? (
          <div className="flex gap-3 overflow-x-auto px-4 hide-scrollbar">
            {favorites.map((item) => (
              <Link
                key={item.animeId}
                to={`/detail/${item.animeId}${item.source ? `?source=${item.source}` : ''}`}
                className="flex-shrink-0 w-24"
              >
                <div className="aspect-[2/3] rounded-lg bg-ablaze-card overflow-hidden mb-1.5 gradient-border">
                  {item.cover ? (
                    <img
                      src={item.cover}
                      alt={item.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Heart size={18} className="text-ablaze-accent" />
                    </div>
                  )}
                </div>
                <p className="text-xs text-white line-clamp-2">{item.title}</p>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-xs text-ablaze-muted text-center py-6">暂无收藏</p>
        )}
      </div>

      {/* 设置 */}
      <div className="px-4 mb-8">
        <button onClick={() => setShowSettings(!showSettings)} className="w-full flex items-center gap-2 mb-2">
          <Settings size={16} className="text-ablaze-accent" />
          <h2 className="section-title text-sm text-white">设置</h2>
          <ChevronRight size={16} className={`text-ablaze-muted ml-auto transition ${showSettings ? 'rotate-90' : ''}`} />
        </button>
        {showSettings && (
        <div className="glass rounded-card overflow-hidden">
          {/* 主题色 */}
          <div className="px-4 py-3 border-b border-ablaze-border">
            <p className="text-xs text-ablaze-muted mb-2">界面主题色</p>
            <div className="flex gap-2 flex-wrap">
              {themes.map(t => (
                <button key={t.id} onClick={() => { setTheme(t.id); applyTheme(t.id); }}
                  className={`w-8 h-8 rounded-full border-2 transition ${theme === t.id ? 'border-white scale-110 shadow-[0_0_14px_rgba(255,255,255,0.35)]' : 'border-transparent'}`}
                  style={{ background: `linear-gradient(135deg, ${t.color}, ${t.glow})` }} title={t.name} />
              ))}
            </div>
          </div>
          <button
            onClick={async () => {
              setCheckingUpdate(true);
              setUpdateStatus('checking');
              const info = await checkForUpdate();
              setCheckingUpdate(false);
              if (!info.ok) {
                setUpdateStatus('error');
                setUpdateError(info.error || '检查更新失败');
              } else if (info.hasUpdate) {
                setUpdateStatus('update');
                setUpdateInfo(info);
              } else {
                setUpdateStatus('latest');
                setUpdateInfo(null);
              }
            }}
            className="w-full flex items-center justify-between px-4 py-3.5 border-b border-ablaze-border active:bg-ablaze-border/50 transition-colors"
          >
            <span className="text-sm text-white">检查更新</span>
            <span className={`text-xs ${updateStatus === 'update' ? 'text-ablaze-accent' : updateStatus === 'error' ? 'text-red-400' : 'text-ablaze-muted'}`}>
              {checkingUpdate ? '检查中...' : updateStatus === 'update' ? `发现 v${updateInfo?.latestVersion}` : updateStatus === 'latest' ? `已是最新 v${updateInfo?.latestVersion || getVersion()}` : updateStatus === 'error' ? '检查失败' : 'v' + getVersion()}
            </span>
          </button>
          <button
            onClick={() => {
              // 除了用户数据，播放线路/详情/分类缓存也要清，否则「清理缓存」形同虚设
              clearCache();
              try {
                clearPlayCache();
                clearMasterCache();
              } catch {}
            }}
            className="w-full flex items-center justify-between px-4 py-3.5 border-b border-ablaze-border active:bg-ablaze-border/50 transition-colors"
          >
            <span className="text-sm text-white">清理缓存</span>
            <span className="text-xs text-ablaze-muted">保留观看记录与收藏</span>
          </button>
          <button
            onClick={() => setShowAbout(true)}
            className="w-full flex items-center justify-between px-4 py-3.5 active:bg-ablaze-border/50 transition-colors"
          >
            <span className="text-sm text-white flex items-center gap-2">
              <Info size={14} className="text-ablaze-muted" />
              关于 Ablaze
            </span>
            <ChevronRight size={16} className="text-ablaze-muted" />
          </button>
        </div>
        )}
        <p className="text-center text-[10px] text-ablaze-muted mt-4">
          Ablaze v{getVersion()}
        </p>
      </div>

      {/* 更新弹窗（有新版） */}
      {updateInfo?.hasUpdate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={() => setUpdateInfo(null)}>
          <div className="glass-strong gradient-border rounded-2xl p-6 mx-6 max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <div className="flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-ablaze-accent/15 flex items-center justify-center mb-3">
                <Download size={28} className="text-ablaze-accent" />
              </div>
              <h3 className="text-white font-bold text-lg">发现新版本</h3>
              <div className="flex items-center gap-2 mt-2">
                <span className="text-ablaze-muted text-xs line-through">v{getVersion()}</span>
                <span className="text-ablaze-accent text-sm font-bold">→ v{updateInfo.latestVersion}</span>
              </div>
            </div>
            {updateInfo.notes && (
              <div className="mt-4 bg-black/30 rounded-xl p-3 max-h-36 overflow-y-auto text-white/70 text-xs whitespace-pre-wrap">{updateInfo.notes}</div>
            )}
            <div className="mt-5 flex gap-3">
              <button
                onClick={() => { openDownload(updateInfo.mirrorUrls?.[0] || updateInfo.downloadUrl || ''); setUpdateInfo(null); }}
                className="flex-1 py-3 rounded-full accent-gradient text-white text-sm font-bold active:scale-95 transition-transform">立即更新</button>
              <button onClick={() => setUpdateInfo(null)} className="px-5 py-3 rounded-full bg-white/10 text-white text-sm active:scale-95 transition-transform">稍后</button>
            </div>
          </div>
        </div>
      )}

      {/* 检查失败弹窗 */}
      {updateError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={() => setUpdateError('')}>
          <div className="glass-strong gradient-border rounded-2xl p-6 mx-6 max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <div className="flex flex-col items-center">
              <div className="w-16 h-16 rounded-2xl bg-red-500/15 flex items-center justify-center mb-3">
                <X size={28} className="text-red-400" />
              </div>
              <h3 className="text-white font-bold text-lg">检查更新失败</h3>
              <p className="text-ablaze-muted text-xs mt-2 text-center break-all">{updateError}</p>
            </div>
            <button onClick={() => setUpdateError('')} className="mt-5 w-full py-3 rounded-full bg-white/10 text-white text-sm font-medium active:scale-95 transition-transform">好的</button>
          </div>
        </div>
      )}

      {/* 关于弹窗 */}
      {showAbout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setShowAbout(false)}>
          <div className="glass-strong gradient-border rounded-2xl p-6 mx-6 max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-ablaze-accent to-orange-600 flex items-center justify-center">
                <Flame size={24} className="text-white" />
              </div>
              <div>
                <h2 className="text-white font-title font-bold text-lg">Ablaze</h2>
                <p className="text-ablaze-muted text-xs">v{getVersion()}</p>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <p className="text-white/80">
                <span className="text-ablaze-muted">作者：</span>Double
              </p>
              <p className="text-white/80">
                <span className="text-ablaze-muted">QQ交流群：</span>
                <button onClick={() => navigator.clipboard?.writeText('563079037')} className="text-ablaze-accent underline">563079037</button>
                <span className="text-ablaze-muted text-xs ml-1">(点击复制)</span>
              </p>
              <p className="text-ablaze-muted text-xs mt-3">
                一个简洁的动漫追番 App，数据来自网络。
              </p>
            </div>
            <button onClick={() => setShowAbout(false)} className="btn-primary mt-4 w-full py-2">知道了</button>
          </div>
        </div>
      )}
    </div>
  );
}
