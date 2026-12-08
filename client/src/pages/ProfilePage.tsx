import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Camera,
  Edit3,
  UserPlus,
  UserCheck,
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
import { Post, UserCard } from '../types';
import { formatFullDate } from '../utils/format';

export function ProfilePage() {
  const { id } = useParams();
  const { user: currentUser, setUser: setCurrentUser } = useAuth();
  const { connected, onlineUserIds, socket } = useSocket();
  const { showToast } = useToast();

  const targetUserId = id ? Number(id) : currentUser?.id;
  const isOwnProfile = Boolean(currentUser && targetUserId === currentUser.id);

  const [profile, setProfile] = useState<UserCard | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);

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
    try {
      const res = profile.is_following
        ? await api.unfollowUser(profile.id)
        : await api.followUser(profile.id);
      setProfile({
        ...profile,
        is_following: res.following,
        followers_count: res.followers_count,
      });
      showToast(
        res.following ? `Following @${profile.username}` : `Unfollowed @${profile.username}`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  return (
    <AppLayout>
      {loading ? (
        <LoadingSpinner label="Loading profile..." />
      ) : !profile ? (
        <EmptyState
          title="User not found"
          description="This user profile could not be found on the local network."
        />
      ) : (
        <div className="space-y-5">
          {/* Profile Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm">
            {/* Banner */}
            <div className="h-28 sm:h-32 bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600" />

            <div className="px-5 sm:px-6 pb-6">
              <div className="flex flex-wrap items-end justify-between gap-4 -mt-12 mb-4">
                <Avatar
                  name={profile.full_name}
                  src={avatarPreview || profile.profile_image}
                  size="xl"
                  isOnline={connected ? onlineUserIds.has(profile.id) : profile.is_online}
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
                  <button
                    type="button"
                    onClick={handleToggleFollow}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                      profile.is_following
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700'
                        : 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-sm hover:opacity-95'
                    }`}
                  >
                    {profile.is_following ? (
                      <>
                        <UserCheck className="w-4 h-4" />
                        Following
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-4 h-4" />
                        Follow
                      </>
                    )}
                  </button>
                )}
              </div>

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
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                          onlineUserIds.has(profile.id) || profile.is_online
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            onlineUserIds.has(profile.id) || profile.is_online
                              ? 'bg-emerald-500'
                              : 'bg-slate-400'
                          }`}
                        />
                        {onlineUserIds.has(profile.id) || profile.is_online ? 'Online' : 'Offline'}
                      </span>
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
                        {posts.length}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-slate-400">Posts</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {profile.followers_count ?? 0}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-slate-400">Followers</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {profile.following_count ?? 0}
                      </span>{' '}
                      <span className="text-slate-500 dark:text-slate-400">Following</span>
                    </div>
                    <div className="flex items-center gap-1 text-xs text-slate-400">
                      <Calendar className="w-3.5 h-3.5" />
                      Joined {formatFullDate(profile.created_at)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* User's Posts */}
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
        </div>
      )}
    </AppLayout>
  );
}
