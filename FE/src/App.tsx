import React, { Suspense, lazy, useEffect } from 'react';
import { flushPracticeSessions } from './lib/practice-session';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Navbar from './components/Navbar';
import { getAccessToken, getStoredUserRaw } from './lib/api';
import ChartLoading from './components/ChartLoading';
import Login from './pages/Login';
import Register from './pages/Register';
import Tests from './pages/Tests';
import Vocab from './pages/Vocab';
import TranscriptHistory from './pages/TranscriptHistory';
import Profile from './pages/Profile';
import Landing from './pages/Landing';
import PasswordReset from './pages/PasswordReset';
const AdminTests = lazy(() => import('./pages/AdminTests'));
const TestReview = lazy(() => import('./pages/TestReview'));
const TestRoom = lazy(() => import('./pages/TestRoom'));
const AdminTestEditor = lazy(() => import('./pages/AdminTestEditor'));
const AdminUsers = lazy(() => import('./pages/AdminUsers'));
const AdminAuditLogs = lazy(() => import('./pages/AdminAuditLogs'));
const AdminTestPreview = lazy(() => import('./pages/AdminTestPreview'));
const AdminUserDetail = lazy(() => import('./pages/AdminUserDetail'));
const AdminVocab = lazy(() => import('./pages/AdminVocab'));

// Code-split các trang chứa biểu đồ để Recharts không phình chunk ban đầu.
// Recharts chỉ được tải khi người dùng thực sự vào các route này.
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const StudentDashboard = lazy(() => import('./pages/StudentDashboard'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Mistakes = lazy(() => import('./pages/Mistakes'));
const Achievements = lazy(() => import('./pages/Achievements'));
const Practice = lazy(() => import('./pages/Practice'));
const ListeningPractice = lazy(() => import('./pages/ListeningPractice'));
const VocabQuiz = lazy(() => import('./pages/VocabQuiz'));
const VocabMatch = lazy(() => import('./pages/VocabMatch'));
const Dictionary = lazy(() => import('./pages/Dictionary'));
const Placement = lazy(() => import('./pages/Placement'));
const Grammar = lazy(() => import('./pages/Grammar'));
const MiniTest = lazy(() => import('./pages/MiniTest'));
const Daily = lazy(() => import('./pages/Daily'));
const Pronunciation = lazy(() => import('./pages/Pronunciation'));
const StudyLibrary = lazy(() => import('./pages/StudyLibrary'));
const StudyPlan = lazy(() => import('./pages/StudyPlan'));
const ContentStudio = lazy(() => import('./pages/ContentStudio'));
const AccountSecurity = lazy(() => import('./pages/AccountSecurity'));
const VerifyEmail = lazy(() => import('./pages/AccountSecurity').then(module => ({ default: module.VerifyEmail })));
const StudyReminder = lazy(() => import('./components/StudyReminder'));
const Today = lazy(() => import('./pages/Today'));

class PageErrorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? (
      <section className="page page-md py-12 space-y-4" role="alert">
        <p>Trang gặp lỗi khi tải. Bạn có thể tải lại trang.</p>
        <button className="btn-secondary" onClick={() => window.location.reload()}>Tải lại</button>
      </section>
    ) : this.props.children;
  }
}

function PageFallback() {
  return (
    <div className="page page-lg">
      <ChartLoading label="Đang tải trang..." />
    </div>
  );
}

function isTokenUsable(): boolean {
  // Guard UX: chỉ check có token (BE verify thật bằng JWT + isActive).
  // KHÔNG clear khi access hết hạn ở đây: refresh token 7 ngày còn hiệu lực
  // phải được dùng — fetchApi tự refresh trong suốt khi gặp 401 rồi mới quyết
  // định logout. Clear sớm làm user bị văng oan sau 15 phút idle.
  return !!getAccessToken();
}

function NotFound() {
  return (
    <div className="page page-md py-20 text-center">
      <p className="text-5xl font-semibold text-slate-200">404</p>
      <h1 className="text-xl font-semibold text-slate-900 mt-2">Không tìm thấy trang</h1>
      <p className="text-sm text-slate-500 mt-1">Địa chỉ bạn truy cập không tồn tại.</p>
      <a href="/" className="inline-block mt-6 text-sm font-semibold text-primary-600 hover:underline">Về trang chủ</a>
    </div>
  );
}

// Simple PrivateRoute wrapper
const PrivateRoute = ({ children }: { children: React.ReactNode }) => {
  if (!isTokenUsable()) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

function getStoredUser(): { role?: string; isAdmin?: boolean } | null {
  try {
    const item = getStoredUserRaw();
    if (!item || item === 'undefined') return null;
    return JSON.parse(item);
  } catch {
    return null;
  }
}

// Chặn học viên truy cập trang quản trị (BE vẫn bảo vệ bằng isAdmin, đây là lớp UX)
const AdminRoute = ({ children }: { children: React.ReactNode }) => {
  if (!isTokenUsable()) {
    return <Navigate to="/login" replace />;
  }
  const user = getStoredUser();
  const isAdmin = user?.role === 'ADMIN' || user?.isAdmin === true;
  if (!isAdmin) {
    return <Navigate to="/tests" replace />;
  }
  return <>{children}</>;
};

// Trang chủ: khách xem landing, đã login thì vào thẳng app theo vai trò.
function HomeRoute() {
  if (isTokenUsable()) {
    const user = getStoredUser();
    const isAdmin = user?.role === 'ADMIN' || user?.isAdmin === true;
    return <Navigate to={isAdmin ? "/dashboard" : "/tests"} replace />;
  }
  return <Landing />;
}

// Simple PublicRoute wrapper (prevents logged in users from seeing login)
const PublicRoute = ({ children }: { children: React.ReactNode }) => {
  if (isTokenUsable()) {
    const user = getStoredUser();
    const isAdmin = user?.role === 'ADMIN' || user?.isAdmin === true;
    return <Navigate to={isAdmin ? "/dashboard" : "/tests"} replace />;
  }
  return <>{children}</>;
};

function AppFooter() {
  return (
    <footer className="mt-10 border-t border-orange-100 bg-[#2b1a10] text-orange-100/90">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-1 sm:grid-cols-3 gap-8">
        <div>
          <p className="font-semibold text-white text-lg">TOEIC Master</p>
          <p className="text-sm mt-2 leading-6">Học từ vựng, luyện nghe, thi thử tính giờ. Mỗi ngày một ít, điểm lên lúc nào không hay.</p>
        </div>
        <div className="text-sm">
          <p className="font-semibold text-white mb-2">Học nhanh</p>
          <div className="flex flex-col gap-1.5">
            <a href="/tests" className="hover:text-white">Thư viện đề thi</a>
            <a href="/placement" className="hover:text-white">Test đầu vào</a>
            <a href="/grammar" className="hover:text-white">Ngữ pháp</a>
            <a href="/pronunciation" className="hover:text-white">Luyện phát âm</a>
            <a href="/mini-test" className="hover:text-white">Đề mini tự trộn</a>
            <a href="/daily" className="hover:text-white">Thử thách mỗi ngày</a>
            <a href="/vocab" className="hover:text-white">Sổ tay từ vựng</a>
            <a href="/dictionary" className="hover:text-white">Từ điển tra nhanh</a>
            <a href="/practice" className="hover:text-white">Luyện theo Part</a>
            <a href="/mistakes" className="hover:text-white">Sổ tay câu sai</a>
          </div>
        </div>
        <div className="text-sm">
          <p className="font-semibold text-white mb-2">Tiến độ của bạn</p>
          <div className="flex flex-col gap-1.5">
            <a href="/today" className="hover:text-white">Hôm nay học gì</a>
            <a href="/student-dashboard" className="hover:text-white">Bảng tiến độ</a>
            <a href="/achievements" className="hover:text-white">Huy hiệu</a>
          </div>
        </div>
      </div>
      <div className="border-t border-white/10 py-4 text-center text-xs text-orange-200/70">Học đều mỗi ngày còn hơn cày một bữa. Chúc bạn sớm cán mốc điểm mình muốn.</div>
    </footer>
  );
}

export default function App() {
  useEffect(() => {
    void flushPracticeSessions();
    const flush = () => { void flushPracticeSessions(); };
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, []);

  return (
    <BrowserRouter>
      <div className="min-h-screen text-slate-900 antialiased flex flex-col selection:bg-primary-500 selection:text-white">
        <Navbar />
        <Suspense fallback={null}><StudyReminder /></Suspense>
        <main className="flex-1 w-full flex flex-col">
          <PageErrorBoundary><Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<HomeRoute />} />
            <Route 
              path="/login" 
              element={
                <PublicRoute>
                  <Login />
                </PublicRoute>
              } 
            />
            {/* Không bọc PublicRoute: người đang đăng nhập mở link reset từ email vẫn phải thấy form. */}
            <Route path="/forgot-password" element={<PasswordReset />} />
            <Route 
              path="/register" 
              element={
                <PublicRoute>
                  <Register />
                </PublicRoute>
              } 
            />
            <Route 
              path="/tests" 
              element={
                <PrivateRoute>
                  <Tests />
                </PrivateRoute>
              } 
            />
            <Route
              path="/student-dashboard"
              element={
                <PrivateRoute>
                  <StudentDashboard />
                </PrivateRoute>
              }
            />
            <Route path="/vocab/collections" element={<PrivateRoute><StudyLibrary /></PrivateRoute>} />
            <Route path="/listening/saved" element={<PrivateRoute><StudyLibrary listening /></PrivateRoute>} />
            <Route path="/study-plan" element={<PrivateRoute><StudyPlan /></PrivateRoute>} />
            <Route path="/weekly-report" element={<PrivateRoute><StudyPlan weekly /></PrivateRoute>} />
            <Route path="/profile" element={<PrivateRoute><Profile /></PrivateRoute>} />
            <Route path="/account-security" element={<PrivateRoute><AccountSecurity /></PrivateRoute>} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/content-studio" element={<PrivateRoute><ContentStudio /></PrivateRoute>} />
            <Route 
              path="/vocab" 
              element={
                <PrivateRoute>
                  <Vocab />
                </PrivateRoute>
              } 
            />
            <Route 
              path="/transcript" 
              element={
                <PrivateRoute>
                  <TranscriptHistory />
                </PrivateRoute>
              } 
            />
            <Route 
              path="/analytics" 
              element={
                <PrivateRoute>
                  <Analytics />
                </PrivateRoute>
              } 
            />
            <Route
              path="/mistakes"
              element={
                <PrivateRoute>
                  <Mistakes />
                </PrivateRoute>
              }
            />
            <Route
              path="/achievements"
              element={
                <PrivateRoute>
                  <Achievements />
                </PrivateRoute>
              }
            />
            <Route
              path="/practice"
              element={
                <PrivateRoute>
                  <Practice />
                </PrivateRoute>
              }
            />
            <Route
              path="/listening"
              element={
                <PrivateRoute>
                  <ListeningPractice />
                </PrivateRoute>
              }
            />
            <Route
              path="/vocab/quiz"
              element={
                <PrivateRoute>
                  <VocabQuiz />
                </PrivateRoute>
              }
            />
            <Route
              path="/vocab/game"
              element={
                <PrivateRoute>
                  <VocabMatch />
                </PrivateRoute>
              }
            />
            <Route
              path="/dictionary"
              element={
                <PrivateRoute>
                  <Dictionary />
                </PrivateRoute>
              }
            />
            <Route
              path="/placement"
              element={
                <PrivateRoute>
                  <Placement />
                </PrivateRoute>
              }
            />
            <Route
              path="/grammar"
              element={
                <PrivateRoute>
                  <Grammar />
                </PrivateRoute>
              }
            />
            <Route
              path="/mini-test"
              element={
                <PrivateRoute>
                  <MiniTest />
                </PrivateRoute>
              }
            />
            <Route
              path="/daily"
              element={
                <PrivateRoute>
                  <Daily />
                </PrivateRoute>
              }
            />
            <Route
              path="/pronunciation"
              element={
                <PrivateRoute>
                  <Pronunciation />
                </PrivateRoute>
              }
            />
            <Route
              path="/today"
              element={
                <PrivateRoute>
                  <Today />
                </PrivateRoute>
              }
            />
            <Route 
              path="/tests/:id/room" 
              element={
                <PrivateRoute>
                  <TestRoom />
                </PrivateRoute>
              } 
            />
            <Route 
              path="/tests/review/:attemptId" 
              element={
                <PrivateRoute>
                  <TestReview />
                </PrivateRoute>
              } 
            />
            <Route 
              path="/admin" 
              element={
                <AdminRoute>
                  <AdminTests />
                </AdminRoute>
              } 
            />
            <Route
              path="/admin/tests/:testId/edit"
              element={
                <AdminRoute>
                  <AdminTestEditor />
                </AdminRoute>
              }
            />
            <Route path="/admin/users" element={<AdminRoute><AdminUsers /></AdminRoute>} />
            <Route path="/admin/users/:userId" element={<AdminRoute><AdminUserDetail /></AdminRoute>} />
            <Route path="/admin/vocab" element={<AdminRoute><AdminVocab /></AdminRoute>} />
            <Route path="/admin/audit-logs" element={<AdminRoute><AdminAuditLogs /></AdminRoute>} />
            <Route path="/admin/tests/:testId/preview" element={<AdminRoute><AdminTestPreview /></AdminRoute>} />
            <Route
              path="/dashboard"
              element={
                <AdminRoute>
                  <AdminDashboard />
                </AdminRoute>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense></PageErrorBoundary>
        </main>
        <AppFooter />
      </div>
    </BrowserRouter>
  );
}
