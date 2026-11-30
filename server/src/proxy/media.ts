import type { Request, Response } from 'express';
import fetch from 'node-fetch';
import { segCacheGet, segCacheSet } from '../cms/probe.js';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/** 分片重试：源站分片服务器经常抽风，单次失败就丢会让 hls.js 直接报错 */
const SEG_RETRIES = Number(process.env.MEDIA_RETRIES || 3);
const SEG_RETRY_DELAY = Number(process.env.MEDIA_RETRY_DELAY || 250);
/** 分片拉取超时 */
const SEG_TIMEOUT = Number(process.env.MEDIA_TIMEOUT || 25000);

/** 把 playlist 里的相对/绝对引用统一成「代理后的绝对路径」 */
function proxyify(ref: string, base: string, suffix = ''): string {
  let abs: string;
  try {
    abs = /^https?:\/\//i.test(ref) ? ref : new URL(ref, base).toString();
  } catch {
    return ref;
  }
  return `/api/proxy/media?url=${encodeURIComponent(abs)}${suffix}`;
}

/**
 * 重写 m3u8：
 *  - 普通分片行 / 子清单行 → 走代理
 *  - #EXT-X-KEY:URI="..."  → 走代理（否则 key 请求被防盗链挡掉，HLS 直接解不开）
 *  - #EXT-X-MAP:URI="..."  → 走代理（fMP4 初始化段）
 *  - #EXT-X-MEDIA / #EXT-X-I-FRAME-STREAM-INF 里的 URI 也一起代理
 */
function rewritePlaylist(body: string, base: string, ref?: string): string {
  const suffix = ref ? `&ref=${encodeURIComponent(ref)}` : '';
  const pi = (r: string) => proxyify(r, base, suffix);

  return body
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        if (!/URI="/.test(t)) return line;
        return t.replace(/URI="([^"]+)"/g, (_m, uri: string) => `URI="${pi(uri)}"`);
      }
      return pi(t);
    })
    .join('\n');
}

/** JPEG/PNG 冒充 TS 的假分片检测（部分源站无 token 时返回图片） */
function looksLikeImage(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8) return true; // JPEG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true; // PNG
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return true; // GIF
  return false;
}

/** 分片真伪判定：TS(0x47) / fMP4(ftyp|styp|moof|sidx) / 其它 */
function segmentKind(buf: Buffer): 'ts' | 'fmp4' | 'm3u8' | 'image' | 'empty' | 'unknown' {
  if (!buf || buf.length === 0) return 'empty';
  if (looksLikeImage(buf)) return 'image';
  if (buf[0] === 0x47) return 'ts';
  const box = buf.subarray(4, 8).toString('ascii');
  if (['ftyp', 'styp', 'moof', 'sidx', 'mdat'].includes(box)) return 'fmp4';
  if (buf.subarray(0, 30).toString('utf8').includes('#EXT')) return 'm3u8';
  return 'unknown';
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 分片拉取并发闸门。
 * hls.js 一次会并发拉 6+ 个分片，源站常对单 IP 限速/限连接，
 * 放开闸门反而全部变慢甚至超时。这里限流到可配置值。
 */
const MAX_CONCURRENT = Number(process.env.MEDIA_CONCURRENCY || 10);
let running = 0;
const waiting: (() => void)[] = [];

async function acquire(): Promise<void> {
  if (running < MAX_CONCURRENT) {
    running++;
    return;
  }
  await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
}

function release(): void {
  running--;
  const next = waiting.shift();
  if (next) next();
}

interface UpstreamOk {
  ok: true;
  resp: any;
  finalUrl: string;
}
interface UpstreamFail {
  ok: false;
  status: number;
  reason: string;
}

/** 带重试的上游请求，返回响应（不消费 body） */
async function fetchWithRetry(
  url: string,
  headers: Record<string, string>,
  retries: number,
  signal: AbortSignal
): Promise<UpstreamOk | UpstreamFail> {
  let lastStatus = 502;
  let lastReason = '上游无响应';

  for (let attempt = 0; attempt <= retries; attempt++) {
    await acquire();
    try {
      const resp = await fetch(url, { headers, signal, redirect: 'follow', timeout: SEG_TIMEOUT } as any);
      // 5xx / 429 值得重试；4xx 直接放弃
      if (resp.ok) return { ok: true, resp, finalUrl: resp.url || url };
      lastStatus = resp.status;
      lastReason = `上游 HTTP ${resp.status}`;
      if (resp.status < 500 && resp.status !== 429) return { ok: false, status: resp.status, reason: lastReason };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      lastStatus = name === 'AbortError' ? 504 : 502;
      lastReason = name === 'AbortError' ? '上游超时' : `上游连接失败: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      release();
    }
    if (attempt < retries) await sleep(SEG_RETRY_DELAY * (attempt + 1));
  }
  return { ok: false, status: lastStatus, reason: lastReason };
}

export async function mediaProxy(req: Request, res: Response): Promise<void> {
  const targetUrl = String(req.query.url || '');
  const refParam = req.query.ref ? String(req.query.ref) : '';

  if (!/^https?:\/\//i.test(targetUrl)) {
    res.status(400).send('Invalid URL');
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

  let origin = '';
  try {
    origin = new URL(targetUrl).origin;
  } catch {
    res.status(400).send('Invalid URL');
    return;
  }

  const upstreamHeaders: Record<string, string> = {
    'User-Agent': DEFAULT_UA,
    Accept: '*/*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    Referer: refParam || origin + '/',
    Origin: origin,
  };
  if (req.headers.range) upstreamHeaders.Range = String(req.headers.range);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEG_TIMEOUT * (SEG_RETRIES + 1));

  try {
    // ── 预热缓存命中：探活时已经拉过这个分片 ──
    const cached = segCacheGet(targetUrl);
    if (cached) {
      res.setHeader('Content-Type', cached.type);
      res.setHeader('Content-Length', String(cached.buf.length));
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Seg-Cache', 'hit');
      res.end(cached.buf);
      clearTimeout(timer);
      return;
    }

    const got = await fetchWithRetry(targetUrl, upstreamHeaders, SEG_RETRIES, controller.signal);
    if (!got.ok) {
      clearTimeout(timer);
      console.warn(`[proxy] 放弃 ${targetUrl.slice(-60)} → ${got.reason}`);
      res.status(got.status).send(got.reason);
      return;
    }

    const { resp, finalUrl } = got;
    const ct = resp.headers.get('content-type') || '';
    const isHls =
      ct.includes('mpegurl') || ct.includes('vnd.apple') || /\.m3u8(\?|$)/i.test(finalUrl) || /\.m3u8(\?|$)/i.test(targetUrl);

    if (isHls) {
      const text = await resp.text();
      const base = finalUrl.substring(0, finalUrl.lastIndexOf('/') + 1);
      const out = rewritePlaylist(text, base, refParam);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(out);
      clearTimeout(timer);
      return;
    }

    // 二进制：先读一小段判真伪，避免把假 JPEG 当视频喂给 hls.js
    const buf = Buffer.from(await resp.arrayBuffer());
    const kind = segmentKind(buf);

    if (kind === 'image') {
      // 源站返回防盗链占位图 → 明确失败，让 hls.js 换线路重试
      clearTimeout(timer);
      console.warn(`[proxy] 假分片(图片冒充) ${targetUrl.slice(-60)}`);
      res.status(502).send('源站返回占位图，非有效视频分片');
      return;
    }

    const contentRange = resp.headers.get('content-range');
    const acceptRanges = resp.headers.get('accept-ranges');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    // TS 一律标 video/mp2t，别透传源站的错误 ct（有的源给 image/jpeg）
    const outType = kind === 'ts' ? 'video/mp2t' : kind === 'fmp4' ? 'video/mp4' : ct || 'application/octet-stream';
    res.setHeader('Content-Type', outType);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'public, max-age=3600');

    // 小的分片顺手存进预热缓存（<=3MB），下次同一分片秒回
    if ((kind === 'ts' || kind === 'fmp4') && buf.length <= 3 * 1024 * 1024) {
      segCacheSet(targetUrl, buf, outType);
    }

    res.end(buf);
    clearTimeout(timer);
  } catch (err) {
    clearTimeout(timer);
    const msg = err instanceof Error ? err.message : String(err);
    if (!res.headersSent) res.status(502).send(`Proxy error: ${msg}`);
    else res.end();
  }
}
