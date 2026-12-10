import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ImagePlus, Send, X, Maximize2, Search, RefreshCw } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { EmptyState } from '../components/EmptyState';
import { PostSkeleton } from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { readCache, writeCache } from '../utils/cache';
import { compressImageFile } from '../utils/imageCompression';
import { Comment, Post } from '../types';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const PAGE_SIZE = 15;

export function FeedPage() {
  const { user } = useAuth();
  const { socket } = useSocket();
  const { showToast } = useToast();

  const feedCacheKey = `feed_${user?.id ?? 'guest'}`;
  const cachedFeed = readCache<Post[]>(feedCacheKey);

  const [posts, setPosts] = useState<Post[]>(() => cachedFeed ?? []);
  const [loading, setLoading] = useState(!cachedFeed);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Pull-to-refresh state on touch devices
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  // Quick composer state
  const [quickText, setQuickText] = useState('');
  const [quickImage, setQuickImage] = useState<File | null>(null);
  const [quickPreview, setQuickPreview] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const loadFeed = useCallback(
    async (mode: 'initial' | 'pull' | 'silent' = 'initial') => {
      if (mode === 'pull') setPullRefreshing(true);
      setLoadError(null);
      try {
        const res = await api.getPosts({ limit: PAGE_SIZE, offset: 0 });
        writeCache(feedCacheKey, res.posts);
        setHasMore(Boolean(res.hasMore));
        setPosts((prev) => {
          if (
            prev.length === res.posts.length &&
            JSON.stringify(prev) === JSON.stringify(res.posts)
          ) {
            return prev;
          }
          return res.posts;
        });
      } catch (err) {
        if (mode !== 'silent' && posts.length === 0) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load feed.');
        }
      } finally {
        setLoading(false);
        setPullRefreshing(false);
        setPullDistance(0);
      }
    },
    [feedCacheKey, posts.length]
  );

  const loadMorePosts = useCallback(async () => {
    if (loadingMore || !hasMore || posts.length === 0) return;
    setLoadingMore(true);
    try {
      const res = await api.getPosts({ limit: PAGE_SIZE, offset: posts.length });
      setHasMore(Boolean(res.hasMore));
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const extra = res.posts.filter((p) => !seen.has(p.id));
        return [...prev, ...extra];
      });
    } catch {
      // ignore transient pagination error
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, posts.length]);

  useEffect(() => {
    void loadFeed(cachedFeed ? 'silent' : 'initial');
  }, []);

  // Infinite scroll observer
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMorePosts();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadMorePosts]);

  // Silent background refresh
  useEffect(() => {
    const silentSync = () => {
      if (document.visibilityState === 'visible') {
        void loadFeed('silent');
      }
    };
    const intervalId = window.setInterval(silentSync, 15000);
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', silentSync);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
    };
  }, [loadFeed]);

  // Real-time Socket.IO updates
  useEffect(() => {
    if (!socket) return;

    const onNewPost = (newPost: Post) => {
      setPosts((prev) => {
        if (prev.some((p) => p.id === newPost.id)) return prev;
        return [newPost, ...prev];
      });
    };

    const onPostUpdated = (payload: { id: number; content: string; updated_at: string }) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === payload.id
            ? { ...p, content: payload.content, updated_at: payload.updated_at }
            : p
        )
      );
    };

    const onPostDeleted = (payload: { postId: number }) => {
      setPosts((prev) => prev.filter((p) => p.id !== payload.postId));
    };

    const onPostLiked = (payload: { postId: number; userId: number; likesCount: number }) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === payload.postId
            ? {
                ...p,
                likes_count: payload.likesCount,
                liked_by_me: payload.userId === user?.id ? true : p.liked_by_me,
              }
            : p
        )
      );
    };

    const onPostUnliked = (payload: { postId: number; userId: number; likesCount: number }) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === payload.postId
            ? {
                ...p,
                likes_count: payload.likesCount,
                liked_by_me: payload.userId === user?.id ? false : p.liked_by_me,
              }
            : p
        )
      );
    };

    const onNewComment = (payload: { postId: number; comment: Comment; commentsCount: number }) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === payload.postId ? { ...p, comments_count: payload.commentsCount } : p
        )
      );
    };

    const onCommentDeleted = (payload: { postId: number; commentsCount: number }) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === payload.postId ? { ...p, comments_count: payload.commentsCount } : p
        )
      );
    };

    const onProfileUpdated = (payload: {
      id: number;
      full_name: string;
      username: string;
      profile_image: string | null;
    }) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.author.id === payload.id
            ? {
                ...p,
                author: {
                  ...p.author,
                  full_name: payload.full_name,
                  username: payload.username,
                  profile_image: payload.profile_image,
                },
              }
            : p
        )
      );
    };

    socket.on('new_post', onNewPost);
    socket.on('post_updated', onPostUpdated);
    socket.on('post_deleted', onPostDeleted);
    socket.on('post_liked', onPostLiked);
    socket.on('post_unliked', onPostUnliked);
    socket.on('new_comment', onNewComment);
    socket.on('comment_deleted', onCommentDeleted);
    socket.on('user_profile_updated', onProfileUpdated);

    return () => {
      socket.off('new_post', onNewPost);
      socket.off('post_updated', onPostUpdated);
      socket.off('post_deleted', onPostDeleted);
      socket.off('post_liked', onPostLiked);
      socket.off('post_unliked', onPostUnliked);
      socket.off('new_comment', onNewComment);
      socket.off('comment_deleted', onCommentDeleted);
      socket.off('user_profile_updated', onProfileUpdated);
    };
  }, [socket, user?.id]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 0) {
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      touchStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null || pullRefreshing) return;
    const currentY = e.touches[0]?.clientY ?? 0;
    const delta = currentY - touchStartYRef.current;
    if (delta > 0 && window.scrollY <= 0) {
      setPullDistance(Math.min(72, Math.round(delta * 0.45)));
    }
  };

  const handleTouchEnd = () => {
    if (pullDistance >= 50 && !pullRefreshing) {
      void loadFeed('pull');
    } else {
      setPullDistance(0);
    }
    touchStartYRef.current = null;
  };

  const handleQuickImage = async (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      showToast('Only JPG, PNG, and WEBP images are allowed.', 'error');
      return;
    }
    const compressed = await compressImageFile(file);
    if (compressed.size > 5 * 1024 * 1024) {
      showToast('Image must be 5 MB or less.', 'error');
      return;
    }
    if (quickPreview) URL.revokeObjectURL(quickPreview);
    setQuickImage(compressed);
    setQuickPreview(URL.createObjectURL(compressed));
  };

  const clearQuickImage = () => {
    setQuickImage(null);
    if (quickPreview) URL.revokeObjectURL(quickPreview);
    setQuickPreview(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleQuickPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickText.trim() && !quickImage) {
      showToast('Write a message or attach a photo.', 'error');
      return;
    }

    const formData = new FormData();
    formData.append('content', quickText.trim());
    if (quickImage) formData.append('image', quickImage);

    setPublishing(true);
    try {
      const res = await api.createPost(formData);
      setPosts((prev) => {
        if (prev.some((p) => p.id === res.post.id)) return prev;
        return [res.post, ...prev];
      });
      setQuickText('');
      clearQuickImage();
      showToast('Post shared!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to publish post.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <AppLayout>
      <div
        className="max-w-[470px] mx-auto space-y-4"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {(pullDistance > 12 || pullRefreshing) && (
          <div className="flex items-center justify-center py-2 text-xs font-medium text-[#1F7A7A] dark:text-teal-300 gap-1.5 transition-all">
            <RefreshCw className={`w-3.5 h-3.5 ${pullRefreshing ? 'animate-spin' : ''}`} />
            <span>{pullRefreshing ? 'Refreshing feed...' : 'Release to refresh'}</span>
          </div>
        )}

        {/* Quick Post Composer */}
        <form
          onSubmit={handleQuickPost}
          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3"
        >
          <div className="flex items-start gap-3">
            <Link to="/profile" className="shrink-0">
              <Avatar
                name={user?.full_name || ''}
                src={user?.profile_image}
                size="md"
                isOnline={user?.show_activity_status ? true : undefined}
              />
            </Link>
            <textarea
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder={`Share an update, ${user?.full_name.split(' ')[0] || 'friend'}...`}
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A] resize-none"
            />
          </div>

          {quickPreview && (
            <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
              <img src={quickPreview} alt="Preview" className="w-full max-h-64 object-contain" />
              <button
                type="button"
                onClick={clearQuickImage}
                className="absolute top-2 right-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                aria-label="Remove image"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-1.5">
              <input
                ref={fileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={(e) => void handleQuickImage(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors active:scale-95"
              >
                <ImagePlus className="w-4 h-4 text-[#1F7A7A] dark:text-teal-300" />
                Photo
              </button>
              <Link
                to="/create"
                className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Full editor
              </Link>
            </div>

            <button
              type="submit"
              disabled={publishing || (!quickText.trim() && !quickImage)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196565] text-white shadow-xs disabled:opacity-50 active:scale-95 transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              {publishing ? 'Posting...' : 'Post'}
            </button>
          </div>
        </form>

        {/* Feed Posts */}
        {loading ? (
          <div className="space-y-4">
            <PostSkeleton />
            <PostSkeleton />
          </div>
        ) : loadError ? (
          <EmptyState
            title="Could not load your feed"
            description={loadError}
            action={
              <button
                type="button"
                onClick={() => void loadFeed('initial')}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] text-white"
              >
                Retry
              </button>
            }
          />
        ) : posts.length === 0 ? (
          <EmptyState
            title="Your feed is empty"
            description="Follow people to see their posts here, or publish your own update above."
            action={
              <Link
                to="/search"
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196565] text-white"
              >
                <Search className="w-4 h-4" />
                Find People
              </Link>
            }
          />
        ) : (
          <div className="space-y-4">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onPostUpdated={(updated) =>
                  setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
                }
                onPostDeleted={(postId) =>
                  setPosts((prev) => prev.filter((p) => p.id !== postId))
                }
              />
            ))}

            {hasMore && (
              <div ref={loadMoreRef} className="py-4 text-center">
                {loadingMore ? (
                  <PostSkeleton />
                ) : (
                  <button
                    type="button"
                    onClick={() => void loadMorePosts()}
                    className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-[#1F7A7A] dark:text-teal-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Load more posts
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
