/**
 * 线路探活：真拉一段分片判 TS/fMP4，别信 vod_play_from 的名字。
 *
 * 实测结论（2026-11）：
 *  - ffzy / ffzy5 的 feifan 线路全是 /share/ 中转页，master 根本不是 m3u8
 *  - wujin 的分片域 TLS 后挂死，超时
 *  - bdzy 的分片是 JPEG 占位图
 * 只有 ffm3u8 线路真能播。所以播放入口必须先探活再返回。
 */
import type { CmsPlaylist, CmsSource } from './types.js';
import { parsePlaylists, cmsDetail } from './client.js';

export type LineHealth = 'ok' | 'dead' | 'flaky' | 'unknown';

export interface ProbedLine {
  id: string;
  name: string;
  count: number;
  health: LineHealth;
  /** 实测详情，排查用 */
  detail?: string;
  /** 首个可播集号 */
  firstOkEpisode?: number;
  /** 探活耗时 */
  ms?: number;
  /** master 里标出的最高分辨率高度（0 = 单码率无标注） */
  maxHeight?: number;
  /** 首分片下载耗时 */
  segMs?: number;
  /** 首分片字节数，用于估码率 */
  segBytes?: number;
}

/** 解析 master playlist 的变体列表 */
export function parseVariants(text: string): { w: number; h: number; bw: number; uri: string }[] {
  const lines = text.split('\n').map((s) => s.trim());
  const out: { w: number; h: number; bw: number; uri: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
    const res = lines[i].match(/RESOLUTION=(\d+)x(\d+)/);
    const bw = lines[i].match(/BANDWIDTH=(\d+)/);
    const next = lines[i + 1];
    out.push({
      w: res ? Number(res[1]) : 0,
      h: res ? Number(res[2]) : 0,
      bw: bw ? Number(bw[1]) : 0,
      uri: next && !next.startsWith('#') ? next : '',
    });
  }
  return out;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0';

const PROBE_TIMEOUT = Number(process.env.LINE_PROBE_TIMEOUT || 4000);
const CACHE_TTL = Number(process.env.LINE_CACHE_TTL || 10 * 60_000);

interface CacheEntry {
  lines: ProbedLine[];
  at: number;
}
const lineCache = new Map<string, CacheEntry>();

function cacheGet(key: string): ProbedLine[] | undefined {
  const hit = lineCache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CACHE_TTL) {
    lineCache.delete(key);
    return undefined;
  }
  return hit.lines;
}

function cacheSet(key: string, lines: ProbedLine[]): void {
  if (lineCache.size > 400) {
    const now = Date.now();
    for (const [k, v] of lineCache) if (now - v.at > CACHE_TTL) lineCache.delete(k);
    if (lineCache.size > 400) lineCache.clear();
  }
  lineCache.set(key, { lines, at: Date.now() });
}

/** 分片真伪 */
function segKind(buf: Buffer): 'ts' | 'fmp4' | 'image' | 'm3u8' | 'empty' | 'unknown' {
  if (!buf || buf.length === 0) return 'empty';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image';
  if (buf[0] === 0x47) return 'ts';
  const box = buf.subarray(4, 8).toString('ascii');
  if (['ftyp', 'styp', 'moof', 'sidx', 'mdat'].includes(box)) return 'fmp4';
  if (buf.subarray(0, 30).toString('utf8').includes('#EXT')) return 'm3u8';
  return 'unknown';
}

async function pull(url: string, ms: number, referer: string): Promise<Buffer | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { 'User-Agent': UA, Referer: referer, Accept: '*/*' },
      redirect: 'follow',
    });
    if (!r.ok) return null;
    return Buffer.from(await r.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * 首分片预热缓存。
 * 探活时已经真拉过一个分片，把它留在内存里，播放时同一分片直接命中，
 * 省掉一次源站往返（实测能省 300~1500ms）。
 */
const segCache = new Map<string, { buf: Buffer; at: number; type: string }>();
const SEG_CACHE_TTL = Number(process.env.SEG_CACHE_TTL || 5 * 60_000);
const SEG_CACHE_MAX = Number(process.env.SEG_CACHE_MAX || 200);

export function segCacheGet(url: string): { buf: Buffer; type: string } | undefined {
  const hit = segCache.get(url);
  if (!hit) return undefined;
  if (Date.now() - hit.at > SEG_CACHE_TTL) {
    segCache.delete(url);
    return undefined;
  }
  return { buf: hit.buf, type: hit.type };
}

export function segCacheSet(url: string, buf: Buffer, type: string): void {
  if (segCache.size > SEG_CACHE_MAX) {
    const now = Date.now();
    for (const [k, v] of segCache) if (now - v.at > SEG_CACHE_TTL) segCache.delete(k);
    if (segCache.size > SEG_CACHE_MAX) {
      // 还是太多就丢最早的一半
      const keys = [...segCache.keys()].slice(0, Math.floor(SEG_CACHE_MAX / 2));
      for (const k of keys) segCache.delete(k);
    }
  }
  segCache.set(url, { buf, at: Date.now(), type });
}

export function clearSegCache(): void {
  segCache.clear();
}

/**
 * 预热：给定一个 m3u8 地址，走完 master → 子清单 → 首分片，
 * 把首分片塞进 segCache。详情页调用它，用户点播放时首段秒出。
 * 已缓存则直接返回，不重复拉。
 */
export async function warmSegment(
  m3u8Url: string,
  referer: string
): Promise<{ ok: boolean; bytes: number; ms: number; reason?: string }> {
  const t0 = Date.now();

  const masterBuf = await pull(m3u8Url, PROBE_TIMEOUT, referer);
  if (!masterBuf) return { ok: false, bytes: 0, ms: Date.now() - t0, reason: 'master 失败' };

  const masterText = masterBuf.subarray(0, 500).toString('utf8');
  if (!masterText.includes('#EXTM3U')) return { ok: false, bytes: 0, ms: Date.now() - t0, reason: '非 m3u8' };

  const full = masterBuf.toString('utf8');
  const variants = parseVariants(full);
  const best = variants.length > 0
    ? variants.sort((a, b) => b.h - a.h || b.bw - a.bw)[0]
    : null;

  const masterBase = m3u8Url.slice(0, m3u8Url.lastIndexOf('/') + 1);
  const nonComment = full.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));

  let mediaUrl = m3u8Url;
  let mediaText = full;
  const subUri = best?.uri || nonComment[0];
  if (subUri && subUri.includes('.m3u8')) {
    mediaUrl = subUri.startsWith('http') ? subUri : masterBase + subUri;
    const mb = await pull(mediaUrl, PROBE_TIMEOUT, referer);
    if (!mb) return { ok: false, bytes: 0, ms: Date.now() - t0, reason: '子清单失败' };
    mediaText = mb.toString('utf8');
  }

  const mediaBase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
  const segs = mediaText.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
    .map((s) => (s.startsWith('http') ? s : mediaBase + s));
  if (segs.length === 0) return { ok: false, bytes: 0, ms: Date.now() - t0, reason: '无分片' };

  const first = segs[0];
  if (segCacheGet(first)) return { ok: true, bytes: 0, ms: Date.now() - t0, reason: '已缓存' };

  const buf = await pull(first, Math.max(PROBE_TIMEOUT, 12000), referer);
  if (!buf) return { ok: false, bytes: 0, ms: Date.now() - t0, reason: '分片失败' };

  const kind = segKind(buf);
  if (kind !== 'ts' && kind !== 'fmp4') {
    return { ok: false, bytes: buf.length, ms: Date.now() - t0, reason: `分片异常: ${kind}` };
  }

  segCacheSet(first, buf, kind === 'ts' ? 'video/mp2t' : 'video/mp4');
  return { ok: true, bytes: buf.length, ms: Date.now() - t0 };
}

/**
 * 探测单条线路：master → 子清单 → 首段分片真伪。
 * 只探 1 个分片，控制耗时。
 */
export async function probeLine(line: CmsPlaylist, siteRef: string): Promise<ProbedLine> {
  const t0 = Date.now();
  const base: ProbedLine = { id: line.id, name: line.name, count: line.episodes.length, health: 'unknown' };
  if (line.episodes.length === 0) return { ...base, health: 'dead', detail: '无剧集' };

  // 优先选扩展名像 m3u8 的集
  const ep = line.episodes.find((e) => /\.m3u8(\?|$)/i.test(e.url)) || line.episodes[0];

  const masterBuf = await pull(ep.url, PROBE_TIMEOUT, siteRef);
  if (!masterBuf) return { ...base, health: 'dead', detail: 'master 拉取失败/超时', ms: Date.now() - t0 };

  const masterText = masterBuf.subarray(0, 400).toString('utf8');
  if (!masterText.includes('#EXTM3U')) {
    const kind = segKind(masterBuf);
    return {
      ...base,
      health: 'dead',
      detail: kind === 'image' ? 'master 返回图片（中转页/防盗链）' : 'master 非 m3u8（可能是 /share/ 中转页）',
      ms: Date.now() - t0,
    };
  }

  // 解析 master 里的变体，拿最高分辨率（这是判断「有没有 1080p」的直接依据）
  const fullMaster = masterBuf.toString('utf8');
  const variants = parseVariants(fullMaster);
  const maxHeight = variants.length > 0 ? Math.max(...variants.map((v) => v.h)) : 0;
  const bestVariant = variants.find((v) => v.h === maxHeight);

  // 找子清单：优先用最高档变体的 URI
  const nonComment = fullMaster.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  const masterBase = ep.url.slice(0, ep.url.lastIndexOf('/') + 1);

  let mediaUrl = ep.url;
  let mediaText = fullMaster;
  const subUri = bestVariant?.uri || nonComment[0];
  if (subUri && subUri.includes('.m3u8')) {
    mediaUrl = subUri.startsWith('http') ? subUri : masterBase + subUri;
    const mb = await pull(mediaUrl, PROBE_TIMEOUT, siteRef);
    if (!mb) return { ...base, health: 'dead', detail: '子清单拉取失败', maxHeight, ms: Date.now() - t0 };
    mediaText = mb.subarray(0, 2000).toString('utf8');
    if (!mediaText.includes('#EXT')) return { ...base, health: 'dead', detail: '子清单非 m3u8', maxHeight, ms: Date.now() - t0 };
  }

  // 取分片 URL
  const mediaBase = mediaUrl.slice(0, mediaUrl.lastIndexOf('/') + 1);
  const segs = mediaText.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
    .map((s) => (s.startsWith('http') ? s : mediaBase + s));

  if (segs.length === 0) return { ...base, health: 'dead', detail: '无分片', maxHeight, ms: Date.now() - t0 };

  // 真拉一个分片
  const segStart = Date.now();
  const segBuf = await pull(segs[0], Math.max(PROBE_TIMEOUT, 10000), siteRef);
  const segMs = Date.now() - segStart;
  if (!segBuf) return { ...base, health: 'dead', detail: '分片拉取失败', maxHeight, ms: Date.now() - t0 };

  const kind = segKind(segBuf);
  if (kind === 'ts' || kind === 'fmp4') {
    // 把这个首分片留在缓存里，播放时省一次往返
    segCacheSet(segs[0], segBuf, kind === 'ts' ? 'video/mp2t' : 'video/mp4');
    return {
      ...base,
      health: 'ok',
      detail: `${kind} ${segBuf.length}B`,
      firstOkEpisode: ep.index,
      maxHeight,
      segMs,
      segBytes: segBuf.length,
      ms: Date.now() - t0,
    };
  }
  return {
    ...base,
    health: 'dead',
    detail: kind === 'image' ? '分片是图片占位图（假分片）' : `分片类型异常: ${kind}`,
    ms: Date.now() - t0,
  };
}

/**
 * 某片的所有线路，并行。
 * key 用 sourceKey + vodId，10 分钟缓存。
 */
export async function probeAllLines(src: CmsSource, vodId: string, playlists: CmsPlaylist[]): Promise<ProbedLine[]> {
  const key = `${src.key}__${vodId}`;
  const cached = cacheGet(key);
  if (cached) return cached;

  const ref = (src.site || '') + '/';
  const t0 = Date.now();

  const results = await Promise.all(
    playlists.map(async (pl) => {
      // 已知坏模式：跳过网络探活，直接判死（省 8~30 秒）
      const bad = knownBad(pl);
      if (bad) {
        return {
          id: pl.id,
          name: pl.name,
          count: pl.episodes.length,
          health: 'dead' as LineHealth,
          detail: bad,
          ms: 0,
        };
      }

      try {
        const r = await probeLine(pl, ref);
        markPattern(pl, r.health === 'ok', r.detail || '');
        return r;
      } catch {
        markPattern(pl, false, '探活异常');
        return {
          id: pl.id,
          name: pl.name,
          count: pl.episodes.length,
          health: 'dead' as LineHealth,
          detail: '探活异常',
        };
      }
    })
  );

  // 排序：可播 > 分辨率高 > 集数多
  results.sort((a, b) => {
    const rank = (h: LineHealth) => (h === 'ok' ? 0 : h === 'flaky' ? 1 : 2);
    const d = rank(a.health) - rank(b.health);
    if (d !== 0) return d;
    const ah = a.maxHeight || 0;
    const bh = b.maxHeight || 0;
    if (ah !== bh) return bh - ah; // 高的在前
    return b.count - a.count;
  });

  console.log(`[probe] ${key} ${Date.now() - t0}ms → ${results.map((r) => `${r.name}:${r.health}${r.maxHeight ? `@${r.maxHeight}p` : ''}`).join(' ')}`);
  cacheSet(key, results);
  return results;
}

/**
 * 只读缓存，不发任何网络请求。用于「先起播、后探活」的快路径。
 * 没有缓存就返回 undefined。
 */
export function peekLines(src: CmsSource, vodId: string): ProbedLine[] | undefined {
  return cacheGet(`${src.key}__${vodId}`);
}

/** 后台探活，不阻塞调用方 */
export function probeInBackground(src: CmsSource, vodId: string, playlists: CmsPlaylist[]): void {
  const key = `${src.key}__${vodId}`;
  if (cacheGet(key)) return;
  if (inflight.has(key)) return;
  inflight.add(key);
  probeAllLines(src, vodId, playlists)
    .catch(() => {})
    .finally(() => inflight.delete(key));
}

const inflight = new Set<string>();

/** 清缓存（换源/刷新时用） */
export function clearLineCache(): void {
  lineCache.clear();
}

/**
 * 线路类型的「坏模式」记忆。
 * 实测 feifan 线路永远是 /share/ 中转页，探一次要 8 秒超时，每次换片都白等。
 * 这里记住「线路名 + 坏原因」，同一线路名连续失败 3 次后，
 * 后续直接标记 dead，不再真探，把 30 秒压到几百毫秒。
 */
const badPattern = new Map<string, { count: number; reason: string }>();
const BAD_PATTERN_THRESHOLD = Number(process.env.BAD_PATTERN_THRESHOLD || 3);

function patternKey(line: CmsPlaylist): string {
  // 用线路名 + 首集 URL 的 host 作指纹（同名不同 host 的不算一类）
  let host = '';
  try {
    host = new URL(line.episodes[0]?.url || '').hostname;
  } catch {
    host = '';
  }
  return `${line.name}@${host}`;
}

/** 已知坏模式：直接判死，跳过网络探活 */
function knownBad(line: CmsPlaylist): string | null {
  const hit = badPattern.get(patternKey(line));
  if (hit && hit.count >= BAD_PATTERN_THRESHOLD) return hit.reason;
  return null;
}

function markPattern(line: CmsPlaylist, ok: boolean, reason: string): void {
  const k = patternKey(line);
  const cur = badPattern.get(k) || { count: 0, reason: '' };
  if (ok) {
    // 成功一次就清掉坏记录
    badPattern.delete(k);
    return;
  }
  badPattern.set(k, { count: cur.count + 1, reason });
}

export function clearBadPatterns(): void {
  badPattern.clear();
}

/**
 * 拿该片所有线路的健康度（不重新拉详情，用调用方已取到的 vod）。
 */
export async function healthOf(src: CmsSource, vodId: string): Promise<ProbedLine[]> {
  const vod = await cmsDetail(src, vodId);
  if (!vod) return [];
  const playlists = parsePlaylists(vod);
  return probeAllLines(src, vodId, playlists);
}
