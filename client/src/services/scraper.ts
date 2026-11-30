// 前端独立爬虫 - 桌面和手机均直接抓取源站（兼容动漫 /anime/ 与影视 /v/ /p/ 模板）
import { fetchHTML, fetchJSON } from '../utils/nativeFetch';
import { getSiteBase, getSourceById, getCmsSourceKey } from '../utils/sources';
import { parseHTML } from '../utils/domParser';
import * as cms from './cms';
import type { Source } from '../utils/sources';
import type { VideoItem, VideoDetail, Playlist, Episode, PlayUrl, HomeData, CategoryListData } from '../types';

const isDev = import.meta.env.DEV;

console.log('[Ablaze] Running mode:', isDev ? 'DEV (proxy)' : 'APK (direct)');

function extractId(url: string, source: Source): string {
  const m = url.match(source.itemHrefRegex);
  return m ? m[1] : '';
}

function normalizeUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('http')) return url;
  if (url.startsWith('//')) return 'https:' + url;
  return url.startsWith('/') ? url : '/' + url;
}

function absoluteUrl(url: string, source: Source): string {
  if (!url) return '';
  if (url.startsWith('http')) return url;
  if (url.startsWith('//')) return 'https:' + url;
  return source.base + (url.startsWith('/') ? url : '/' + url);
}

function playInfoFromHref(href: string, source: Source): { playlistId: string; episode: number } | null {
  const m = href.match(source.playHrefRegex);
  if (!m) return null;
  if (source.group === 'anime') {
    return { playlistId: m[1], episode: parseInt(m[2], 10) };
  }
  return { playlistId: m[2], episode: parseInt(m[3], 10) };
}

function parseVideoItems($: any, source: Source, scope?: string): VideoItem[] {
  return parseVideoItemsInScope($, source, scope);
}

function parseVideoItemsInScope($: any, source: Source, scope?: string): VideoItem[] {
  const items: VideoItem[] = [];
  const seen = new Set<string>();

  const liNodes = scope ? $(scope).find('li') : $('li');

  liNodes.each((_: number, li: any) => {
    let titleLink: any = null;
    // 动漫模板：h4.title 里的链接优先
    if (source.group === 'anime') {
      li.find('h4.title a[href*="/anime/"]').each((__: number, a: any) => {
        if (!titleLink && source.itemHrefRegex.test(a.attr('href') || '')) titleLink = a;
      });
    }
    // 影视模板：文字标题优先，播放按钮兜底
    if (source.group === 'movie') {
      li.find('.v-txt .v-tit a[href*="/v/"]').each((__: number, a: any) => {
        if (!titleLink && source.itemHrefRegex.test(a.attr('href') || '')) titleLink = a;
      });
      if (!titleLink) {
        li.find('.v-pic a.v-playBtn[href*="/v/"]').each((__: number, a: any) => {
          if (!titleLink && source.itemHrefRegex.test(a.attr('href') || '')) titleLink = a;
        });
      }
    }
    if (!titleLink) {
      // 通用：找第一个匹配详情正则的链接，优先带 title 的
      li.find('a[href]').each((__: number, a: any) => {
        if (titleLink) return;
        const href = a.attr('href') || '';
        if (source.itemHrefRegex.test(href)) {
          const t = a.attr('title') || a.text();
          if (t && t.length > 0) titleLink = a;
        }
      });
    }
    if (!titleLink) return;

    const href = titleLink.attr('href') || '';
    const id = extractId(href, source);
    const title = titleLink.attr('title') || titleLink.text();
    if (!id || !title || seen.has(id)) return;
    seen.add(id);

    let cover = '';
    const dataOriginal = li.find('[data-original]').first();
    if (dataOriginal && dataOriginal.length > 0) cover = dataOriginal.attr('data-original') || '';
    if (!cover) {
      const lazy = li.find('img[data-src]').first();
      if (lazy && lazy.length > 0) cover = lazy.attr('data-src') || '';
    }
    if (!cover) {
      const up = li.find('img[src*="upload"], img[src*="doubanio"]').first();
      if (up && up.length > 0) cover = up.attr('src') || '';
    }

    let language = '', year = '', episodeText = '';
    const tips = li.find('.v-tips').first();
    if (tips && tips.length > 0) episodeText = tips.text();
    li.find('span').each((__: number, span: any) => {
      const t = span.text();
      if (!t) return;
      const m = t.match(/^(.+?)\/(\d{4})/);
      if (m) { language = m[1]; if (!year) year = m[2]; }
      if (!episodeText && /完结|连载|更新|\d+P?$|^\d+集$/.test(t)) episodeText = t;
    });
    if (!year) {
      const ym = titleLink.text().match(/\/(\d{4})/);
      if (ym) year = ym[1];
      else {
        const y2 = li.text().match(/\/(\d{4})/);
        if (y2) year = y2[1];
      }
    }

    const cleanTitle = title.replace(/\s*\/\d{4}\s*$/, '').trim();
    items.push({ id, title: cleanTitle, cover: absoluteUrl(cover, source), language, year, episodeText, category: '' });
  });

  // 兜底：未指定容器时全文档匹配详情链接
  if (items.length === 0 && !scope) {
    $('a[href]').each((_: number, a: any) => {
      const href = a.attr('href') || '';
      if (!source.itemHrefRegex.test(href)) return;
      const id = extractId(href, source);
      const title = a.attr('title') || a.text();
      if (id && title && !seen.has(id) && title.length < 80) {
        seen.add(id);
        items.push({ id, title: title.replace(/\s*\/\d{4}\s*$/, '').trim(), cover: '', language: '', year: '', episodeText: '', category: '' });
      }
    });
  }

  return items;
}

const MOVIE_EXCLUDE_KEYWORDS = [
  '解说', '短剧', '微短剧', '动漫', '番剧', '剧场版', '总集篇', '今日更新', '预告片', '花絮', '抢先看', '前情回顾',
  '动画', '国漫', '日漫', '瑞克和莫蒂', '电锯人', '熊出没', '仙逆', '凡人修仙传', '斗罗', '斗破', '完美世界', '吞噬星空',
  '遮天', '一念永恒', '狐妖小红娘', '天宝伏妖录', '全职高手', '一人之下', '灵笼', '雾山五行', '罗小黑', '哪吒', '姜子牙',
  '喜羊羊', '猪猪侠', '汪汪队', '小猪佩奇', '蜡笔小新', '哆啦A梦', '龙珠', '海贼王', '火影忍者', '名侦探柯南', '灌篮高手',
  '数码宝贝', '进击的巨人', '咒术回战', '鬼灭之刃', '间谍过家家', '排球少年', '蓝色监狱', '死神', '银魂', '刀剑神域',
  '转生', '无职转生', '秦时明月', '天行九歌', '不良人', '剑来', '沧元图', '神印王座', '绝世唐门', '武动乾坤', '雪鹰领主',
  '星辰变', '少年歌行', '元尊', '仙武传', '万古神帝', '百炼成神', '十方武圣', '盘龙', '大王饶命', '斗战狂潮', '元龙', '雄兵连', '神澜奇域', '侠岚', '画江湖', '少年锦衣卫', '斗破苍穹', '百妖谱', '有药', '天官赐福', '魔道祖师', '穿书自救指南', '全职法师', '魁拔', '大鱼海棠', '白蛇', '长安三万里', '深海', '雄狮少年', '茶啊二中', '大圣归来'
];

function isUnwantedMovieTitle(title: string): boolean {
  const t = (title || '').toLowerCase();
  return MOVIE_EXCLUDE_KEYWORDS.some((kw) => t.includes(kw));
}

function filterMovieItems(items: VideoItem[]): VideoItem[] {
  return items.filter((v) => v.title && !isUnwantedMovieTitle(v.title));
}

/** 影视分类页只取主内容列表，避免侧栏排行/其他分类混入 */
function movieCategoryScope($: any): string | undefined {
  if ($('.v_con_box ul.tv-list li').length > 0) return '.v_con_box';
  if ($('.col-l .tv-bd li').length > 0) return '.col-l';
  return undefined;
}

function isVms4k(source: Source): boolean {
  return source.id === '4kvms';
}

function decodeHtmlEntities(s: string): string {
  return (s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}

/** 4kvms 卡片结构：movie-card 或搜索结果的 .group.relative，内含 /play/ 链接 */
function parseVms4kItems($: any, source: Source): VideoItem[] {
  const items: VideoItem[] = [];
  const seen = new Set<string>();
  $('.movie-card, .group.relative').each((_: number, el: any) => {
    let link: any = null;
    el.find('a[href*="/play/"]').each((__: number, a: any) => { if (!link) link = a; });
    if (!link) return;
    const href = link.attr('href') || '';
    const m = href.match(/\/play\/([A-Za-z0-9]+)/);
    const id = m ? m[1] : '';
    if (!id || seen.has(id)) return;
    seen.add(id);
    const img = el.find('img[data-src], img[src]').first();
    let cover = img?.attr('data-src') || img?.attr('src') || '';
    if (cover.includes('placeholder')) cover = '';
    let title = link.attr('title') || el.find('h3').first().text() || img?.attr('alt') || '';
    title = (title || '').trim();
    if (!title) return;
    const text = el.text() || '';
    const ym = text.match(/(19|20)\d{2}/);
    const em = text.match(/(更新至\d+集|全\d+集|\d+集|已完结|连载中)/);
    items.push({
      id,
      title: decodeHtmlEntities(title.replace(/\s*\/\d{4}\s*$/, '')),
      cover: absoluteUrl(decodeHtmlEntities(cover), source),
      language: '',
      year: ym ? ym[0] : '',
      episodeText: em ? em[1] : '',
      category: '',
    });
  });
  return items;
}

/** 4kvms 详情/播放页信息行，格式固定为 col-span-1 label + col-span-2 value */
function vms4kMeta(html: string, label: string): string {
  const re = new RegExp(`<div class="col-span-1 text-gray-500">${label}</div>\\s*<div class="col-span-2 text-gray-300">([^<]+)</div>`);
  const m = html.match(re);
  return m ? decodeHtmlEntities(m[1]) : '';
}

function parseVms4kDetail(html: string, animeId: string, source: Source): VideoDetail {
  const $ = parseHTML(html);
  const title = decodeHtmlEntities($('h1').first()?.text() || animeId);
  const posterM = html.match(/data-poster="([^"]+)"/);
  const posterImgM = html.match(/<div class="flex gap-3 movie-poster">[\s\S]*?<img[^>]+src="([^"]+)"/);
  let cover = posterImgM ? posterImgM[1] : (posterM ? posterM[1] : '');
  cover = absoluteUrl(decodeHtmlEntities(cover), source);

  const descM = html.match(/剧情简介<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/);
  const description = descM ? decodeHtmlEntities(descM[1].replace(/<[^>]+>/g, '')) : '';
  const types = vms4kMeta(html, '类型').split(/[,，/]/).map((s) => s.trim()).filter(Boolean);
  const region = vms4kMeta(html, '地区');
  const language = vms4kMeta(html, '语言');
  const director = vms4kMeta(html, '导演') || '未知';
  const actors = vms4kMeta(html, '主演').split(/[,，/、]/).map((s) => s.trim()).filter(Boolean).map((name) => ({ name, searchUrl: '' }));
  const yearM = html.match(/上映<\/div>\s*<div class="col-span-2 text-gray-300">(\d{4})/)
    || html.match(/<span class="text-gray-400">(\d{4})<\/span>/)
    || html.match(/(19|20)\d{2}/);
  let year = yearM && yearM[1] ? yearM[1] : (html.match(/\b(19|20)\d{2}\b/) || ['', ''])[0];
  const epCountM = html.match(/更新至(\d+)集/) || html.match(/episodeCount:\s*(\d+)/);
  const status = epCountM ? (html.match(/更新至(\d+)集/) ? `更新至${epCountM[1]}集` : `全${epCountM[1]}集`) : '';

  const lineNames = Array.from(html.matchAll(/lineName:\s*'([^']+)'/g)).map((m) => m[1]);
  const groups = new Map<string, { name: string; episodes: Episode[] }>();
  $('a[href*="/play/"]').each((_: number, a: any) => {
    const href = a.attr('href') || '';
    if (!/\/play\//.test(href)) return;
    const line = a.attr('data-line') || '1';
    const ep = parseInt(a.attr('data-episode') || '', 10);
    const dataid = a.attr('dataid') || '';
    if (!ep || !dataid) return;
    if (!groups.has(line)) {
      const lineIdx = parseInt(line, 10) - 1;
      groups.set(line, { name: (lineNames[lineIdx] || `线路${line}`).trim(), episodes: [] });
    }
    const g = groups.get(line)!;
      if (!g.episodes.some((e) => e.index === ep)) {
        g.episodes.push({ index: ep, title: decodeHtmlEntities(a.text()) || `第${ep}集`, playerUrl: absoluteUrl(decodeHtmlEntities(href), source), dataid });
      }
  });
  const playlists: Playlist[] = Array.from(groups.entries()).map(([id, g]) => {
    g.episodes.sort((a, b) => a.index - b.index);
    return { id, name: g.name, episodes: g.episodes };
  });

  return {
    id: animeId,
    title,
    cover,
    language,
    year,
    episodeText: status,
    category: types[0] || '',
    types,
    region,
    status,
    director,
    actors,
    updateDate: '',
    description,
    playlists,
  };
}

function isFulfilled<T>(r: PromiseSettledResult<T>): r is PromiseFulfilledResult<T> {
  return r.status === 'fulfilled';
}

interface AnimeHomeSections {
  today: VideoItem[];
  categories: Map<string, VideoItem[]>;
}

/** 动漫源首页按栏目分块解析：今日更新 + 各分类，保证标签和内容一一对应。 */
function extractAnimeHomeSections(html: string, source: Source): AnimeHomeSections | null {
  if (source.group !== 'anime') return null;
  const headings: { id: string; name: string; pos: number }[] = [];
  const re = /<h3>\s*<a[^>]+href="\/show\/(\d+)[^"]*"[^>]*>([^<]+)<\/a>\s*<\/h3>|<a class="more1 pull-right"[^>]*>今日更新/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    headings.push(m[1]
      ? { id: m[1], name: (m[2] || '').trim(), pos: m.index }
      : { id: 'today', name: '今日更新', pos: m.index });
  }
  if (headings.length < 2) return null;
  headings.sort((a, b) => a.pos - b.pos);
  const sections: AnimeHomeSections = { today: [], categories: new Map() };
  for (let i = 0; i < headings.length; i++) {
    const end = i + 1 < headings.length ? headings[i + 1].pos : html.length;
    const sliceHtml = html.slice(headings[i].pos, end);
    const $slice = parseHTML(sliceHtml);
    const items = parseVideoItems($slice, source);
    if (headings[i].id === 'today') sections.today = items;
    else if (items.length > 0) sections.categories.set(headings[i].id, items);
  }
  if (sections.categories.size === 0) return null;
  return sections;
}

function buildSectionHomeData(sections: AnimeHomeSections, allVideos: VideoItem[], dayHot: VideoItem[], source: Source): HomeData {
  let banners = dayHot.length >= 3 ? dayHot : [];
  if (banners.length === 0) banners = allVideos.slice(0, 6);
  const categories = source.homeCategories
    .map((c) => {
      const list = (sections.categories.get(c.id) || []).slice(0, 18).map((v) => ({ ...v, category: c.name }));
      return { ...c, list };
    })
    .filter((c) => c.list.length > 0);
  // 今日更新列表由站点 JS 填充，服务端 HTML 为空时用各栏目最新内容合成
  let today = sections.today;
  if (today.length === 0) {
    const seen = new Set<string>();
    today = categories.flatMap((c) => c.list).filter((v) => {
      if (seen.has(v.id)) return false;
      seen.add(v.id);
      return true;
    }).slice(0, 24);
  }
  return { todayUpdates: today.slice(0, 30), categories, banners: banners.length > 0 ? banners.slice(0, 6) : allVideos.slice(0, 6) };
}
export async function fetchHome(sourceId?: string): Promise<HomeData> {
  const source = getSourceById(sourceId);

  // CMS 采集站：全部走本地 Express 聚合，无 HTML 解析
  if (source.group === 'cms') {
    const key = getCmsSourceKey();
    console.log('[Ablaze] CMS home:', key);
    const data = await cms.fetchCmsHome(key);
    return {
      todayUpdates: data.todayUpdates,
      categories: data.categories,
      banners: data.banners,
    };
  }

  try {
    console.log('[Ablaze] Fetching home page:', source.base);

    const dayHot = await fetchDayHot(source);
    if (source.group === 'movie') {
      // 分类失败时不再整页兜底，避免短剧/解说被错误标成电影/综艺
      return await buildMovieHomeData(source, dayHot);
    }
    const html = await fetchHTML(source.homePath || '/', source.id);
    console.log('[Ablaze] Home HTML received, length:', html.length);
    const $ = parseHTML(html);
    const allVideos = parseVideoItems($, source);
    console.log('[Ablaze] Parsed videos:', allVideos.length);
    const sections = extractAnimeHomeSections(html, source);
    if (sections) {
      return buildSectionHomeData(sections, filterMovieItems(allVideos), filterMovieItems(dayHot), source);
    }
    return buildHomeData($, filterMovieItems(allVideos), filterMovieItems(dayHot), source);
  } catch (e: any) {
    console.error('[Ablaze] fetchHome error:', e.message);
    throw e;
  }
}

/** 抓取今日热播榜单作为 Banner（仅部分源提供） */
export async function fetchDayHot(source: Source): Promise<VideoItem[]> {
  if (!source.hotPath) return [];
  try {
    const html = await fetchHTML(source.hotPath, source.id);
    const $ = parseHTML(html);
    return parseVideoItems($, source).slice(0, 8);
  } catch {
    return [];
  }
}

async function buildMovieHomeData(source: Source, dayHot: VideoItem[]): Promise<HomeData> {
  const settled = await Promise.allSettled(
    source.homeCategories.map(async (c) => {
      const html = await fetchHTML(source.categoryPath(c.id, 1), source.id);
      const $ = parseHTML(html);
      const list = isVms4k(source)
        ? filterMovieItems(parseVms4kItems($, source))
        : filterMovieItems(parseVideoItems($, source, movieCategoryScope($)));
      return { ...c, list: list.slice(0, 18).map((v) => ({ ...v, category: c.name })) };
    })
  );
  const categories = settled.filter(isFulfilled).map((r) => r.value);
  if (categories.length === 0) throw new Error('影视分类加载失败');
  const cleanDayHot = filterMovieItems(dayHot);
  const fallbackBanners = filterMovieItems(categories.flatMap((c) => c.list));
  return {
    todayUpdates: [],
    categories,
    banners: cleanDayHot.length >= 3 ? cleanDayHot.slice(0, 6) : fallbackBanners.slice(0, 6),
  };
}

function buildHomeData($: any, allVideos: VideoItem[], dayHot: VideoItem[], source: Source): HomeData {


  let banners = dayHot.length >= 3 ? dayHot : [];

  // 终极兜底（动漫站无数据时给固定推荐；影视站用首页列表）
  if (banners.length === 0 && source.group === 'anime') {
    banners.push(
      { id: '7c1fbc4601df3fbae1a8d266', title: '仙逆', cover: 'https://as.cfhls.top/upload/vod/20230921-1/b255306f354aa3f0f7aa6a74e2f665ec.jpg', language: '国语', year: '2023', episodeText: '152集', category: '国漫' },
      { id: '0b55d3b761fadc1992291e4c', title: '斗破苍穹 年番', cover: 'https://as.cfhls.top/upload/vod/20230723-2/45bfd99fee7b41ad78569b7ea957306e.jpg', language: '国语', year: '2023', episodeText: '连载中', category: '国漫' },
      { id: 'd2b8f94109beb259ca7a5a66', title: '葬送的芙莉莲第二季', cover: 'https://as.cfhls.top/upload/vod/20260610-1/9fdc2a930834c07b61d5e87a36deb27c.webp', language: '日语', year: '2025', episodeText: '连载中', category: '日漫' },
    );
  }
  if (banners.length === 0) banners = allVideos.slice(0, 6);

  const cats = source.homeCategories;
  const categories = cats.map((c, i) => {
    const chunk = Math.max(6, Math.floor(allVideos.length / Math.max(1, cats.length)));
    const list = allVideos.slice(i * chunk, (i + 1) * chunk).map(v => ({ ...v, category: c.name }));
    return { ...c, list };
  });

  return { todayUpdates: allVideos.slice(0, 30), categories, banners: banners.length > 0 ? banners.slice(0, 6) : allVideos.slice(0, 6) };
}

export async function fetchCategory(categoryId: string, page = 1, sourceId?: string): Promise<CategoryListData> {
  const source = getSourceById(sourceId);
  if (source.group === 'cms') {
    const data = await cms.fetchCmsCategory(getCmsSourceKey(), categoryId, page);
    return { list: data.list, page: data.page, totalPage: data.totalPage, categoryId };
  }
  const path = source.categoryPath(categoryId, page);
  const html = await fetchHTML(path, sourceId);
  const $ = parseHTML(html);
  const list = isVms4k(source)
    ? filterMovieItems(parseVms4kItems($, source))
    : source.group === 'movie'
    ? filterMovieItems(parseVideoItems($, source, movieCategoryScope($)))
    : parseVideoItems($, source);
  return { list, page, totalPage: 1, categoryId };
}

export async function fetchSearch(keyword: string, page = 1, sourceId?: string): Promise<{ list: VideoItem[]; totalPage: number }> {
  const source = getSourceById(sourceId);

  // CMS 聚合搜索：多源并行 + 同名合并，结果里带 sources 候选
  if (source.group === 'cms') {
    const data = await cms.fetchCmsSearch(keyword, page);
    return { list: data.list as unknown as VideoItem[], totalPage: page < 20 ? page + 1 : page };
  }

  if (source.needsVerify) await bypassAntiBotSearch(sourceId);

  // 影视站优先走 maccms ajax suggest（返回 JSON，最稳）
  if (!isVms4k(source) && source.suggestSearch) {
    try {
      const raw = await fetchJSON(source.suggestSearch(keyword), sourceId);
      const arr = raw?.list || [];
      if (Array.isArray(arr) && arr.length > 0) {
        const list = arr
          .map((it: any) => ({
            id: String(it.id || it.vod_id || ''),
            title: String(it.name || it.vod_name || '').trim(),
            cover: absoluteUrl(normalizeUrl(String(it.pic || '')), source),
            language: '',
            year: '',
            episodeText: '',
            category: '',
          }))
          .filter(v => v.id && v.title && (source.group !== 'movie' || !isUnwantedMovieTitle(v.title)));
        if (list.length > 0) return { list, totalPage: 1 };
      }
    } catch {}
  }

  for (const path of source.searchPaths(keyword)) {
    try {
      const html = await fetchHTML(path, sourceId);
      if (html.includes('系统安全验证') || html.includes('安全验证')) continue;
      const $ = parseHTML(html);
      const list = isVms4k(source)
        ? filterMovieItems(parseVms4kItems($, source))
        : source.group === 'movie'
        ? filterMovieItems(parseVideoItems($, source, movieCategoryScope($)))
        : parseVideoItems($, source);
      if (list.length > 0) return { list, totalPage: 1 };
    } catch {}
  }

  throw new Error('搜索失败，请稍后重试');
}

/** 客户端反机器人验证（复现 acgkkkk.com 的 refresh() 函数） */
async function bypassAntiBotSearch(sourceId?: string) {
  const source = getSourceById(sourceId);
  const VERIFY_KEY = new Uint8Array([0x4e, 0x3f, 0xa9, 0xc2, 0x12, 0x7d, 0x88, 0xef, 0x55, 0xaa, 0x0b, 0xcd, 0xde, 0xad, 0xbe, 0xef]);
  const timestamp = Date.now().toString();
  const encoded = new TextEncoder().encode(timestamp);
  let result = '';
  for (let i = 0; i < encoded.length; i++) {
    result += String.fromCharCode(encoded[i] ^ VERIFY_KEY[i % VERIFY_KEY.length]);
  }
  const token = btoa(result);

  const site = getSiteBase(source.id);
  const verifyUrl = isDev
    ? `/proxy-${source.id}/index.php/ajax/verify_check?type=search`
    : `${site}/index.php/ajax/verify_check?type=search`;

  try {
    await fetch(verifyUrl, {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Referer': site + '/',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: 'i=' + encodeURIComponent(token),
    });
  } catch {}
}

export async function fetchDetail(animeId: string, sourceId?: string): Promise<VideoDetail | null> {
  const source = getSourceById(sourceId);

  if (source.group === 'cms') {
    const raw = await cms.fetchCmsDetail(animeId);
    return cms.toAblazeDetail(raw);
  }

  const html = await fetchHTML(source.detailPath(animeId), sourceId);
  const $ = parseHTML(html);

  if (isVms4k(source)) return parseVms4kDetail(html, animeId, source);

  // 详情页第一个 h1 通常是站点 logo（口袋模板），必须跳过，优先取正文标题
  let title = $('h1.title, .tit h1, h1.clearfix').first()?.text() || '';
  if (!title) {
    $('h1').each((_: number, el: any) => {
      if (title) return;
      const t = el.text() || '';
      if (t && !t.includes('西瓜影院') && t.length < 60) title = t;
    });
  }
  if (!title) { const t = $('title').text(); title = t.split(/[-_|《》]/)[0].trim(); }

  let cover = '';
  if (source.group === 'movie') {
    cover = $('.poster_placeholder img').first()?.attr('src') || $('.poster_placeholder img').first()?.attr('data-src') || '';
  }
  if (!cover) {
    cover = $('[data-original]').first()?.attr('data-original') ||
      $('img[data-src*="upload"], img[data-src*="doubanio"]').first()?.attr('data-src') ||
      $('img[src*="upload"], img[src*="doubanio"], img[src*="img.php"]').first()?.attr('src') || '';
  }

  let region = '', year = '', status = '', language = '', director = '未知', updateDate = '';
  const types: string[] = [];
  const actors: { name: string; searchUrl: string }[] = [];
  let description = $('.detail-sketch').first()?.text() || $('.detail-content').first()?.text() || '';

  const applyInfoLine = (raw: string) => {
    const t = raw.replace(/[📅🌍🎭⏳🆙🍿🎬📖]/g, '').trim();
    if (!t) return;
    if (t.includes('类型') || t.includes('类别')) {
      const typeStr = t.replace(/^.*?(类型|类别)[：:]\s*/, '');
      if (typeStr && !typeStr.includes('主演') && !typeStr.includes('导演') && typeStr.length < 80) {
        typeStr.split(/[,，/]/).forEach((s: string) => { const ts = s.trim(); if (ts && !types.includes(ts)) types.push(ts); });
      }
    }
    const regionM = t.match(/地区[：:]\s*(\S+)/);
    if (regionM) region = regionM[1];
    const yearM = t.match(/年份[：:]\s*(\S+)/) || t.match(/上映年份[：:]\s*(\S+)/);
    if (yearM) year = yearM[1];
    const langM = t.match(/语言[：:]\s*(\S+)/);
    if (langM) language = langM[1];
    if (t.includes('状态') || t.includes('完结') || t.includes('连载')) {
      const sm = t.match(/状态[：:]\s*(\S+)/);
      if (sm) status = sm[1];
      else if (t.includes('已完结')) status = '已完结';
      else if (t.includes('连载')) status = '连载中';
    }
    const dm = t.match(/导演[：:]\s*([^\n]{1,40})/);
    if (dm && dm[1].trim()) director = dm[1].trim();
    const um = t.match(/更新[时间]?[：:]\s*(\S+)/);
    if (um) updateDate = um[1];
    if (t.includes('简介')) {
      const im = t.replace(/^.*?简介[：:]\s*/, '').trim();
      if (im && im.length > 3 && !description) description = im;
    }
    if (t.includes('主演') || t.includes('声优')) {
      const am = t.match(/主演[：:]\s*([^\n]{0,120})/);
      if (am) {
        am[1].split(/[,，、]/).forEach((s: string) => {
          const n = s.trim();
          if (n && !actors.some(a => a.name === n)) actors.push({ name: n, searchUrl: '' });
        });
      }
    }
  };

  $('p.data').each((_: number, el: any) => {
    const t = el.text() || '';
    if (t.startsWith('类型') || t.startsWith('地区') || t.startsWith('年份') || t.startsWith('状态') || t.startsWith('语言')) applyInfoLine(t);
  });
  $('li').each((_: number, el: any) => {
    const t = el.text() || '';
    if (/类型|年份|地区|导演|主演|简介|更新|状态/.test(t) && t.length < 240) applyInfoLine(t);
  });
  $('p').each((_: number, el: any) => {
    const t = el.text() || '';
    if (!description && t.includes('简介') && t.length < 400) applyInfoLine(t);
  });

  if (!description) description = $('.infor_intro').first()?.text() || $('[itemprop="description"]').first()?.text() || '';

  // 声优链接（动漫模板）
  $('p.data').each((_: number, el: any) => {
    const t = el.text() || '';
    if (t.startsWith('声优')) {
      el.find('a').each((__: number, a: any) => {
        const at = a.text();
        if (at) actors.push({ name: at, searchUrl: a.attr('href') || '' });
      });
    }
  });

  const playlists: Playlist[] = [];
  // 动漫模板：#playlist1..10
  for (let i = 1; i <= 10; i++) {
    const panel = $(`#playlist${i}`);
    if (!panel.first()) continue;
    const tabName = $(`[href="#playlist${i}"]`).first()?.text() || `线路${i}`;
    const eps: Episode[] = [];
    const links = panel.find('.play-list-content-item a[href*="/play/"]');
    if (links && typeof links.each === 'function') {
      links.each((_: number, a: any) => {
        const et = a.text();
        const href = a.attr('href') || '';
        const em = href.match(/\/play\/\d+\/(\d+)\.html$/);
        eps.push({ index: em ? parseInt(em[1]) : eps.length + 1, title: et });
      });
    }
    if (eps.length > 0) playlists.push({ id: String(i), name: tabName, episodes: eps });
  }

  // 影视模板：/p/{id}-{sid}-{nid}.html
  if (playlists.length === 0) {
    const groups = new Map<string, { name: string; episodes: Episode[] }>();
    $('a[href]').each((_: number, a: any) => {
      const href = a.attr('href') || '';
      const info = playInfoFromHref(href, source);
      if (!info) return;
      if (!groups.has(info.playlistId)) groups.set(info.playlistId, { name: '', episodes: [] });
      const g = groups.get(info.playlistId)!;
      if (!g.episodes.some(e => e.index === info.episode)) {
        g.episodes.push({ index: info.episode, title: a.text() || `第${info.episode}集` });
      }
    });
    if (groups.size > 0) {
      const tab = $('#playNumTab a, .play_source_tab a').first();
      const tabName = tab && tab.length > 0 ? tab.text() : '';
      groups.forEach((g, sid) => {
        g.name = tabName || g.name || `线路${sid}`;
        g.episodes.sort((a, b) => a.index - b.index);
        playlists.push({ id: sid, name: g.name, episodes: g.episodes });
      });
    }
  }

  return {
    id: animeId,
    title,
    cover: absoluteUrl(cover.startsWith('mac://') ? cover.replace('mac://', 'https://') : cover, source),
    language,
    year,
    episodeText: status,
    category: types[0] || '',
    types,
    region,
    status,
    director,
    actors,
    updateDate,
    description,
    playlists,
  };
}

export async function fetchPlayUrl(animeId: string, playlistId: string, episode: number, sourceId?: string): Promise<PlayUrl | null> {
  const source = getSourceById(sourceId);
  if (isVms4k(source)) return null;

  if (source.group === 'cms') {
    try {
      const p = await cms.fetchCmsPlay(animeId, playlistId, episode);
      return {
        animeId,
        playlistId,
        episode,
        playUrl: p.directUrl,
        format: p.format,
        title: p.title || '',
        episodeTitle: p.episodeTitle || '',
      };
    } catch (e) {
      console.error('[Ablaze] cms play failed', e);
      return null;
    }
  }

  const html = await fetchHTML(source.playPath(animeId, playlistId, episode), sourceId);

  const scriptIdx = html.indexOf('player_aaaa=');
  if (scriptIdx === -1) return null;
  const jsonStr = extractBalancedJSON(html, scriptIdx + 'player_aaaa='.length);
  if (!jsonStr) return null;
  try {
    const data = JSON.parse(jsonStr);
    const rawUrl = (data.url || data.src || '') as string;
    const u = rawUrl.replace(/%u([0-9a-fA-F]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
    let url = u;
    if (u.includes('%')) { try { url = decodeURIComponent(u); } catch {} }
    return { animeId, playlistId, episode, playUrl: url, format: url.includes('.m3u8') ? 'm3u8' : 'mp4', title: '', episodeTitle: '' };
  } catch {
    return null;
  }
}

/**
 * 构建"纯净播放页" URL（只含 v2player 播放器）。
 * 影视源无 dmid 时抛错，调用方会继续尝试其他可用线路。
 */
export async function fetchCleanPlayerUrl(animeId: string, playlistId: string, episode: number, sourceId?: string): Promise<string> {
  const source = getSourceById(sourceId);
  if (isVms4k(source)) {
    return `${source.base}${source.playPath(animeId, playlistId, episode)}`;
  }
  if (source.group === 'cms') {
    const p = await cms.fetchCmsPlay(animeId, playlistId, episode);
    return p.playUrl;
  }
  const html = await fetchHTML(source.playPath(animeId, playlistId, episode), sourceId);

  const dm = html.match(/"dmid"\s*:\s*"(\d+)"/);
  if (!dm) {
    // 影视模板没有 v2player 的 dmid，直接回退到站点播放页，由站点播放器处理。
    if (source.group === 'movie') {
      return `${source.base}${source.playPath(animeId, playlistId, episode)}`;
    }
    throw new Error('未找到 dmid');
  }

  const scriptIdx = html.indexOf('player_aaaa=');
  if (scriptIdx === -1) throw new Error('未找到 player_aaaa');
  const jsonStr = extractBalancedJSON(html, scriptIdx + 'player_aaaa='.length);
  if (!jsonStr) throw new Error('player_aaaa 解析失败');
  const data = JSON.parse(jsonStr);

  const rawUrl = (data.url || data.src || '') as string;
  const url = rawUrl.replace(/%u([0-9a-fA-F]{4})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
  let decodedUrl = url;
  if (url.includes('%')) { try { decodedUrl = decodeURIComponent(url); } catch {} }

  const next = (data.link_next || '') as string;
  const name = (data.vod_data?.vod_name || '') as string;
  const nid = (data.nid != null ? String(data.nid) : String(episode || 1)) as string;
  const picM = html.match(/"vod_pic"\s*:\s*"([^"]+)"/);
  const pic = picM ? picM[1] : '';

  return `https://art.v2player.top:8989/player/?url=${encodeURIComponent(decodedUrl)}&dmid=${encodeURIComponent(dm[1])}&next=${encodeURIComponent(next)}&name=${encodeURIComponent(name)}&nid=${nid}&ph=https://as.cfhls.top/&h=${encodeURIComponent(getSiteBase(source.id))}&pic=${encodeURIComponent(pic)}`;
}

/** 从字符串中提取平衡的 JSON 对象（括号计数法） */
function extractBalancedJSON(str: string, start: number): string | null {
  let depth = 0, inString = false, escaped = false;
  let jsonStart = -1;
  for (let i = start; i < str.length; i++) {
    const ch = str[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{') { if (depth === 0) jsonStart = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && jsonStart >= 0) return str.substring(jsonStart, i + 1);
    }
  }
  return null;
}
