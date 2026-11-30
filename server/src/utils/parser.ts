import * as cheerio from 'cheerio';
import type { VideoItem, VideoDetail, Playlist, Episode, PlayUrl } from '../types.js';

const BASE_URL = 'https://www.acgkkkk.com';

// ============ 工具函数 ============

function extractId(url: string): string {
  if (!url) return '';
  const match = url.match(/\/anime\/([a-zA-Z0-9]+)/);
  if (match) return match[1];
  const idMatch = url.match(/[?&]id=([a-zA-Z0-9]+)/);
  return idMatch ? idMatch[1] : '';
}

function normalizeUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('http')) return url;
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('/')) return `${BASE_URL}${url}`;
  return `${BASE_URL}/${url}`;
}

// ============ 首页解析 ============

export function parseHomePage(html: string): {
  todayUpdates: VideoItem[];
  categories: { id: string; name: string; list: VideoItem[] }[];
  banners: VideoItem[];
} {
  const $ = cheerio.load(html);
  const allVideos: VideoItem[] = [];
  const banners: VideoItem[] = [];
  const seenIds = new Set<string>();

  // 1. 解析 Banner（class 含 banner 的链接）
  $('a[class*="banner"][href*="/anime/"]').each((_, el) => {
    const $el = $(el);
    const href = $el.attr('href') || '';
    const id = extractId(href);
    const title = $el.attr('title') || $el.find('span').first().text().trim() || '';
    const style = $el.attr('style') || '';
    const bgMatch = style.match(/url$$([^)]+)$$/);
    const cover = bgMatch ? bgMatch[1].replace(/['"]/g, '') : '';

    if (id && title && !seenIds.has('b_' + id)) {
      seenIds.add('b_' + id);
      banners.push({ id, title, cover: normalizeUrl(cover), language: '', year: '', episodeText: '', category: '' });
    }
  });

  // 2. 遍历 <li> 元素查找视频卡片
  //    结构：li > div > a[data-original] + h4.title > a[href*="/anime/"]
  $('li').each((_, li) => {
    const $li = $(li);
    const titleLink = $li.find('h4.title a[href*="/anime/"]').first();
    if (!titleLink.length) return;

    const href = titleLink.attr('href') || '';
    const id = extractId(href);
    const title = titleLink.attr('title') || titleLink.text().trim() || '';
    if (!id || !title || seenIds.has(id)) return;
    seenIds.add(id);

    // 封面图
    const imgEl = $li.find('[data-original]').first();
    const cover = imgEl.attr('data-original') || imgEl.attr('src') || '';

    // 标签
    let language = '', year = '', episodeText = '';
    $li.find('span').each((_, span) => {
      const text = $(span).text().trim();
      if (!text || text === title) return;
      const m = text.match(/^(.+?)\/(\d{4})/);
      if (m) { language = m[1]; year = m[2]; }
      else if (/完结|连载|更新|\d+P?$|^\d+集$/.test(text)) episodeText = text;
    });

    allVideos.push({ id, title, cover: normalizeUrl(cover), language, year, episodeText, category: '' });
  });

  // 3. 备用：直接匹配 h4.title a
  if (allVideos.length === 0) {
    $('a[href*="/anime/"]').each((_, a) => {
      const $a = $(a);
      const href = $a.attr('href') || '';
      const id = extractId(href);
      const title = $a.attr('title') || $a.text().trim() || '';
      if (id && title.length > 1 && title.length < 80 && !seenIds.has(id)) {
        seenIds.add(id);
        // 尝试从父级找封面
        const parent = $a.closest('li, div');
        const img = parent.find('[data-original], img').first();
        const cover = img.attr('data-original') || img.attr('src') || '';
        allVideos.push({ id, title, cover: normalizeUrl(cover), language: '', year: '', episodeText: '', category: '' });
      }
    });
  }

  // 4. 分类区块
  const categoryConfigs = [
    { name: '日漫', id: '1' }, { name: '国漫', id: '2' }, { name: '美漫', id: '3' },
    { name: '特摄', id: '4' }, { name: '剧场', id: '24' }, { name: '动态漫画', id: '5' },
  ];
  const categories: { id: string; name: string; list: VideoItem[] }[] = [];
  const usedInCat = new Set<string>();

  for (const cfg of categoryConfigs) {
    const list: VideoItem[] = [];
    const start = categories.reduce((s, c) => s + c.list.length, 0);
    const chunk = Math.max(6, Math.min(12, Math.floor(allVideos.length / categoryConfigs.length)));
    for (let i = start; i < Math.min(start + chunk, allVideos.length); i++) {
      if (!usedInCat.has(allVideos[i].id)) {
        usedInCat.add(allVideos[i].id);
        list.push({ ...allVideos[i], category: cfg.name });
      }
    }
    categories.push({ ...cfg, list });
  }

  return {
    todayUpdates: allVideos.slice(0, 30),
    categories,
    banners: banners.length > 0 ? banners : allVideos.slice(0, 6),
  };
}

// ============ 分类列表 / 搜索 解析 ============

export function parseCategoryList(html: string): { list: VideoItem[]; totalPage: number } {
  const $ = cheerio.load(html);
  const list: VideoItem[] = [];
  const seenIds = new Set<string>();

  $('li').each((_, li) => {
    const $li = $(li);
    const titleLink = $li.find('h4.title a[href*="/anime/"]').first();
    if (!titleLink.length) return;

    const href = titleLink.attr('href') || '';
    const id = extractId(href);
    const title = titleLink.attr('title') || titleLink.text().trim() || '';
    if (!id || !title || seenIds.has(id)) return;
    seenIds.add(id);

    const imgEl = $li.find('[data-original]').first();
    const cover = imgEl.attr('data-original') || imgEl.attr('src') || '';

    let language = '', year = '', episodeText = '';
    $li.find('span').each((_, span) => {
      const text = $(span).text().trim();
      if (!text) return;
      const m = text.match(/^(.+?)\/(\d{4})/);
      if (m) { language = m[1]; year = m[2]; }
      else if (/完结|连载|更新|\d+P?$|^\d+集$/.test(text)) episodeText = text;
    });

    list.push({ id, title, cover: normalizeUrl(cover), language, year, episodeText, category: '' });
  });

  let totalPage = 1;
  $('.page a, .pagelink a, .mac_pages a, [class*="page"] a').each((_, el) => {
    const n = parseInt($(el).text().trim());
    if (!isNaN(n) && n > totalPage) totalPage = n;
  });

  return { list, totalPage };
}

export function parseSearchResults(html: string): { list: VideoItem[]; totalPage: number } {
  return parseCategoryList(html);
}

// ============ 详情页解析 ============

export function parseDetail(html: string, detailUrl?: string): VideoDetail | null {
  const $ = cheerio.load(html);
  const animeId = detailUrl ? extractId(detailUrl) : '';

  // 标题
  let title =
    $('h1').first().text().trim() ||
    $('[class*="info"] h1').first().text().trim() ||
    $('[class*="info"] h2').first().text().trim() ||
    $('[class*="info"] h3').first().text().trim() ||
    '';
  if (!title || title.length > 100) {
    const t = $('title').text().trim();
    title = t.split(/[-_|]/)[0].trim() || t;
  }

  // 封面
  let cover =
    $('.module-info-poster img').attr('data-original') ||
    $('.module-info-poster img').attr('src') ||
    $('[class*="poster"] img').attr('data-original') ||
    $('[class*="poster"] img').attr('src') ||
    $('img[src*="upload"]').first().attr('src') ||
    $('img[src*="upload"]').first().attr('data-original') ||
    '';

  // 类型
  const types: string[] = [];
  $('.module-info-tag a, [class*="tag"] a[href*="/search/"], .module-info-tag-link a').each((_, el) => {
    const t = $(el).text().trim();
    if (t && !types.includes(t)) types.push(t);
  });

  // 信息项
  let region = '', year = '', status = '', director = '未知', description = '';
  $('.module-info-item, [class*="info"] [class*="item"]').each((_, el) => {
    const text = $(el).text().trim();
    if (text.includes('地区')) region = text.replace(/地区[：:]\s*/, '').trim() || region;
    else if (text.includes('年份') || text.includes('年代')) year = text.replace(/(年份|年代)[：:]\s*/, '').trim() || year;
    else if (text.includes('状态') || text.includes('进度')) status = text.replace(/(状态|进度)[：:]\s*/, '').trim() || status;
    else if (text.includes('导演')) director = text.replace(/导演[：:]\s*/, '').trim() || director;
  });

  description =
    $('.module-info-introduction-content').first().text().trim() ||
    $('[class*="introduction"] [class*="content"]').first().text().trim() ||
    $('[class*="desc"]').first().text().trim() ||
    '';

  // 声优
  const actors: { name: string; searchUrl: string }[] = [];
  $('.module-info-item:contains("声优") a, [class*="actor"] a, .module-info-item a[href*="/search/"]').each((_, el) => {
    const name = $(el).text().trim();
    const searchUrl = $(el).attr('href') || '';
    if (name && name.length < 20) actors.push({ name, searchUrl });
  });

  // 播放线路（#playlist1 ~ #playlist10）
  const playlists: Playlist[] = [];
  for (let i = 1; i <= 10; i++) {
    const panel = $(`#playlist${i}`);
    if (!panel.length) continue;

    let listName =
      $(`.module-tab-item[data-target="#playlist${i}"], [data-target="#playlist${i}"], [href="#playlist${i}"]`).first().text().trim() ||
      ['天堂', '精品', '暴风', '量子', '飞速', '快看'][i - 1] || `线路${i}`;

    const episodes: Episode[] = [];
    panel.find('a[href*="/play/"]').each((idx, a) => {
      const $a = $(a);
      const epText = $a.text().trim();
      const href = $a.attr('href') || '';
      const epMatch = href.match(/\/play\/\d+\/(\d+)\.html$/) || epText.match(/(\d+)/);
      const epIndex = epMatch ? parseInt(epMatch[1]) : idx + 1;
      if (epText) episodes.push({ index: epIndex, title: epText || `第${epIndex}集` });
    });

    if (episodes.length > 0) playlists.push({ id: String(i), name: listName, episodes });
  }

  return {
    id: animeId, title, cover: normalizeUrl(cover), language: '',
    year, episodeText: status, category: types[0] || '',
    types, region, status, director, actors, updateDate: '', description, playlists,
  };
}

export function parseDetailFixed(html: string, detailUrl: string): VideoDetail | null {
  return parseDetail(html, detailUrl);
}

// ============ 播放地址解析 ============

export function parsePlayUrl(html: string): PlayUrl | null {
  // 辅助：URL 解码（处理 %xx 编码的 URL）
  const tryDecode = (raw: string): string => {
    if (!raw) return raw;
    if (raw.includes('%') && /^[a-zA-Z0-9%._~:/?#\[\]@!$&'()*+,;=\-]+$/.test(raw)) {
      try {
        const decoded = decodeURIComponent(raw);
        if (decoded.startsWith('http')) return decoded;
      } catch {}
    }
    return raw;
  };

  // 提取 vod_name 和 vod_part（从所有可能的 script 中）
  const vodNameMatch = html.match(/var\s+vod_name\s*=\s*'([^']*)'/);
  const vodPartMatch = html.match(/var\s+vod_part\s*=\s*'([^']*)'/);
  const vodName = vodNameMatch ? vodNameMatch[1] : '';
  const vodPart = vodPartMatch ? vodPartMatch[1] : '';

  // 核心：在原始 HTML 中匹配 player_aaaa（不使用 cheerio，因为 cheerio 可能修改 script 内容）
  // player_aaaa 的 JSON 以 }</script> 结束（没有分号）
  const patterns = [
    /player_aaaa\s*=\s*({[\s\S]*?})\s*<\/script>/,
    /player_aaaa\s*=\s*({[\s\S]*?});/,
    /MacPlayer\s*=\s*({[\s\S]*?})\s*<\/script>/,
    /MacPlayer\s*=\s*({[\s\S]*?});/,
    /player_data\s*=\s*({[\s\S]*?})\s*<\/script>/,
    /player_data\s*=\s*({[\s\S]*?});/,
  ];

  for (const pattern of patterns) {
    const playerMatch = html.match(pattern);
    if (playerMatch) {
      // 尝试 JSON 解析
      try {
        const data = JSON.parse(playerMatch[1]);
        let url = (data.url || data.src || '') as string;
        if (url) {
          // 检查 encrypt 字段，如果为 1 或 URL 含 %，则解码
          if (data.encrypt === 1 || data.encrypt === '1' || url.includes('%')) {
            url = tryDecode(url);
          }
          // 过滤掉非 http 的值
          if (url && url.startsWith('http')) {
            return {
              animeId: '', playlistId: '', episode: 0,
              playUrl: url,
              format: url.includes('.m3u8') ? 'm3u8' : 'mp4',
              title: vodName || data.vod_data?.vod_name || data.title || data.name || '',
              episodeTitle: vodPart || data.episode || '',
            };
          }
        }
      } catch {
        // JSON 解析失败，用正则直接提取 url 字段
        const urlMatch = playerMatch[1].match(/"url"\s*:\s*"([^"]+)"/);
        if (urlMatch) {
          let url = urlMatch[1].replace(/\\\//g, '/').replace(/\\"/g, '"');
          url = tryDecode(url);
          if (url && url.startsWith('http')) {
            return {
              animeId: '', playlistId: '', episode: 0,
              playUrl: url,
              format: url.includes('.m3u8') ? 'm3u8' : 'mp4',
              title: vodName, episodeTitle: vodPart,
            };
          }
        }
      }
    }
  }

  // 备用：使用 cheerio 提取 script 内容匹配
  const $ = cheerio.load(html);
  const scripts = $('script').map((_, el) => $(el).html() || '').get();
  for (const script of scripts) {
    for (const pattern of patterns) {
      const m = script.match(pattern);
      if (m) {
        try {
          const data = JSON.parse(m[1]);
          const url = (data.url || data.src || '') as string;
          if (url && url.startsWith('http')) {
            return {
              animeId: '', playlistId: '', episode: 0,
              playUrl: data.encrypt ? tryDecode(url) : url,
              format: url.includes('.m3u8') ? 'm3u8' : 'mp4',
              title: vodName || '',
              episodeTitle: vodPart || '',
            };
          }
        } catch {}
      }
    }
  }

  // iframe
  const iframe = $('iframe').first();
  if (iframe.length > 0) {
    const src = iframe.attr('src') || '';
    if (src && src.startsWith('http')) {
      return { animeId: '', playlistId: '', episode: 0, playUrl: src, format: 'iframe', title: vodName, episodeTitle: vodPart };
    }
  }

  // video 标签
  const vSrc = $('video source').first().attr('src') || $('video').attr('src') || '';
  if (vSrc) {
    return { animeId: '', playlistId: '', episode: 0, playUrl: vSrc, format: vSrc.includes('.m3u8') ? 'm3u8' : 'mp4', title: vodName, episodeTitle: vodPart };
  }

  return null;
}
