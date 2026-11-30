import { Router } from 'express';
import { allSources, resolveSource } from '../cms/sources.js';
import { cmsClasses, cmsDetail, cmsLatest, cmsListByType, cmsSearchAll, parsePlaylists } from '../cms/client.js';
import { decodeId, proxiedPic, toDetail, toItem } from '../cms/mapper.js';
import { probeAllLines, peekLines, probeInBackground, clearLineCache, warmSegment, type ProbedLine } from '../cms/probe.js';
import { markFail, markOk, healthSnapshot, resetHealth, rankSources, inCooldown, findPlayableAlternative } from '../cms/health.js';
import type { CmsSource, CmsVod, CmsPlaylist } from '../cms/types.js';

const router = Router();

/** 首页要挂的分类行：跨组整体排序，先国产剧，再动漫，然后电影/综艺 */
const HOME_ROW_KEYWORDS: string[] = [
  // 先国产剧
  '国产剧', '大陆剧',
  // 再动漫
  '国漫', '国产动漫', '日韩动漫', '欧美动漫', '港台动漫', '动画片', '动画电影',
  // 再其他剧
  '欧美剧', '韩剧', '日剧', '香港剧', '台湾剧', '泰国剧', '海外剧',
  // 综艺
  '大陆综艺', '日韩综艺', '港台综艺',
  // 电影
  '动作片', '喜剧片', '爱情片', '科幻片',
];

const ADULT_WORDS = ['伦理片', '福利', '里番', '无码', '有码', 'SWAG', '自拍', '偷拍', '传媒', '擦边'];
function isAdultVod(vod: CmsVod): boolean {
  const t = `${vod.type_name || ''}`;
  return ADULT_WORDS.some((w) => t.includes(w));
}

function ok<T>(data: T) {
  return { code: 0, data };
}
function fail(message: string) {
  return { code: -1, message, data: null };
}

/** 源清单：给前端做源切换下拉 */
router.get('/sources', (_req, res) => {
  const list = allSources().map((s) => ({
    key: s.key,
    name: s.name,
    group: s.group,
    api: s.api,
    adult: s.adult === true,
    cooldown: inCooldown(s.key),
  }));
  res.json(ok(list));
});

/** 源健康度快照：成功/失败次数、冷却剩余、最后错误 */
router.get('/health', (_req, res) => {
  res.json(ok(healthSnapshot()));
});

/** 手动重置健康度（源站修好后用） */
router.post('/health/reset', (req, res) => {
  const key = typeof req.query.key === 'string' ? req.query.key : undefined;
  resetHealth(key);
  clearLineCache();
  res.json(ok({ reset: key || 'all' }));
});

/**
 * 首页：最新更新 + 分类横滑
 * GET /api/cms/home?source=ffzy
 */
router.get('/home', async (req, res) => {
  try {
    const src = resolveSource(String(req.query.source || '')) ?? allSources()[0];
    const latest = await cmsLatest(src, 1);
    const list = latest.list.filter((v) => !isAdultVod(v)).slice(0, 40);

    const classes = await cmsClasses(src);
    const rows: { id: string; name: string; list: unknown[] }[] = [];

    // 按 HOME_ROW_KEYWORDS 的先后顺序挑分类，先国产剧后动漫
    const picked: typeof classes = [];
    for (const kw of HOME_ROW_KEYWORDS) {
      const hit = classes.find(
        (c) => c.type_pid !== 0 && c.type_name.includes(kw) && !picked.includes(c)
      );
      if (hit) picked.push(hit);
      if (picked.length >= 6) break;
    }

    const settled = await Promise.allSettled(
      picked.map(async (c) => {
        const r = await cmsListByType(src, c.type_id, 1);
        return {
          id: String(c.type_id),
          name: c.type_name,
          list: r.list.filter((v) => !isAdultVod(v)).slice(0, 18).map((v) => toItem(src, v)),
        };
      })
    );
    // 保持 picked 的顺序（Promise.allSettled 保序，但过滤后要重新按顺序压）
    for (let i = 0; i < settled.length; i++) {
      const s = settled[i];
      if (s.status === 'fulfilled' && s.value.list.length > 0) rows.push(s.value);
    }

    const items = list.map((v) => toItem(src, v));
    const banners = items.slice(0, 6);

    res.json(
      ok({
        source: { key: src.key, name: src.name, group: src.group },
        todayUpdates: items.slice(0, 30),
        categories: rows,
        banners,
      })
    );
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

/**
 * 分类列表
 * GET /api/cms/category?source=ffzy&type=29&page=1
 */
router.get('/category', async (req, res) => {
  try {
    const src = resolveSource(String(req.query.source || '')) ?? allSources()[0];
    const type = Number(req.query.type || 4);
    const page = Math.max(1, Number(req.query.page || 1));
    if (!Number.isFinite(type)) {
      res.json(fail('缺少分类 type'));
      return;
    }
    const r = await cmsListByType(src, type, page);
    res.json(
      ok({
        list: r.list.filter((v) => !isAdultVod(v)).map((v) => toItem(src, v)),
        page,
        totalPage: r.totalPage,
        categoryId: String(type),
      })
    );
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

/**
 * 分类目录（给分类页头部用）
 * GET /api/cms/classes?source=ffzy
 */
router.get('/classes', async (req, res) => {
  try {
    const src = resolveSource(String(req.query.source || '')) ?? allSources()[0];
    const classes = await cmsClasses(src);
    res.json(ok(classes));
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

/** 标题归一：去空格标点，跨源同名合并 */
function normTitle(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

/**
 * 聚合搜索：多源并行，同名合并，一条结果带多个来源
 * GET /api/cms/search?wd=斗罗&page=1&sources=ffzy,wujin
 */
router.get('/search', async (req, res) => {
  try {
    const wd = String(req.query.wd || req.query.keyword || '').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    if (!wd) {
      res.json(fail('请输入搜索关键词'));
      return;
    }
    const wanted = String(req.query.sources || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const pool = allSources().filter((s) => !s.adult);
    const poolFiltered = wanted.length > 0 ? pool.filter((s) => wanted.includes(s.key)) : pool;
    // 健康源优先：冷却中的源排后面，但不排除（源站随时会修好）
    const chosen = rankSources(poolFiltered.length > 0 ? poolFiltered : pool);
    const { hits, failures } = await cmsSearchAll(chosen, wd, page);

    // 记录源成败，供后续排序
    const failedNames = new Set(failures.map((f) => f.name));
    for (const s of chosen) {
      if (failedNames.has(s.name)) markFail(s.key, '搜索失败', 0);
      else if (hits.some((h) => h.src.key === s.key)) markOk(s.key, 0);
    }

    const merged = new Map<string, { item: ReturnType<typeof toItem>; alts: { source: string; sourceName: string; id: string }[] }>();
    for (const { src, vod } of hits) {
      if (isAdultVod(vod)) continue;
      const key = normTitle(vod.vod_name) + '|' + (vod.vod_year || '');
      const alt = { source: src.key, sourceName: src.name, id: `${src.key}__${vod.vod_id}` };
      const hit = merged.get(key);
      if (hit) {
        hit.alts.push(alt);
        continue;
      }
      merged.set(key, { item: toItem(src, vod), alts: [alt] });
    }

    // 源候选按健康度排序，让能播的排第一
    const order = new Map(chosen.map((s, i) => [s.key, i]));
    for (const m of merged.values()) {
      m.alts.sort((a, b) => (order.get(a.source) ?? 99) - (order.get(b.source) ?? 99));
    }

    const list = [...merged.values()].map((m) => ({
      ...m.item,
      sources: m.alts,
      sourceName: m.alts[0].sourceName,
    }));

    res.json(ok({ list, totalPage: page + 1, page, failures }));
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

/**
 * 详情
 * GET /api/cms/detail/:animeId
 * animeId = <sourceKey>__<vod_id>
 */
router.get('/detail/:animeId', async (req, res) => {
  try {
    const decoded = decodeId(req.params.animeId);
    if (!decoded) {
      res.json(fail('无效的 id'));
      return;
    }
    const src = resolveSource(decoded.key);
    if (!src) {
      res.json(fail('未知的源'));
      return;
    }
    const vod = await cmsDetail(src, decoded.vodId);
    if (!vod) {
      res.json(fail('详情为空'));
      return;
    }
    res.json(ok({ ...toDetail(src, vod), source: { key: src.key, name: src.name } }));
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

/**
 * 播放地址（带线路探活 + 自动回退）
 * GET /api/cms/play/:animeId/:playlistId/:episode?probe=1
 *
 * 会先探活所有线路（10 分钟缓存），只把可播的线路给前端。
 * 请求的线路若不可播，自动切到该片第一条可播线路；
 * 该片全部线路不可播时，跨源找同名牌替代（返回 substituted 标记）。
 */
router.get('/play/:animeId/:playlistId/:episode', async (req, res) => {
  const t0 = Date.now();
  try {
    const decoded = decodeId(req.params.animeId);
    if (!decoded) {
      res.json(fail('无效的 id'));
      return;
    }
    const src = resolveSource(decoded.key);
    if (!src) {
      res.json(fail('未知的源'));
      return;
    }
    const vod = await cmsDetail(src, decoded.vodId);
    if (!vod) {
      markFail(src.key, '详情为空', Date.now() - t0);
      res.json(fail('详情为空'));
      return;
    }

    const playlists = parsePlaylists(vod);
    if (playlists.length === 0) {
      res.json(fail('该片没有可播线路'));
      return;
    }

    // ── 快路径：有缓存就用缓存，不阻塞起播 ──
    const cachedLines = peekLines(src, decoded.vodId);
    const wantFast = req.query.probe !== '1';
    let probed: ProbedLine[];

    if (cachedLines) {
      probed = cachedLines;
    } else if (wantFast) {
      // 没缓存：先按已知规则猜一条最可能可播的，立刻返回；后台补探活
      probed = playlists.map((p) => ({
        id: p.id,
        name: p.name,
        count: p.episodes.length,
        // 之前实测：含 .m3u8 的线路才可能是真流，/share/ 中转页必死
        health: p.episodes.some((e) => /\.m3u8(\?|$)/i.test(e.url)) ? 'unknown' : 'dead',
        detail: '尚未探活',
      }));
      // 同 health 下优先集数多、且 master 像真 m3u8 的
      probed.sort((a, b) => {
        const r = (h: string) => (h === 'ok' ? 0 : h === 'unknown' ? 1 : 2);
        const d = r(a.health) - r(b.health);
        if (d !== 0) return d;
        return b.count - a.count;
      });
      probeInBackground(src, decoded.vodId, playlists);
    } else {
      // probe=1：同步探活（详情页健康度徽章用）
      probed = await probeAllLines(src, decoded.vodId, playlists);
    }

    const playable = probed.filter((p) => p.health === 'ok');
    const unknown = probed.filter((p) => p.health === 'unknown');

    const lineView = probed.map((p) => ({
      id: p.id,
      name: p.name,
      count: p.count,
      health: p.health,
      detail: p.detail,
      maxHeight: p.maxHeight,
      segMs: p.segMs,
      ms: p.ms,
    }));

    // ── 全线路不可播：跨源找替代 ──
    if (playable.length === 0 && unknown.length === 0) {
      markFail(src.key, `全部线路不可播: ${probed.map((p) => `${p.name}=${p.detail}`).join('; ')}`, Date.now() - t0);
      const alt = await findPlayableAlternative(vod.vod_name, [src.key]);
      if (alt) {
        const altSrc = resolveSource(alt.sourceKey);
        const altVod = altSrc ? await cmsDetail(altSrc, alt.vodId) : null;
        if (altSrc && altVod) {
          const altPls = parsePlaylists(altVod);
          const okLine = alt.playlists.find((p) => p.health === 'ok');
          const target = altPls.find((p) => p.id === okLine?.id) || altPls[0];
          const epIdx = Math.min(Number(req.params.episode) || 1, target.episodes.length);
          const episode = target.episodes.find((e) => e.index === epIdx) || target.episodes[0];
          if (episode) {
            markOk(altSrc.key, Date.now() - t0);
            res.json(
              ok({
                animeId: `${altSrc.key}__${alt.vodId}`,
                playlistId: target.id,
                episode: episode.index,
                directUrl: episode.url,
                playUrl: proxiedUrl(episode.url, altSrc),
                format: fmtOf(episode.url),
                title: altVod.vod_name,
                episodeTitle: episode.title,
                playlistName: target.name,
                playlists: alt.playlists.map((p) => ({
                  id: p.id,
                  name: p.name,
                  count: p.count,
                  health: p.health,
                  detail: p.detail,
                })),
                substituted: {
                  fromSource: src.key,
                  toSource: altSrc.key,
                  toSourceName: altSrc.name,
                  reason: `原源线路全部不可播，已切换到 ${altSrc.name}`,
                  lines: lineView,
                },
              })
            );
            return;
          }
        }
      }
      res.json({
        code: -1,
        message: `该片所有线路都不可播（${probed[0]?.detail || '未知原因'}），也找不到可用替代源`,
        data: { lines: lineView },
      });
      return;
    }

    // ── 正常路径：优先请求的线路 → 已验可播的 → unknown ──
    const preferredIds = [...playable, ...unknown].map((p) => p.id);
    const requested = playlists.find((p) => p.id === req.params.playlistId);
    let pl: CmsPlaylist | undefined;
    let fellBack = false;

    if (requested && preferredIds.includes(requested.id)) {
      pl = requested;
    } else if (preferredIds.length > 0) {
      pl = playlists.find((p) => p.id === preferredIds[0]);
      fellBack = true;
    } else {
      pl = requested || playlists[0];
    }

    const epNum = Number(req.params.episode) || 1;
    const episode = pl!.episodes.find((e) => e.index === epNum) || pl!.episodes[0];
    if (!episode) {
      res.json(fail('该线路没有剧集'));
      return;
    }

    markOk(src.key, Date.now() - t0);

    res.json(
      ok({
        animeId: req.params.animeId,
        playlistId: pl!.id,
        episode: episode.index,
        directUrl: episode.url,
        playUrl: proxiedUrl(episode.url, src),
        format: fmtOf(episode.url),
        title: vod.vod_name,
        episodeTitle: episode.title,
        playlistName: pl!.name,
        playlists: probed.map((p) => ({
          id: p.id,
          name: p.name,
          count: p.count,
          health: p.health,
          detail: p.detail,
          maxHeight: p.maxHeight,
        })),
        /** 该片最高可用分辨率，前端据此提示「已是全站最高」还是「有更高清源」 */
        maxHeight: probed.find((p) => p.health === 'ok')?.maxHeight || 0,
        fellBack,
        probed: Boolean(cachedLines),
        probeMs: Date.now() - t0,
      })
    );
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

/** 线路健康度（前端展示 + 手动刷新） */
router.get('/lines/:animeId', async (req, res) => {
  try {
    const decoded = decodeId(req.params.animeId);
    if (!decoded) {
      res.json(fail('无效的 id'));
      return;
    }
    const src = resolveSource(decoded.key);
    if (!src) {
      res.json(fail('未知的源'));
      return;
    }
    const vod = await cmsDetail(src, decoded.vodId);
    if (!vod) {
      res.json(fail('详情为空'));
      return;
    }
    const probed = await probeAllLines(src, decoded.vodId, parsePlaylists(vod));
    res.json(
      ok({
        animeId: req.params.animeId,
        title: vod.vod_name,
        lines: probed,
        hasPlayable: probed.some((p) => p.health === 'ok'),
      })
    );
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

/**
 * 预取某个分片的字节，塞进预热缓存。
 * 详情页拿到线路后调一次，用户点播放时首分片直接命中，省一次往返。
 * GET /api/cms/prefetch/:animeId/:playlistId/:episode
 */
router.get('/prefetch/:animeId/:playlistId/:episode', async (req, res) => {
  try {
    const decoded = decodeId(req.params.animeId);
    if (!decoded) {
      res.json(ok({ warmed: false, reason: '无效 id' }));
      return;
    }
    const src = resolveSource(decoded.key);
    if (!src) {
      res.json(ok({ warmed: false, reason: '未知源' }));
      return;
    }
    const vod = await cmsDetail(src, decoded.vodId);
    if (!vod) {
      res.json(ok({ warmed: false, reason: '详情为空' }));
      return;
    }
    const playlists = parsePlaylists(vod);
    const pl = playlists.find((p) => p.id === req.params.playlistId) || playlists[0];
    if (!pl) {
      res.json(ok({ warmed: false, reason: '无线路' }));
      return;
    }
    const epNum = Number(req.params.episode) || 1;
    const episode = pl.episodes.find((e) => e.index === epNum) || pl.episodes[0];
    if (!episode) {
      res.json(ok({ warmed: false, reason: '无剧集' }));
      return;
    }

    const warm = await warmSegment(episode.url, (src.site || '') + '/');
    res.json(ok({ warmed: warm.ok, bytes: warm.bytes, ms: warm.ms, reason: warm.reason }));
  } catch (err) {
    res.json(fail(err instanceof Error ? err.message : String(err)));
  }
});

function proxiedUrl(url: string, src: { site?: string }): string {
  const referer = src.site ? src.site + '/' : '';
  return `/api/proxy/media?url=${encodeURIComponent(url)}${referer ? `&ref=${encodeURIComponent(referer)}` : ''}`;
}

function fmtOf(url: string): 'm3u8' | 'mp4' {
  if (/\.mp4(\?|$)/i.test(url)) return 'mp4';
  return 'm3u8';
}

/** 封面代理：源站普遍带防盗链 */
router.get('/img', async (req, res) => {
  const url = String(req.query.url || '');
  if (!/^https?:\/\//i.test(url)) {
    res.status(400).end();
    return;
  }
  try {
    const up = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0',
        Referer: new URL(url).origin + '/',
        Accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!up.ok) {
      res.status(up.status).end();
      return;
    }
    const ct = up.headers.get('content-type') || 'image/jpeg';
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');
    const buf = Buffer.from(await up.arrayBuffer());
    res.end(buf);
  } catch {
    res.status(502).end();
  }
});

export default router;
export { proxiedPic };
