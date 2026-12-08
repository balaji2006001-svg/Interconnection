import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ImagePlus, Send, X, Maximize2, RefreshCw } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { EmptyState } from '../components/EmptyState';
import { PostSkeleton } from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { Post } from '../types';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export function FeedPage() {
  const { user } = useAuth();
  const { socket, onlineUsers } = useSocket();
  const { showToast } = useToast();

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Quick composer state
  const [quickText, setQuickText] = useState('');
  const [quickImage, setQuickImage] = useState<File | null>(null);
  const [quickPreview, setQuickPreview] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadFeed = useCallback(async (mode: 'initial' | 'manual' | 'silent' = 'initial') => {
    if (mode === 'manual') setRefreshing(true);
    try {
      const res = await api.getPosts();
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
      if (mode !== 'silent') {
        showToast(err instanceof Error ? err.message : 'Failed to load feed.', 'error');
      }
    } finally {
      if (mode !== 'silent') {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [showToast]);

  useEffect(() => {
    loadFeed('initial');
  }, [loadFeed]);

  // Silent background refresh (tab focus, visibility return, and periodic sync)
  useEffect(() => {
    const silentSync = () => {
      if (document.visibilityState === 'visible') {
        loadFeed('silent');
      }
    };

    const intervalId = window.setInterval(silentSync, 8000);
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', silentSync);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
    };
  }, [loadFeed]);

  // Real-time feed listeners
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

    const onNewComment = (payload: { postId: number; commentsCount: number }) => {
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
          p.user_id === payload.id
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

    const onSocketConnect = () => {
      loadFeed('silent');
    };

    socket.on('connect', onSocketConnect);
    socket.on('new_post', onNewPost);
    socket.on('post_updated', onPostUpdated);
    socket.on('post_deleted', onPostDeleted);
    socket.on('post_liked', onPostLiked);
    socket.on('post_unliked', onPostUnliked);
    socket.on('new_comment', onNewComment);
    socket.on('comment_deleted', onCommentDeleted);
    socket.on('user_profile_updated', onProfileUpdated);

    return () => {
      socket.off('connect', onSocketConnect);
      socket.off('new_post', onNewPost);
      socket.off('post_updated', onPostUpdated);
      socket.off('post_deleted', onPostDeleted);
      socket.off('post_liked', onPostLiked);
      socket.off('post_unliked', onPostUnliked);
      socket.off('new_comment', onNewComment);
      socket.off('comment_deleted', onCommentDeleted);
      socket.off('user_profile_updated', onProfileUpdated);
    };
  }, [socket, user?.id, loadFeed]);

  const handleQuickImage = (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
      showToast('Only JPG, JPEG, PNG, and WEBP images are supported.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Image must be 5 MB or smaller.', 'error');
      return;
    }
    if (quickPreview) URL.revokeObjectURL(quickPreview);
    setQuickImage(file);
    setQuickPreview(URL.createObjectURL(file));
  };

  const clearQuickImage = () => {
    if (quickPreview) URL.revokeObjectURL(quickPreview);
    setQuickImage(null);
    setQuickPreview(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleQuickPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickText.trim() && !quickImage) return;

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
      showToast('Posted!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to publish post.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <AppLayout>
      <div className="space-y-5">
        {/* Header Bar */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Home Feed</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Live updates from everyone on your local Wi-Fi
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadFeed('manual')}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Mobile / Tablet Online Users Strip */}
        {onlineUsers.length > 0 && (
          <div className="xl:hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 shadow-sm">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Online Now ({onlineUsers.length})
              </span>
              <Link to="/users" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                See all
              </Link>
            </div>
            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              {onlineUsers.map((onlineUser) => (
                <Link
                  key={onlineUser.id}
                  to={`/users/${onlineUser.id}`}
                  className="flex flex-col items-center gap-1 shrink-0 w-14"
                >
                  <Avatar
                    name={onlineUser.full_name}
                    src={onlineUser.profile_image}
                    size="sm"
                    isOnline={true}
                  />
                  <span className="text-[11px] text-slate-600 dark:text-slate-300 truncate w-full text-center">
                    {onlineUser.username}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Quick Post Composer */}
        <form
          onSubmit={handleQuickPost}
          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3"
        >
          <div className="flex items-start gap-3">
            <Link to="/profile" className="shrink-0">
              <Avatar name={user?.full_name || ''} src={user?.profile_image} size="md" isOnline={true} />
            </Link>
            <textarea
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder={`Share a thought or update, ${user?.full_name.split(' ')[0] || 'friend'}...`}
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>

          {quickPreview && (
            <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
              <img src={quickPreview} alt="Preview" className="w-full max-h-64 object-contain" />
              <button
                type="button"
                onClick={clearQuickImage}
                className="absolute top-2 right-2 p-1 rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                aria-label="Remove image"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={(e) => handleQuickImage(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                <ImagePlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Photo
              </button>
              <Link
                to="/create"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                Full editor
              </Link>
            </div>

            <button
              type="submit"
              disabled={publishing || (!quickText.trim() && !quickImage)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white shadow-sm hover:opacity-95 disabled:opacity-50 transition-all"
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
        ) : posts.length === 0 ? (
          <EmptyState
            title="The local feed is quiet"
            description="No posts have been shared on this Wi-Fi network yet. Publish the first update or photo above!"
            action={
              <Link
                to="/create"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-blue-600 to-violet-600 text-white"
              >
                Create First Post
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
          </div>
        )}
      </div>
    </AppLayout>
  );
}
