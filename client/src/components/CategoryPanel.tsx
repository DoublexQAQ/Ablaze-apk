import { useEffect, useRef, useCallback } from 'react';
import { useCategoryStore } from '../stores/contentStore';
import VideoCard from './VideoCard';
import { VideoGridSkeleton } from './VideoCardSkeleton';
import { ChevronLeft, RotateCw } from 'lucide-react';
import type { SourceCategory } from '../utils/sources';

interface Props {
  sourceId: string;
  categories: SourceCategory[];
  categoryId: string;
  onCategoryChange: (id: string) => void;
  onBack?: () => void;
}

export default function CategoryPanel({ sourceId, categories, categoryId, onCategoryChange, onBack }: Props) {
  const { lists, loading, error, fetchCategory, loadMore } = useCategoryStore();
  const observerRef = useRef<HTMLDivElement>(null);
  const key = `${sourceId}:${categoryId}`;
  const currentData = lists[key];

  useEffect(() => {
    // 缓存命中时 fetchCategory 内部会直接返回，不闪骨架
    if (!currentData || currentData.list.length === 0) {
      fetchCategory(categoryId, sourceId, 1);
    }
  }, [categoryId, sourceId, fetchCategory, currentData]);

  const handleObserver = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      const [entry] = entries;
      if (entry.isIntersecting && !loading) {
        loadMore(categoryId, sourceId);
      }
    },
    [loading, loadMore, categoryId, sourceId]
  );

  useEffect(() => {
    const observer = new IntersectionObserver(handleObserver, { rootMargin: '200px' });
    if (observerRef.current) observer.observe(observerRef.current);
    return () => observer.disconnect();
  }, [handleObserver]);

  return (
    <div>
      <div className="flex items-center gap-2 px-3 py-2">
        {onBack && (
          <button onClick={onBack} className="icon-btn flex-shrink-0">
            <ChevronLeft size={19} className="text-white" />
          </button>
        )}
        <div className="flex-1 flex gap-1 overflow-x-auto hide-scrollbar glass rounded-full p-1">
          {categories.map((tab) => {
            const isActive = tab.id === categoryId;
            return (
              <button
                key={tab.id}
                onClick={() => onCategoryChange(tab.id)}
                className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all active:scale-95 ${
                  isActive ? 'chip-active' : 'text-ablaze-muted hover:text-white'
                }`}
              >
                {tab.name}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4">
        {loading && (!currentData || currentData.list.length === 0) ? (
          <VideoGridSkeleton count={9} />
        ) : currentData && currentData.list.length > 0 ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              {currentData.list.map((item) => (
                <VideoCard key={item.id} item={item} sourceId={sourceId} />
              ))}
            </div>
            <div ref={observerRef} className="h-10 flex items-center justify-center mt-4">
              {loading && (
                <div className="flex items-center gap-2 text-ablaze-muted text-sm">
                  <div className="w-4 h-4 border-2 border-ablaze-accent border-t-transparent rounded-full animate-spin" />
                  加载中...
                </div>
              )}
              {currentData.page >= currentData.totalPage && currentData.list.length > 0 && (
                <span className="chip text-[11px]">已经到底了</span>
              )}
            </div>
          </>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-ablaze-muted">
            <p className="text-sm">加载失败</p>
            <button onClick={() => fetchCategory(categoryId, sourceId, 1)} className="chip chip-active text-xs">
              <RotateCw size={13} />
              重试
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-ablaze-muted">
            <p className="text-sm">暂无内容</p>
          </div>
        )}
      </div>
    </div>
  );
}
