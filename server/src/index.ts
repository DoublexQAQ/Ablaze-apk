import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fetch from 'node-fetch';
import homeRouter from './routes/home.js';
import categoryRouter from './routes/category.js';
import searchRouter from './routes/search.js';
import detailRouter from './routes/detail.js';
import playRouter from './routes/play.js';
import cmsRouter from './cms/router.js';
import { mediaProxy } from './proxy/media.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;

// 中间件
app.use(cors());
app.use(express.json());

// API 路由
app.use('/api/home', homeRouter);
app.use('/api/category', categoryRouter);
app.use('/api/search', searchRouter);
app.use('/api/detail', detailRouter);
app.use('/api/play', playRouter);
// LibreTV 同款 Apple CMS 采集站
app.use('/api/cms', cmsRouter);

// 健康检查
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

// ========== m3u8 流代理（解决 CORS / 防盗链 / KEY 鉴权） ==========

// 支持 CORS 预检
app.options('/api/proxy/media', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.status(204).end();
});

// 统一代理：m3u8 重写全部分片 / KEY / MAP 引用，ts 与 mp4 直接流式透传
app.get('/api/proxy/media', mediaProxy);

// ========== 纯净播放页代理（只保留 v2player 播放器） ==========

/**
 * GET /api/player/:animeId/:playlistId/:episode
 * 返回"只有播放器"的纯净页面：
 * 1. 抓取源站播放页
 * 2. 注入 CSS 隐藏网站头部/导航/侧边栏/底部，播放器容器全屏
 * 3. （若 url 是完整 http 地址则改走 CORS 代理；ID 型地址由源站播放器自行拼接，无需处理）
 */
app.get('/api/player/:animeId/:playlistId/:episode', async (req, res) => {
  try {
    const { animeId, playlistId, episode } = req.params;
    const pageUrl = `https://www.acgkkkk.com/anime/${animeId}/play/${playlistId}/${episode}.html`;

    const resp = await fetch(pageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36',
        'Referer': 'https://www.acgkkkk.com/',
      },
      signal: AbortSignal.timeout(30000),
    });
    if (!resp.ok) { res.status(resp.status).send('页面加载失败'); return; }

    const html = await resp.text();

    // ===== 提取 v2player 播放参数 =====
    // 1) dmid：服务端渲染在 var d4ddy={...dmid:"2775"} 中
    const dmidMatch = html.match(/"dmid"\s*:\s*"(\d+)"/);
    // 2) player_aaaa：url(加密ID)、link_next、vod_name
    const playerMatch = html.match(/player_aaaa\s*=\s*({[\s\S]*?})\s*<\/script>/);
    let playerData: any = null;
    if (playerMatch) { try { playerData = JSON.parse(playerMatch[1]); } catch {} }

    const dmid = dmidMatch ? dmidMatch[1] : '';
    const rawUrl = (playerData?.url || '') as string;
    // 解码：先把 %uXXXX unicode 序列还原成字符（第/集 等），再 decodeURIComponent
    const url = rawUrl.replace(/%u([0-9a-fA-F]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
    let decodedUrl = url;
    if (url.includes('%')) { try { decodedUrl = decodeURIComponent(url); } catch {} }
    const next = (playerData?.link_next || '') as string;
    const name = (playerData?.vod_data?.vod_name || '') as string;

    // ===== 构建纯净播放页：只包含 v2player 播放器 iframe =====
    if (decodedUrl && dmid) {
      const v2url = `https://art.v2player.top:8989/player/?url=${encodeURI(decodedUrl)}&dmid=${encodeURI(dmid)}&next=${encodeURI(next)}&name=${encodeURI(name)}`;
      const cleanPage = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<title>${name}</title>
<style>
  html, body { margin:0; padding:0; width:100%; height:100%; background:#000; overflow:hidden; }
  #player { position:fixed; top:0; left:0; width:100vw; height:100vh; border:0; display:block; }
</style>
</head>
<body>
<iframe id="player" src="${v2url}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen webkitallowfullscreen mozallowfullscreen></iframe>
</body>
</html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(cleanPage);
      return;
    }

    // ===== 兜底：提取失败则直接跳转源站播放页（保留原有可用行为） =====
    res.redirect(pageUrl);
  } catch (err: any) {
    console.error('Clean player error:', err.message);
    res.status(500).send('纯净播放页生成失败');
  }
});

// ========== 生产环境：提供前端静态文件 ==========
const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist));
// SPA fallback：所有非 API 路由返回 index.html
app.get('*', (_req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

// 错误处理
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Server Error:', err);
  res.status(500).json({ code: -1, message: '服务器内部错误', data: null });
});

app.listen(PORT, () => {
  console.log(`🔥 Ablaze Server running at http://localhost:${PORT}`);
});

export default app;
