import { apiUrl } from '../config/env';
import {
  BlockedUserItem,
  Channel,
  ChannelJoinRequest,
  ChannelMember,
  ChannelMessage,
  ChannelVisibility,
  Comment,
  ConversationSummary,
  DirectMessage,
  FollowRequestItem,
  FollowStatus,
  MyJoinRequest,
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

const REQUEST_TIMEOUT_MS = 30000;

function friendlyHttpError(status: number, rawMsg: string, code?: string): string {
  if (code === 'NOT_FOUND' || /api endpoint not found/i.test(rawMsg)) {
    return 'This action is temporarily unavailable. Please try again in a moment.';
  }
  if (status === 404 && !rawMsg) {
    return 'The requested item could not be found.';
  }
  if (status === 408 || status === 504) {
    return 'The server took too long to respond. Please try again.';
  }
  if (status >= 500) {
    return rawMsg && rawMsg.length < 160 && !/<[a-z][\s\S]*>/i.test(rawMsg)
      ? rawMsg
      : 'Something went wrong on our server. Please try again in a moment.';
  }
  return rawMsg || 'Something went wrong. Please try again.';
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

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const callerSignal = options.signal;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(url), {
      ...options,
      signal: controller.signal,
      credentials: 'include',
      headers: {
        ...headers,
        ...(options.headers as Record<string, string> | undefined),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        'The server took too long to respond. Please check your connection and try again.',
        408,
        'TIMEOUT'
      );
    }
    throw new ApiError(
      'Could not reach Meshly right now. Please check your internet connection and try again.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    window.clearTimeout(timeoutId);
    if (callerSignal) {
      callerSignal.removeEventListener('abort', onCallerAbort);
    }
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const rawMsg = typeof data.error === 'string' ? data.error : '';
    const friendlyMessage = friendlyHttpError(response.status, rawMsg, data.code);
    throw new ApiError(
      friendlyMessage,
      response.status,
      data.code,
      data.retryAfterSeconds
    );
  }

  return data as T;
}

export const api = {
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
    return apiFetch<{ posts: Post[]; hasMore?: boolean }>(`/api/posts${qs ? `?${qs}` : ''}`);
  },

  getExplorePosts: (params?: { limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString();
    return apiFetch<{ posts: Post[]; hasMore?: boolean }>(`/api/posts/explore${qs ? `?${qs}` : ''}`);
  },

  getSavedPosts: (params?: { limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString();
    return apiFetch<{ posts: Post[]; hasMore?: boolean }>(`/api/posts/saved${qs ? `?${qs}` : ''}`);
  },

  getPost: (postId: number) =>
    apiFetch<{ post: Post; comments: Comment[] }>(`/api/posts/${postId}`),

  createPost: (formData: FormData, onProgress?: (percent: number) => void) => {
    if (!onProgress) {
      return apiFetch<{ post: Post }>('/api/posts', {
        method: 'POST',
        body: formData,
      });
    }

    return new Promise<{ post: Post }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', apiUrl('/api/posts'));
      xhr.withCredentials = true;
      const token = getAuthToken();
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      };
      xhr.onload = () => {
        onProgress(100);
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(data as { post: Post });
          } else {
            reject(new ApiError(data.error || 'Failed to publish post.', xhr.status, data.code));
          }
        } catch {
          reject(new ApiError('Failed to parse server response.', xhr.status || 500));
        }
      };
      xhr.onerror = () => {
        reject(new ApiError('Network error while uploading post.', 0));
      };
      xhr.send(formData);
    });
  },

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

  savePost: (postId: number) =>
    apiFetch<{ postId: number; saved: boolean }>(`/api/posts/${postId}/save`, {
      method: 'POST',
    }),

  unsavePost: (postId: number) =>
    apiFetch<{ postId: number; saved: boolean }>(`/api/posts/${postId}/save`, {
      method: 'DELETE',
    }),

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
    apiFetch<{ user: User; autoApprovedCount?: number }>('/api/users/privacy-settings', {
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

  getFollowers: (userId: number, params?: { q?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ users: SearchUserResult[]; hasMore?: boolean }>(
      `/api/users/${userId}/followers${suffix}`
    );
  },

  getFollowing: (userId: number, params?: { q?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ users: SearchUserResult[]; hasMore?: boolean }>(
      `/api/users/${userId}/following${suffix}`
    );
  },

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

  // Direct Messages
  getConversations: () =>
    apiFetch<{ conversations: ConversationSummary[]; unreadCount: number }>(
      '/api/messages/conversations'
    ),

  getUnreadMessagesCount: () =>
    apiFetch<{ unreadCount: number }>('/api/messages/unread-count'),

  getConversationThread: (userId: number, params?: { beforeId?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.beforeId) qs.set('beforeId', String(params.beforeId));
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{
      peer: {
        id: number;
        full_name: string;
        username: string;
        profile_image: string | null;
        is_online: boolean;
        last_active_at: string | null;
      };
      canMessage: boolean;
      messages: DirectMessage[];
      hasMore: boolean;
      unreadCount: number;
    }>(`/api/messages/${userId}${suffix}`);
  },

  sendDirectMessage: (userId: number, content: string) =>
    apiFetch<{ message: DirectMessage }>(`/api/messages/${userId}`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  markThreadAsRead: (userId: number) =>
    apiFetch<{ unreadCount: number; markedIds: number[] }>(`/api/messages/${userId}/read`, {
      method: 'POST',
    }),

  deleteDirectMessage: (messageId: number) =>
    apiFetch<{ message: string; messageId: number }>(`/api/messages/item/${messageId}`, {
      method: 'DELETE',
    }),

  deleteMyAccount: (current_password: string) =>
    apiFetch<{ message: string }>('/api/users/me', {
      method: 'DELETE',
      body: JSON.stringify({ current_password }),
    }),
};
