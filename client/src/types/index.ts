// 前端共享类型

export interface VideoItem {
  id: string;
  title: string;
  cover: string;
  language: string;
  year: string;
  episodeText: string;
  category: string;
}

export interface VideoDetail extends VideoItem {
  types: string[];
  region: string;
  status: string;
  director: string;
  actors: { name: string; searchUrl: string }[];
  updateDate: string;
  description: string;
  playlists: Playlist[];
}

export interface Playlist {
  id: string;
  name: string;
  episodes: Episode[];
}

  export interface Episode {
    index: number;
    title: string;
    playerUrl?: string;
    dataid?: string;
    /** CMS 源：该集直链（服务端已给过代理地址时这里是原始 m3u8） */
    url?: string;
  }

export interface PlayUrl {
  animeId: string;
  playlistId: string;
  episode: number;
  playUrl: string;
  format: 'm3u8' | 'mp4' | 'iframe';
  title: string;
  episodeTitle: string;
  webPlayerUrl?: string;
}

export interface ApiResponse<T> {
  code: number;
  data: T;
  message?: string;
}

export interface CategoryListData {
  list: VideoItem[];
  page: number;
  totalPage: number;
  categoryId: string;
}

export interface HomeData {
  todayUpdates: VideoItem[];
  categories: {
    id: string;
    name: string;
    list: VideoItem[];
  }[];
  banners: VideoItem[];
}

// 本地存储类型
export interface PlayProgress {
  animeId: string;
  playlistId: string;
  episode: number;
  currentTime: number;
  duration: number;
  updatedAt: number;
  title: string;
  episodeTitle: string;
  cover: string;
  source?: string; // 记录来源数据源，换源后也能用原源播放
  /** 该线路总集数，用于判断是否有下一集 */
  totalEpisodes?: number;
  /** 片名对应的总集数（跨线路），用于列表展示 */
  episodeCount?: number;
}

export interface WatchHistory {
  animeId: string;
  title: string;
  cover: string;
  lastPlaylistId: string;
  lastEpisode: number;
  lastEpisodeTitle: string;
  watchedAt: number;
  progress: number;
  source?: string; // 记录来源数据源，换源后也能用原源播放
  /** 看到第几秒（列表直接展示，省一次读取） */
  currentTime?: number;
  /** 该集总时长（秒） */
  duration?: number;
  /** 该线路总集数 */
  totalEpisodes?: number;
}

export interface Favorite {
  animeId: string;
  title: string;
  cover: string;
  addedAt: number;
  source?: string; // 记录来源数据源
}
