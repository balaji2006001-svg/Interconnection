import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ApiError, api, clearAuthToken, setAuthToken } from '../services/api';
import { clearAllSwrCaches, readCache, removeCache, writeCache } from '../utils/cache';
import { User } from '../types';

const AUTH_USER_CACHE_KEY = 'auth_user';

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
  const initialCachedUser = readCache<User>(AUTH_USER_CACHE_KEY);
  const [user, setUserState] = useState<User | null>(initialCachedUser);
  // Never block the first screen if a cached session exists locally
  const [loading, setLoading] = useState<boolean>(!initialCachedUser);

  const setUser: React.Dispatch<React.SetStateAction<User | null>> = useCallback((updater) => {
    setUserState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next) {
        writeCache(AUTH_USER_CACHE_KEY, next);
      } else {
        removeCache(AUTH_USER_CACHE_KEY);
      }
      return next;
    });
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await api.me();
      setUser(data.user);
    } catch (err) {
      // Only log out when the server explicitly says the session/token is invalid (401)
      if (err instanceof ApiError && err.status === 401) {
        clearAuthToken();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const data = await api.login({ identifier, password });
      if (data.token) {
        setAuthToken(data.token);
      }
      setUser(data.user);
      return data.user;
    },
    [setUser]
  );

  const verifyRegistrationCode = useCallback(
    async (email: string, code: string) => {
      const data = await api.verifyRegistrationCode({ email, code });
      if (data.token) {
        setAuthToken(data.token);
      }
      setUser(data.user);
      return data.user;
    },
    [setUser]
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network errors on logout
    } finally {
      clearAuthToken();
      clearAllSwrCaches();
      setUserState(null);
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
