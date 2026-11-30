// 共享类型定义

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
}

export interface PlayUrl {
  animeId: string;
  playlistId: string;
  episode: number;
  playUrl: string;
  format: 'm3u8' | 'mp4' | 'iframe';
  title: string;
  episodeTitle: string;
  webPlayerUrl?: string;  // 源站播放页 URL，可用 iframe 嵌入直接播放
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
