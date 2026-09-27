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

// Single-flight: nhiều request 401 cùng lúc chỉ gọi /auth/refresh đúng 1 lần.
// (Refresh token ở BE single-use — gọi song song là request thua rớt 401 oan.)
let refreshPromise: Promise<string | null> | null = null;

function doRefresh(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async (): Promise<string | null> => {
      const refreshToken = getRefreshToken();
      if (!refreshToken) return null;
      try {
        const refreshResponse = await fetchWithTimeout(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!refreshResponse.ok) return null;
        const refreshData = await refreshResponse.json().catch(() => ({}));
        const newToken = pickToken(refreshData);
        const newRefresh = pickRefreshToken(refreshData);
        if (!newToken) return null;
        try {
          const store = refreshTokenStore();
          store.setItem('token', newToken);
          if (newRefresh) store.setItem('refreshToken', newRefresh);
        } catch { /* quota: vẫn dùng token mới (in-memory) cho request hiện tại */ }
        return newToken;
      } catch {
        // Lỗi mạng khi refresh: trả null để caller giữ response 401 gốc.
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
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
    // Người dùng abort (đổi filter/unmount): giữ tên AbortError để caller
    // phân biệt với timeout thật, tránh báo lỗi oan.
    if (err?.name === 'AbortError' && (userSignal?.aborted || init.signal === controller.signal)) {
      const aborted = new ApiError(408, 'Đã hủy yêu cầu.');
      aborted.name = 'AbortError';
      throw aborted;
    }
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
    const failedToken = token;
    const newToken = await doRefresh();
    // Token mới của tab này, hoặc tab khác vừa refresh thành công (storage đã đổi
    // trong lúc tab này chờ) — thử lại request đúng 1 lần thay vì logout oan.
    const stored = getAccessToken();
    const retryToken = newToken || (stored && stored !== failedToken ? stored : null);
    if (retryToken) {
      headers.set('Authorization', `Bearer ${retryToken}`);
      try {
        response = await fetchWithTimeout(baseUrl, { ...fetchOptions, headers }, timeout);
      } catch (err: any) {
        if (err?.name === 'AbortError') throw new ApiError(408, 'Máy chủ phản hồi quá lâu. Hãy thử lại.');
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
    throw new ApiError(response.status, message);
  }

  return data;
}
