import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api, { setCsrfToken, getCsrfToken } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadMe = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get('/auth/me');
      setUser(data?.user || null);
    } catch (err) {
      // 401 is expected when not logged in
      if (err.status !== 401) {
        setError(err.message);
      }
      setUser(null);
      // If unauthenticated, clear stale csrf token
      if (err.status === 401) setCsrfToken('');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const login = useCallback(async (email, password) => {
    const data = await api.post('/auth/login', { email, password });
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    setUser(data?.user || null);
    return data?.user || null;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
      setCsrfToken('');
    }
  }, []);

  const value = useMemo(() => {
    const role = user?.role || null;
    return {
      user,
      role,
      loading,
      error,
      login,
      logout,
      loadMe,
      refresh: loadMe,
      isAuthenticated: !!user,
      isAdmin: role === 'admin',
      isTeacher: role === 'teacher',
      isStudent: role === 'student',
      isParent: role === 'parent',
      studentId: user?.studentId || null,
      teacherId: user?.teacherId || null,
      parentId: user?.parentId || null,
      csrfToken: getCsrfToken(),
    };
  }, [user, loading, error, login, logout, loadMe]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
