import { apiUrl } from '../config/env';
import {
  BlockedUserItem,
  Channel,
  ChannelJoinRequest,
  ChannelMember,
  ChannelMessage,
  ChannelVisibility,
  Comment,
  FollowRequestItem,
  FollowStatus,
  MyJoinRequest,
  NetworkInfo,
  NotificationItem,
  Post,
  SearchUserResult,
  User,
  UserCard,
} from '../types';

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;
  constructor(message: string, status: number, code?: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const AUTH_TOKEN_KEY = 'meshly_session_token';

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | undefined | null): void {
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token.trim());
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors in restricted webviews
  }
}

export function clearAuthToken(): void {
  try {
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {};

  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const token = getAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(apiUrl(url), {
    ...options,
    credentials: 'include',
    headers: {
      ...headers,
      ...(options.headers as Record<string, string> | undefined),
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      data.error || 'Request failed. Please try again.',
      response.status,
      data.code,
      data.retryAfterSeconds
    );
  }

  return data as T;
}

export const api = {
  // Network info
  getNetworkInfo: () => apiFetch<NetworkInfo>('/api/network-info'),

  // Auth & Email Verification
  requestRegistrationCode: (payload: {
    full_name: string;
    username: string;
    email: string;
    password: string;
    confirm_password: string;
  }) =>
    apiFetch<{
      message: string;
      email: string;
      expiresInSeconds: number;
      resendCooldownSeconds: number;
    }>('/api/auth/register/request-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resendRegistrationCode: (email: string) =>
    apiFetch<{
      message: string;
      email: string;
      expiresInSeconds: number;
      resendCooldownSeconds: number;
    }>('/api/auth/register/resend-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  verifyRegistrationCode: (payload: { email: string; code: string }) =>
    apiFetch<{ user: User; token?: string }>('/api/auth/register/verify-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { identifier: string; password: string }) =>
    apiFetch<{ user: User; token?: string }>('/api/auth/login', {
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

  // Users & Privacy
  searchUsers: (query: string) =>
    apiFetch<{ users: SearchUserResult[] }>(`/api/users/search?q=${encodeURIComponent(query)}`),

  getUserProfile: (userId: number) =>
    apiFetch<{ user: UserCard; posts: Post[] }>(`/api/users/${userId}`),

  updateProfile: (formData: FormData) =>
    apiFetch<{ user: User }>('/api/users/profile', {
      method: 'PUT',
      body: formData,
    }),

  updatePrivacySettings: (payload: {
    is_private?: boolean;
    show_activity_status?: boolean;
  }) =>
    apiFetch<{ user: User }>('/api/users/privacy-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  followUser: (userId: number) =>
    apiFetch<{ follow_status: FollowStatus; following: boolean; followers_count: number }>(
      `/api/users/${userId}/follow`,
      { method: 'POST' }
    ),

  unfollowUser: (userId: number) =>
    apiFetch<{ follow_status: FollowStatus; following: boolean; followers_count: number }>(
      `/api/users/${userId}/follow`,
      { method: 'DELETE' }
    ),

  getFollowRequests: () =>
    apiFetch<{ requests: FollowRequestItem[] }>('/api/users/follow-requests'),

  acceptFollowRequest: (followerId: number) =>
    apiFetch<{ message: string; followers_count: number }>(
      `/api/users/follow-requests/${followerId}/accept`,
      { method: 'POST' }
    ),

  declineFollowRequest: (followerId: number) =>
    apiFetch<{ message: string }>(`/api/users/follow-requests/${followerId}/decline`, {
      method: 'POST',
    }),

  removeFollower: (followerId: number) =>
    apiFetch<{ message: string; followers_count: number }>(
      `/api/users/${followerId}/follower`,
      { method: 'DELETE' }
    ),

  getFollowers: (userId: number) =>
    apiFetch<{ users: SearchUserResult[] }>(`/api/users/${userId}/followers`),

  getFollowing: (userId: number) =>
    apiFetch<{ users: SearchUserResult[] }>(`/api/users/${userId}/following`),

  blockUser: (userId: number) =>
    apiFetch<{ message: string }>(`/api/users/${userId}/block`, { method: 'POST' }),

  unblockUser: (userId: number) =>
    apiFetch<{ message: string }>(`/api/users/${userId}/block`, { method: 'DELETE' }),

  getBlockedUsers: () => apiFetch<{ users: BlockedUserItem[] }>('/api/users/blocked'),

  // Notifications
  getNotifications: () =>
    apiFetch<{
      notifications: NotificationItem[];
      unreadCount: number;
      pendingRequestsCount?: number;
    }>('/api/notifications'),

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
    password?: string;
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
      joinRequests: ChannelJoinRequest[];
    }>(`/api/channels/${channelId}`),

  updateChannel: (
    channelId: number,
    payload: { name?: string; description?: string; visibility?: ChannelVisibility; password?: string }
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

  requestJoinPrivateChannel: (payload: { channel_code: string; password: string }) =>
    apiFetch<{ message: string; request: MyJoinRequest }>('/api/channels/request-join', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyJoinRequests: () =>
    apiFetch<{ requests: MyJoinRequest[] }>('/api/channels/my-requests'),

  cancelMyJoinRequest: (requestId: number) =>
    apiFetch<{ message: string }>(`/api/channels/my-requests/${requestId}`, {
      method: 'DELETE',
    }),

  getChannelJoinRequests: (channelId: number) =>
    apiFetch<{ requests: ChannelJoinRequest[] }>(`/api/channels/${channelId}/requests`),

  approveChannelJoinRequest: (channelId: number, requestId: number) =>
    apiFetch<{
      message: string;
      members: ChannelMember[];
      online_count: number;
      joinRequests: ChannelJoinRequest[];
    }>(`/api/channels/${channelId}/requests/${requestId}/approve`, {
      method: 'POST',
    }),

  rejectChannelJoinRequest: (channelId: number, requestId: number) =>
    apiFetch<{ message: string; joinRequests: ChannelJoinRequest[] }>(
      `/api/channels/${channelId}/requests/${requestId}/reject`,
      { method: 'POST' }
    ),

  changeChannelPassword: (channelId: number, password: string) =>
    apiFetch<{ message: string; channel: Channel }>(`/api/channels/${channelId}/password`, {
      method: 'PUT',
      body: JSON.stringify({ password }),
    }),

  regenerateChannelCode: (channelId: number) =>
    apiFetch<{ message: string; channel_code: string; channel: Channel }>(
      `/api/channels/${channelId}/regenerate-code`,
      { method: 'POST' }
    ),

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
};
