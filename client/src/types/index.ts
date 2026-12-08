export interface User {
  id: number;
  full_name: string;
  username: string;
  email: string;
  profile_image: string | null;
  bio: string;
  created_at: string;
}

export interface UserCard {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  bio: string;
  created_at: string;
  posts_count?: number;
  followers_count?: number;
  following_count?: number;
  is_following?: boolean;
  is_online: boolean;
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
}

export interface NotificationItem {
  id: number;
  recipient_id: number;
  sender_id: number;
  type: 'like' | 'comment' | 'follow';
  post_id: number | null;
  is_read: boolean;
  created_at: string;
  sender: AuthorSummary;
  post_excerpt: string | null;
}

export interface NetworkAddress {
  interfaceName: string;
  address: string;
  url: string;
}

export interface NetworkInfo {
  port: number;
  addresses: NetworkAddress[];
  primaryUrl: string;
}
