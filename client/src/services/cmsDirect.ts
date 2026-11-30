// 浏览器端直连 Apple CMS 采集站
// APK 里没有 Express 后端，走 CapacitorHttp 原生请求绕开跨域；
// 桌面浏览器则用域名白名单 + public CORS 代理兜底。
import type { VideoItem, VideoDetail, Playlist, HomeData, CategoryListData } from '../types';
import { cacheMaster, getMaster } from './m3u8Cache';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

export interface DirectSource {
  key: string;
  name: string;
  api: string;
  site: string;
  group: 'movie' | 'tv' | 'anime' | 'variety';
  priority: number;
}

/**
 * 源清单（2026-11 实测结论）
 *
 * ffzy / ffzy5   同一后台的两个域名，ID 全等。ffm3u8 线路稳定，608p~1280p
 * 量子 lzizy1    独立新源，5/5 剧集可播，608p，作为第二源
 *
 * 已排除（实测不可用）：
 *   wujin / bdzy / 火狐(hhzyapi)  → 分片是 JPEG 占位图
 *   索尼/四九/飞速/奇虎/可可/虎牙/暴风/小胡/淘片 → 连不上或 SSL 失败
 *
 * 想加源：往这里 push，然后在 server/src/cms/sources.ts 同步一份。
 */
export const DIRECT_SOURCES: DirectSource[] = [
  { key: 'ffzy', name: '非凡资源', api: 'https://api.ffzyapi.com/api.php/provide/vod', site: 'https://www.ffzyapi.com', group: 'movie', priority: 10 },
  { key: 'ffzy5', name: '非凡备用', api: 'https://ffzy5.tv/api.php/provide/vod', site: 'https://ffzy5.tv', group: 'movie', priority: 9 },
  { key: 'lzizy', name: '量子资源', api: 'https://lzizy1.com/api.php/provide/vod', site: 'https://lzizy1.com', group: 'movie', priority: 8 },
];

interface CmsVod {
  vod_id: number;
  vod_name: string;
  type_name: string;
  vod_pic: string;
  vod_year: string;
  vod_area: string;
  vod_lang: string;
  vod_remarks: string;
  vod_time: string;
  vod_actor: string;
  vod_director: string;
  vod_content: string;
  vod_play_from: string;
  vod_play_url: string;
}

function getCapHttp(): any {
  try {
    const win = window as any;
    if (win.Capacitor?.CapacitorHttp) return win.Capacitor.CapacitorHttp;
    if (win.Capacitor?.Plugins?.CapacitorHttp) return win.Capacitor.Plugins.CapacitorHttp;
  } catch {}
  return null;
}

/** 统一取 JSON：APK 走原生 HTTP，浏览器走 fetch（接口本身允许跨域） */
async function getJson(url: string, referer: string, timeoutMs = 15000): Promise<any> {
  const CapHttp = getCapHttp();

  if (CapHttp) {
    const res = await CapHttp.get({
      url,
      headers: { 'User-Agent': UA, Referer: referer, Accept: 'application/json,*/*' },
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const d = res.data;
    if (typeof d === 'object' && d !== null) return d;
    const t = String(d || '').trim();
    if (!t.startsWith('{') && !t.startsWith('[')) throw new Error('非 JSON 响应');
    return JSON.parse(t);
  }

  // 浏览器：先直连，失败再用 corsproxy
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { 'User-Agent': UA, Referer: referer, Accept: 'application/json,*/*' },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) {
    // 兜底：public CORS 代理（仅桌面调试用）
    const proxied = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
    const r2 = await fetch(proxied, { signal: c.signal });
    if (!r2.ok) throw new Error(`代理失败 ${r2.status}`);
    return await r2.json();
  } finally {
    clearTimeout(timer);
  }
}

function apiOf(src: DirectSource, query: string): string {
  return `${src.api}${src.api.includes('?') ? '&' : '?'}${query}`;
}

/** vod_play_url 多线路解析 */
export function parsePlaylists(vod: CmsVod): Playlist[] {
  const froms = String(vod.vod_play_from || '').split('$$$');
  const groups = String(vod.vod_play_url || '').split('$$$');
  const out: Playlist[] = [];

  groups.forEach((group, gi) => {
    const eps = group
      .split('#')
      .map((seg, i) => {
        const idx = seg.indexOf('$');
        const title = idx >= 0 ? seg.slice(0, idx).trim() : `第${i + 1}集`;
        const url = idx >= 0 ? seg.slice(idx + 1).trim() : seg.trim();
        if (!/^https?:\/\//.test(url)) return null;
        return { index: i + 1, title: title || `第${i + 1}集`, playerUrl: url, url };
      })
      .filter((x): x is { index: number; title: string; playerUrl: string; url: string } => x !== null);

    if (eps.length === 0) return;
    out.push({ id: `p${gi}`, name: (froms[gi] || '').trim() || `线路${gi + 1}`, episodes: eps });
  });

  // 含 m3u8 的排前面，其次集数多
  out.sort((a, b) => {
    const am = a.episodes.some((e) => (e.url || '').includes('.m3u8')) ? 1 : 0;
    const bm = b.episodes.some((e) => (e.url || '').includes('.m3u8')) ? 1 : 0;
    if (am !== bm) return bm - am;
    return b.episodes.length - a.episodes.length;
  });
  return out.map((pl, i) => ({ ...pl, id: `p${i}` }));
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

const ADULT_WORDS = ['伦理片', '福利', '里番', '无码', '有码', 'SWAG', '自拍', '偷拍', '传媒', '擦边'];
function isAdult(vod: CmsVod): boolean {
  const t = String(vod.type_name || '');
  return ADULT_WORDS.some((w) => t.includes(w));
}

function toItem(src: DirectSource, vod: CmsVod): VideoItem {
  return {
    id: `${src.key}__${vod.vod_id}`,
    title: String(vod.vod_name || '').trim(),
    cover: String(vod.vod_pic || '').trim(),
    language: String(vod.vod_lang || '').trim(),
    year: String(vod.vod_year || '').trim(),
    episodeText: String(vod.vod_remarks || '').trim(),
    category: String(vod.type_name || '').trim(),
  };
}

export function srcByKey(key: string): DirectSource | undefined {
  return DIRECT_SOURCES.find((s) => s.key === key);
}

export function decodeId(id: string): { key: string; vodId: string } | null {
  const i = id.lastIndexOf('__');
  if (i <= 0) return null;
  return { key: id.slice(0, i), vodId: id.slice(i + 2) };
}

// ───────────── 对外 API ─────────────

export async function directSearch(wd: string, src: DirectSource): Promise<CmsVod[]> {
  const j = await getJson(apiOf(src, `ac=videolist&wd=${encodeURIComponent(wd)}&pg=1`), src.site + '/');
  const list = Array.isArray(j?.list) ? (j.list as CmsVod[]) : [];
  return list.filter((v) => !isAdult(v));
}

/** 全源聚合搜索 + 同名合并 */
export async function directSearchAll(wd: string, sourceKeys?: string[]): Promise<{ list: any[]; failures: string[] }> {
  const pool = sourceKeys?.length
    ? DIRECT_SOURCES.filter((s) => sourceKeys.includes(s.key))
    : DIRECT_SOURCES;
  const failures: string[] = [];

  const settled = await Promise.allSettled(pool.map(async (src) => ({ src, list: await directSearch(wd, src) })));

  const merged = new Map<string, { item: VideoItem; alts: { source: string; sourceName: string; id: string }[] }>();
  const norm = (s: string) => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');

  for (const s of settled) {
    if (s.status === 'rejected') {
      failures.push(String(s.reason).slice(0, 60));
      continue;
    }
    const { src, list } = s.value;
    for (const vod of list) {
      const key = norm(vod.vod_name) + '|' + (vod.vod_year || '');
      const alt = { source: src.key, sourceName: src.name, id: `${src.key}__${vod.vod_id}` };
      const hit = merged.get(key);
      if (hit) { hit.alts.push(alt); continue; }
      merged.set(key, { item: toItem(src, vod), alts: [alt] });
    }
  }

  return {
    list: [...merged.values()].map((m) => ({ ...m.item, sources: m.alts, sourceName: m.alts[0].sourceName })),
    failures,
  };
}

export async function directDetail(animeId: string): Promise<VideoDetail | null> {
  const d = decodeId(animeId);
  if (!d) return null;
  const src = srcByKey(d.key);
  if (!src) return null;

  const j = await getJson(apiOf(src, `ac=videolist&ids=${encodeURIComponent(d.vodId)}`), src.site + '/');
  const vod = (Array.isArray(j?.list) ? j.list[0] : null) as CmsVod | null;
  if (!vod) return null;

  const playlists = parsePlaylists(vod);
  const item = toItem(src, vod);

  return {
    ...item,
    types: String(vod.type_name || '').split(/[,/、|]/).map((s) => s.trim()).filter(Boolean),
    region: String(vod.vod_area || '').trim(),
    status: String(vod.vod_remarks || '').trim(),
    director: String(vod.vod_director || '').trim(),
    actors: String(vod.vod_actor || '')
      .split(/[,/、|]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10)
      .map((name) => ({ name, searchUrl: '' })),
    updateDate: String(vod.vod_time || '').trim(),
    description: stripTags(String(vod.vod_content || '')),
    playlists,
  };
}

/** 探测单条线路真实可播性 */
async function probeLine(pl: Playlist, referer: string): Promise<{ id: string; name: string; count: number; health: 'ok' | 'dead'; detail: string; maxHeight: number }> {
  const ep = pl.episodes.find((e) => (e.url || '').includes('.m3u8')) || pl.episodes[0];
  if (!ep?.url) return { id: pl.id, name: pl.name, count: pl.episodes.length, health: 'dead', detail: '无地址', maxHeight: 0 };

  // /share/ 是网页中转页，必然不是 m3u8，直接判死省一次往返
  if (ep.url.includes('/share/') || !/\.m3u8(\?|$)/i.test(ep.url)) {
    return { id: pl.id, name: pl.name, count: pl.episodes.length, health: 'dead', detail: '中转页，非 m3u8', maxHeight: 0 };
  }

  try {
    const buf = await fetchText(ep.url, referer, 8000);
    if (!buf.includes('#EXTM3U')) {
      return { id: pl.id, name: pl.name, count: pl.episodes.length, health: 'dead', detail: 'master 非 m3u8', maxHeight: 0 };
    }
    // 缓存 master，播放时直接复用
    cacheMaster(ep.url, buf);
    // 取最高分辨率
    const lines = buf.split('\n').map((s) => s.trim());
    let maxH = 0;
    for (const l of lines) {
      const m = l.match(/RESOLUTION=\d+x(\d+)/);
      if (m) maxH = Math.max(maxH, Number(m[1]));
    }
    // 拉子清单首分片验真伪
    const base = ep.url.slice(0, ep.url.lastIndexOf('/') + 1);
    const nonComment = lines.filter((s) => s && !s.startsWith('#'));
    let mediaUrl = ep.url;
    let mediaBody = buf;
    if (nonComment[0]?.includes('.m3u8')) {
      mediaUrl = nonComment[0].startsWith('http') ? nonComment[0] : base + nonComment[0];
      mediaBody = await fetchText(mediaUrl, referer, 8000);
    }
    const mbase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
    const seg = mediaBody.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))[0];
    if (!seg) return { id: pl.id, name: pl.name, count: pl.episodes.length, health: 'dead', detail: '无分片', maxHeight: maxH };

    const segUrl = seg.startsWith('http') ? seg : mbase + seg;
    const kind = await headKind(segUrl, referer);
    if (kind === 'ts' || kind === 'fmp4') {
      return { id: pl.id, name: pl.name, count: pl.episodes.length, health: 'ok', detail: kind, maxHeight: maxH };
    }
    return { id: pl.id, name: pl.name, count: pl.episodes.length, health: 'dead', detail: kind === 'image' ? '分片是图片' : `分片异常:${kind}`, maxHeight: maxH };
  } catch (e: any) {
    return { id: pl.id, name: pl.name, count: pl.episodes.length, health: 'dead', detail: e?.message || '探活失败', maxHeight: 0 };
  }
}

async function fetchText(url: string, referer: string, timeoutMs: number): Promise<string> {
  const CapHttp = getCapHttp();
  if (CapHttp) {
    const res = await CapHttp.get({
      url,
      headers: { 'User-Agent': UA, Referer: referer },
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      responseType: 'text',
    });
    const d = res.data;
    if (typeof d === 'string') return d;
    if (d instanceof ArrayBuffer) return new TextDecoder('utf-8').decode(d);
    return String(d || '');
  }
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': UA, Referer: referer } });
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function headKind(url: string, referer: string): Promise<'ts' | 'fmp4' | 'image' | 'unknown'> {
  const CapHttp = getCapHttp();
  if (CapHttp) {
    const res = await CapHttp.get({
      url,
      headers: { 'User-Agent': UA, Referer: referer, Range: 'bytes=0-1023' },
      connectTimeout: 10000,
      readTimeout: 15000,
      responseType: 'arraybuffer',
    });
    let u8: Uint8Array;
    const d = res.data;
    if (d instanceof ArrayBuffer) {
      u8 = new Uint8Array(d);
    } else if (typeof d === 'string') {
      // Capacitor 原生层可能返回 base64 字符串
      try {
        const bin = atob(d);
        u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      } catch {
        return 'unknown';
      }
    } else if (d && typeof d === 'object' && ArrayBuffer.isView(d as any)) {
      u8 = new Uint8Array((d as any).buffer);
    } else {
      return 'unknown';
    }
    if (u8.length < 8) return 'unknown';
    if (u8[0] === 0xff && u8[1] === 0xd8) return 'image';
    if (u8[0] === 0x89 && u8[1] === 0x50) return 'image';
    if (u8[0] === 0x47 && u8[1] === 0x49) return 'image';
    if (u8[0] === 0x47) return 'ts';
    const box = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
    if (['ftyp', 'styp', 'moof', 'sidx'].includes(box)) return 'fmp4';
    // 视频分片 URL 通常已确认可下载；返回 2xx 就认为可用（保守放行）
    return res.status >= 200 && res.status < 300 ? 'ts' : 'unknown';
  }
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': UA, Referer: referer, Range: 'bytes=0-1023' } });
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 8) return 'unknown';
    if (buf[0] === 0xff && buf[1] === 0xd8) return 'image';
    if (buf[0] === 0x89 && buf[1] === 0x50) return 'image';
    if (buf[0] === 0x47) return 'ts';
    const box = String.fromCharCode(buf[4], buf[5], buf[6], buf[7]);
    if (['ftyp', 'styp', 'moof', 'sidx'].includes(box)) return 'fmp4';
    return r.ok ? 'ts' : 'unknown';
  } finally {
    clearTimeout(t);
  }
}

export async function directLines(animeId: string): Promise<{ lines: any[]; hasPlayable: boolean }> {
  const detail = await directDetail(animeId);
  if (!detail) return { lines: [], hasPlayable: false };
  const d = decodeId(animeId)!;
  const src = srcByKey(d.key)!;
  const ref = src.site + '/';

  const lines = await Promise.all(detail.playlists.map((pl) => probeLine(pl, ref)));
  lines.sort((a, b) => {
    const r = (h: string) => (h === 'ok' ? 0 : 1);
    const dd = r(a.health) - r(b.health);
    if (dd !== 0) return dd;
    return (b.maxHeight || 0) - (a.maxHeight || 0);
  });
  return { lines, hasPlayable: lines.some((l) => l.health === 'ok') };
}

/** 播放地址：直链，不做服务端代理（原生播放器直连） */
export async function directPlay(animeId: string, playlistId: string, episode: number) {
  const detail = await directDetail(animeId);
  if (!detail) return null;
  const pl = detail.playlists.find((p) => p.id === playlistId) || detail.playlists[0];
  if (!pl) return null;
  const ep = pl.episodes.find((e) => e.index === episode) || pl.episodes[0];
  if (!ep?.url) return null;

  return {
    animeId,
    playlistId: pl.id,
    episode: ep.index,
    directUrl: ep.url,
    playUrl: ep.url,
    format: /\.mp4(\?|$)/i.test(ep.url) ? 'mp4' : 'm3u8',
    title: detail.title,
    episodeTitle: ep.title,
    playlistName: pl.name,
    playlists: detail.playlists.map((p) => ({ id: p.id, name: p.name, count: p.episodes.length })),
  };
}

/** 首页分类行顺序：先国产剧，再动漫（对齐 server/src/cms/router.ts） */
const HOME_ROW_KEYWORDS = [
  '国产剧', '大陆剧',
  '国漫', '国产动漫', '日韩动漫', '欧美动漫', '港台动漫', '动画片', '动画电影',
  '欧美剧', '韩剧', '日剧', '香港剧', '台湾剧', '泰国剧', '海外剧',
  '大陆综艺', '日韩综艺', '港台综艺',
  '动作片', '喜剧片', '爱情片', '科幻片',
];

/** 首页：分类行（国产剧优先）+ 最近更新 */
export async function directHome(src: DirectSource): Promise<HomeData> {
  const ref = src.site + '/';

  // 1. 最新列表（banner 用）
  const j = await getJson(apiOf(src, 'ac=videolist&pg=1'), ref);
  const list = (Array.isArray(j?.list) ? (j.list as CmsVod[]) : []).filter((v) => !isAdult(v));
  const items = list.slice(0, 30).map((v) => toItem(src, v));

  // 2. 分类目录 → 按关键词挑行
  let classes: { type_id: number; type_pid: number; type_name: string }[] = [];
  try {
    const cj = await getJson(apiOf(src, 'ac=list'), ref);
    if (Array.isArray(cj?.class)) classes = cj.class;
  } catch {
    classes = [];
  }

  const picked: typeof classes = [];
  for (const kw of HOME_ROW_KEYWORDS) {
    const hit = classes.find((c) => c.type_pid !== 0 && c.type_name.includes(kw) && !picked.includes(c));
    if (hit) picked.push(hit);
    if (picked.length >= 6) break;
  }

  // 3. 并行拉每行内容
  const settled = await Promise.allSettled(
    picked.map(async (c) => {
      const r = await getJson(apiOf(src, `ac=videolist&t=${c.type_id}&pg=1`), ref);
      const l = (Array.isArray(r?.list) ? (r.list as CmsVod[]) : []).filter((v) => !isAdult(v));
      return {
        id: String(c.type_id),
        name: c.type_name,
        list: l.slice(0, 18).map((v) => toItem(src, v)),
      };
    })
  );

  const categories: HomeData['categories'] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value.list.length > 0) categories.push(s.value);
  }

  return {
    todayUpdates: items,
    categories,
    banners: items.slice(0, 6),
  };
}

/** 分类列表 */
export async function directCategory(src: DirectSource, typeId: string, page = 1): Promise<CategoryListData> {
  const j = await getJson(apiOf(src, `ac=videolist&t=${typeId}&pg=${page}`), src.site + '/');
  const list = (Array.isArray(j?.list) ? (j.list as CmsVod[]) : []).filter((v) => !isAdult(v));
  return {
    list: list.map((v) => toItem(src, v)),
    page: Number(j?.page || page),
    totalPage: Number(j?.pagecount || 1),
    categoryId: typeId,
  };
}

export async function directClasses(src: DirectSource): Promise<{ type_id: number; type_pid: number; type_name: string }[]> {
  const j = await getJson(apiOf(src, 'ac=list'), src.site + '/');
  return Array.isArray(j?.class) ? j.class : [];
}
