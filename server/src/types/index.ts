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

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
      sessionId?: string;
    }
  }
}
