export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

const REQUEST_TIMEOUT_MS = 15000;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// ---- Session storage: "Ghi nhớ đăng nhập" thật ----
// persistent (checkbox) -> localStorage (giữ 7 ngày theo refresh token).
// Không check -> sessionStorage (đóng tab là hết phiên).
function safeGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function getAccessToken(): string | null {
  return safeGet(localStorage, 'token') || safeGet(sessionStorage, 'token');
}

export function getRefreshToken(): string | null {
  return safeGet(localStorage, 'refreshToken') || safeGet(sessionStorage, 'refreshToken');
}

export function getStoredUserRaw(): string | null {
  return safeGet(localStorage, 'user') || safeGet(sessionStorage, 'user');
}

export function setSession(
  data: { token: string; refreshToken?: string | null; user?: unknown },
  persistent: boolean,
): void {
  const primary = persistent ? localStorage : sessionStorage;
  const secondary = persistent ? sessionStorage : localStorage;
  try {
    secondary.removeItem('token');
    secondary.removeItem('refreshToken');
    secondary.removeItem('user');
  } catch { /* bỏ qua */ }
  try {
    primary.setItem('token', data.token);
    if (data.refreshToken) primary.setItem('refreshToken', data.refreshToken);
    if (data.user !== undefined) primary.setItem('user', JSON.stringify(data.user));
  } catch { /* quota đầy: phiên hiện tại vẫn dùng được trong RAM */ }
}

/** Refresh token đang nằm ở đâu thì rotation ghi đè đúng chỗ đó. */
function refreshTokenStore(): Storage {
  try {
    if (localStorage.getItem('refreshToken')) return localStorage;
    if (sessionStorage.getItem('refreshToken')) return sessionStorage;
  } catch { /* bỏ qua */ }
  return localStorage;
}

export function clearSession(): void {
  for (const store of [localStorage, sessionStorage]) {
    try {
      store.removeItem('token');
      store.removeItem('refreshToken');
      store.removeItem('user');
    } catch { /* bỏ qua */ }
  }
}

function redirectToLogin() {
  try {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
  } catch { /* bỏ qua */ }
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const userSignal = init.signal as AbortSignal | undefined;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (userSignal) {
    if (userSignal.aborted) controller.abort();
    else userSignal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (userSignal) userSignal.removeEventListener?.('abort', onAbort);
  }
}

function pickToken(data: any): string | null {
  return data?.token || data?.data?.token || null;
}

function pickRefreshToken(data: any): string | null {
  return data?.refreshToken || data?.data?.refreshToken || null;
}

export async function fetchApi(endpoint: string, options: RequestInit = {}) {
  const token = getAccessToken();

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = new Headers(options.headers || {});
  // Không ép Content-Type khi gửi FormData để trình duyệt tự gắn multipart boundary
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new ApiError(408, 'Máy chủ phản hồi quá lâu. Hãy thử lại.');
    }
    // fetch() ném TypeError: Failed to fetch khi không tới được backend
    // (BE chưa chạy, sai VITE_API_BASE_URL, CORS, mất mạng...)
    throw new ApiError(
      0,
      `Không kết nối được tới máy chủ API (${API_BASE_URL}${endpoint}). Hãy chắc chắn backend đang chạy và kiểm tra lại VITE_API_BASE_URL.`,
    );
  }

  // Chỉ 401 mới refresh (403 là cấm quyền — refresh cũng vô ích, tránh spam /auth/refresh).
  if (response.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/refresh' && endpoint !== '/auth/logout') {
    const refreshToken = getRefreshToken();
    if (refreshToken) {
      try {
        const refreshResponse = await fetchWithTimeout(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (refreshResponse.ok) {
          const refreshData = await refreshResponse.json().catch(() => ({}));
          const newToken = pickToken(refreshData);
          const newRefresh = pickRefreshToken(refreshData);
          if (newToken) {
            try {
              const store = refreshTokenStore();
              store.setItem('token', newToken);
              if (newRefresh) store.setItem('refreshToken', newRefresh);
            } catch { /* quota: vẫn dùng token mới cho request hiện tại */ }
            headers.set('Authorization', `Bearer ${newToken}`);
            try {
              response = await fetchWithTimeout(`${API_BASE_URL}${endpoint}`, { ...options, headers });
            } catch (err: any) {
              if (err?.name === 'AbortError') throw new ApiError(408, 'Máy chủ phản hồi quá lâu. Hãy thử lại.');
              throw new ApiError(0, 'Không kết nối được tới máy chủ API. Hãy thử lại.');
            }
          }
        } else if (refreshResponse.status === 401 || refreshResponse.status === 403) {
          clearSession();
          redirectToLogin();
        }
      } catch {
        // Lỗi mạng khi refresh: giữ response 401 gốc để xử lý bên dưới.
      }
    } else {
      // 401 mà không còn refresh token: token hỏng phải xóa ngay nếu không lần sau
      // isTokenUsable() vẫn true (JWT chưa exp) gây loop 401.
      clearSession();
      redirectToLogin();
    }
  }

  // Đọc dạng text trước để phòng hờ response bị rỗng hoặc trả về HTML lỗi
  const text = await response.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch (error) {
    data = { success: false, message: text || 'Lỗi phản hồi từ máy chủ.' };
  }

  if (!response.ok) {
    throw new ApiError(response.status, data.message || 'Có lỗi xảy ra từ máy chủ.');
  }

  return data;
}
