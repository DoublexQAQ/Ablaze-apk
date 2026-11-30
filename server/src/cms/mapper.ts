import type { CmsSource, CmsVod } from './types.js';
import { parsePlaylists } from './client.js';

export interface AblazeVideoItem {
  id: string;
  title: string;
  cover: string;
  language: string;
  year: string;
  episodeText: string;
  category: string;
}

export interface AblazeEpisode {
  index: number;
  title: string;
  url?: string;
}

export interface AblazePlaylist {
  id: string;
  name: string;
  episodes: AblazeEpisode[];
}

export interface AblazeVideoDetail extends AblazeVideoItem {
  types: string[];
  region: string;
  status: string;
  director: string;
  actors: { name: string; searchUrl: string }[];
  updateDate: string;
  description: string;
  playlists: AblazePlaylist[];
}

/** animeId 编码：<sourceKey>__<vod_id>，前端只当字符串用，服务端能反解回源 */
export function encodeId(src: CmsSource, vodId: number | string): string {
  return `${src.key}__${vodId}`;
}

export function decodeId(id: string): { key: string; vodId: string } | null {
  const i = id.lastIndexOf('__');
  if (i <= 0) return null;
  return { key: id.slice(0, i), vodId: id.slice(i + 2) };
}

/** 封面走本地代理，绕开源站防盗链 */
export function proxiedPic(pic: string): string {
  const u = String(pic || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//.test(u)) return u;
  return `/api/cms/img?url=${encodeURIComponent(u)}`;
}

function stripTags(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function toItem(src: CmsSource, vod: CmsVod): AblazeVideoItem {
  return {
    id: encodeId(src, vod.vod_id),
    title: String(vod.vod_name || '').trim(),
    cover: proxiedPic(vod.vod_pic),
    language: String(vod.vod_lang || '').trim(),
    year: String(vod.vod_year || '').trim(),
    episodeText: String(vod.vod_remarks || '').trim(),
    category: String(vod.type_name || '').trim(),
  };
}

export function toDetail(src: CmsSource, vod: CmsVod): AblazeVideoDetail {
  const playlists = parsePlaylists(vod).map((pl) => ({
    id: pl.id,
    name: pl.name,
    episodes: pl.episodes.map((e) => ({ index: e.index, title: e.title, url: e.url })),
  }));
  const types = String(vod.type_name || '')
    .split(/[,/、|]/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    ...toItem(src, vod),
    types,
    region: String(vod.vod_area || '').trim(),
    status: String(vod.vod_remarks || '').trim(),
    director: String(vod.vod_director || '').trim(),
    actors: String(vod.vod_actor || '')
      .split(/[,/、|]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12)
      .map((name) => ({ name, searchUrl: '' })),
    updateDate: String(vod.vod_time || '').trim(),
    description: stripTags(String(vod.vod_content || '')),
    playlists,
  };
}

export interface AblazeHomeData {
  todayUpdates: AblazeVideoItem[];
  categories: { id: string; name: string; list: AblazeVideoItem[] }[];
  banners: AblazeVideoItem[];
}
