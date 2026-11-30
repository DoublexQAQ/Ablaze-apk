import { create } from 'zustand';
import type { WatchHistory, Favorite, PlayProgress } from '../types';
import {
  getWatchHistory,
  addWatchHistory,
  removeWatchHistory,
  clearWatchHistory,
  getFavorites,
  addFavorite,
  removeFavorite,
  isFavorite,
  getSearchHistory,
  addSearchHistory,
  clearSearchHistory,
  saveProgress,
  getProgress,
  getAnimeProgresses,
  clearAllCache,
} from '../utils/storage';
import { backupDebounced } from '../utils/persist';

interface UserStore {
  history: WatchHistory[];
  favorites: Favorite[];
  searchHistory: string[];
  loadHistory: () => void;
  loadFavorites: () => void;
  loadSearchHistory: () => void;
  addToHistory: (item: WatchHistory) => void;
  removeFromHistory: (animeId: string) => void;
  clearAllHistory: () => void;
  toggleFavorite: (item: Favorite) => void;
  isFavorited: (animeId: string) => boolean;
  addSearch: (keyword: string) => void;
  clearSearch: () => void;
  saveProgress: (progress: PlayProgress) => void;
  getProgress: (animeId: string, playlistId: string, episode: number) => PlayProgress | null;
  getAnimeProgresses: (animeId: string) => PlayProgress[];
  clearCache: () => void;
}

export const useUserStore = create<UserStore>((set, get) => ({
  history: [],
  favorites: [],
  searchHistory: [],

  loadHistory: () => set({ history: getWatchHistory() }),
  loadFavorites: () => set({ favorites: getFavorites() }),
  loadSearchHistory: () => set({ searchHistory: getSearchHistory() }),

  addToHistory: (item) => {
    addWatchHistory(item);
    set({ history: getWatchHistory() });
    backupDebounced();
  },
  removeFromHistory: (animeId) => {
    removeWatchHistory(animeId);
    set({ history: getWatchHistory() });
    backupDebounced();
  },
  clearAllHistory: () => {
    clearWatchHistory();
    set({ history: [] });
    backupDebounced();
  },

  toggleFavorite: (item) => {
    if (isFavorite(item.animeId)) {
      removeFavorite(item.animeId);
    } else {
      addFavorite(item);
    }
    set({ favorites: getFavorites() });
    backupDebounced();
  },
  isFavorited: (animeId) => isFavorite(animeId),

  addSearch: (keyword) => {
    addSearchHistory(keyword);
    set({ searchHistory: getSearchHistory() });
    backupDebounced();
  },
  clearSearch: () => {
    clearSearchHistory();
    set({ searchHistory: [] });
    backupDebounced();
  },

  saveProgress,
  getProgress,
  getAnimeProgresses,
  clearCache: () => {
    clearAllCache();
    // 清理后重新读取，观看记录/收藏/搜索历史仍保留
    set({ history: getWatchHistory(), favorites: getFavorites(), searchHistory: getSearchHistory() });
    console.log('[Ablaze] cache cleared, preserved', { history: getWatchHistory().length, favorites: getFavorites().length, searchHistory: getSearchHistory().length });
    backupDebounced();
  },
}));
// 暴露给原生播放器收藏桥（NativeBridge evaluateJavascript 直接调用）
if (typeof window !== "undefined") {
  (window as any).useUserStore = useUserStore;
}
