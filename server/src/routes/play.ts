import { Router } from 'express';
import { getPlayUrl } from '../services/scraper.js';

const router = Router();

// ========== Token 存储 ==========
interface TokenEntry {
  url: string;
  expiresAt: number;
  animeId: string;
  playlistId: string;
  episode: number;
}

const tokenStore = new Map<string, TokenEntry>();
const TOKEN_TTL = 30 * 60 * 1000; // 30 分钟

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of tokenStore) {
    if (v.expiresAt < now) tokenStore.delete(k);
  }
}, 5 * 60 * 1000);

function genToken(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let t = '';
  for (let i = 0; i < 32; i++) t += chars[Math.floor(Math.random() * chars.length)];
  return t;
}

// ========== API ==========

/** GET /api/play/token/:animeId/:playlistId/:ep - 返回临时 token（不暴露原始 URL） */
router.get('/token/:animeId/:playlistId/:episode', async (req, res) => {
  try {
    const { animeId, playlistId } = req.params;
    const episode = parseInt(req.params.episode) || 1;
    const now = Date.now();

    // 复用已有 token
    for (const [k, v] of tokenStore) {
      if (v.animeId === animeId && v.playlistId === playlistId && v.episode === episode && v.expiresAt > now + 5 * 60 * 1000) {
        res.json({ code: 0, data: { token: k, expiresAt: v.expiresAt, expiresIn: Math.floor((v.expiresAt - now) / 1000) } });
        return;
      }
    }

    const data = await getPlayUrl(animeId, playlistId, episode);
    if (!data?.playUrl?.startsWith('http')) {
      res.json({ code: -1, message: '未找到播放地址', data: null });
      return;
    }

    const token = genToken();
    tokenStore.set(token, { url: data.playUrl, expiresAt: now + TOKEN_TTL, animeId, playlistId, episode });

    res.json({
      code: 0,
      data: { token, expiresAt: now + TOKEN_TTL, expiresIn: TOKEN_TTL / 1000 },
    });
  } catch (err: any) {
    res.json({ code: -1, message: err.message, data: null });
  }
});

/** GET /api/play/stream/:token - 通过 token 代理视频流（支持 m3u8 重写 + mp4 透传） */
router.get('/stream/:token', async (req, res) => {
  try {
    const entry = tokenStore.get(req.params.token);
    if (!entry) { res.status(404).json({ error: 'Token 无效' }); return; }
    if (entry.expiresAt < Date.now()) { tokenStore.delete(req.params.token); res.status(410).json({ error: 'Token 已过期' }); return; }

    const resp = await fetch(entry.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36', 'Referer': 'https://www.acgkkkk.com/' },
      signal: AbortSignal.timeout(30000),
    });
    if (!resp.ok) { res.status(resp.status).end(); return; }

    const ct = resp.headers.get('content-type') || '';
    const isM3u8 = ct.includes('m3u8') || entry.url.toLowerCase().endsWith('.m3u8');

    if (isM3u8) {
      let body = await resp.text();
      const base = entry.url.substring(0, entry.url.lastIndexOf('/') + 1);
      body = body.replace(/^([^#\s].+)$/gm, (m) => {
        const full = m.trim().startsWith('http') ? m.trim() : base + m.trim();
        return `/api/proxy/media?url=${encodeURIComponent(full)}`;
      });
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', ct);
      res.send(body);
    } else {
      const buf = await resp.arrayBuffer();
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', ct || 'video/mp4');
      res.send(Buffer.from(buf));
    }
  } catch (err: any) {
    res.status(500).json({ error: '代理失败' });
  }
});

// 保留旧版兼容（返回 token 而非原始 URL）
router.get('/:animeId/:playlistId/:episode', async (req, res) => {
  try {
    const { animeId, playlistId } = req.params;
    const episode = parseInt(req.params.episode) || 1;
    const data = await getPlayUrl(animeId, playlistId, episode);
    if (!data) { res.json({ code: -1, message: '未找到播放地址', data: null }); return; }

    const token = genToken();
    tokenStore.set(token, { url: data.playUrl, expiresAt: Date.now() + TOKEN_TTL, animeId, playlistId, episode });

    res.json({
      code: 0,
      data: { token, expiresAt: Date.now() + TOKEN_TTL, expiresIn: TOKEN_TTL / 1000 },
    });
  } catch (err: any) {
    res.json({ code: -1, message: err.message, data: null });
  }
});

export default router;
