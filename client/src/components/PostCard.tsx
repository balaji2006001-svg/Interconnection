import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  Heart,
  MessageCircle,
  Share2,
  MoreHorizontal,
  Trash2,
  Pencil,
  Send,
  X,
  Check,
  Maximize2,
  ImageOff,
} from 'lucide-react';
import { assetUrl } from '../config/env';
import { Comment, Post } from '../types';
import { Avatar } from './Avatar';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { copyToClipboard, formatFullDate, formatRelativeTime } from '../utils/format';

interface PostCardProps {
  post: Post;
  defaultShowComments?: boolean;
  onPostUpdated?: (updated: Post) => void;
  onPostDeleted?: (postId: number) => void;
}

export function PostCard({
  post,
  defaultShowComments = false,
  onPostUpdated,
  onPostDeleted,
}: PostCardProps) {
  const { user } = useAuth();
  const { socket, onlineUserIds } = useSocket();
  const { showToast } = useToast();

  const isOwner = user?.id === post.user_id;
  const isAuthorOnline = onlineUserIds.has(post.author.id);

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.content);
  const [savingEdit, setSavingEdit] = useState(false);

  const [showComments, setShowComments] = useState(defaultShowComments);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [liking, setLiking] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [imageBroken, setImageBroken] = useState(false);
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const lastTapRef = useRef<number>(0);

  useEffect(() => {
    setEditText(post.content);
  }, [post.content]);

  useEffect(() => {
    setImageBroken(false);
  }, [post.image_path]);

  useEffect(() => {
    if (!showComments || commentsLoaded) return;

    let cancelled = false;
    setLoadingComments(true);
    api
      .getComments(post.id)
      .then((res) => {
        if (!cancelled) {
          setComments(res.comments);
          setCommentsLoaded(true);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Failed to load comments.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showComments, commentsLoaded, post.id, showToast]);

  // Listen for real-time comment events for this post
  useEffect(() => {
    if (!socket) return;

    const handleNewComment = (payload: {
      postId: number;
      comment: Comment;
      commentsCount: number;
    }) => {
      if (payload.postId !== post.id) return;
      setComments((prev) => {
        if (prev.some((c) => c.id === payload.comment.id)) return prev;
        return [...prev, payload.comment];
      });
    };

    const handleCommentDeleted = (payload: {
      postId: number;
      commentId: number;
      commentsCount: number;
    }) => {
      if (payload.postId !== post.id) return;
      setComments((prev) => prev.filter((c) => c.id !== payload.commentId));
    };

    socket.on('new_comment', handleNewComment);
    socket.on('comment_deleted', handleCommentDeleted);

    return () => {
      socket.off('new_comment', handleNewComment);
      socket.off('comment_deleted', handleCommentDeleted);
    };
  }, [socket, post.id]);

  const handleToggleLike = async () => {
    if (liking) return;
    setLiking(true);

    const prevLiked = post.liked_by_me;
    const prevCount = post.likes_count;

    // Optimistic update
    onPostUpdated?.({
      ...post,
      liked_by_me: !prevLiked,
      likes_count: prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1,
    });

    try {
      const res = prevLiked ? await api.unlikePost(post.id) : await api.likePost(post.id);
      onPostUpdated?.({
        ...post,
        liked_by_me: res.liked,
        likes_count: res.likes_count,
      });
    } catch (err) {
      // Revert on failure
      onPostUpdated?.({
        ...post,
        liked_by_me: prevLiked,
        likes_count: prevCount,
      });
      showToast(err instanceof Error ? err.message : 'Could not update like.', 'error');
    } finally {
      setLiking(false);
    }
  };

  const handleSaveEdit = async () => {
    if (savingEdit) return;
    setSavingEdit(true);
    try {
      const res = await api.updatePost(post.id, editText);
      onPostUpdated?.(res.post);
      setEditing(false);
      showToast('Post updated.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update post.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePost = async () => {
    try {
      await api.deletePost(post.id);
      onPostDeleted?.(post.id);
      showToast('Post deleted.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete post.', 'error');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed || submittingComment) return;

    setSubmittingComment(true);
    try {
      const res = await api.addComment(post.id, trimmed);
      setCommentText('');
      setComments((prev) => {
        if (prev.some((c) => c.id === res.comment.id)) return prev;
        return [...prev, res.comment];
      });
      onPostUpdated?.({
        ...post,
        comments_count: res.comments_count,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to post comment.', 'error');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    try {
      const res = await api.deleteComment(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      onPostUpdated?.({
        ...post,
        comments_count: res.comments_count,
      });
      showToast('Comment removed.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete comment.', 'error');
    }
  };

  const handleDoubleTapImage = () => {
    const now = Date.now();
    const delta = now - lastTapRef.current;
    lastTapRef.current = now;
    if (delta > 0 && delta < 320) {
      setShowHeartBurst(true);
      window.setTimeout(() => setShowHeartBurst(false), 750);
      if (!post.liked_by_me && !liking) {
        void handleToggleLike();
      }
    }
  };

  const handleToggleSave = async () => {
    if (savingBookmark) return;
    setSavingBookmark(true);
    const prevSaved = Boolean(post.saved_by_me);
    onPostUpdated?.({ ...post, saved_by_me: !prevSaved });
    try {
      const res = prevSaved ? await api.unsavePost(post.id) : await api.savePost(post.id);
      onPostUpdated?.({ ...post, saved_by_me: res.saved });
    } catch (err) {
      onPostUpdated?.({ ...post, saved_by_me: prevSaved });
      showToast(err instanceof Error ? err.message : 'Could not update bookmark.', 'error');
    } finally {
      setSavingBookmark(false);
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/posts/${post.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Post by @${post.author.username}`,
          text: post.content.slice(0, 100) || 'Check out this post on Meshly',
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported — fall back to clipboard copy
      }
    }
    const copied = await copyToClipboard(shareUrl);
    if (copied) {
      showToast('Post link copied to clipboard!', 'success');
    } else {
      showToast(`Share URL: ${shareUrl}`, 'info');
    }
  };

  return (
    <>
      <article className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm hover:shadow-md transition-shadow duration-200 overflow-hidden animate-fade-slide-up">
        {/* Post Header */}
        <div className="flex items-start justify-between gap-3 p-4 sm:p-5 pb-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link to={`/users/${post.author.id}`} className="shrink-0">
              <Avatar
                name={post.author.full_name}
                src={post.author.profile_image}
                size="md"
                isOnline={isAuthorOnline}
              />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Link
                  to={`/users/${post.author.id}`}
                  className="font-semibold text-slate-900 dark:text-slate-100 hover:text-[#1F7A7A] dark:hover:text-teal-300 truncate transition-colors"
                >
                  {post.author.full_name}
                </Link>
                <span className="text-sm text-slate-500 dark:text-slate-400 truncate">
                  @{post.author.username}
                </span>
              </div>
              <Link
                to={`/posts/${post.id}`}
                title={formatFullDate(post.created_at)}
                className="text-xs text-slate-400 dark:text-slate-500 hover:underline"
              >
                {formatRelativeTime(post.created_at)}
                {post.updated_at !== post.created_at && ' · edited'}
              </Link>
            </div>
          </div>

          {isOwner && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen((prev) => !prev);
                  setConfirmDelete(false);
                }}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Post options"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1 w-40 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1.5 z-20">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(true);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60"
                  >
                    <Pencil className="w-4 h-4" />
                    Edit post
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(true);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete post
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Confirm delete inline banner */}
        {confirmDelete && (
          <div className="mx-4 sm:mx-5 mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex items-center justify-between gap-3">
            <span className="text-xs sm:text-sm font-medium text-rose-800 dark:text-rose-200">
              Delete this post permanently?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2.5 py-1 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeletePost}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
              >
                Delete
              </button>
            </div>
          </div>
        )}

        {/* Post Content */}
        <div className="px-4 sm:px-5 pb-3">
          {editing ? (
            <div className="space-y-2.5">
              <textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                rows={3}
                maxLength={2000}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setEditText(post.content);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={handleSaveEdit}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingEdit ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>
          ) : (
            post.content && (
              <div className="text-[15px] text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                {post.content.length > 140 && !captionExpanded ? (
                  <>
                    {post.content.slice(0, 140)}...{' '}
                    <button
                      type="button"
                      onClick={() => setCaptionExpanded(true)}
                      className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#1F7A7A]"
                    >
                      more
                    </button>
                  </>
                ) : (
                  post.content
                )}
              </div>
            )
          )}
        </div>

        {/* Post Image (full-width original aspect ratio + double-tap to like) */}
        {post.image_path && (
          <div className="pb-2">
            <div
              className="relative group bg-slate-100 dark:bg-slate-800 border-y border-slate-200/70 dark:border-slate-800 select-none"
              onClick={handleDoubleTapImage}
            >
              {imageBroken ? (
                <div className="flex flex-col items-center justify-center gap-1.5 py-12 px-4 text-slate-400 dark:text-slate-500">
                  <ImageOff className="w-7 h-7" />
                  <span className="text-xs font-medium">Image unavailable</span>
                </div>
              ) : (
                <>
                  <img
                    src={assetUrl(post.image_path)}
                    alt={`Photo by @${post.author.username}`}
                    loading="lazy"
                    onError={() => setImageBroken(true)}
                    className="w-full h-auto max-h-[600px] object-cover"
                  />
                  {showHeartBurst && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <Heart className="w-20 h-20 text-white fill-white drop-shadow-xl animate-heart-pop" />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxOpen(true);
                    }}
                    className="absolute bottom-2.5 right-2.5 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg bg-slate-900/60 text-white opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity"
                    aria-label="Expand image"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Action Bar */}
        <div className="px-3 sm:px-4 py-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleToggleLike}
              disabled={liking}
              aria-label={post.liked_by_me ? 'Unlike post' : 'Like post'}
              className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl text-sm font-medium transition-all active:scale-95 ${
                post.liked_by_me
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-rose-600 dark:hover:text-rose-400'
              }`}
            >
              <Heart
                className={`w-5 h-5 transition-transform ${
                  post.liked_by_me ? 'fill-current scale-110' : ''
                }`}
              />
              <span>{post.likes_count}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowComments((prev) => !prev)}
              aria-label="Comments"
              className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl text-sm font-medium transition-colors active:scale-95 ${
                showComments
                  ? 'text-[#1F7A7A] dark:text-teal-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#1F7A7A]'
              }`}
            >
              <MessageCircle className="w-5 h-5" />
              <span>{post.comments_count}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              aria-label="Share post"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#1F7A7A] transition-colors active:scale-95"
            >
              <Share2 className="w-5 h-5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleSave}
            disabled={savingBookmark}
            aria-label={post.saved_by_me ? 'Remove saved post' : 'Save post'}
            className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl transition-all active:scale-95 ${
              post.saved_by_me
                ? 'text-[#1F7A7A] dark:text-teal-300'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#1F7A7A]'
            }`}
          >
            <Bookmark className={`w-5 h-5 ${post.saved_by_me ? 'fill-current' : ''}`} />
          </button>
        </div>

        {post.comments_count > 0 && !showComments && (
          <div className="px-4 sm:px-5 pb-3 -mt-1">
            <button
              type="button"
              onClick={() => setShowComments(true)}
              className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#1F7A7A]"
            >
              View all {post.comments_count} comment{post.comments_count === 1 ? '' : 's'}
            </button>
          </div>
        )}

        {/* Comments Section */}
        {showComments && (
          <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 space-y-3">
            {loadingComments ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">Loading comments...</p>
            ) : comments.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                No comments yet. Be the first to reply!
              </p>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {comments.map((comment) => (
                  <div
                    key={comment.id}
                    className="flex items-start gap-2.5 group animate-fade-slide-up"
                  >
                    <Link to={`/users/${comment.author.id}`} className="shrink-0 mt-0.5">
                      <Avatar
                        name={comment.author.full_name}
                        src={comment.author.profile_image}
                        size="xs"
                      />
                    </Link>
                    <div className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-xl px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Link
                            to={`/users/${comment.author.id}`}
                            className="text-xs font-semibold text-slate-900 dark:text-slate-100 hover:underline truncate"
                          >
                            {comment.author.full_name}
                          </Link>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            @{comment.author.username}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            · {formatRelativeTime(comment.created_at)}
                          </span>
                        </div>
                        {user?.id === comment.user_id && (
                          <button
                            type="button"
                            onClick={() => handleDeleteComment(comment.id)}
                            className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors p-0.5"
                            title="Delete comment"
                            aria-label="Delete comment"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5 break-words whitespace-pre-wrap">
                        {comment.comment_text}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Add Comment Form */}
            <form onSubmit={handleAddComment} className="flex items-center gap-2 pt-1">
              <Avatar
                name={user?.full_name || 'Me'}
                src={user?.profile_image}
                size="xs"
              />
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a comment..."
                maxLength={1000}
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={!commentText.trim() || submittingComment}
                className="p-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 transition-all shrink-0"
                aria-label="Post comment"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}
      </article>

      {/* Lightbox Modal */}
      {lightboxOpen && post.image_path && !imageBroken && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="Close image preview"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={assetUrl(post.image_path)}
            alt="Full size post"
            onError={() => {
              setImageBroken(true);
              setLightboxOpen(false);
            }}
            className="max-w-full max-h-[90vh] rounded-xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}
