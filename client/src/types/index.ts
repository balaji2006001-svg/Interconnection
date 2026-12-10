export interface User {
  id: number;
  full_name: string;
  username: string;
  email: string;
  profile_image: string | null;
  bio: string;
  is_private?: boolean;
  show_activity_status?: boolean;
  last_active_at?: string | null;
  created_at: string;
}

export type FollowStatus = 'none' | 'pending' | 'accepted';

export interface UserCard {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  bio: string;
  created_at: string;
  is_private?: boolean;
  posts_count?: number;
  followers_count?: number;
  following_count?: number;
  is_following?: boolean;
  follow_status?: FollowStatus;
  follows_viewer?: FollowStatus;
  can_view?: boolean;
  is_online: boolean;
  last_active_at?: string | null;
}

export interface SearchUserResult {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  is_private: boolean;
  follow_status: FollowStatus;
}

export interface FollowRequestItem {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  is_private: boolean;
  requested_at: string;
}

export interface BlockedUserItem {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  blocked_at: string;
}

export interface AuthorSummary {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
}

export interface Comment {
  id: number;
  post_id: number;
  user_id: number;
  comment_text: string;
  created_at: string;
  author: AuthorSummary;
}

export interface Post {
  id: number;
  user_id: number;
  content: string;
  image_path: string | null;
  created_at: string;
  updated_at: string;
  author: AuthorSummary;
  likes_count: number;
  comments_count: number;
  liked_by_me: boolean;
  saved_by_me?: boolean;
}

export interface NotificationItem {
  id: number;
  recipient_id: number;
  sender_id: number;
  type:
    | 'like'
    | 'comment'
    | 'follow'
    | 'follow_request'
    | 'follow_accepted'
    | 'channel_join_request'
    | 'channel_join_approved'
    | 'channel_join_rejected';
  post_id: number | null;
  channel_id: number | null;
  channel_name: string | null;
  is_read: boolean;
  created_at: string;
  sender: AuthorSummary;
  post_excerpt: string | null;
}

export type ChannelVisibility = 'public' | 'private';
export type ChannelMemberRole = 'owner' | 'admin' | 'member';

export interface Channel {
  id: number;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  channel_code: string | null;
  has_password: boolean;
  owner_id: number;
  created_at: string;
  members_count: number;
  online_count: number;
  pending_requests_count: number;
  is_member: boolean;
  my_role: ChannelMemberRole | null;
  owner: AuthorSummary;
}

export interface ChannelMember {
  user_id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  role: ChannelMemberRole;
  joined_at: string;
  is_online: boolean;
}

export interface ChannelMessage {
  id: number;
  channel_id: number;
  user_id: number;
  content: string;
  media_path: string | null;
  created_at: string;
  author: AuthorSummary;
}

export interface ChannelJoinRequest {
  id: number;
  channel_id: number;
  user_id: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  created_at: string;
  reviewed_at: string | null;
  user: AuthorSummary;
}

export interface MyJoinRequest {
  id: number;
  channel_id: number | null;
  channel_name: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  created_at: string;
  reviewed_at: string | null;
}

export interface DirectMessage {
  id: number;
  sender_id: number;
  recipient_id: number;
  content: string;
  read_at: string | null;
  created_at: string;
}

export interface ConversationSummary {
  peer: {
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
    is_online: boolean;
    last_active_at: string | null;
  };
  last_message: {
    id: number;
    sender_id: number;
    content: string;
    read_at: string | null;
    created_at: string;
  };
  unread_count: number;
  can_message: boolean;
}
