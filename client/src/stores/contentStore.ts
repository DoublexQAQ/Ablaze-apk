import { create } from 'zustand';
import type { HomeData, VideoItem, CategoryListData } from '../types';
import { api } from '../utils/api';
import { getSource } from '../utils/sources';

interface HomeStore {
  homeData: HomeData | null;
  homeSourceId: string | null;
  loading: boolean;
  loadingSourceId: string | null;
  error: string | null;
  cache: Record<string, HomeData>;
  fetchHome: (sourceId?: string, forceRefresh?: boolean) => Promise<void>;
}

export const useHomeStore = create<HomeStore>((set, get) => ({
  homeData: null,
  homeSourceId: null,
  loading: false,
  loadingSourceId: null,
  error: null,
  cache: {},
  fetchHome: async (sourceId, forceRefresh = false) => {
    const sid = sourceId || getSource().id;
    const cached = get().cache[sid];
    if (cached && !forceRefresh) {
      set({ homeData: cached, homeSourceId: sid, loading: false, loadingSourceId: null, error: null });
      return;
    }
    if (get().loading && get().loadingSourceId === sid) return;
    set({ loading: true, loadingSourceId: sid, error: null, homeSourceId: sid, homeData: cached || null });
    try {
      const data = await api.getHome(sid);
      set((state) => {
        const next: Partial<HomeStore> = { cache: { ...state.cache, [sid]: data } };
        if (state.loadingSourceId === sid) {
          next.homeData = data;
          next.loading = false;
          next.loadingSourceId = null;
        }
        return next;
      });
    } catch (err: any) {
      set((state) => {
        const next: Partial<HomeStore> = { error: err.message };
        if (state.loadingSourceId === sid) {
          next.loading = false;
          next.loadingSourceId = null;
        }
        return next;
      });
    }
  },
}));

interface CategoryStore {
  lists: Record<string, { list: VideoItem[]; page: number; totalPage: number; at: number }>;
  loading: boolean;
  error: string | null;
  fetchCategory: (categoryId: string, sourceId: string, page?: number) => Promise<void>;
  loadMore: (categoryId: string, sourceId: string) => Promise<void>;
}

/** 分类列表新鲜期：5 分钟内重复进入不重拉，避免「返回就刷」的卡顿 */
const CATEGORY_TTL = 5 * 60_000;

export const useCategoryStore = create<CategoryStore>((set, get) => ({
  lists: {},
  loading: false,
  error: null,
  fetchCategory: async (categoryId, sourceId, page = 1) => {
    const key = `${sourceId}:${categoryId}`;

    // 第一页且缓存新鲜 → 直接复用，不发请求、不闪骨架
    if (page === 1) {
      const hit = get().lists[key];
      if (hit && hit.list.length > 0 && Date.now() - hit.at < CATEGORY_TTL) {
        return;
      }
    }

    set({ loading: true, error: null });
    try {
      const data: CategoryListData = await api.getCategory(categoryId, page, sourceId);
      set((state) => ({
        lists: {
          ...state.lists,
          [key]: {
            list: page === 1 ? data.list : [...(state.lists[key]?.list || []), ...data.list],
            page: data.page,
            totalPage: data.totalPage,
            at: Date.now(),
          },
        },
        loading: false,
      }));
    } catch (err: any) {
      set({ loading: false, error: err.message });
    }
  },
  loadMore: async (categoryId, sourceId) => {
    const state = get();
    const key = `${sourceId}:${categoryId}`;
    const current = state.lists[key];
    if (!current || current.page >= current.totalPage) return;
    await get().fetchCategory(categoryId, sourceId, current.page + 1);
  },
}));

interface SearchStore {
  results: VideoItem[];
  keyword: string;
  sourceId: string | null;
  page: number;
  totalPage: number;
  loading: boolean;
  error: string | null;
  search: (keyword: string, sourceId: string, page?: number) => Promise<void>;
  loadMore: () => Promise<void>;
  clearResults: () => void;
}

export const useSearchStore = create<SearchStore>((set, get) => ({
  results: [],
  keyword: '',
  sourceId: null,
  page: 1,
  totalPage: 1,
  loading: false,
  error: null,
  search: async (keyword, sourceId, page = 1) => {
    set({ loading: true, keyword, sourceId, error: null });
    try {
      const data = await api.search(keyword, page, sourceId);
      set({
        results: page === 1 ? data.list : [...get().results, ...data.list],
        page: data.totalPage > 0 ? page : 1,
        totalPage: data.totalPage,
        loading: false,
      });
    } catch (err: any) {
      // 服务端搜索失败，尝试从本地缓存搜索
      const homeData = useHomeStore.getState().homeData;
      const homeSource = useHomeStore.getState().homeSourceId;
      if (homeData && homeSource === sourceId) {
        const allVideos = [
          ...homeData.todayUpdates,
          ...homeData.categories.flatMap(c => c.list),
        ];
        const kw = keyword.toLowerCase();
        const filtered = allVideos.filter(v =>
          v.title.toLowerCase().includes(kw)
        );
        const seen = new Set<string>();
        const unique = filtered.filter(v => {
          if (seen.has(v.id)) return false;
          seen.add(v.id);
          return true;
        });
        set({
          results: unique,
          totalPage: 1,
          loading: false,
          error: unique.length === 0 ? '未找到相关内容（本地搜索）' : null,
        });
      } else {
        set({ loading: false, error: '搜索失败，请稍后重试' });
      }
    }
  },
  loadMore: async () => {
    const state = get();
    if (state.page >= state.totalPage) return;
    await get().search(state.keyword, state.sourceId || '', state.page + 1);
  },
  clearResults: () => set({ results: [], keyword: '', sourceId: null, page: 1, totalPage: 1, loading: false, error: null }),
}));
