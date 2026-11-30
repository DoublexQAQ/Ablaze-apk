import type {
  PlayProgress,
  WatchHistory,
  Favorite,
} from '../types';

const PROGRESS_PREFIX = 'ablaze:progress:';
const HISTORY_KEY = 'ablaze:history';
const FAVORITES_KEY = 'ablaze:favorites';
const SEARCH_HISTORY_KEY = 'ablaze:searchHistory';

// 进度存储
export function saveProgress(progress: PlayProgress): void {
  const key = `${PROGRESS_PREFIX}${progress.animeId}:${progress.playlistId}:${progress.episode}`;
  localStorage.setItem(key, JSON.stringify(progress));
}

export function getProgress(
  animeId: string,
  playlistId: string,
  episode: number
): PlayProgress | null {
  const key = `${PROGRESS_PREFIX}${animeId}:${playlistId}:${episode}`;
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : null;
}

export function getAnimeProgresses(animeId: string): PlayProgress[] {
  const results: PlayProgress[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(`${PROGRESS_PREFIX}${animeId}:`)) {
      const raw = localStorage.getItem(key);
      if (raw) results.push(JSON.parse(raw));
    }
  }
  return results;
}

/**
 * 跨源找进度：换源后 animeId 变了，但同一部片的标题没变。
 * 扫所有进度记录，标题匹配就复用位置。
 */
export function getProgressByTitle(title: string): PlayProgress | null {
  const key = titleKey(title);
  if (!key) return null;
  let best: PlayProgress | null = null;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(PROGRESS_PREFIX)) continue;
    const raw = localStorage.getItem(k);
    if (!raw) continue;
    try {
      const p = JSON.parse(raw) as PlayProgress;
      if (titleKey(p.title || '') !== key) continue;
      if (!best || (p.updatedAt || 0) > (best.updatedAt || 0)) best = p;
    } catch {
      /* 坏数据跳过 */
    }
  }
  return best;
}

// 观看历史
export function getWatchHistory(): WatchHistory[] {
  const raw = localStorage.getItem(HISTORY_KEY);
  return raw ? JSON.parse(raw) : [];
}

/**
 * 跨源同一部片的归一化键。
 * 不同采集站的同一部剧，animeId 不同（ffzy__123 vs lzizy__456），
 * 但标题相同。用「去标点小写标题」当主键，保证换源后仍是同一条记录。
 */
export function titleKey(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    // 去掉季/集后缀差异：「庆余年第二季」与「庆余年 2」算同一部
    .replace(/(第[一二三四五六七八九十\d]+季|season\d+|s\d{1,2})$/i, '');
}

/** 一集算「看完」的阈值：进度超过 92% 且剩余不足 90 秒 */
export function isEpisodeFinished(currentTime?: number, duration?: number): boolean {
  if (!currentTime || !duration || duration <= 0) return false;
  const rest = duration - currentTime;
  return currentTime / duration >= 0.92 || rest <= 90;
}

/**
 * 写入历史：按「归一化标题」去重，不按 animeId。
 * 这样从 ffzy 换到 lzizy 看同一部剧，历史里只保留一条，
 * 且记录最新的源 id，继续观看时直接用新源。
 */
export function addWatchHistory(item: WatchHistory): void {
  const history = getWatchHistory();
  const key = titleKey(item.title || item.animeId);

  // 同标题的旧记录全部移除（可能有多条不同源的残留）
  const kept = history.filter((h) => titleKey(h.title || h.animeId) !== key);

  kept.unshift(item);
  if (kept.length > 50) kept.pop();
  localStorage.setItem(HISTORY_KEY, JSON.stringify(kept));
}

/**
 * 继续观看列表（对齐腾讯视频）：
 *  1. 按最近观看时间倒序
 *  2. 该集已看完（>=92%）且有下一集 → 自动指向下一集，并从 0 开始
 *  3. 最后一集也看完了 → 从列表移出（不再「继续」）
 *  4. 进度 < 5 秒的也移出（刚点开就退，不算看过）
 */
export interface ContinueItem {
  animeId: string;
  title: string;
  cover: string;
  playlistId: string;
  episode: number;
  episodeTitle: string;
  currentTime: number;
  duration: number;
  /** 剩余秒数 */
  remaining: number;
  /** 进度百分比 0-100 */
  percent: number;
  source?: string;
  /** 是否因为看完而自动跳到下一集 */
  advanced: boolean;
  watchedAt: number;
}

export function getContinueList(limit = 20): ContinueItem[] {
  const history = getWatchHistory();
  const out: ContinueItem[] = [];

  for (const h of history) {
    const prog = getProgress(h.animeId, h.lastPlaylistId, h.lastEpisode);
    const cur = prog?.currentTime ?? h.currentTime ?? 0;
    const dur = prog?.duration ?? h.duration ?? 0;

    // 刚点开就退出，不算
    if (cur > 0 && cur < 5 && dur > 0) continue;

    const finished = isEpisodeFinished(cur, dur);
    const total = prog?.totalEpisodes ?? h.totalEpisodes ?? 0;
    /**
     * total 未知（旧记录没存 totalEpisodes）时不能判定「这是最后一集」，
     * 否则看完第 1 集就从继续观看消失了。未知就假设还有下一集。
     */
    const totalKnown = total > 0;
    const hasNext = totalKnown ? h.lastEpisode < total : true;

    let ep = h.lastEpisode;
    let t = cur;
    let advanced = false;

    if (finished) {
      if (!hasNext) {
        // 确认是最后一集且看完了 → 移出继续观看
        continue;
      }
      ep = h.lastEpisode + 1;
      t = 0;
      advanced = true;
    }

    const remaining = dur > 0 ? Math.max(0, dur - t) : 0;
    const percent = dur > 0 ? Math.min(100, Math.round((t / dur) * 100)) : (h.progress || 0);

    out.push({
      animeId: h.animeId,
      title: h.title,
      cover: h.cover,
      playlistId: h.lastPlaylistId,
      episode: ep,
      episodeTitle: advanced ? `第${ep}集` : h.lastEpisodeTitle,
      currentTime: t,
      duration: dur,
      remaining,
      percent: advanced ? 0 : percent,
      source: h.source,
      advanced,
      watchedAt: h.watchedAt,
    });

    if (out.length >= limit) break;
  }

  return out.sort((a, b) => b.watchedAt - a.watchedAt);
}

export function removeWatchHistory(animeId: string): void {
  const history = getWatchHistory().filter((h) => h.animeId !== animeId);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
}

export function clearWatchHistory(): void {
  localStorage.removeItem(HISTORY_KEY);
}

// 收藏
export function getFavorites(): Favorite[] {
  const raw = localStorage.getItem(FAVORITES_KEY);
  return raw ? JSON.parse(raw) : [];
}

export function addFavorite(item: Favorite): void {
  const favorites = getFavorites();
  if (!favorites.find((f) => f.animeId === item.animeId)) {
    favorites.unshift(item);
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  }
}

export function removeFavorite(animeId: string): void {
  const favorites = getFavorites().filter((f) => f.animeId !== animeId);
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
}

export function isFavorite(animeId: string): boolean {
  return getFavorites().some((f) => f.animeId === animeId);
}

// 搜索历史
export function getSearchHistory(): string[] {
  const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
  return raw ? JSON.parse(raw) : [];
}

export function addSearchHistory(keyword: string): void {
  const history = getSearchHistory().filter((h) => h !== keyword);
  history.unshift(keyword);
  if (history.length > 20) history.pop();
  localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(history));
}

export function clearSearchHistory(): void {
  localStorage.removeItem(SEARCH_HISTORY_KEY);
}

// 清理缓存
const PRESERVED_KEYS = new Set([
  HISTORY_KEY,
  FAVORITES_KEY,
  SEARCH_HISTORY_KEY,
  'ablaze:theme',
  'ablaze:background',
  'ablaze:source',
  'ablaze:playerEngine',
]);

// 清理缓存：只删除页面/数据缓存，保留观看记录、收藏、播放进度、搜索历史和设置
export function clearAllCache(): void {
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith('ablaze:')) continue;
    if (key.startsWith(PROGRESS_PREFIX) || PRESERVED_KEYS.has(key)) continue;
    keysToRemove.push(key);
  }
  keysToRemove.forEach((key) => localStorage.removeItem(key));
}
