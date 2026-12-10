import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Camera,
  Edit3,
  UserPlus,
  UserCheck,
  Clock,
  Lock,
  Ban,
  Calendar,
  Save,
  X,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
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

  const [profile, setProfile] = useState<UserCard | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [blocking, setBlocking] = useState(false);

  // Followers / Following modal
  const [listModalMode, setListModalMode] = useState<'followers' | 'following' | null>(null);
  const [listUsers, setListUsers] = useState<SearchUserResult[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // Edit profile state
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!targetUserId) return;

    setLoading(true);
    setEditing(false);
    api
      .getUserProfile(targetUserId)
      .then((res) => {
        setProfile(res.user);
        setPosts(res.posts);
        setEditName(res.user.full_name);
        setEditBio(res.user.bio || '');
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load profile.', 'error');
        setProfile(null);
      })
      .finally(() => setLoading(false));
  }, [targetUserId, showToast]);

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

  const handleAvatarChange = (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())) {
      showToast('Only JPG, PNG, and WEBP images are allowed.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Profile image must be 5 MB or less.', 'error');
      return;
    }
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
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

  const openListModal = useCallback(
    async (mode: 'followers' | 'following') => {
      if (!profile) return;
      if (!isOwnProfile && profile.can_view === false) return;
      setListModalMode(mode);
      setLoadingList(true);
      try {
        const res =
          mode === 'followers'
            ? await api.getFollowers(profile.id)
            : await api.getFollowing(profile.id);
        setListUsers(res.users);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not load list.', 'error');
        setListModalMode(null);
      } finally {
        setLoadingList(false);
      }
    },
    [profile, isOwnProfile, showToast]
  );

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
        <LoadingSpinner label="Loading profile..." />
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
                      return (
                        <button
                          type="button"
                          onClick={handleToggleFollow}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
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
                      onChange={(e) => handleAvatarChange(e.target.files?.[0])}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950"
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
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                      placeholder="Tell the local community about yourself..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:opacity-95 disabled:opacity-60"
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
              <h2 className="text-base font-bold px-1">Posts by {profile.full_name}</h2>
              {posts.length === 0 ? (
                <EmptyState
                  title="No posts yet"
                  description={
                    isOwnProfile
                      ? "You haven't published any posts yet. Share something on the Home Feed!"
                      : `@${profile.username} hasn't shared any posts yet.`
                  }
                />
              ) : (
                posts.map((post) => (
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
                ))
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
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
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

                <div className="max-h-96 overflow-y-auto p-3 space-y-2">
                  {loadingList ? (
                    <LoadingSpinner label={`Loading ${listModalMode}...`} />
                  ) : listUsers.length === 0 ? (
                    <p className="text-center text-xs text-slate-500 py-8">
                      No {listModalMode} yet.
                    </p>
                  ) : (
                    listUsers.map((person) => (
                      <div
                        key={person.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/60"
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
                        {isOwnProfile && listModalMode === 'followers' && (
                          <button
                            type="button"
                            onClick={() => handleRemoveFollower(person.id, person.username)}
                            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-600"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))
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
