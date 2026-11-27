export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

export function resolveMediaUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (!url.startsWith('/uploads/') && !url.startsWith('/exam-media/')) return url;
  return new URL(url, new URL(API_BASE_URL, window.location.origin)).href;
}

const REQUEST_TIMEOUT_MS = 15000;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string, readonly code?: string, readonly details?: unknown) {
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
  const userSignal = init.signal;
  const controller = new AbortController();
  let abortedByCaller = false;
  const onAbort = () => {
    if (controller.signal.aborted) return;
    abortedByCaller = true;
    controller.abort();
  };
  if (userSignal) {
    if (userSignal.aborted) onAbort();
    else userSignal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'AbortError') throw error;
    if (abortedByCaller) throw error;
    throw new ApiError(408, 'Máy chủ phản hồi quá lâu. Hãy thử lại.');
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

let refreshPromise: Promise<string | null> | null = null;

function doRefresh(failedAccess: string | null, owner: string | null): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const rotate = async () => {
    if (getStoredUserRaw() !== owner) return null;
    const currentAccess = getAccessToken();
    if (currentAccess && currentAccess !== failedAccess) return currentAccess;
    const refreshToken = getRefreshToken();
    if (!refreshToken) return null;
    let response: Response;
    try {
      response = await fetchWithTimeout(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(0, 'Mất kết nối khi làm mới phiên. Hãy thử lại.');
    }
    if (response.status === 401 || response.status === 403) {
      if (safeGet(localStorage, 'refreshToken') && !(typeof navigator !== 'undefined' && navigator.locks)) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return getStoredUserRaw() === owner && getAccessToken() !== failedAccess ? getAccessToken() : null;
    }
    if (!response.ok) throw new ApiError(response.status, 'Chưa làm mới được phiên. Hãy thử lại.');
    const data = await response.json();
    const access = pickToken(data);
    const refresh = pickRefreshToken(data);
    if (!access || !refresh) throw new ApiError(502, 'Phản hồi làm mới phiên không hợp lệ.');
    if (getStoredUserRaw() !== owner || getRefreshToken() !== refreshToken) return null;
    try {
      const store = refreshTokenStore();
      store.setItem('refreshToken', refresh);
      store.setItem('token', access);
    } catch { /* The in-flight request can still use the access token. */ }
    return access;
  };

  const persisted = safeGet(localStorage, 'refreshToken');
  const task = persisted && typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('toeic-refresh-token', rotate)
    : rotate();
  refreshPromise = task.finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export interface FetchApiOptions extends RequestInit {
  /** Timeout riêng cho request này (ms). Mặc định REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
}

export async function fetchApi(endpoint: string, options: FetchApiOptions = {}) {
  const { timeoutMs, ...fetchOptions } = options;
  const timeout = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : REQUEST_TIMEOUT_MS;
  const token = getAccessToken();
  const owner = getStoredUserRaw();

  const isFormData = typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;
  const headers = new Headers(fetchOptions.headers || {});
  // Không ép Content-Type khi gửi FormData để trình duyệt tự gắn multipart boundary
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const baseUrl = `${API_BASE_URL}${endpoint}`;
  let response: Response;
  try {
    response = await fetchWithTimeout(baseUrl, {
      ...fetchOptions,
      headers,
    }, timeout);
  } catch (err: any) {
    if (err instanceof ApiError || err?.name === 'AbortError') throw err;
    // fetch() ném TypeError: Failed to fetch khi không tới được backend
    // (BE chưa chạy, sai VITE_API_BASE_URL, CORS, mất mạng...)
    throw new ApiError(
      0,
      `Không kết nối được tới máy chủ API (${API_BASE_URL}${endpoint}). Hãy chắc chắn backend đang chạy và kiểm tra lại VITE_API_BASE_URL.`,
    );
  }

  // Chỉ 401 mới refresh (403 là cấm quyền — refresh cũng vô ích, tránh spam /auth/refresh).
  if (response.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/refresh' && endpoint !== '/auth/logout') {
    const retryToken = await doRefresh(token, owner);
    if (getStoredUserRaw() !== owner) throw new ApiError(401, 'Phiên đăng nhập đã đổi. Hãy thử lại.');
    if (retryToken) {
      headers.set('Authorization', `Bearer ${retryToken}`);
      try {
        response = await fetchWithTimeout(baseUrl, { ...fetchOptions, headers }, timeout);
      } catch (err: any) {
        if (err instanceof ApiError || err?.name === 'AbortError') throw err;
        throw new ApiError(0, 'Không kết nối được tới máy chủ API. Hãy thử lại.');
      }
    } else {
      // Refresh hỏng + không có token mới: phiên chết thật mới logout.
      // (401 mà không còn refresh token: token hỏng phải xóa ngay nếu không lần sau
      // isTokenUsable() vẫn true gây loop 401.)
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
    let message = data.message || 'Có lỗi xảy ra từ máy chủ.';
    // 429 kèm Retry-After từ server: báo rõ số giây để user không bấm liên tục.
    if (response.status === 429) {
      const wait = Number(response.headers.get('Retry-After'));
      message += Number.isFinite(wait) && wait > 0 ? ` Thử lại sau ${wait} giây.` : ' Vui lòng thử lại sau.';
    }
    throw new ApiError(response.status, message, typeof data.code === 'string' ? data.code : undefined, data.data);
  }

  return data;
}
