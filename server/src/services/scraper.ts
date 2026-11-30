import { fetcher } from '../utils/fetcher.js';
import { getCache, setCache } from '../utils/cache.js';
import {
  parseHomePage,
  parseCategoryList,
  parseSearchResults,
  parseDetailFixed,
  parsePlayUrl,
} from '../utils/parser.js';
import type {
  HomeData,
  CategoryListData,
  VideoItem,
  VideoDetail,
  PlayUrl,
} from '../types.js';

const BASE = 'https://www.acgkkkk.com';

// 预热标记：是否已访问过首页建立会话
let sessionWarmed = false;

async function warmupSession(): Promise<void> {
  if (sessionWarmed) return;
  try {
    // 访问首页获取 Cookie 建立会话
    await fetcher('/');
    sessionWarmed = true;
    console.log('Session warmed up');
  } catch {
    // 忽略预热失败
  }
}

export async function getHomeData(): Promise<HomeData> {
  const cacheKey = 'home';
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const html = await fetcher('/');
  sessionWarmed = true; // 首页请求成功后标记会话已建立
  const parsed = parseHomePage(html);

  const data: HomeData = {
    todayUpdates: parsed.todayUpdates.slice(0, 30),
    categories: parsed.categories.slice(0, 6).map((cat) => ({
      ...cat,
      list: cat.list.slice(0, 12),
    })),
    banners: parsed.banners.slice(0, 6),
  };

  setCache(cacheKey, data);
  return data;
}

export async function getCategoryList(
  categoryId: string,
  page: number = 1
): Promise<CategoryListData> {
  const cacheKey = `category:${categoryId}:${page}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  // 正确的分类 URL 格式: /type/{id}.html (第1页), /type/{id}-{page}.html (第N页)
  const path = page === 1
    ? `/type/${categoryId}.html`
    : `/type/${categoryId}-${page}.html`;
  const html = await fetcher(path);
  const { list, totalPage } = parseCategoryList(html);

  const data: CategoryListData = {
    list,
    page,
    totalPage,
    categoryId,
  };

  setCache(cacheKey, data);
  return data;
}

export async function searchVideos(
  keyword: string,
  page: number = 1
): Promise<{ list: VideoItem[]; totalPage: number }> {
  const cacheKey = `search:${keyword}:${page}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  // 预热会话
  await warmupSession();

  // 使用路径内嵌关键词格式（与源站热门搜索链接一致）
  const path = `/search/${encodeURIComponent(keyword)}-------------.html`;
  const html = await fetcher(path);
  const result = parseSearchResults(html);

  setCache(cacheKey, result);
  return result;
}

export async function getDetail(animeId: string): Promise<VideoDetail | null> {
  const cacheKey = `detail:${animeId}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const path = `/anime/${animeId}.html`;
  const html = await fetcher(path);
  const detail = parseDetailFixed(html, path);

  if (detail) {
    detail.id = animeId;
    setCache(cacheKey, detail);
  }

  return detail;
}

export async function getPlayUrl(
  animeId: string,
  playlistId: string,
  episode: number
): Promise<PlayUrl | null> {
  const cacheKey = `play:${animeId}:${playlistId}:${episode}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  const path = `/anime/${animeId}/play/${playlistId}/${episode}.html`;
  const html = await fetcher(path);
  const playUrl = parsePlayUrl(html);

  if (playUrl) {
    playUrl.animeId = animeId;
    playUrl.playlistId = playlistId;
    playUrl.episode = episode;
    setCache(cacheKey, playUrl);
  }

  return playUrl;
}
