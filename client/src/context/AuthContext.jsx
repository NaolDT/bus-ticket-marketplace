import { createContext, useContext, useState } from 'react';
import { apiRequest, clearStoredAuth, getStoredAuth, setStoredAuth } from '../utils/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredAuth().user);

  const saveSession = (data) => {
    setStoredAuth({
      token: data.token,
      refreshToken: data.refreshToken,
      user: data.user,
    });
    setUser(data.user);
  };

  const login = async (phone, password) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { phone, password },
      auth: false,
    });
    saveSession(data);
    return data;
  };

  const registerPassenger = async (payload) => {
    const data = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
    saveSession(data);
    return data;
  };

  const refreshMe = async () => {
    const data = await apiRequest('/api/auth/me');
    setStoredAuth({ user: data.user });
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    const { refreshToken } = getStoredAuth();
    if (refreshToken) {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        body: { refreshToken },
        auth: false,
      }).catch(() => {});
    }
    clearStoredAuth();
    setUser(null);
  };

  const logoutAll = async () => {
    await apiRequest('/api/auth/logout-all', { method: 'POST' }).catch(() => {});
    clearStoredAuth();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, login, registerPassenger, refreshMe, logout, logoutAll }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
