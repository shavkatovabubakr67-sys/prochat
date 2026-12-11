import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';
import type { AuthUser } from '../types';

interface BootstrapStatus {
  needsOwnerSetup: boolean;
  platformName: string;
  inviteOnly: boolean;
  minPasswordLength: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  bootstrapStatus: BootstrapStatus | null;
  refreshMe: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(null);

  const refreshBootstrap = useCallback(async () => {
    try {
      const status = await api.get<BootstrapStatus>('/api/auth/bootstrap-status');
      setBootstrapStatus(status);
    } catch {
      // ignore
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const data = await api.get<{ user: AuthUser }>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await Promise.all([refreshBootstrap(), refreshMe()]);
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshBootstrap, refreshMe]);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore
    }
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, bootstrapStatus, refreshMe, refreshBootstrap, setUser, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth AuthProvider ichida ishlatilishi kerak');
  return ctx;
}
