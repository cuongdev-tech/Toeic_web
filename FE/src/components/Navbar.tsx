import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, Dumbbell, LogOut, User, Settings, LayoutDashboard, BarChart2 } from 'lucide-react';
import { clearSession, fetchApi, getAccessToken, getRefreshToken, getStoredUserRaw } from '../lib/api';

/** Nhóm link dropdown: mở khi hover/click, cầu padding (không khe hở chuột),
 * cuộn trong khi menu dài, đóng khi chuyển trang, bấm ra ngoài hoặc Esc. */
function NavGroup({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const boxRef = React.useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open ]);
  return (
    <div ref={boxRef} className="relative" onMouseLeave={() => setOpen(false)}>
      <button
        onClick={() => setOpen((o) => !o)}
        onMouseEnter={() => setOpen(true)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-primary-600 transition-colors"
      >
        {icon} {label}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 w-56 pt-2">
          <div className="card max-h-[70vh] overflow-y-auto p-2 flex flex-col" role="menu">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

function NavMenuLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="px-3 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-primary-50 hover:text-primary-600 transition-colors">
      {children}
    </Link>
  );
}

export default function Navbar() {
  const navigate = useNavigate();
  const token = getAccessToken();

  const getUser = () => {
    try {
      const item = getStoredUserRaw();
      if (!item || item === 'undefined') return null;
      return JSON.parse(item);
    } catch (error) {
      return null;
    }
  };

  const user = getUser();
  // Kiểm tra quyền Admin (tùy thuộc vào cách bạn lưu role trong DB, ví dụ: 'ADMIN' hoặc trường isAdmin)
  const isAdmin = user?.role === 'ADMIN' || user?.isAdmin === true;

  const handleLogout = () => {
    // Best-effort: báo server thu hồi refresh token rồi mới dọn client (mất mạng vẫn logout local).
    const refreshToken = getRefreshToken();
    if (refreshToken) {
      fetchApi('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }).catch(() => undefined);
    }
    clearSession();
    navigate('/login');
  };

  return (
    <nav className="sticky top-0 z-50 border-b border-orange-100/80 bg-[#fffaf3]/90 shadow-[0_8px_30px_rgba(120,72,20,0.08)] backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex min-h-16 items-center justify-between gap-4 py-2">
          <div className="flex items-center">
            <Link to="/" className="flex-shrink-0 flex items-center gap-2.5">
              <div className={`flex h-10 w-10 items-center justify-center rounded-2xl text-white shadow-lg ${isAdmin ? 'bg-gradient-to-br from-slate-900 to-indigo-700 shadow-indigo-200' : 'bg-gradient-to-br from-indigo-600 via-violet-600 to-orange-400 shadow-orange-200'}`}>
                <BookOpen className="w-5 h-5 text-white" />
              </div>
              <span className="leading-tight">
                <span className="block text-lg font-semibold tracking-tight text-slate-950 sm:text-xl">
                  {isAdmin ? 'TOEIC Admin' : 'TOEIC Master'}
                </span>
                {!isAdmin && <span className="block text-[11px] font-semibold text-orange-600">Học mỗi ngày • Lên điểm thật</span>}
              </span>
            </Link>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-4">
            {token && user ? (
              <>
                {isAdmin ? (
                  // MENU DÀNH CHO ADMIN
                  <>
                    <Link to="/dashboard" className="flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-primary-600 transition-colors">
                      <LayoutDashboard className="w-4 h-4" /> Tổng quan hệ thống
                    </Link>
                    <Link to="/admin" className="btn-admin">
                      <Settings className="w-4 h-4" /> Quản lý đề thi
                    </Link>
                    <Link to="/admin/users" className="text-sm font-medium text-slate-600 hover:text-primary-600 transition-colors">
                      Học viên
                    </Link>
                    <Link to="/admin/vocab" className="text-sm font-medium text-slate-600 hover:text-primary-600 transition-colors">
                      Kho từ vựng
                    </Link>
                    <Link to="/admin/audit-logs" className="text-sm font-medium text-slate-600 hover:text-primary-600 transition-colors">
                      Nhật ký
                    </Link>
                  </>
                ) : (
                  // MENU DÀNH CHO HỌC VIÊN (gom 2 nhóm để không tràn khi nhiều trang)
                  <>
                    <NavGroup label="Luyện tập" icon={<Dumbbell className="w-4 h-4" />}>
                      <NavMenuLink to="/tests">Đề thi</NavMenuLink>
                      <NavMenuLink to="/placement">Test đầu vào</NavMenuLink>
                      <NavMenuLink to="/practice">Luyện Part</NavMenuLink>
                      <NavMenuLink to="/listening">Luyện Nghe</NavMenuLink>
                      <NavMenuLink to="/pronunciation">Luyện Nói</NavMenuLink>
                      <NavMenuLink to="/grammar">Ngữ pháp</NavMenuLink>
                      <NavMenuLink to="/mini-test">Đề mini</NavMenuLink>
                      <NavMenuLink to="/daily">Thử thách ngày</NavMenuLink>
                      <NavMenuLink to="/vocab">Từ vựng</NavMenuLink>
                      <NavMenuLink to="/vocab/quiz">Quiz từ</NavMenuLink>
                      <NavMenuLink to="/vocab/game">Nối từ</NavMenuLink>
                      <NavMenuLink to="/dictionary">Từ điển</NavMenuLink>
                    </NavGroup>
                    <NavGroup label="Tiến trình" icon={<BarChart2 className="w-4 h-4" />}>
                      <NavMenuLink to="/student-dashboard">Tổng quan</NavMenuLink>
                      <NavMenuLink to="/today">Hôm nay</NavMenuLink>
                      <NavMenuLink to="/analytics">Thống kê cá nhân</NavMenuLink>
                      <NavMenuLink to="/mistakes">Câu sai cần ôn</NavMenuLink>
                      <NavMenuLink to="/achievements">Huy hiệu</NavMenuLink>
                      <NavMenuLink to="/transcript">Bảng điểm / Lịch sử</NavMenuLink>
                    </NavGroup>
                  </>
                )}

                <div className="h-6 w-px bg-slate-200 mx-2"></div>
                
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-orange-400 flex items-center justify-center text-white font-semibold text-sm shadow">
                    {(user.fullName || user.name || 'B')[0]?.toUpperCase()}
                  </div>
                  <div className="hidden sm:block text-left">
                    <div className="text-sm font-medium text-slate-700">{user.fullName || user.name || 'User'}</div>
                    <div className="text-[10px] text-slate-400 uppercase font-semibold">{isAdmin ? 'Quản trị viên' : 'Học viên'}</div>
                  </div>
                  <Link to="/profile" className="text-xs text-primary-600 hover:underline">Hồ sơ</Link>
                </div>

                <button
                  onClick={handleLogout}
                  className="p-2 text-slate-400 hover:text-danger-600 transition-colors rounded-md hover:bg-danger-50"
                  title="Đăng xuất"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="text-sm font-medium text-slate-600 hover:text-primary-600 transition-colors">
                  Đăng nhập
                </Link>
                <Link
                  to="/register"
                  className="btn-primary px-4 py-2"
                >
                  Đăng ký
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}