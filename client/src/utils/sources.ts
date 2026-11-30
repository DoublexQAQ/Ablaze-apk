// 数据源配置：动漫站为同一套 maccms + v2player 模板，仅域名不同；影视站为 4kvms 或 maccms 口袋模板
// cms = LibreTV 同款 Apple CMS 采集站，走本地 Express 聚合，直出 m3u8 直链
export type SourceGroup = 'anime' | 'movie' | 'cms';

export interface SourceCategory {
  id: string;
  name: string;
}

export interface Source {
  id: string;
  name: string;
  group: SourceGroup;
  base: string;
  homePath?: string;
  hotPath?: string;
  detailPath: (id: string) => string;
  playPath: (id: string, playlistId: string, episode: number) => string;
  categoryPath: (categoryId: string, page?: number) => string;
  searchPaths: (keyword: string) => string[];
  suggestSearch?: (keyword: string) => string;
  itemHrefRegex: RegExp;
  playHrefRegex: RegExp;
  needsVerify?: boolean;
  homeCategories: SourceCategory[];
  /** 该源没有可解析的直链，播放统一走网页 iframe */
  forceWeb?: boolean;
  /** cms 组：优先生效的 CMS 源 key（第一项作默认） */
  cmsKeys?: string[];
}

export const ANIME_CATEGORIES: SourceCategory[] = [
  { id: '1', name: '日漫' },
  { id: '2', name: '国漫' },
  { id: '5', name: '动画' },
  { id: '24', name: '剧场' },
  { id: '4', name: '特摄' },
  { id: '3', name: '美漫' },
];

export const MOVIE_CATEGORIES: SourceCategory[] = [
  { id: 'movie', name: '电影' },
  { id: 'tv', name: '电视剧' },
];

/** CMS 采集站的分类走 /api/cms/classes 动态拉，这里只留兜底 id（type_id） */
export const CMS_CATEGORIES: SourceCategory[] = [
  { id: '29', name: '国产动漫' },
  { id: '30', name: '日韩动漫' },
  { id: '13', name: '国产剧' },
  { id: '6', name: '动作片' },
  { id: '25', name: '大陆综艺' },
];

function animeDetailPath(id: string): string {
  return `/anime/${id}.html`;
}

function animePlayPath(id: string, playlistId: string, episode: number): string {
  return `/anime/${id}/play/${playlistId}/${episode}.html`;
}

function animeCategoryPath(categoryId: string, page = 1): string {
  return page > 1 ? `/type/${categoryId}-${page}.html` : `/type/${categoryId}.html`;
}

function animeSearchPaths(keyword: string): string[] {
  return [
    `/search/${encodeURIComponent(keyword)}-------------.html`,
    `/index.php/vod/search.html?wd=${encodeURIComponent(keyword)}`,
  ];
}

function kdyy8DetailPath(id: string): string {
  return `/v/${id}.html`;
}

function kdyy8PlayPath(id: string, playlistId: string, episode: number): string {
  return `/p/${id}-${playlistId}-${episode}.html`;
}

function kdyy8CategoryPath(categoryId: string, page = 1): string {
  return page > 1 ? `/kdyy8/${categoryId}-${page}.html` : `/kdyy8/${categoryId}.html`;
}

function kdyy8SearchPaths(keyword: string): string[] {
  return [
    `/index.php/vod/search.html?wd=${encodeURIComponent(keyword)}`,
    `/vodsearch/${encodeURIComponent(keyword)}-------------.html`,
  ];
}

function vms4kDetailPath(id: string): string {
  return `/play/${id}`;
}

function vms4kPlayPath(id: string, _playlistId: string, _episode: number): string {
  return `/play/${id}`;
}

function vms4kCategoryPath(categoryId: string, _page = 1): string {
  return categoryId === 'tv' ? '/tv' : '/movie';
}

function vms4kSearchPaths(keyword: string): string[] {
  return [`/search?q=${encodeURIComponent(keyword)}`];
}

function cmsDetailPath(id: string): string {
  return `/cms/detail/${id}`;
}

function cmsPlayPath(id: string, playlistId: string, episode: number): string {
  return `/cms/play/${id}/${playlistId}/${episode}`;
}

function cmsCategoryPath(categoryId: string, page = 1): string {
  return `/cms/category?type=${categoryId}&page=${page}`;
}

function cmsSearchPaths(keyword: string): string[] {
  return [`/cms/search?wd=${encodeURIComponent(keyword)}`];
}

export const CMS_SOURCES: Source[] = [
  {
    id: 'cms',
    name: '采集聚合 · LibreTV',
    group: 'cms',
    base: 'https://api.ffzyapi.com',
    detailPath: cmsDetailPath,
    playPath: cmsPlayPath,
    categoryPath: cmsCategoryPath,
    searchPaths: cmsSearchPaths,
    itemHrefRegex: /(\d+)/,
    playHrefRegex: /(\d+)/,
    homeCategories: CMS_CATEGORIES,
    cmsKeys: ['ffzy', 'wujin', 'bdzy', 'ffzy5'],
  },
];

export const SOURCES: Source[] = [
  ...CMS_SOURCES,
  {
    id: 'acgkkkk',
    name: '动漫源 · ACG',
    group: 'anime',
    base: 'https://www.acgkkkk.com',
    hotPath: '/dayhot',
    detailPath: animeDetailPath,
    playPath: animePlayPath,
    categoryPath: animeCategoryPath,
    searchPaths: animeSearchPaths,
    itemHrefRegex: /\/anime\/([A-Za-z0-9]+)/,
    playHrefRegex: /\/anime\/(?:[A-Za-z0-9]+)\/play\/(\d+)\/(\d+)\.html$/,
    needsVerify: true,
    homeCategories: ANIME_CATEGORIES,
  },
  {
    id: '699dm',
    name: '动漫源 · 699',
    group: 'anime',
    base: 'https://www.699dm.com',
    hotPath: '/dayhot',
    detailPath: animeDetailPath,
    playPath: animePlayPath,
    categoryPath: animeCategoryPath,
    searchPaths: animeSearchPaths,
    itemHrefRegex: /\/anime\/([A-Za-z0-9]+)/,
    playHrefRegex: /\/anime\/(?:[A-Za-z0-9]+)\/play\/(\d+)\/(\d+)\.html$/,
    needsVerify: true,
    homeCategories: ANIME_CATEGORIES,
  },
  {
    id: '233dm',
    name: '动漫源 · 233',
    group: 'anime',
    base: 'https://cn.233dm.com',
    hotPath: '/dayhot',
    detailPath: animeDetailPath,
    playPath: animePlayPath,
    categoryPath: animeCategoryPath,
    searchPaths: animeSearchPaths,
    itemHrefRegex: /\/anime\/([A-Za-z0-9]+)/,
    playHrefRegex: /\/anime\/(?:[A-Za-z0-9]+)\/play\/(\d+)\/(\d+)\.html$/,
    needsVerify: true,
    homeCategories: ANIME_CATEGORIES,
  },
  {
    id: 'age985',
    name: '动漫源 · Age',
    group: 'anime',
    base: 'https://www.age985.com',
    hotPath: '/dayhot',
    detailPath: animeDetailPath,
    playPath: animePlayPath,
    categoryPath: animeCategoryPath,
    searchPaths: animeSearchPaths,
    itemHrefRegex: /\/anime\/([A-Za-z0-9]+)/,
    playHrefRegex: /\/anime\/(?:[A-Za-z0-9]+)\/play\/(\d+)\/(\d+)\.html$/,
    needsVerify: true,
    homeCategories: ANIME_CATEGORIES,
  },
  {
    id: '4kvms',
    name: '影视源 · 4K',
    group: 'movie',
    base: 'https://www.4kvms.org',
    homePath: '/',
    detailPath: vms4kDetailPath,
    playPath: vms4kPlayPath,
    categoryPath: vms4kCategoryPath,
    searchPaths: vms4kSearchPaths,
    itemHrefRegex: /\/play\/([A-Za-z0-9]+)/,
    playHrefRegex: /\/play\/([A-Za-z0-9]+)/,
    homeCategories: MOVIE_CATEGORIES,
  },
  {
    id: 'kdyy8',
    name: '影视源 · 口袋',
    group: 'movie',
    base: 'https://www.kdyy8.com',
    detailPath: kdyy8DetailPath,
    playPath: kdyy8PlayPath,
    categoryPath: kdyy8CategoryPath,
    searchPaths: kdyy8SearchPaths,
    suggestSearch: (keyword: string) =>
      `/index.php/ajax/suggest?mid=1&wd=${encodeURIComponent(keyword)}`,
    itemHrefRegex: /\/v\/(\d+)/,
    playHrefRegex: /\/p\/(\d+)-(\d+)-(\d+)\.html/,
    homeCategories: MOVIE_CATEGORIES,
  },
];

const KEY = 'ablaze:source';

export function getSource(): Source {
  try {
    const id = localStorage.getItem(KEY) || 'acgkkkk';
    return (
      SOURCES.find((s) => s.id === id && s.group === 'anime') ||
      SOURCES.find((s) => s.group === 'anime')!
    );
  } catch {
    return SOURCES.find((s) => s.group === 'anime')!;
  }
}

/** 当前选中的 CMS 采集源 key（LibreTV 的"点播源"） */
const CMS_KEY = 'ablaze:cmsSource';

export function getCmsSourceKey(): string {
  try {
    return localStorage.getItem(CMS_KEY) || 'ffzy';
  } catch {
    return 'ffzy';
  }
}

export function isCms(sourceId?: string): boolean {
  if (!sourceId) return false;
  const s = SOURCES.find((x) => x.id === sourceId);
  return s?.group === 'cms';
}

export function getSiteBase(sourceId?: string): string {
  if (sourceId) {
    const s = SOURCES.find(x => x.id === sourceId);
    if (s) return s.base;
  }
  return getSource().base;
}

export function getSourceById(sourceId?: string): Source {
  if (sourceId) {
    const s = SOURCES.find(x => x.id === sourceId);
    if (s) return s;
  }
  return getSource();
}

/** 该源无法提供原生直链时，播放一律走网页 iframe */
export function shouldForceWeb(sourceId?: string): boolean {
  return getSourceById(sourceId).forceWeb === true;
}
