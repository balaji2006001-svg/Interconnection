import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, api, clearAuthToken, setAuthToken } from '../services/api';
import { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  refreshUser: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<User>;
  verifyRegistrationCode: (email: string, code: string) => Promise<User>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await api.me();
      setUser(data.user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearAuthToken();
      }
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (identifier: string, password: string) => {
    const data = await api.login({ identifier, password });
    if (data.token) {
      setAuthToken(data.token);
    }
    setUser(data.user);
    return data.user;
  }, []);

  const verifyRegistrationCode = useCallback(async (email: string, code: string) => {
    const data = await api.verifyRegistrationCode({ email, code });
    if (data.token) {
      setAuthToken(data.token);
    }
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      clearAuthToken();
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, setUser, refreshUser, login, verifyRegistrationCode, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
