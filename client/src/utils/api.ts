import * as localScraper from '../services/scraper';
import { getVersion, getMode } from './nativeFetch';

const SERVER_BASE = '';

/** 获取播放凭证 — 同时返回 playUrl(iframe) 和 token(原生播放器) */
async function getPlayToken(animeId: string, playlistId: string, episode: number): Promise<{
  playUrl: string;   // 用于 v2player.top iframe 回退
  token: string;     // 用于原生 ExoPlayer
  serverBase: string;
}> {
  const result = { playUrl: '', token: '', serverBase: '' };

  // 策略1: 本地爬虫获取 playUrl（最可靠，用于 iframe 回退）
  try {
    const pu = await localScraper.fetchPlayUrl(animeId, playlistId, episode);
    if (pu?.playUrl?.startsWith('http')) result.playUrl = pu.playUrl;
  } catch { /* 爬虫失败，继续尝试其他方式 */ }

  // 策略2: 服务器 token（用于原生播放器 + 保护 URL 不泄露）
  try {
    if (import.meta.env.DEV) {
      // DEV: 通过 Vite 代理请求 Express 服务器
      const res = await fetch(`/api/play/token/${animeId}/${playlistId}/${episode}`);
      const json = await res.json();
      if (json.code === 0) {
        result.token = json.data.token;
        // 如果没有 playUrl，从 stream 端点构建
        if (!result.playUrl) result.playUrl = `/api/play/stream/${json.data.token}`;
      }
    } else {
      // APK: 通过 CapacitorHttp
      const CapHttp = (window as any).Capacitor?.CapacitorHttp;
      if (CapHttp && SERVER_BASE) {
        const res = await CapHttp.get({
          url: `${SERVER_BASE}/api/play/token/${animeId}/${playlistId}/${episode}`,
          headers: { Accept: 'application/json' },
          connectTimeout: 10000, readTimeout: 10000,
        });
        if (res.status === 200 && res.data) {
          const json = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
          if (json.code === 0) {
            result.token = json.data.token;
            result.serverBase = SERVER_BASE;
            if (!result.playUrl) result.playUrl = `${SERVER_BASE}/api/play/stream/${json.data.token}`;
          }
        }
      }
    }
  } catch { /* 服务器不可用，使用爬虫结果 */ }

  if (!result.playUrl && !result.token) throw new Error('无法获取播放地址');
  return result;
}

/** 打开原生 ExoPlayer */
async function openNativePlayer(params: {
  title: string; cover: string; token: string; serverBase: string;
  episode: number; animeId: string; playlistId: string;
}) {
  try {
    const plugin = (window as any).Capacitor?.Plugins?.AblazePlayer;
    if (!plugin?.play) return false;
    await plugin.play(params);
    return true;
  } catch { return false; }
}

export const api = {
  getHome: (sourceId?: string) => localScraper.fetchHome(sourceId),
  getCategory: (categoryId: string, page = 1, sourceId?: string) => localScraper.fetchCategory(categoryId, page, sourceId),
  search: (keyword: string, page = 1, sourceId?: string) => localScraper.fetchSearch(keyword, page, sourceId),
  getDetail: (animeId: string, sourceId?: string) => localScraper.fetchDetail(animeId, sourceId),
  getPlayUrl: (animeId: string, playlistId: string, episode: number, sourceId?: string) => localScraper.fetchPlayUrl(animeId, playlistId, episode, sourceId),
  getCleanPlayerUrl: (animeId: string, playlistId: string, episode: number, sourceId?: string) => localScraper.fetchCleanPlayerUrl(animeId, playlistId, episode, sourceId),
  getPlayToken,
  openNativePlayer,
};

export { getVersion, getMode };
