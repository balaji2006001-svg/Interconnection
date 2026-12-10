import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Bookmark,
  Camera,
  Edit3,
  Grid3X3,
  MessageCircle,
  UserPlus,
  UserCheck,
  Clock,
  Lock,
  Ban,
  Calendar,
  Save,
  Search,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { ListSkeleton, ProfileSkeleton } from '../components/LoadingSpinner';
import { thumbnailUrl } from '../config/env';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { readCache, writeCache } from '../utils/cache';
import { compressImageFile } from '../utils/imageCompression';
import { FollowStatus, Post, SearchUserResult, UserCard } from '../types';
import { formatFullDate, formatRelativeTime } from '../utils/format';

export function ProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user: currentUser, setUser: setCurrentUser } = useAuth();
  const { onlineUserIds, socket } = useSocket();
  const { showToast } = useToast();

  const targetUserId = id ? Number(id) : currentUser?.id;
  const isOwnProfile = Boolean(currentUser && targetUserId === currentUser.id);
  const profileCacheKey = `profile_${currentUser?.id ?? 'guest'}_${targetUserId ?? 'none'}`;
  const cachedProfile = readCache<{ user: UserCard; posts: Post[] }>(profileCacheKey);

  const [profile, setProfile] = useState<UserCard | null>(cachedProfile?.user ?? null);
  const [posts, setPosts] = useState<Post[]>(cachedProfile?.posts ?? []);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [activeTab, setActiveTab] = useState<'posts' | 'saved'>('posts');
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [loading, setLoading] = useState(!cachedProfile);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [blocking, setBlocking] = useState(false);

  // Followers / Following modal
  const [listModalMode, setListModalMode] = useState<'followers' | 'following' | null>(null);
  const [listUsers, setListUsers] = useState<SearchUserResult[]>([]);
  const [listQuery, setListQuery] = useState('');
  const [listHasMore, setListHasMore] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMoreList, setLoadingMoreList] = useState(false);
  const [listBusyIds, setListBusyIds] = useState<Set<number>>(new Set());

  // Edit profile state
  const [editing, setEditing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!targetUserId) return;

    const cached = readCache<{ user: UserCard; posts: Post[] }>(profileCacheKey);
    if (cached) {
      setProfile(cached.user);
      setPosts(cached.posts);
      setEditName(cached.user.full_name);
      setEditBio(cached.user.bio || '');
      setLoading(false);
    } else {
      setLoading(true);
    }
    setEditing(false);
    setActiveTab('posts');
    setLoadError(null);
    api
      .getUserProfile(targetUserId)
      .then((res) => {
        writeCache(profileCacheKey, { user: res.user, posts: res.posts });
        setProfile(res.user);
        setPosts(res.posts);
        setEditName(res.user.full_name);
        setEditBio(res.user.bio || '');
        setLoadError(null);
      })
      .catch((err) => {
        if (!cached) {
          const msg = err instanceof Error ? err.message : 'Failed to load profile.';
          setLoadError(msg);
          showToast(msg, 'error');
          setProfile(null);
        }
      })
      .finally(() => setLoading(false));
  }, [targetUserId, profileCacheKey, reloadTick, showToast]);

  // Keep post counts/likes synced live on profile too
  useEffect(() => {
    if (!socket || !profile) return;

    const onPostLiked = (payload: { postId: number; userId: number; likesCount: number }) => {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === payload.postId
            ? {
                ...p,
                likes_count: payload.likesCount,
                liked_by_me: payload.userId === currentUser?.id ? true : p.liked_by_me,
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
                liked_by_me: payload.userId === currentUser?.id ? false : p.liked_by_me,
              }
            : p
        )
      );
    };

    const onPostDeleted = (payload: { postId: number }) => {
      setPosts((prev) => prev.filter((p) => p.id !== payload.postId));
    };

    socket.on('post_liked', onPostLiked);
    socket.on('post_unliked', onPostUnliked);
    socket.on('post_deleted', onPostDeleted);

    return () => {
      socket.off('post_liked', onPostLiked);
      socket.off('post_unliked', onPostUnliked);
      socket.off('post_deleted', onPostDeleted);
    };
  }, [socket, profile?.id, currentUser?.id]);

  // Silent background refresh for profile details & posts
  useEffect(() => {
    if (!targetUserId || editing) return;

    const silentFetch = () => {
      if (document.visibilityState !== 'visible') return;
      api
        .getUserProfile(targetUserId)
        .then((res) => {
          setProfile((prev) =>
            prev && JSON.stringify(prev) === JSON.stringify(res.user) ? prev : res.user
          );
          setPosts((prev) =>
            prev.length === res.posts.length && JSON.stringify(prev) === JSON.stringify(res.posts)
              ? prev
              : res.posts
          );
        })
        .catch(() => {
          // silent background sync
        });
    };

    const intervalId = window.setInterval(silentFetch, 12000);
    window.addEventListener('focus', silentFetch);
    document.addEventListener('visibilitychange', silentFetch);
    socket?.on('connect', silentFetch);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentFetch);
      document.removeEventListener('visibilitychange', silentFetch);
      socket?.off('connect', silentFetch);
    };
  }, [targetUserId, editing, socket]);

  const handleAvatarChange = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())) {
      showToast('Only JPG, PNG, and WEBP images are allowed.', 'error');
      return;
    }
    const compressed = await compressImageFile(file, 800, 0.85);
    if (compressed.size > 5 * 1024 * 1024) {
      showToast('Profile image must be 5 MB or less.', 'error');
      return;
    }
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(compressed);
    setAvatarPreview(URL.createObjectURL(compressed));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editName.trim().length < 2) {
      showToast('Full name must be at least 2 characters.', 'error');
      return;
    }

    const formData = new FormData();
    formData.append('full_name', editName.trim());
    formData.append('bio', editBio.trim());
    if (avatarFile) {
      formData.append('profile_image', avatarFile);
    }

    setSaving(true);
    try {
      const res = await api.updateProfile(formData);
      setCurrentUser(res.user);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              full_name: res.user.full_name,
              bio: res.user.bio,
              profile_image: res.user.profile_image,
            }
          : prev
      );
      setPosts((prev) =>
        prev.map((p) =>
          p.user_id === res.user.id
            ? {
                ...p,
                author: {
                  ...p.author,
                  full_name: res.user.full_name,
                  profile_image: res.user.profile_image,
                },
              }
            : p
        )
      );
      setEditing(false);
      setAvatarFile(null);
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview(null);
      showToast('Profile updated!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!profile) return;
    const currentStatus: FollowStatus =
      profile.follow_status ?? (profile.is_following ? 'accepted' : 'none');
    try {
      const res =
        currentStatus === 'none'
          ? await api.followUser(profile.id)
          : await api.unfollowUser(profile.id);
      setProfile({
        ...profile,
        follow_status: res.follow_status,
        is_following: res.following,
        followers_count: res.followers_count,
      });

      if (res.follow_status === 'pending') {
        showToast(`Follow request sent to @${profile.username}`, 'info');
      } else if (res.follow_status === 'accepted') {
        showToast(`Following @${profile.username}`, 'success');
        // Refresh profile so private/public posts appear immediately if newly accepted
        const refreshed = await api.getUserProfile(profile.id);
        setProfile(refreshed.user);
        setPosts(refreshed.posts);
      } else if (currentStatus === 'pending') {
        showToast('Follow request cancelled.', 'info');
      } else {
        showToast(`Unfollowed @${profile.username}`, 'info');
        if (profile.is_private) {
          setProfile((prev) => (prev ? { ...prev, can_view: false } : prev));
          setPosts([]);
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const fetchListPage = useCallback(
    async (
      mode: 'followers' | 'following',
      userId: number,
      q: string,
      offset: number,
      append: boolean
    ) => {
      if (append) setLoadingMoreList(true);
      else setLoadingList(true);
      try {
        const params = { q: q.trim() || undefined, limit: 25, offset };
        const res =
          mode === 'followers'
            ? await api.getFollowers(userId, params)
            : await api.getFollowing(userId, params);
        setListUsers((prev) => (append ? [...prev, ...res.users] : res.users));
        setListHasMore(Boolean(res.hasMore));
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not load list.', 'error');
        if (!append) setListModalMode(null);
      } finally {
        setLoadingList(false);
        setLoadingMoreList(false);
      }
    },
    [showToast]
  );

  const openListModal = useCallback(
    async (mode: 'followers' | 'following') => {
      if (!profile) return;
      if (!isOwnProfile && profile.can_view === false) return;
      setListModalMode(mode);
      setListQuery('');
      setListUsers([]);
      await fetchListPage(mode, profile.id, '', 0, false);
    },
    [profile, isOwnProfile, fetchListPage]
  );

  useEffect(() => {
    if (!listModalMode || !profile) return;
    const timer = window.setTimeout(() => {
      void fetchListPage(listModalMode, profile.id, listQuery, 0, false);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [listQuery, listModalMode, profile?.id, fetchListPage]);

  const handleListFollowToggle = async (person: SearchUserResult) => {
    setListBusyIds((prev) => new Set(prev).add(person.id));
    try {
      const res =
        person.follow_status === 'none'
          ? await api.followUser(person.id)
          : await api.unfollowUser(person.id);
      const nextStatus: FollowStatus = res.follow_status;
      setListUsers((prev) =>
        prev.map((u) => (u.id === person.id ? { ...u, follow_status: nextStatus } : u))
      );
      if (isOwnProfile) {
        setProfile((prev) => {
          if (!prev) return prev;
          const delta =
            person.follow_status === 'accepted' && nextStatus !== 'accepted'
              ? -1
              : person.follow_status !== 'accepted' && nextStatus === 'accepted'
                ? 1
                : 0;
          return {
            ...prev,
            following_count: Math.max(0, (prev.following_count ?? 0) + delta),
          };
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setListBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(person.id);
        return next;
      });
    }
  };

  const handleRemoveFollower = async (followerId: number, username: string) => {
    try {
      const res = await api.removeFollower(followerId);
      setListUsers((prev) => prev.filter((u) => u.id !== followerId));
      setProfile((prev) =>
        prev ? { ...prev, followers_count: res.followers_count } : prev
      );
      showToast(`Removed @${username} from your followers.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove follower.', 'error');
    }
  };

  const handleBlockUser = async () => {
    if (!profile) return;
    setBlocking(true);
    try {
      await api.blockUser(profile.id);
      showToast(`Blocked @${profile.username}.`, 'info');
      navigate('/feed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not block user.', 'error');
    } finally {
      setBlocking(false);
      setConfirmBlock(false);
    }
  };

  return (
    <AppLayout>
      {loading ? (
        <ProfileSkeleton />
      ) : loadError ? (
        <EmptyState
          title="Could not load profile"
          description={loadError}
          action={
            <button
              type="button"
              onClick={() => setReloadTick((t) => t + 1)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white"
            >
              Retry
            </button>
          }
        />
      ) : !profile ? (
        <EmptyState
          title="User not found"
          description="This user profile could not be found."
        />
      ) : (
        <div className="space-y-5">
          {/* Profile Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm">
            {/* Banner */}
            <div className="h-28 sm:h-32 bg-gradient-to-r from-[#1F7A7A] via-teal-600 to-emerald-600" />

            <div className="px-5 sm:px-6 pb-6">
              <div className="flex flex-wrap items-end justify-between gap-4 -mt-12 mb-4">
                <Avatar
                  name={profile.full_name}
                  src={avatarPreview || profile.profile_image}
                  size="xl"
                  isOnline={
                    profile.is_online || onlineUserIds.has(profile.id) ? true : undefined
                  }
                  className="ring-4 ring-white dark:ring-slate-900 rounded-full"
                />

                {isOwnProfile ? (
                  <button
                    type="button"
                    onClick={() => setEditing((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    {editing ? <X className="w-4 h-4" /> : <Edit3 className="w-4 h-4" />}
                    {editing ? 'Cancel' : 'Edit Profile'}
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    {(() => {
                      const status: FollowStatus =
                        profile.follow_status ?? (profile.is_following ? 'accepted' : 'none');
                      const canMsg =
                        status === 'accepted' || profile.follows_viewer === 'accepted';
                      return (
                        <>
                          <button
                            type="button"
                            onClick={handleToggleFollow}
                            className={`min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-all active:scale-95 ${
                              status === 'accepted'
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                                : status === 'pending'
                                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100'
                                  : 'bg-[#1F7A7A] hover:bg-[#196565] text-white shadow-sm'
                            }`}
                          >
                            {status === 'accepted' ? (
                              <>
                                <UserCheck className="w-4 h-4" />
                                Following
                              </>
                            ) : status === 'pending' ? (
                              <>
                                <Clock className="w-4 h-4" />
                                Requested
                              </>
                            ) : (
                              <>
                                <UserPlus className="w-4 h-4" />
                                Follow
                              </>
                            )}
                          </button>
                          {canMsg && (
                            <Link
                              to={`/messages/${profile.id}`}
                              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                            >
                              <MessageCircle className="w-4 h-4" />
                              Message
                            </Link>
                          )}
                        </>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => setConfirmBlock((prev) => !prev)}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      title={`Block @${profile.username}`}
                      aria-label={`Block @${profile.username}`}
                    >
                      <Ban className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {confirmBlock && !isOwnProfile && (
                <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-rose-800 dark:text-rose-200 font-medium">
                    Block @{profile.username}? Follows in both directions will be removed and you will be hidden from each other.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmBlock(false)}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={blocking}
                      onClick={handleBlockUser}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50"
                    >
                      {blocking ? 'Blocking...' : 'Confirm Block'}
                    </button>
                  </div>
                </div>
              )}

              {editing ? (
                <form onSubmit={handleSaveProfile} className="space-y-4 pt-2">
                  <div className="flex items-center gap-3">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleAvatarChange(e.target.files?.[0])}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300 hover:bg-[#1F7A7A]/20"
                    >
                      <Camera className="w-4 h-4" />
                      Change Profile Picture
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                      maxLength={60}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Bio
                    </label>
                    <textarea
                      value={editBio}
                      onChange={(e) => setEditBio(e.target.value)}
                      rows={3}
                      maxLength={300}
                      placeholder="Tell people a little about yourself..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196565] text-white disabled:opacity-60"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h1 className="text-xl sm:text-2xl font-bold">{profile.full_name}</h1>
                      {profile.is_private && (
                        <Lock className="w-4 h-4 text-slate-400" aria-label="Private account" />
                      )}
                      {(onlineUserIds.has(profile.id) || profile.is_online) ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Online
                        </span>
                      ) : profile.last_active_at ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          Active {formatRelativeTime(profile.last_active_at)}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-sm text-slate-500 dark:text-slate-400">@{profile.username}</p>
                  </div>

                  {profile.bio && (
                    <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                      {profile.bio}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-5 pt-2 text-sm">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {profile.posts_count ?? posts.length}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-slate-400">Posts</span>
                    </div>
                    <button
                      type="button"
                      disabled={!isOwnProfile && profile.can_view === false}
                      onClick={() => openListModal('followers')}
                      className="disabled:cursor-default hover:underline disabled:no-underline"
                    >
                      <span className="font-bold text-slate-900 dark:text-white">
                        {profile.followers_count ?? 0}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-slate-400">Followers</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isOwnProfile && profile.can_view === false}
                      onClick={() => openListModal('following')}
                      className="disabled:cursor-default hover:underline disabled:no-underline"
                    >
                      <span className="font-bold text-slate-900 dark:text-white">
                        {profile.following_count ?? 0}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-slate-400">Following</span>
                    </button>
                    <div className="flex items-center gap-1 text-xs text-slate-400">
                      <Calendar className="w-3.5 h-3.5" />
                      Joined {formatFullDate(profile.created_at)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Private Account Gate or User's Posts */}
          {!isOwnProfile && profile.can_view === false ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-8 text-center shadow-sm space-y-2">
              <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold">This account is private</h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                Follow @{profile.username} to see their posts, photos, comments, and followers.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Posts / Saved Tabs */}
              <div className="flex items-center border-b border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab('posts')}
                  className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 text-xs font-semibold border-b-2 transition-colors ${
                    activeTab === 'posts'
                      ? 'border-[#1F7A7A] text-[#1F7A7A] dark:text-teal-300'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Grid3X3 className="w-4 h-4" />
                  Posts
                </button>
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('saved');
                      setLoadingSaved(true);
                      api
                        .getSavedPosts({ limit: 30, offset: 0 })
                        .then((res) => setSavedPosts(res.posts))
                        .catch(() => setSavedPosts([]))
                        .finally(() => setLoadingSaved(false));
                    }}
                    className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 text-xs font-semibold border-b-2 transition-colors ${
                      activeTab === 'saved'
                        ? 'border-[#1F7A7A] text-[#1F7A7A] dark:text-teal-300'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" />
                    Saved
                  </button>
                )}
              </div>

              {activeTab === 'saved' && isOwnProfile ? (
                loadingSaved ? (
                  <ListSkeleton rows={3} />
                ) : savedPosts.length === 0 ? (
                  <EmptyState
                    title="No saved posts yet"
                    description="Tap the bookmark icon on any post to save it here."
                  />
                ) : (
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                    {savedPosts.map((post) => (
                      <Link
                        key={post.id}
                        to={`/posts/${post.id}`}
                        className="aspect-square rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-800 group"
                      >
                        {post.image_path ? (
                          <img
                            src={thumbnailUrl(post.image_path, 480)}
                            alt={post.content || `Saved post by @${post.author.username}`}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        ) : (
                          <div className="w-full h-full p-2.5 flex items-center justify-center text-center bg-white dark:bg-slate-900">
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-4">
                              {post.content}
                            </p>
                          </div>
                        )}
                      </Link>
                    ))}
                  </div>
                )
              ) : posts.length === 0 ? (
                <EmptyState
                  title="No posts yet"
                  description={
                    isOwnProfile
                      ? "You haven't published any posts yet. Share something on the Home feed!"
                      : `@${profile.username} hasn't shared any posts yet.`
                  }
                />
              ) : (
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {posts.map((post) => (
                    <Link
                      key={post.id}
                      to={`/posts/${post.id}`}
                      className="aspect-square rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-800 group"
                    >
                      {post.image_path ? (
                        <img
                          src={thumbnailUrl(post.image_path, 480)}
                          alt={post.content || `Post by @${post.author.username}`}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <div className="w-full h-full p-2.5 flex items-center justify-center text-center bg-white dark:bg-slate-900">
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-4">
                            {post.content}
                          </p>
                        </div>
                      )}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Followers / Following Modal */}
          {listModalMode && (
            <div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setListModalMode(null)}
            >
              <div
                className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold capitalize">{listModalMode}</h3>
                    <button
                      type="button"
                      onClick={() => setListModalMode(null)}
                      className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label="Close"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={listQuery}
                      onChange={(e) => setListQuery(e.target.value)}
                      placeholder={`Search ${listModalMode}...`}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                    />
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto p-3 space-y-2">
                  {loadingList ? (
                    <ListSkeleton rows={4} />
                  ) : listUsers.length === 0 ? (
                    <p className="text-center text-xs text-slate-500 py-8">
                      {listQuery.trim() ? `No matches for "${listQuery.trim()}".` : `No ${listModalMode} yet.`}
                    </p>
                  ) : (
                    <>
                      {listUsers.map((person) => {
                        const rowBusy = listBusyIds.has(person.id);
                        return (
                          <div
                            key={person.id}
                            className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/60"
                          >
                            <Link
                              to={`/users/${person.id}`}
                              onClick={() => setListModalMode(null)}
                              className="flex items-center gap-3 min-w-0 flex-1"
                            >
                              <Avatar name={person.full_name} src={person.profile_image} size="sm" />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">{person.full_name}</p>
                                <p className="text-xs text-slate-500 truncate">@{person.username}</p>
                              </div>
                            </Link>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {person.id !== currentUser?.id && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => handleListFollowToggle(person)}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
                                    person.follow_status === 'accepted'
                                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                      : person.follow_status === 'pending'
                                        ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                        : 'bg-[#1F7A7A] text-white'
                                  }`}
                                >
                                  {person.follow_status === 'accepted'
                                    ? 'Following'
                                    : person.follow_status === 'pending'
                                      ? 'Requested'
                                      : 'Follow'}
                                </button>
                              )}
                              {isOwnProfile && listModalMode === 'followers' && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFollower(person.id, person.username)}
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {listHasMore && profile && (
                        <button
                          type="button"
                          disabled={loadingMoreList}
                          onClick={() =>
                            fetchListPage(
                              listModalMode,
                              profile.id,
                              listQuery,
                              listUsers.length,
                              true
                            )
                          }
                          className="w-full py-2 rounded-xl text-xs font-semibold text-[#1F7A7A] dark:text-teal-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          {loadingMoreList ? 'Loading...' : 'Load more'}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AppLayout>
  );
}
