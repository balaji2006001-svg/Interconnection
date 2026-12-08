import {
  Channel,
  ChannelInvite,
  ChannelMember,
  ChannelMessage,
  ChannelVisibility,
  Comment,
  NetworkInfo,
  NotificationItem,
  Post,
  User,
  UserCard,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {};

  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      ...headers,
      ...(options.headers as Record<string, string> | undefined),
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.error || 'Request failed. Please try again.', response.status);
  }

  return data as T;
}

export const api = {
  // Network info
  getNetworkInfo: () => apiFetch<NetworkInfo>('/api/network-info'),

  // Auth
  register: (payload: {
    full_name: string;
    username: string;
    email: string;
    password: string;
    confirm_password: string;
  }) =>
    apiFetch<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { identifier: string; password: string }) =>
    apiFetch<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () =>
    apiFetch<{ message: string }>('/api/auth/logout', {
      method: 'POST',
    }),

  me: () => apiFetch<{ user: User }>('/api/auth/me'),

  changePassword: (payload: { current_password: string; new_password: string }) =>
    apiFetch<{ message: string }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Posts
  getPosts: (params?: { userId?: number; limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.userId) query.set('userId', String(params.userId));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString();
    return apiFetch<{ posts: Post[] }>(`/api/posts${qs ? `?${qs}` : ''}`);
  },

  getPost: (postId: number) =>
    apiFetch<{ post: Post; comments: Comment[] }>(`/api/posts/${postId}`),

  createPost: (formData: FormData) =>
    apiFetch<{ post: Post }>('/api/posts', {
      method: 'POST',
      body: formData,
    }),

  updatePost: (postId: number, content: string) =>
    apiFetch<{ post: Post }>(`/api/posts/${postId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),

  deletePost: (postId: number) =>
    apiFetch<{ message: string }>(`/api/posts/${postId}`, {
      method: 'DELETE',
    }),

  likePost: (postId: number) =>
    apiFetch<{ postId: number; liked: boolean; likes_count: number }>(
      `/api/posts/${postId}/like`,
      { method: 'POST' }
    ),

  unlikePost: (postId: number) =>
    apiFetch<{ postId: number; liked: boolean; likes_count: number }>(
      `/api/posts/${postId}/like`,
      { method: 'DELETE' }
    ),

  getComments: (postId: number) =>
    apiFetch<{ comments: Comment[] }>(`/api/posts/${postId}/comments`),

  addComment: (postId: number, commentText: string) =>
    apiFetch<{ comment: Comment; comments_count: number }>(
      `/api/posts/${postId}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ comment_text: commentText }),
      }
    ),

  deleteComment: (commentId: number) =>
    apiFetch<{ message: string; comments_count: number }>(
      `/api/comments/${commentId}`,
      { method: 'DELETE' }
    ),

  // Users
  getUsers: (query?: string) => {
    const qs = query ? `?q=${encodeURIComponent(query)}` : '';
    return apiFetch<{ users: UserCard[] }>(`/api/users${qs}`);
  },

  getOnlineUsers: () => apiFetch<{ users: UserCard[] }>('/api/users/online'),

  getUserProfile: (userId: number) =>
    apiFetch<{ user: UserCard; posts: Post[] }>(`/api/users/${userId}`),

  updateProfile: (formData: FormData) =>
    apiFetch<{ user: User }>('/api/users/profile', {
      method: 'PUT',
      body: formData,
    }),

  followUser: (userId: number) =>
    apiFetch<{ following: boolean; followers_count: number }>(
      `/api/users/${userId}/follow`,
      { method: 'POST' }
    ),

  unfollowUser: (userId: number) =>
    apiFetch<{ following: boolean; followers_count: number }>(
      `/api/users/${userId}/follow`,
      { method: 'DELETE' }
    ),

  // Notifications
  getNotifications: () =>
    apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>(
      '/api/notifications'
    ),

  markNotificationRead: (id: number) =>
    apiFetch<{ id: number; is_read: boolean; unreadCount: number }>(
      `/api/notifications/${id}/read`,
      { method: 'PUT' }
    ),

  markAllNotificationsRead: () =>
    apiFetch<{ unreadCount: number }>('/api/notifications/read-all', {
      method: 'PUT',
    }),

  // Channels
  getChannels: (query?: string) => {
    const qs = query ? `?q=${encodeURIComponent(query)}` : '';
    return apiFetch<{ channels: Channel[] }>(`/api/channels${qs}`);
  },

  createChannel: (payload: {
    name: string;
    description: string;
    visibility: ChannelVisibility;
  }) =>
    apiFetch<{ channel: Channel }>('/api/channels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getChannel: (channelId: number) =>
    apiFetch<{
      channel: Channel;
      members: ChannelMember[];
      online_count: number;
      online_user_ids: number[];
      messages: ChannelMessage[];
      invites: ChannelInvite[];
    }>(`/api/channels/${channelId}`),

  updateChannel: (
    channelId: number,
    payload: { name?: string; description?: string; visibility?: ChannelVisibility }
  ) =>
    apiFetch<{ channel: Channel }>(`/api/channels/${channelId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteChannel: (channelId: number) =>
    apiFetch<{ message: string }>(`/api/channels/${channelId}`, {
      method: 'DELETE',
    }),

  joinPublicChannel: (channelId: number) =>
    apiFetch<{ channel: Channel; members: ChannelMember[] }>(`/api/channels/${channelId}/join`, {
      method: 'POST',
    }),

  joinChannelByInvite: (token: string) =>
    apiFetch<{ channel: Channel }>(`/api/channels/join/${encodeURIComponent(token)}`, {
      method: 'POST',
    }),

  leaveChannel: (channelId: number) =>
    apiFetch<{ message: string }>(`/api/channels/${channelId}/leave`, {
      method: 'POST',
    }),

  removeChannelMember: (channelId: number, userId: number) =>
    apiFetch<{ message: string; members: ChannelMember[]; online_count: number }>(
      `/api/channels/${channelId}/members/${userId}`,
      { method: 'DELETE' }
    ),

  postChannelMessage: (channelId: number, formData: FormData) =>
    apiFetch<{ message: ChannelMessage }>(`/api/channels/${channelId}/messages`, {
      method: 'POST',
      body: formData,
    }),

  deleteChannelMessage: (channelId: number, messageId: number) =>
    apiFetch<{ message: string }>(`/api/channels/${channelId}/messages/${messageId}`, {
      method: 'DELETE',
    }),

  createChannelInvite: (channelId: number) =>
    apiFetch<{ invite: ChannelInvite }>(`/api/channels/${channelId}/invites`, {
      method: 'POST',
    }),

  revokeChannelInvite: (channelId: number, inviteId: number) =>
    apiFetch<{ message: string }>(`/api/channels/${channelId}/invites/${inviteId}`, {
      method: 'DELETE',
    }),
};
