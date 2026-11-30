import type { CmsClass, CmsListResponse, CmsPlaylist, CmsSource, CmsVod } from './types.js';

const UA =
  process.env.CMS_USER_AGENT ||
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const TIMEOUT = Number(process.env.CMS_TIMEOUT || 12000);

/** 内存 TTL 缓存，避免同一关键词/详情被反复打源站 */
const cache = new Map<string, { v: unknown; exp: number }>();
const CACHE_MAX = 800;

function cget<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.exp < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.v as T;
}

function cset(key: string, v: unknown, ttl: number): void {
  if (cache.size > CACHE_MAX) {
    const now = Date.now();
    for (const [k, it] of cache) if (it.exp < now) cache.delete(k);
    if (cache.size > CACHE_MAX) cache.clear();
  }
  cache.set(key, { v, exp: Date.now() + ttl });
}

function headers(src: CmsSource): Record<string, string> {
  const h: Record<string, string> = {
    'User-Agent': UA,
    Accept: 'application/json,text/plain,*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
  };
  if (src.site) h.Referer = src.site + '/';
  return h;
}

/** 打采集接口，返回 JSON；失败抛错 */
export async function cmsJson(src: CmsSource, query: string, ttl = 60_000): Promise<CmsListResponse> {
  const url = `${src.api}${src.api.includes('?') ? '&' : '?'}${query}`;
  const cat = cget<CmsListResponse>(url);
  if (cat) return cat;

  const res = await fetch(url, { headers: headers(src), signal: AbortSignal.timeout(TIMEOUT), redirect: 'follow' });
  if (!res.ok) throw new Error(`${src.name} HTTP ${res.status}`);
  const raw = await res.text();
  const text = raw.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) {
    throw new Error(`${src.name} 返回非 JSON（${text.slice(0, 40)}）`);
  }
  let data: CmsListResponse;
  try {
    data = JSON.parse(text) as CmsListResponse;
  } catch {
    throw new Error(`${src.name} JSON 解析失败`);
  }
  cset(url, data, ttl);
  return data;
}

export async function cmsClasses(src: CmsSource): Promise<CmsClass[]> {
  const key = `classes:${src.key}`;
  const hit = cget<CmsClass[]>(key);
  if (hit) return hit;
  try {
    const data = await cmsJson(src, 'ac=list', 30 * 60_000);
    const list = Array.isArray(data.class) ? data.class : [];
    cset(key, list, 30 * 60_000);
    return list;
  } catch {
    return [];
  }
}

/**
 * vod_play_url 解析：
 *   vod_play_from = "线路A$$$线路B"
 *   vod_play_url  = "第1集$url1#第2集$url2$$$第1集$url1#..."
 * 有些源第一条线路是网页中转页（/share/xxx），真 m3u8 在后面。
 */
export function parsePlaylists(vod: CmsVod): CmsPlaylist[] {
  const froms = String(vod.vod_play_from || '').split('$$$');
  const groups = String(vod.vod_play_url || '').split('$$$');
  const out: CmsPlaylist[] = [];

  groups.forEach((group, gi) => {
    const eps = group
      .split('#')
      .map((seg, i) => {
        const idx = seg.indexOf('$');
        const title = idx >= 0 ? seg.slice(0, idx).trim() : `第${i + 1}集`;
        const url = idx >= 0 ? seg.slice(idx + 1).trim() : seg.trim();
        if (!/^https?:\/\//.test(url)) return null;
        return { index: i + 1, title: title || `第${i + 1}集`, url };
      })
      .filter((x): x is { index: number; title: string; url: string } => x !== null);

    if (eps.length === 0) return;
    const name = (froms[gi] || '').trim() || `线路${gi + 1}`;
    out.push({ id: `p${gi}`, name, episodes: eps });
  });

  // 优先把含 m3u8 的线路排前面，其次集数多的
  out.sort((a, b) => {
    const am = a.episodes.some((e) => e.url.includes('.m3u8')) ? 1 : 0;
    const bm = b.episodes.some((e) => e.url.includes('.m3u8')) ? 1 : 0;
    if (am !== bm) return bm - am;
    return b.episodes.length - a.episodes.length;
  });
  return out.map((pl, i) => ({ ...pl, id: `p${i}` }));
}

export async function cmsSearch(src: CmsSource, wd: string, pg = 1): Promise<{ list: CmsVod[]; totalPage: number }> {
  const data = await cmsJson(src, `ac=videolist&wd=${encodeURIComponent(wd)}&pg=${pg}`, 60_000);
  const list = Array.isArray(data.list) ? data.list : [];
  return { list, totalPage: Number(data.pagecount || 1) };
}

export async function cmsListByType(src: CmsSource, typeId: number, pg = 1): Promise<{ list: CmsVod[]; totalPage: number }> {
  const data = await cmsJson(src, `ac=videolist&t=${typeId}&pg=${pg}`, 120_000);
  const list = Array.isArray(data.list) ? data.list : [];
  return { list, totalPage: Number(data.pagecount || 1) };
}

export async function cmsLatest(src: CmsSource, pg = 1): Promise<{ list: CmsVod[]; totalPage: number }> {
  const data = await cmsJson(src, `ac=videolist&pg=${pg}`, 60_000);
  const list = Array.isArray(data.list) ? data.list : [];
  return { list, totalPage: Number(data.pagecount || 1) };
}

export async function cmsDetail(src: CmsSource, ids: string): Promise<CmsVod | null> {
  const data = await cmsJson(src, `ac=videolist&ids=${encodeURIComponent(ids)}`, 5 * 60_000);
  const list = Array.isArray(data.list) ? data.list : [];
  return list[0] ?? null;
}

/** 多源并行搜索，单源失败不影响整体 */
export async function cmsSearchAll(
  sources: CmsSource[],
  wd: string,
  pg = 1,
  perSourceTimeout = Number(process.env.CMS_SOURCE_TIMEOUT || 12000)
): Promise<{ hits: { src: CmsSource; vod: CmsVod }[]; failures: { name: string; error: string }[] }> {
  const hits: { src: CmsSource; vod: CmsVod }[] = [];
  const failures: { name: string; error: string }[] = [];

  const settled = await Promise.allSettled(
    sources.map((src) =>
      Promise.race([
        cmsSearch(src, wd, pg),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('超时')), perSourceTimeout)),
      ]).then((r) => ({ src, r }))
    )
  );

  for (const s of settled) {
    if (s.status === 'fulfilled') {
      for (const vod of s.value.r.list) hits.push({ src: s.value.src, vod });
    } else {
      failures.push({ name: '源', error: s.reason instanceof Error ? s.reason.message : String(s.reason) });
    }
  }

  // 同名合并：键 = 去标点标题，保留多源候选
  return { hits, failures };
}
