const TOKEN_KEY = 'guzo_access_token';
const REFRESH_KEY = 'guzo_refresh_token';
const USER_KEY = 'guzo_user';

export function getStoredAuth() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    return {
      token,
      refreshToken,
      user: rawUser ? JSON.parse(rawUser) : null,
    };
  } catch {
    return { token: null, refreshToken: null, user: null };
  }
}

export function setStoredAuth({ token, refreshToken, user }) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

let refreshPromise = null;

async function tryRefreshToken() {
  const { refreshToken } = getStoredAuth();
  if (!refreshToken) return null;

  if (!refreshPromise) {
    refreshPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (res) => {
        if (!res.ok) {
          clearStoredAuth();
          return null;
        }
        const data = await res.json();
        setStoredAuth({
          token: data.token,
          refreshToken: data.refreshToken,
          user: data.user,
        });
        return data.token;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

export async function apiRequest(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const reqHeaders = { ...headers };
  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  if (auth) {
    const { token } = getStoredAuth();
    if (token) {
      reqHeaders.Authorization = `Bearer ${token}`;
    }
  }

  const doFetch = (hdrs) =>
    fetch(path, {
      method,
      headers: hdrs,
      body: body !== undefined && !(body instanceof FormData) ? JSON.stringify(body) : body,
    });

  let response = await doFetch(reqHeaders);

  if (response.status === 401 && auth) {
    const nextToken = await tryRefreshToken();
    if (nextToken) {
      reqHeaders.Authorization = `Bearer ${nextToken}`;
      response = await doFetch(reqHeaders);
    }
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/pdf') || contentType.includes('text/csv')) {
    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }
    return response;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}
