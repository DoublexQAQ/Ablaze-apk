// Apple CMS（苹果CMS）采集接口的数据形态
// 与 LibreTV 的 SourceConfig / SearchResultItem / VideoDetail 对齐

export interface CmsSource {
  key: string;
  name: string;
  /** 采集接口根地址，形如 https://x.com/api.php/provide/vod */
  api: string;
  /** 站点根，用于 Referer / 详情页兜底 */
  site?: string;
  /** 归到哪一栏：movie=影视 tv=剧集 anime=动漫 variety=综艺 */
  group: 'movie' | 'tv' | 'anime' | 'variety';
  /** 是否成人源，默认否 */
  adult?: boolean;
  /** 静态优先级，越大越靠前（健康度会在此基础上调整） */
  priority?: number;
  /** 实测分片不可用，降为备用，排序沉底但仍参与搜索 */
  deprioritized?: boolean;
}

export interface CmsClass {
  type_id: number;
  type_pid: number;
  type_name: string;
  type_en?: string;
}

export interface CmsVod {
  vod_id: number;
  vod_name: string;
  type_id: number;
  type_name: string;
  vod_pic: string;
  vod_year: string;
  vod_area: string;
  vod_lang: string;
  vod_remarks: string;
  vod_time: string;
  vod_actor: string;
  vod_director: string;
  vod_content: string;
  vod_play_from: string;
  vod_play_url: string;
}

export interface CmsListResponse {
  code?: number;
  msg?: string;
  page?: number;
  pagecount?: number;
  total?: number;
  list?: CmsVod[] | null;
  class?: CmsClass[];
}

export interface CmsEpisode {
  index: number;
  title: string;
  url: string;
}

export interface CmsPlaylist {
  id: string;
  name: string;
  episodes: CmsEpisode[];
}
