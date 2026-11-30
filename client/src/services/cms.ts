// LibreTV 同款 Apple CMS 采集站客户端
// 桌面：走本地 Express（带探活缓存、预热、跨源替换）
// APK：没有后端，自动切浏览器端直连（CapacitorHttp 原生请求绕开跨域）
import type { VideoItem, VideoDetail, Playlist, PlayUrl, HomeData, CategoryListData } from '../types';
import * as direct from './cmsDirect';

/** 是否运行在 Capacitor 原生壳里（APK） */
function isNativeApp(): boolean {
  try {
    const c = (window as any).Capacitor;
    return !!c && typeof c.isNativePlatform === 'function' && c.isNativePlatform();
  } catch {
    return false;
  }
}

/** 运行模式：native = 浏览器直连，server = 走 Express API */
export const CMS_MODE: 'native' | 'server' = isNativeApp() ? 'native' : 'server';

const API_BASE = '/api';

export interface CmsSourceInfo {
  key: string;
  name: string;
  group: 'movie' | 'tv' | 'anime' | 'variety';
  api: string;
  adult: boolean;
}

export interface CmsSearchItem extends VideoItem {
  sources: { source: string; sourceName: string; id: string }[];
  sourceName: string;
}

export interface CmsPlayData extends PlayUrl {
  directUrl: string;
  playlistName: string;
  playlists: {
    id: string;
    name: string;
    count: number;
    health?: 'ok' | 'dead' | 'flaky' | 'unknown';
    detail?: string;
    maxHeight?: number;
  }[];
  maxHeight?: number;
  fellBack?: boolean;
  substituted?: {
    fromSource: string;
    toSource: string;
    toSourceName: string;
    reason: string;
    lines: { id: string; name: string; count: number; health: string; detail?: string }[];
  };
  probeMs?: number;
}

export interface CmsLineHealth {
  animeId: string;
  title: string;
  lines: {
    id: string;
    name: string;
    count: number;
    health: 'ok' | 'dead' | 'flaky' | 'unknown';
    detail?: string;
    maxHeight?: number;
    ms?: number;
  }[];
  hasPlayable: boolean;
}

async function getJSON<T>(path: string, timeoutMs = 30000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json && typeof json === 'object' && 'code' in json) {
      if (json.code !== 0) throw new Error(json.message || '请求失败');
      return json.data as T;
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

// ───────────── 源清单 ─────────────

export async function fetchCmsSources(): Promise<CmsSourceInfo[]> {
  if (CMS_MODE === 'native') {
    return direct.DIRECT_SOURCES.map((s) => ({
      key: s.key,
      name: s.name,
      group: s.group,
      api: s.api,
      adult: false,
    }));
  }
  return getJSON<CmsSourceInfo[]>('/cms/sources', 15000);
}

// ───────────── 首页 ─────────────

export async function fetchCmsHome(sourceKey: string): Promise<HomeData & { source?: CmsSourceInfo }> {
  if (CMS_MODE === 'native') {
    const src = direct.srcByKey(sourceKey) || direct.DIRECT_SOURCES[0];
    return direct.directHome(src);
  }
  return getJSON(`/cms/home?source=${encodeURIComponent(sourceKey)}`, 60000);
}

// ───────────── 分类 ─────────────

export async function fetchCmsCategory(sourceKey: string, type: string, page = 1): Promise<CategoryListData> {
  if (CMS_MODE === 'native') {
    const src = direct.srcByKey(sourceKey) || direct.DIRECT_SOURCES[0];
    return direct.directCategory(src, type, page);
  }
  return getJSON(`/cms/category?source=${encodeURIComponent(sourceKey)}&type=${encodeURIComponent(type)}&page=${page}`, 40000);
}

export async function fetchCmsClasses(sourceKey: string): Promise<{ type_id: number; type_pid: number; type_name: string }[]> {
  if (CMS_MODE === 'native') {
    const src = direct.srcByKey(sourceKey) || direct.DIRECT_SOURCES[0];
    return direct.directClasses(src);
  }
  return getJSON(`/cms/classes?source=${encodeURIComponent(sourceKey)}`, 30000);
}

// ───────────── 搜索 ─────────────

export async function fetchCmsSearch(
  wd: string,
  page = 1
): Promise<{ list: CmsSearchItem[]; totalPage: number; page: number; failures: { name: string; error: string }[] }> {
  if (CMS_MODE === 'native') {
    const r = await direct.directSearchAll(wd);
    return {
      list: r.list as CmsSearchItem[],
      totalPage: page + 1,
      page,
      failures: r.failures.map((f) => ({ name: '源', error: f })),
    };
  }
  return getJSON(`/cms/search?wd=${encodeURIComponent(wd)}&page=${page}`, 90000);
}

// ───────────── 详情 ─────────────

export async function fetchCmsDetail(animeId: string): Promise<VideoDetail & { source?: CmsSourceInfo }> {
  if (CMS_MODE === 'native') {
    const d = await direct.directDetail(animeId);
    if (!d) throw new Error('详情为空');
    const key = direct.decodeId(animeId)?.key || '';
    const src = direct.srcByKey(key);
    return { ...d, source: src ? { key: src.key, name: src.name, group: src.group, api: src.api, adult: false } : undefined };
  }
  return getJSON(`/cms/detail/${encodeURIComponent(animeId)}`, 60000);
}

// ───────────── 播放 ─────────────

export async function fetchCmsPlay(animeId: string, playlistId: string, episode: number): Promise<CmsPlayData> {
  if (CMS_MODE === 'native') {
    const p = await direct.directPlay(animeId, playlistId, episode);
    if (!p) throw new Error('没有可播地址');
    return p as CmsPlayData;
  }
  return getJSON(`/cms/play/${encodeURIComponent(animeId)}/${encodeURIComponent(playlistId)}/${episode}`, 60000);
}

// ───────────── 线路健康度 ─────────────

export async function fetchCmsLines(animeId: string): Promise<CmsLineHealth> {
  if (CMS_MODE === 'native') {
    const r = await direct.directLines(animeId);
    const d = await direct.directDetail(animeId);
    return {
      animeId,
      title: d?.title || '',
      lines: r.lines as CmsLineHealth['lines'],
      hasPlayable: r.hasPlayable,
    };
  }
  return getJSON(`/cms/lines/${encodeURIComponent(animeId)}`, 60000);
}

// ───────────── 健康度（仅 server 模式有意义） ─────────────

export interface CmsHealthItem {
  key: string;
  name: string;
  ok: number;
  fail: number;
  streak: number;
  cooldown: boolean;
  cooldownLeftMs: number;
  lastMs: number;
  lastErr?: string;
}

export async function fetchCmsHealth(): Promise<CmsHealthItem[]> {
  if (CMS_MODE === 'native') return [];
  return getJSON('/cms/health', 15000);
}

export async function resetCmsHealth(key?: string): Promise<void> {
  if (CMS_MODE === 'native') return;
  await fetch(`${API_BASE}/cms/health/reset${key ? `?key=${encodeURIComponent(key)}` : ''}`, { method: 'POST' });
}

/** 预热：仅 server 模式有服务端分片缓存可预热 */
export function prefetchSegment(animeId: string, playlistId: string, episode: number): void {
  if (CMS_MODE === 'native') return;
  fetch(`${API_BASE}/cms/prefetch/${encodeURIComponent(animeId)}/${encodeURIComponent(playlistId)}/${episode}`)
    .then((r) => r.json())
    .catch(() => {});
}

/** 详情里的 playlists 已经是 Ablaze 结构；这里只做类型收敛 */
export function toAblazeDetail(raw: VideoDetail & { source?: CmsSourceInfo }): VideoDetail {
  const playlists: Playlist[] = raw.playlists.map((p) => ({
    id: p.id,
    name: p.name,
    episodes: p.episodes.map((e) => ({ index: e.index, title: e.title, playerUrl: e.url || e.playerUrl })),
  }));
  return { ...raw, playlists };
}
