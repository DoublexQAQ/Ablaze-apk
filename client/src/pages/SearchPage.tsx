import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useHomeStore, useSearchStore } from '../stores/contentStore';
import { useUserStore } from '../stores/userStore';
import { getSourceById } from '../utils/sources';
import VideoCard from '../components/VideoCard';
import { VideoGridSkeleton } from '../components/VideoCardSkeleton';
import { Search, X, Clock, Trash2, ChevronLeft, Flame, RotateCw } from 'lucide-react';

const HOT_ANIME = ['斗罗大陆', '完美世界', '凡人修仙传', '一人之下', '海贼王', '名侦探柯南', '伍六七', '时光代理人'];
const HOT_MOVIE = ['热播电影', '最新电影', '科幻电影', '悬疑片', '动作片', '喜剧片', '国产剧', '美剧'];

export default function SearchPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sourceId = searchParams.get('sourceId') || getSourceById().id;
  const source = getSourceById(sourceId);
  const { homeData, homeSourceId } = useHomeStore();
  const { results, keyword, loading, error, search, loadMore, clearResults, page, totalPage } = useSearchStore();
  const { searchHistory, loadSearchHistory, addSearch, clearSearch } = useUserStore();
  const [inputValue, setInputValue] = useState('');
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    loadSearchHistory();
  }, [loadSearchHistory]);

  useEffect(() => {
    console.log('[Ablaze] SearchPage mounted', JSON.stringify({ sourceId, group: source.group }));
  }, [sourceId, source.group]);

  const runSearch = (kw: string) => {
    const trimmed = kw.trim();
    if (!trimmed) return;
    console.log('[Ablaze] SearchPage runSearch', JSON.stringify({ keyword: trimmed, sourceId }));
    setInputValue(trimmed);
    setSearched(true);
    addSearch(trimmed);
    search(trimmed, sourceId);
  };

  const handleBack = () => {
    clearResults();
    navigate(-1);
  };

  const handleClear = () => {
    setSearched(false);
    setInputValue('');
    clearResults();
  };

  // 影视热点优先取当前首页的真实片名，保证点击后能搜到内容；否则回退到静态榜单
  const homeVideos = homeData && homeSourceId === sourceId
    ? [...homeData.todayUpdates, ...homeData.categories.flatMap((c) => c.list)]
    : [];
  const seenTitles = new Set<string>();
  const hotFromHome = homeVideos.map((v) => v.title).filter((t) => {
    if (!t || seenTitles.has(t)) return false;
    seenTitles.add(t);
    return true;
  }).slice(0, 8);
  const hotWords = source.group === 'movie' ? (hotFromHome.length >= 4 ? hotFromHome : HOT_MOVIE) : HOT_ANIME;

  return (
    <div className="min-h-screen pb-4">
      {/* 顶部搜索栏 */}
      <header className="sticky top-0 z-40 bg-[#080A11]/88 backdrop-blur-xl border-b border-white/10">
        <div className="px-4 pt-3 pb-3">
          <div className="flex items-center gap-2">
            <button onClick={handleBack} className="icon-btn flex-shrink-0" aria-label="返回">
              <ChevronLeft size={20} />
            </button>
            <div className="flex-1 flex items-center gap-2 glass rounded-full pl-3 pr-1.5 h-11 min-w-0">
              <Search size={16} className="text-ablaze-muted flex-shrink-0" />
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') runSearch(inputValue); }}
                placeholder={source.group === 'movie' ? '搜索电影、电视剧...' : '搜索动漫、番剧...'}
                autoFocus
                className="flex-1 bg-transparent text-white text-sm outline-none placeholder:text-ablaze-muted min-w-0"
              />
              {inputValue && (
                <button onClick={() => setInputValue('')} className="ml-1 p-1.5 rounded-full bg-white/10 active:scale-90 transition-transform flex-shrink-0" aria-label="清空输入">
                  <X size={13} className="text-ablaze-muted" />
                </button>
              )}
              <button
                onClick={() => runSearch(inputValue)}
                className="chip chip-active text-xs flex-shrink-0 px-4 py-1.5"
              >
                搜索
              </button>
            </div>
          </div>
        </div>
      </header>

      {searched ? (
        <div className="p-4">
          {results.length > 0 ? (
            <>
              <div className="grid grid-cols-3 gap-3">
                {results.map((item) => (
                  <VideoCard key={item.id} item={item} sourceId={sourceId} />
                ))}
              </div>
              {loading && (
                <div className="flex items-center justify-center gap-2 mt-4 text-ablaze-muted text-sm">
                  <div className="w-4 h-4 border-2 border-ablaze-accent border-t-transparent rounded-full animate-spin" />
                  加载中...
                </div>
              )}
              {!loading && page < totalPage && (
                <button onClick={() => loadMore()} className="w-full mt-4 py-2.5 rounded-full glass text-xs text-ablaze-muted active:scale-95 transition-transform">
                  加载更多
                </button>
              )}
            </>
          ) : loading ? (
            <VideoGridSkeleton count={9} />
          ) : (
            <div className="flex flex-col items-center justify-center py-20 text-ablaze-muted">
              <div className="w-16 h-16 rounded-2xl glass gradient-border flex items-center justify-center mb-3">
                <Search size={28} className="text-ablaze-cyan/70" />
              </div>
              <p className="text-sm">{error || '未找到相关内容'}</p>
              <button onClick={() => runSearch(keyword)} className="chip chip-active mt-3 text-xs">
                <RotateCw size={13} />
                重试
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="px-4 pt-4 space-y-6">
          {/* 搜索热点 */}
          <section>
            <h2 className="section-title text-sm text-white mb-2.5">
              <Flame size={16} className="text-ablaze-accent" />
              搜索热点
            </h2>
            <div className="flex flex-wrap gap-2">
              {hotWords.map((kw, i) => (
                <button
                  key={kw}
                  onClick={() => runSearch(kw)}
                  className={`chip glass text-xs active:scale-95 transition-all ${i < 3 ? 'text-white border-white/20' : 'text-ablaze-muted'}`}
                >
                  <span className={`font-number font-bold ${i < 3 ? 'text-ablaze-accent' : 'text-ablaze-muted/70'}`}>{i + 1}</span>
                  {kw}
                </button>
              ))}
            </div>
          </section>

          {/* 搜索历史 */}
          {searchHistory.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-2.5">
                <div className="flex items-center gap-1.5 text-ablaze-muted">
                  <Clock size={14} />
                  <span className="text-xs">搜索历史</span>
                </div>
                <button onClick={clearSearch} className="chip active:scale-95 transition-transform">
                  <Trash2 size={12} />
                  清空
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.slice(0, 12).map((kw, i) => (
                  <button
                    key={`${kw}-${i}`}
                    onClick={() => runSearch(kw)}
                    className="chip glass text-xs text-ablaze-muted active:scale-95 hover:text-white transition-all"
                  >
                    {kw}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
