import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useHomeStore } from '../stores/contentStore';
import { useUserStore } from '../stores/userStore';
import VideoCard from '../components/VideoCard';
import { VideoGridSkeleton } from '../components/VideoCardSkeleton';
import ContinueWatching from '../components/ContinueWatching';
import { Search, Flame, RotateCw } from 'lucide-react';

const CMS_SOURCE_ID = 'cms';

/**
 * 首页分类行排序权重：先国产剧，再动漫，其余靠后。
 * 数字越小越靠前。
 */
function catWeight(name: string): number {
  const n = name || '';
  if (/国产剧|大陆剧/.test(n)) return 0;
  if (/国漫|国产动漫/.test(n)) return 1;
  if (/日韩动漫|日漫|日本动漫/.test(n)) return 2;
  if (/动漫|动画/.test(n)) return 3;
  if (/欧美剧|韩剧|日剧|港台剧|泰国剧|连续剧|电视剧/.test(n)) return 4;
  if (/综艺/.test(n)) return 6;
  if (/电影|动作片|喜剧片|科幻片/.test(n)) return 7;
  return 5;
}

export default function CmsPage() {
  const navigate = useNavigate();
  const { homeData, loading, error, fetchHome } = useHomeStore();
  const { loadHistory } = useUserStore();
  const [t0, setT0] = useState(0);

  // 首页数据（源切换已移到观看页，主页不再关心源）
  useEffect(() => {
    setT0(Date.now());
    fetchHome(CMS_SOURCE_ID).catch(() => {});
    loadHistory();
  }, [fetchHome, loadHistory]);

  /** 分类行按偏好排序：国产剧 → 动漫 → 其他 */
  const sortedCats = useMemo(() => {
    const cats = homeData?.categories || [];
    return [...cats]
      .filter((c) => c.list.length > 0)
      .sort((a, b) => catWeight(a.name) - catWeight(b.name));
  }, [homeData]);

  return (
    <div className="pb-4">
      <header
        className="sticky top-0 z-40 backdrop-blur-xl"
        style={{ backgroundColor: 'var(--ablaze-header)', borderBottom: '1px solid var(--ablaze-border)' }}
      >
        <div className="px-4 pt-3 pb-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-end gap-2 min-w-0">
              <h1 className="text-[28px] font-title font-black text-gradient leading-none tracking-wide">Ablaze</h1>
              <span className="text-[11px] text-ablaze-muted font-medium mb-0.5">主页</span>
              {t0 > 0 && homeData && (
                <span className="text-[10px] text-ablaze-muted/60 mb-0.5 font-number">OK</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => navigate(`/category?source=${CMS_SOURCE_ID}`)}
                className="chip glass text-[11px] flex items-center gap-1 active:scale-95"
              >
                <Flame size={12} className="text-ablaze-accent" />
                分类
              </button>
            </div>
          </div>

          <button
            className="w-full flex items-center gap-2 glass rounded-full pl-3 pr-1.5 h-11 active:scale-[0.98] transition-transform"
            onClick={() => navigate(`/search?sourceId=${CMS_SOURCE_ID}`)}
          >
            <Search size={16} className="text-ablaze-muted flex-shrink-0" />
            <span className="flex-1 text-left text-sm text-ablaze-muted truncate min-w-0">搜番剧、电影、电视剧、综艺...</span>
            <span className="chip chip-active text-xs flex-shrink-0 px-4 py-1.5">搜索</span>
          </button>
        </div>
      </header>

      {loading && !homeData ? (
        <div className="px-4 pt-4 space-y-6">
          <div className="h-44 rounded-xl skeleton" />
          <VideoGridSkeleton count={9} />
          {error && (
            <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl">
              <p className="text-red-400 text-sm font-medium">加载失败</p>
              <p className="text-red-300/70 text-xs mt-1 break-all">{error}</p>
            </div>
          )}
        </div>
      ) : error && !homeData ? (
        <div className="px-4 pt-16 flex flex-col items-center gap-3">
          <p className="text-red-400 font-medium">加载失败</p>
          <p className="text-ablaze-muted text-sm text-center break-all max-w-xs">{error}</p>
          <button onClick={() => fetchHome(CMS_SOURCE_ID, true)} className="btn-primary mt-2">
            <RotateCw size={15} />
            重试
          </button>
        </div>
      ) : (
        <>
          <ContinueWatching />

          {/* 分类行：先国产剧，再动漫（按偏好排序，不看「最近更新」） */}
          {sortedCats.map((cat) => (
            <section key={cat.id} className="pt-5">
              <div className="px-4 flex items-center justify-between mb-2">
                <h2 className="section-title text-sm text-white">{cat.name}</h2>
                <button
                  onClick={() => navigate(`/category/${cat.id}?source=${CMS_SOURCE_ID}`)}
                  className="chip text-[10px] active:scale-95"
                >
                  全部
                </button>
              </div>
              <div className="flex gap-3 overflow-x-auto hide-scrollbar px-4 pb-1">
                {cat.list.map((item) => (
                  <div key={item.id} className="w-[104px] flex-shrink-0">
                    <VideoCard item={item} sourceId={CMS_SOURCE_ID} />
                  </div>
                ))}
              </div>
            </section>
          ))}

          {sortedCats.length === 0 && (
            <div className="px-4 pt-16 flex flex-col items-center gap-3 text-ablaze-muted">
              <p className="text-sm">这个源没返回内容，换源试试</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
