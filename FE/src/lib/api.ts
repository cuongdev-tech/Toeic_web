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
  const token = localStorage.getItem('token');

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

  if ((response.status === 401 || response.status === 403) && endpoint !== '/auth/login' && endpoint !== '/auth/refresh') {
    const refreshToken = localStorage.getItem('refreshToken');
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
            localStorage.setItem('token', newToken);
            if (newRefresh) localStorage.setItem('refreshToken', newRefresh);
            headers.set('Authorization', `Bearer ${newToken}`);
            try {
              response = await fetchWithTimeout(`${API_BASE_URL}${endpoint}`, { ...options, headers });
            } catch (err: any) {
              if (err?.name === 'AbortError') throw new ApiError(408, 'Máy chủ phản hồi quá lâu. Hãy thử lại.');
              throw new ApiError(0, 'Không kết nối được tới máy chủ API. Hãy thử lại.');
            }
          }
        } else if (refreshResponse.status === 401 || refreshResponse.status === 403) {
          localStorage.removeItem('token');
          localStorage.removeItem('refreshToken');
          localStorage.removeItem('user');
          redirectToLogin();
        }
      } catch {
        // Lỗi mạng khi refresh: giữ response 401 gốc để xử lý bên dưới.
      }
    } else if (response.status === 401) {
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
