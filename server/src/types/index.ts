export type ChannelVisibility = 'public' | 'private';
export type ChannelMemberRole = 'owner' | 'member';

export interface PublicUser {
  id: number;
  full_name: string;
  username: string;
  email: string;
  profile_image: string | null;
  bio: string;
  created_at: string;
}

export interface UserSummary {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  bio: string;
  created_at: string;
}

export interface ChannelRecord {
  id: number;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  owner_id: number;
  created_at: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
      sessionId?: string;
      channel?: ChannelRecord;
      channelRole?: ChannelMemberRole | null;
    }
  }
}
