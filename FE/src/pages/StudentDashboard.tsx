import { accountKey } from '../lib/account-storage';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  Ear,
  Flame,
  Loader2,
  Medal,
  Play,
  Star,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import { fetchApi } from '../lib/api';
import { PART_NAMES, isListeningPart } from '../lib/parts';
import { isoToInput, vnTodayInput, formatVnDate, formatVnDateTime } from '../lib/vn-date';
import ChartLoading from '../components/ChartLoading';

// Recharts chỉ tải khi biểu đồ điểm thực sự render.
const ScoreHistoryChart = lazy(() => import('../components/charts/ScoreHistoryChart'));

interface WeekDot {
  date: string;
  done: boolean;
}

interface LeaderboardEntry {
  rank: number;
  userId: string;
  fullName: string;
  highestScore: number;
  totalCompleted: number;
  isMe: boolean;
}

interface WeekEntry {
  rank: number;
  userId: string;
  fullName: string;
  tests: number;
  sessions: number;
  weekXp: number;
  isMe: boolean;
}

interface XpInfo {
  total: number;
  week: number;
  level: number;
  currentBase: number;
  nextBase: number;
  progress: number;
}

interface StudyPlanItem {
  partNumber: number;
  accuracy: number;
  answered: number;
  correct: number;
  practiced: number;
  unresolvedMistakes: number;
  recommendedTest: { id: string; title: string; duration: number; partCount: number } | null;
  suggestedTopic: { id: string; title: string; remaining: number } | null;
}

interface ExamTask {
  id: string;
  title: string;
  detail: string;
  to: string;
  cta: string;
}

interface ExamPlan {
  examDate: string | null;
  targetScore: number;
  bestScore: number;
  daysLeft: number | null;
  gap: number;
  pacePerDay: number | null;
  dailyQuestions: number;
  dailyVocabs: number;
  arrived: boolean;
  dueVocabCount: number;
  unresolvedTotal: number;
  tasks: ExamTask[];
}

interface DashboardData {
  overview: {
    totalCompleted: number;
    highestScore: number;
    averageScore: number;
    totalCorrectAnswers: number;
    totalAnswered: number;
    accuracy: number;
  };
  streak: { currentStreak: number; longestStreak: number; todayDone: boolean; weekDots: WeekDot[] };
  leaderboard: LeaderboardEntry[];
  currentRank: number | null;
  xp?: XpInfo | null;
  weeklyBoard?: WeekEntry[];
  myWeekRank?: number | null;
  studyPlan?: StudyPlanItem[];
  examPlan?: ExamPlan | null;
  me: { id: string; fullName: string };
  recentAttempts: any[];
  inProgress: any[];
  weeklyProgress: { date: string; count: number }[];
  scoreHistory?: { date: string; score: number }[];
  skills?: { listening: { date: string; score: number }[]; reading: { date: string; score: number }[] };
}

export default function StudentDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [targetScore, setTargetScore] = useState(() => localStorage.getItem(accountKey('toeicTargetScore')) || '700');
  const [examDate, setExamDate] = useState(() => localStorage.getItem(accountKey('toeicExamDate')) || '');
  const [examError, setExamError] = useState('');
  const navigate = useNavigate();
  // Chống race: không PATCH giá trị khởi tạo, không để GET chậm ghi đè sửa tay của user.
  const targetDirtyRef = React.useRef(false);
  const skipTargetSaveRef = React.useRef(true);
  // Giá trị server đã chốt: PATCH lại đúng số này thì bỏ qua (tránh PATCH thừa khi load trang).
  const savedTargetRef = React.useRef<string | null>(null);
  const examDirtyRef = React.useRef(false);
  const savedExamRef = React.useRef<string | null>(null);
  // Huy hiệu mới mở khóa kể từ lần xem trước (để toast chúc mừng).
  const [newUnlocks, setNewUnlocks] = useState<{ id: string; name: string; description: string }[]>([]);

  useEffect(() => {
    // Endpoint chuẩn /dashboard/student (giữ tương thích /admin/dashboard/student ở BE).
    // Chỉ về /login khi 401 (hết phiên); lỗi 500/mạng thì ở lại và báo lỗi.
    fetchApi('/dashboard/student')
      .catch(() => fetchApi('/admin/dashboard/student'))
      .then((response) => setData(response.data))
      .catch((error: any) => {
        if (error?.status === 401) navigate('/login');
        else setLoadError(error?.message || 'Không tải được dashboard. Hãy thử lại.');
      })
      .finally(() => setLoading(false));
    // Đồng bộ mục tiêu + ngày thi từ server (đồng bộ đa thiết bị), fallback localStorage khi offline.
    fetchApi('/auth/profile')
      .then((response) => {
        const serverTarget = response.data?.user?.targetScore;
        if (serverTarget) {
          savedTargetRef.current = String(serverTarget);
          if (!targetDirtyRef.current) {
            setTargetScore(String(serverTarget));
            try {
              localStorage.setItem(accountKey('toeicTargetScore'), String(serverTarget));
            } catch { /* quota đầy: bỏ qua, server đã chốt */ }
          }
        }
        const serverExam = response.data?.user?.examDate;
        if (serverExam) {
          const input = isoToInput(serverExam);
          savedExamRef.current = input;
          if (!examDirtyRef.current && input) {
            setExamDate(input);
            try {
              localStorage.setItem(accountKey('toeicExamDate'), input);
            } catch { /* quota đầy: bỏ qua, server đã chốt */ }
          }
        } else if (response.data?.user && response.data.user.examDate === null) {
          savedExamRef.current = '';
          if (!examDirtyRef.current) setExamDate('');
        }
      })
      .catch(() => undefined);
    // So huy hiệu đã mở với lần xem trước: lần đầu chỉ ghi nhận im lặng (tránh bão toast),
    // các lần sau toast những huy hiệu mới.
    fetchApi('/analytics/achievements')
      .then((response) => {
        const list: { id: string; name: string; description: string; unlocked: boolean }[] =
          response.data?.achievements || [];
        const unlockedIds = list.filter((a) => a.unlocked).map((a) => a.id);
        let seen: string[] | null = null;
        try {
          const raw = JSON.parse(localStorage.getItem('toeic-seen-achievements') || 'null');
          seen = Array.isArray(raw) ? raw : null;
        } catch {
          seen = null;
        }
        if (seen === null) {
          try {
            localStorage.setItem('toeic-seen-achievements', JSON.stringify(unlockedIds));
          } catch { /* bỏ qua */ }
        } else {
          const fresh = list.filter((a) => a.unlocked && !seen.includes(a.id));
          if (fresh.length) {
            setNewUnlocks(fresh);
            try {
              localStorage.setItem('toeic-seen-achievements', JSON.stringify(unlockedIds));
            } catch { /* bỏ qua */ }
          }
        }
      })
      .catch(() => undefined);
  }, [navigate]);

  // Tự ẩn toast chúc mừng sau 6 giây.
  useEffect(() => {
    if (!newUnlocks.length) return;
    const timer = setTimeout(() => setNewUnlocks([]), 6000);
    return () => clearTimeout(timer);
  }, [newUnlocks]);

  // Lưu mục tiêu lên server (debounce để không spam API từng phím).
  useEffect(() => {
    if (skipTargetSaveRef.current) {
      skipTargetSaveRef.current = false;
      return;
    }
    const value = Math.min(990, Math.max(10, Number(targetScore) || 700));
    // Trùng số server đã chốt (kể cả do GET profile đổ về) thì không PATCH thừa.
    if (savedTargetRef.current !== null && value === Number(savedTargetRef.current)) return;
    const timer = setTimeout(() => {
      fetchApi('/auth/profile', { method: 'PATCH', body: JSON.stringify({ targetScore: value }) })
        .then((response) => {
          const saved = response.data?.user?.targetScore;
          if (saved) {
            savedTargetRef.current = String(saved);
            try {
              localStorage.setItem(accountKey('toeicTargetScore'), String(saved));
            } catch { /* quota đầy: bỏ qua, server đã chốt */ }
          }
        })
        .catch(() => undefined);
    }, 600);
    return () => clearTimeout(timer);
  }, [targetScore]);

  const reloadDashboard = () => {
    fetchApi('/dashboard/student')
      .catch(() => fetchApi('/admin/dashboard/student'))
      .then((response) => setData(response.data))
      .catch(() => undefined);
  };

  // Ngày thi: input date chốt 1 lần mỗi lần đổi nên PATCH trực tiếp (không debounce như target).
  const handleExamDateChange = (value: string) => {
    examDirtyRef.current = true;
    setExamDate(value);
    setExamError('');
    try {
      if (value) localStorage.setItem(accountKey('toeicExamDate'), value);
      else localStorage.removeItem(accountKey('toeicExamDate'));
    } catch { /* quota đầy: bỏ qua, server đã chốt */ }
    if (!value) return; // đang xóa dở thì chờ nút "Xóa ngày thi" PATCH null
    if (savedExamRef.current !== null && value === savedExamRef.current) return;
    fetchApi('/auth/profile', { method: 'PATCH', body: JSON.stringify({ examDate: value }) })
      .then((response) => {
        const saved = response.data?.user?.examDate;
        if (saved) savedExamRef.current = isoToInput(saved);
        reloadDashboard();
      })
      .catch((error: any) => setExamError(error?.message || 'Không lưu được ngày thi.'));
  };

  const clearExamDate = () => {
    examDirtyRef.current = true;
    setExamDate('');
    setExamError('');
    try {
      localStorage.removeItem(accountKey('toeicExamDate'));
    } catch { /* bỏ qua */ }
    fetchApi('/auth/profile', { method: 'PATCH', body: JSON.stringify({ examDate: null }) })
      .then(() => {
        savedExamRef.current = '';
        reloadDashboard();
      })
      .catch((error: any) => setExamError(error?.message || 'Không xóa được ngày thi.'));
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-primary-600" /></div>;
  if (!data) {
    return (
      <div className="page page-md py-20 text-center space-y-3">
        <p className="font-semibold text-slate-800">{loadError || 'Không tải được dashboard.'}</p>
        <button onClick={() => window.location.reload()} className="btn-secondary px-6">Tải lại</button>
      </div>
    );
  }

  const target = Math.min(990, Math.max(10, Number(targetScore) || 700));
  const progress = Math.min(100, Math.round((data.overview.highestScore / target) * 100));
  const streak = data.streak ?? { currentStreak: 0, longestStreak: 0, todayDone: false, weekDots: [] };
  const leaderboard = data.leaderboard ?? [];

  return (
    <div className="page page-xl space-y-8">
      {/* Header: tiêu đề + badge động lực (Streak / Hạng) */}
      <div className="hero hero-indigo">
        <div className="hero-ring -right-14 -top-20 h-64 w-64 border-[28px] border-white/10" />
        <div className="hero-ring -left-10 -bottom-16 h-44 w-44 border-[20px] border-amber-300/25" />
        <div className="relative flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hero-eyebrow">Chào {data.me?.fullName || 'bạn'}</p>
          <h1 className="hero-title">Tiến độ của bạn</h1>
          <p className="hero-sub">Cao nhất {data.overview.highestScore}/990 · Đã nộp {data.overview.totalCompleted} bài.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {data.xp && (
            <span className="badge bg-white/15 text-white border border-white/25">
              <Star className="w-3.5 h-3.5" /> Cấp {data.xp.level} • {data.xp.total} XP
            </span>
          )}
          <span className="badge bg-white/15 text-white border border-white/25">
            <Flame className="w-3.5 h-3.5" /> Chuỗi {streak.currentStreak} ngày
          </span>
          {data.currentRank && (
            <span className="badge bg-amber-400 text-slate-950">
              <Trophy className="w-3.5 h-3.5" /> Hạng #{data.currentRank}
            </span>
          )}
        </div>
        </div>
      </div>

      {/* Hàng Stat: 4 thẻ gradient — Bài làm / Điểm cao nhất / Câu đúng / Streak */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <GradStat cls="stat-gradient stat-indigo" icon={<Award className="w-5 h-5" />} label="Bài đã nộp" value={data.overview.totalCompleted} sub="cứ nộp là có số để so" />
        <GradStat cls="stat-gradient stat-orange" icon={<BarChart3 className="w-5 h-5" />} label="Điểm cao nhất" value={`${data.overview.highestScore}/990`} sub="kỷ lục của chính bạn" />
        <GradStat
          cls="stat-gradient stat-teal"
          icon={<CheckCircle2 className="w-5 h-5" />}
          label="Câu làm đúng"
          value={`${data.overview.totalCorrectAnswers}/${data.overview.totalAnswered}`}
          sub={data.overview.totalAnswered ? `Đúng ${data.overview.accuracy}%` : 'Làm 1 đề là có số'}
        />
        <GradStat
          cls="stat-gradient stat-rose"
          icon={<Flame className="w-5 h-5" />}
          label="Chuỗi ngày học"
          value={`${streak.currentStreak} ngày`}
          sub={streak.todayDone ? 'Hôm nay giữ lửa rồi!' : 'Hôm nay chưa học — làm 1 bài nhé!'}
        />
      </section>

      {/* Lộ trình ôn hôm nay: 3 Part yếu nhất + hành động cụ thể */}
      <StudyPlanSection plan={data.studyPlan ?? []} totalAnswered={data.overview.totalAnswered} />

      {/* Lộ trình theo ngày thi: nhập ngày + mục tiêu → việc mỗi ngày */}
      <ExamPlanSection
        examPlan={data.examPlan ?? null}
        examDate={examDate}
        examError={examError}
        onChange={handleExamDateChange}
        onClear={clearExamDate}
      />

      {/* Layout 2 cột: trái nội dung học tập, phải động lực (Streak + BXH mini) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          <section className="card">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2"><Target className="w-4 h-4" style={{ color: 'var(--color-primary-600)' }} /> Mục tiêu điểm TOEIC</h2>
                <p className="text-sm text-slate-500 mt-1">Tiến độ dựa trên điểm cao nhất hiện tại.</p>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                Mục tiêu
                <input
                  type="number" min="10" max="990" step="5" value={targetScore}
                  onChange={(event) => {
                    targetDirtyRef.current = true;
                    setTargetScore(event.target.value);
                    try {
                      localStorage.setItem(accountKey('toeicTargetScore'), event.target.value);
                    } catch { /* quota đầy: keystroke tiếp theo thử lại, không đứt typing */ }
                  }}
                  className="input w-24"
                />
              </label>
            </div>
            <div className="mt-5 h-3 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full rounded-full transition-all" style={{ width: `${progress}%`, background: 'var(--color-primary-600)' }} />
            </div>
            <p className="text-sm text-slate-500 mt-2">{data.overview.highestScore}/{target} điểm ({progress}%)</p>
          </section>

          {data.inProgress.length > 0 && (
            <section className="rounded-card p-6 border" style={{ background: 'var(--color-primary-50)', borderColor: 'var(--color-primary-100)' }}>
              <h2 className="font-semibold text-slate-900 mb-4">Bài đang làm dở</h2>
              <div className="space-y-3">
                {data.inProgress.map((attempt) => (
                  <InProgressRow key={attempt.id} attempt={attempt} onContinue={() => navigate(`/tests/${attempt.testId || attempt.test?.id}/room?section=${attempt.section ?? 'FULL'}`)} />
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <div className="flex items-center justify-between mb-5"><h2 className="font-semibold text-slate-900">Tiến độ 7 ngày</h2><Link to="/analytics" className="text-sm text-primary-600">Xem phân tích</Link></div>
            <div className="grid grid-cols-7 gap-2 items-end h-36">
              {data.weeklyProgress.map((day) => <div key={day.date} className="flex flex-col items-center justify-end h-full gap-2"><div className="w-full bg-primary-500 rounded-t-md" style={{ height: day.count ? `${Math.min(100, 12 + day.count * 12)}%` : '4px' }} title={`${day.count} bài`} /><span className="text-[10px] text-slate-500">{day.date.slice(5)}</span></div>)}
            </div>
          </section>

          <section className="card"><h2 className="font-semibold text-slate-900 mb-4">Điểm đề đủ 200 câu</h2>
            {data.scoreHistory?.length ? <Suspense fallback={<ChartLoading />}><ScoreHistoryChart data={data.scoreHistory} maxScore={990} /></Suspense>
              : <p className="text-sm text-slate-500">Chưa có điểm thi đủ 200 câu.</p>}
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {(['listening', 'reading'] as const).map(skill => {
                const history = data.skills?.[skill] ?? [];
                const latest = history.at(-1)?.score;
                const best = history.length ? Math.max(...history.map(entry => entry.score)) : null;
                return <div key={skill} className="rounded-inner border border-slate-200 p-3">
                  <h3 className="font-medium capitalize">{skill}</h3>
                  {latest === undefined ? <p className="text-sm text-slate-500">Chưa có lượt thi chuẩn.</p>
                    : <p className="text-sm">Gần nhất <strong>{latest}/495</strong> · Cao nhất {best}/495 · {history.length} lượt</p>}
                  {history.length > 1 && <Suspense fallback={<ChartLoading />}><ScoreHistoryChart data={history} maxScore={495} /></Suspense>}
                </div>;
              })}
            </div>
          </section>

          <section className="card">
            <h2 className="font-semibold text-slate-900 mb-4">Bài thi gần đây</h2>
            <div className="divide-y divide-slate-100">{data.recentAttempts.map((attempt) => <div key={attempt.id} className="py-4 flex items-center justify-between gap-4"><div><p className="font-medium text-slate-900">{attempt.test.title}</p><p className="text-xs text-slate-500 flex items-center gap-1 mt-1"><Clock className="w-3 h-3" /> {formatVnDate(attempt.submittedAt || attempt.startedAt)}</p></div><div className="text-right"><p className="font-semibold text-primary-600">{attempt.status === 'SUBMITTED' ? (typeof attempt.totalScore === 'number' ? `${attempt.totalScore}/990` : '—') : attempt.status === 'ABANDONED' ? 'Đã hủy' : 'Đang làm'}</p>{attempt.status === 'SUBMITTED' && <Link to={`/tests/review/${attempt.id}`} className="text-xs text-primary-600">Xem kết quả</Link>}{attempt.status === 'IN_PROGRESS' && <button onClick={() => navigate(`/tests/${attempt.testId || attempt.test?.id}/room?section=${attempt.section ?? 'FULL'}`)} className="block text-xs text-primary-600">Tiếp tục</button>}</div></div>)}</div>
          </section>
        </div>

        {/* Cột động lực */}
        <div className="space-y-6">
          {data.xp && <LevelCard xp={data.xp} weekRank={data.myWeekRank ?? null} />}
          <StreakCard streak={streak} />
          <LeaderboardCard leaderboard={leaderboard} currentRank={data.currentRank} />
          <WeeklyBoardCard board={data.weeklyBoard ?? []} myWeekRank={data.myWeekRank ?? null} />
          <section className="card" style={{ background: 'var(--color-success-50)', borderColor: 'var(--color-success-200)' }}>
            <p className="section-label" style={{ color: 'var(--color-success-700)' }}>Mẹo giữ lửa</p>
            <p className="text-sm mt-2" style={{ color: 'var(--color-success-800)' }}>
              Nộp 1 bài thi được 100 XP, xong 1 phiên luyện được 20 XP. Học mỗi ngày vừa giữ streak vừa leo bảng đua tuần.
            </p>
            <Link to="/tests" className="btn-success mt-4 w-full"><Activity className="w-4 h-4" /> Làm bài ngay</Link>
          </section>
        </div>
      </div>

      {/* Toast chúc mừng huy hiệu mới mở khóa */}
      {newUnlocks.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm space-y-2" role="status" aria-live="polite">
          {newUnlocks.slice(0, 3).map((a) => (
            <div
              key={a.id}
              className="card p-4 flex items-center gap-3"
              style={{ borderColor: 'var(--color-warning-300)', background: 'var(--color-warning-50)', boxShadow: 'var(--shadow-card-hover)' }}
            >
              <span
                className="inline-flex items-center justify-center w-11 h-11 rounded-full shrink-0"
                style={{ background: 'var(--color-warning-500)', color: '#fff' }}
              >
                <Medal className="w-5 h-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">Mở khóa: {a.name}!</p>
                <p className="text-xs text-slate-500 truncate">{a.description}</p>
                <Link to="/achievements" className="text-xs font-semibold text-primary-600 hover:underline">Xem huy hiệu</Link>
              </div>
              <button onClick={() => setNewUnlocks((prev) => prev.filter((x) => x.id !== a.id))} aria-label="Đóng thông báo" className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Bài đang dở: hiện HẠN NỘP tĩnh theo giờ VN thay vì đếm ngược client.
 * (Đếm ngược cũ trừ Date.now() trực tiếp nên máy lệch giờ là sai; đồng hồ chuẩn
 * nằm trong phòng thi — vào đó server mới là nguồn sự thật. Hết hạn thật thì
 * phòng thi tự xử lý, nút này luôn mở để không chặn oan.)
 */
function InProgressRow({ attempt, onContinue }: { attempt: any; onContinue: () => void }) {
  return (
    <div className="bg-white rounded-inner p-4 flex items-center justify-between gap-4">
      <div>
        <p className="font-semibold text-slate-900">{attempt.test?.title || 'Đề thi'}</p>
        <p className="text-sm text-slate-500">
          {attempt.deadlineAt ? `Hạn nộp: ${formatVnDateTime(attempt.deadlineAt)} (giờ VN)` : 'Bài đang làm dở'}
        </p>
      </div>
      <button onClick={onContinue} className="btn-primary px-4 py-2"><Play className="w-4 h-4" /> Tiếp tục</button>
    </div>
  );
}

function GradStat({ cls, icon, label, value, sub }: { cls: string; icon: React.ReactNode; label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className={cls}>
      <div className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-white/20 mb-3">{icon}</div>
      <p className="text-sm text-white/80">{label}</p>
      <p className="text-2xl font-semibold mt-1">{value}</p>
      {sub && <p className="text-xs text-white/75 mt-1">{sub}</p>}
    </div>
  );
}

function Stat({ icon, label, value, sub, accent }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: string; accent?: string }) {
  return (
    <div className="card p-5">
      <div className="mb-3" style={{ color: accent ?? 'var(--color-primary-600)' }}>{icon}</div>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="text-2xl font-semibold text-slate-900 mt-1">{value}</p>
      {sub && <p className="text-xs text-slate-500 mt-1">{sub}</p>}
    </div>
  );
}

/** Lộ trình ôn hôm nay: 3 Part yếu nhất, mỗi thẻ đi kèm hành động 1 chạm. */
function StudyPlanSection({ plan, totalAnswered }: { plan: StudyPlanItem[]; totalAnswered: number }) {
  if (plan.length === 0) {
    return (
      <section className="card" style={{ background: 'var(--color-primary-50)', borderColor: 'var(--color-primary-100)' }}>
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-white">
            <Compass className="w-4 h-4" style={{ color: 'var(--color-primary-600)' }} />
          </span>
          Bắt đầu từ 3 bước nhỏ
        </h2>
        <p className="text-sm text-slate-500 mt-1">Làm xong 1 đề, app sẽ gợi ý theo Part bạn đang yếu.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
          {[
            { step: '1', title: 'Làm 1 đề Sprint 30', desc: 'Đề ngắn, đủ mặt kỹ năng', to: '/tests', icon: <Play className="w-4 h-4" /> },
            { step: '2', title: 'Nạp 10 từ vựng mẫu', desc: 'Sổ tay từ + flashcard', to: '/vocab', icon: <BookOpen className="w-4 h-4" /> },
            { step: '3', title: 'Đặt mục tiêu điểm', desc: 'Để đo tiến độ mỗi ngày', to: '/profile', icon: <Target className="w-4 h-4" /> },
          ].map((s) => (
            <Link key={s.step} to={s.to} className="bg-white rounded-inner border border-slate-200 p-4 flex items-start gap-3 hover:border-primary-300 transition-colors">
              <span className="badge justify-center min-w-7" style={{ background: 'var(--color-primary-600)', color: '#fff' }}>{s.step}</span>
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">{s.icon} {s.title}</span>
                <span className="block text-xs text-slate-500 mt-0.5">{s.desc}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="card" style={{ background: 'var(--color-primary-50)', borderColor: 'var(--color-primary-100)' }}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-white">
            <Compass className="w-4 h-4" style={{ color: 'var(--color-primary-600)' }} />
          </span>
          Hôm nay nên học gì
        </h2>
        <span className="badge bg-white text-primary-700 border border-primary-200">3 Part yếu nhất</span>
      </div>
      <p className="text-sm text-slate-500 mt-1">Tính từ {totalAnswered} câu bạn đã làm — mỗi thẻ là một việc xong trong 15–30 phút.</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
        {plan.map((item, i) => {
          const listening = isListeningPart(item.partNumber);
          const barColor = item.accuracy < 50 ? 'var(--color-danger-500)' : item.accuracy < 70 ? 'var(--color-warning-500)' : 'var(--color-success-500)';
          return (
            <div key={item.partNumber} className="bg-white rounded-inner border border-slate-200 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="badge" style={i === 0 ? { background: 'var(--color-warning-500)', color: '#fff' } : { background: 'var(--color-background)', color: 'var(--color-slate-500)' }}>
                  {i === 0 ? 'Nên làm trước' : `#${i + 1}`}
                </span>
                <span
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full"
                  style={listening ? { background: 'var(--color-info-50)', color: 'var(--color-info-600)' } : { background: 'var(--color-success-50)', color: 'var(--color-success-600)' }}
                  title={listening ? 'Kỹ năng Nghe' : 'Kỹ năng Đọc'}
                >
                  {listening ? <Ear className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
                </span>
              </div>
              <div>
                <p className="font-semibold text-slate-900">Part {item.partNumber} — {PART_NAMES[item.partNumber] ?? 'Luyện tập'}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Đúng {item.correct}/{item.answered} câu
                  {(item.practiced || 0) > 0 && <> (+{item.practiced} câu luyện)</>}
                  {item.unresolvedMistakes > 0 && <> • <span className="font-semibold text-danger-600">{item.unresolvedMistakes} câu cần ôn</span></>}
                </p>
              </div>
              <div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${item.accuracy}%`, background: barColor }} />
                </div>
                <p className="text-xs text-slate-500 mt-1">Độ chính xác {item.accuracy}%</p>
              </div>
              <div className="flex flex-col gap-2 mt-auto">
                {item.unresolvedMistakes > 0 && (
                  <Link to="/mistakes" className="btn-danger w-full py-2 text-sm">
                    Ôn {item.unresolvedMistakes} câu sai <ArrowRight className="w-4 h-4" />
                  </Link>
                )}
                {item.recommendedTest ? (
                  <Link to={`/tests/${item.recommendedTest.id}/room`} className={`${item.unresolvedMistakes > 0 ? 'btn-secondary' : 'btn-primary'} w-full py-2 text-sm`}>
                    <Play className="w-4 h-4" /> {item.recommendedTest.title.length > 26 ? `${item.recommendedTest.title.slice(0, 26)}…` : item.recommendedTest.title} ({item.recommendedTest.partCount} câu)
                  </Link>
                ) : (
                  <Link to="/tests" className="btn-secondary w-full py-2 text-sm">
                    <Play className="w-4 h-4" /> Chọn đề để luyện
                  </Link>
                )}
                {item.suggestedTopic && (
                  <Link to="/vocab" className="w-full py-2 text-sm inline-flex items-center justify-center gap-2 text-primary-600 hover:underline" title={`Chủ đề ${item.suggestedTopic.title} còn ${item.suggestedTopic.remaining} từ chưa học`}>
                    <BookOpen className="w-4 h-4" /> Học từ: {item.suggestedTopic.title.length > 24 ? `${item.suggestedTopic.title.slice(0, 24)}…` : item.suggestedTopic.title} (còn {item.suggestedTopic.remaining})
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Lộ trình theo ngày thi: ngày thi + mục tiêu → checklist việc hôm nay (chỉ hiển thị, không nhắc). */
function ExamPlanSection({ examPlan, examDate, examError, onChange, onClear }: {
  examPlan: ExamPlan | null;
  examDate: string;
  examError: string;
  onChange: (value: string) => void;
  onClear: () => void;
}) {
  const hasDate = !!examPlan?.examDate;
  return (
    <section className="card" style={{ background: 'var(--color-info-50)', borderColor: 'var(--color-info-200)' }}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold text-slate-900 flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-white">
              <Calendar className="w-4 h-4" style={{ color: 'var(--color-info-600)' }} />
            </span>
            Ngày thi của bạn
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {hasDate ? 'Việc hôm nay app chia theo Part yếu, từ đến hạn và câu sai của bạn.' : 'Nhập ngày thi, app sẽ chia việc mỗi ngày cho bạn.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            id="exam-date-input"
            type="date"
            value={examDate}
            min={vnTodayInput()}
            max={vnTodayInput(730)}
            onChange={(event) => onChange(event.target.value)}
            aria-label="Ngày thi dự kiến"
            className="input sm:w-auto"
          />
          {examDate && (
            <button onClick={onClear} className="btn-secondary px-3 py-2 text-xs" title="Xóa ngày thi đã đặt">
              <X className="w-3.5 h-3.5" /> Xóa
            </button>
          )}
        </div>
      </div>
      {examError && <p className="text-sm text-danger-600 mt-2">{examError}</p>}

      {hasDate && examPlan && examPlan.arrived && (
        <div
          className="mt-4 rounded-inner border p-4 flex flex-col sm:flex-row sm:items-center gap-3"
          style={examPlan.gap === 0
            ? { background: 'var(--color-success-50)', borderColor: 'var(--color-success-200)' }
            : { background: '#fff', borderColor: 'var(--color-warning-200)' }}
        >
          <div className="flex-1">
            {examPlan.gap === 0 ? (
              <>
                <p className="font-semibold text-slate-900">Chúc mừng! Bạn đã chạm mục tiêu {examPlan.targetScore} trước ngày thi.</p>
                <p className="text-sm text-slate-500 mt-0.5">Đặt mục tiêu cao hơn ở khung bên dưới hoặc chọn kỳ thi mới để giữ nhịp ôn.</p>
              </>
            ) : (
              <>
                <p className="font-semibold text-slate-900">Đã qua ngày thi {examPlan.examDate} (còn thiếu {examPlan.gap} điểm).</p>
                <p className="text-sm text-slate-500 mt-0.5">Dời lịch, app chia lại việc theo nhịp mới.</p>
              </>
            )}
          </div>
          <button
            onClick={() => document.getElementById('exam-date-input')?.focus()}
            className="btn-secondary px-4 py-2 text-sm whitespace-nowrap"
          >
            <Calendar className="w-4 h-4" /> Chọn ngày mới
          </button>
        </div>
      )}

      {hasDate && examPlan && !examPlan.arrived && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-2">
            <span className="badge bg-white text-primary-700 border border-primary-200">
              Còn {examPlan.daysLeft} ngày
            </span>
            {examPlan.gap > 0 && (
              <span className="badge bg-white text-slate-600 border border-slate-200">
                Cần +{examPlan.gap} điểm{examPlan.pacePerDay !== null && ` (~${examPlan.pacePerDay} điểm/ngày)`}
              </span>
            )}
            {examPlan.gap === 0 && (
              <span className="badge" style={{ background: 'var(--color-success-50)', color: 'var(--color-success-700)' }}>
                Đã chạm mục tiêu {examPlan.targetScore}!
              </span>
            )}
            <span className="badge bg-white text-slate-600 border border-slate-200">
              Chỉ tiêu: {examPlan.dailyQuestions} câu + {examPlan.dailyVocabs} từ/ngày
            </span>
          </div>
          {examPlan.tasks.length === 0 ? (
            <p className="text-sm text-slate-500 bg-white rounded-inner border border-slate-200 p-4">
              Hôm nay không còn việc tồn: từ đã ôn hết, câu sai đã vững. Làm 1 đề mới để giữ lửa nhé!
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {examPlan.tasks.map((task, i) => (
                <div key={task.id} className="bg-white rounded-inner border border-slate-200 p-4 flex flex-col gap-2">
                  <span className="badge w-fit" style={i === 0 ? { background: 'var(--color-primary-600)', color: '#fff' } : { background: 'var(--color-background)', color: 'var(--color-slate-500)' }}>
                    {i === 0 ? 'Làm trước' : `#${i + 1}`}
                  </span>
                  <p className="font-semibold text-slate-900 text-sm">{task.title}</p>
                  <p className="text-xs text-slate-500">{task.detail}</p>
                  <Link to={task.to} className={`${i === 0 ? 'btn-primary' : 'btn-secondary'} w-full py-2 text-sm mt-auto`}>
                    <Play className="w-4 h-4" /> {task.cta} <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Thẻ Streak: số ngày liên tục + 7 chấm tròn + kỷ lục, dùng .card/.badge + biến warning trong @theme */
function StreakCard({ streak }: { streak: DashboardData['streak'] }) {
  return (
    <section className="card">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full" style={{ background: 'var(--color-warning-50)' }}>
            <Flame className="w-4 h-4" style={{ color: 'var(--color-warning-500)' }} />
          </span>
          Chuỗi ngày học
        </h2>
        {streak.todayDone ? (
          <span className="badge" style={{ background: 'var(--color-success-50)', color: 'var(--color-success-700)' }}>Hôm nay đã học</span>
        ) : (
          <span className="badge" style={{ background: 'var(--color-warning-50)', color: 'var(--color-warning-700)' }}>Chưa học hôm nay</span>
        )}
      </div>
      <p className="mt-4 text-4xl font-semibold text-slate-900">
        {streak.currentStreak} <span className="text-base font-medium text-slate-500">ngày liên tục</span>
      </p>
      <p className="text-xs text-slate-500 mt-1">Kỷ lục của bạn: {streak.longestStreak} ngày</p>
      <p className="text-[11px] text-slate-400 mt-1" title="Nộp 1 bài thi hoặc hoàn thành 1 phiên luyện (Part, Nghe, Quiz, Nối từ) trong ngày">
        Nộp bài hoặc luyện ≥1 phiên giữ streak
      </p>
      <div className="flex items-center justify-between mt-4">
        {(streak.weekDots.length ? streak.weekDots : []).map((d) => (
          <div key={d.date} className="flex flex-col items-center gap-1.5" title={d.date}>
            <span
              className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[11px] font-semibold"
              style={
                d.done
                  ? { background: 'var(--color-warning-500)', color: '#fff' }
                  : { background: 'var(--color-background)', color: 'var(--color-slate-400)', border: '1px solid var(--color-slate-200)' }
              }
            >
              {d.done ? '✓' : '·'}
            </span>
            <span className="text-[10px] text-slate-500">{d.date.slice(5)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Thẻ BXH mini: Top 5 + hạng của bạn, dùng .card/.badge + biến primary và warning trong @theme */
function LeaderboardCard({ leaderboard, currentRank }: { leaderboard: LeaderboardEntry[]; currentRank: number | null }) {
  return (
    <section className="card">
      <div className="flex items-center justify-between mb-1">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full" style={{ background: 'var(--color-primary-50)' }}>
            <Trophy className="w-4 h-4" style={{ color: 'var(--color-primary-600)' }} />
          </span>
          Bảng xếp hạng
        </h2>
        {currentRank && (
          <span className="badge" style={{ background: 'var(--color-primary-50)', color: 'var(--color-primary-700)' }}>
            Bạn hạng #{currentRank}
          </span>
        )}
      </div>
      <p className="text-xs text-slate-500 mb-4">Top học viên theo điểm cao nhất</p>
      {leaderboard.length === 0 ? (
        <p className="text-sm text-slate-500">Chưa có dữ liệu xếp hạng. Hãy là người đầu tiên nộp bài!</p>
      ) : (
        <ol className="space-y-2">
          {leaderboard.map((entry) => (
            <li
              key={entry.userId}
              className="flex items-center gap-3 rounded-inner px-3 py-2.5 border"
              style={
                entry.isMe
                  ? { background: 'var(--color-primary-50)', borderColor: 'var(--color-primary-200)' }
                  : { background: '#fff', borderColor: 'var(--color-slate-200)' }
              }
            >
              <RankBadge rank={entry.rank} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {entry.fullName} {entry.isMe && <span style={{ color: 'var(--color-primary-600)' }}>(Bạn)</span>}
                </p>
                <p className="text-[11px] text-slate-500">{entry.totalCompleted} bài đã nộp</p>
              </div>
              <span className="text-sm font-semibold" style={{ color: 'var(--color-primary-700)' }}>{entry.highestScore}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Thẻ cấp độ: cấp hiện tại + thanh tiến độ tới cấp sau. */
function LevelCard({ xp, weekRank }: { xp: XpInfo; weekRank: number | null }) {
  return (
    <section className="card">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full" style={{ background: 'var(--color-warning-50)' }}>
            <Star className="w-4 h-4" style={{ color: 'var(--color-warning-500)' }} />
          </span>
          Cấp {xp.level}
        </h2>
        {weekRank ? (
          <span className="badge" style={{ background: 'var(--color-warning-50)', color: 'var(--color-warning-700)' }}>
            Đua tuần: hạng #{weekRank}
          </span>
        ) : (
          <span className="badge" style={{ background: 'var(--color-background)', color: 'var(--color-slate-500)' }}>
            {xp.total} XP
          </span>
        )}
      </div>
      <div className="mt-4 h-3 bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${xp.progress}%`, background: 'var(--color-warning-500)' }}
        />
      </div>
      <p className="text-xs text-slate-500 mt-2">
        Còn {Math.max(0, xp.nextBase - xp.total)} XP nữa lên cấp {xp.level + 1} • Tuần này kiếm {xp.week} XP
      </p>
    </section>
  );
}

/** BXH đua tuần (thứ 2 → chủ nhật): reset mỗi tuần nên ai chăm tuần này là lên. */
function WeeklyBoardCard({ board, myWeekRank }: { board: WeekEntry[]; myWeekRank: number | null }) {
  return (
    <section className="card">
      <div className="flex items-center justify-between mb-1">
        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-full" style={{ background: 'var(--color-warning-50)' }}>
            <Flame className="w-4 h-4" style={{ color: 'var(--color-warning-500)' }} />
          </span>
          Đua tuần này
        </h2>
        {myWeekRank && (
          <span className="badge" style={{ background: 'var(--color-warning-50)', color: 'var(--color-warning-700)' }}>
            Bạn hạng #{myWeekRank}
          </span>
        )}
      </div>
      <p className="text-xs text-slate-500 mb-4">XP tuần này • chốt tối chủ nhật, tuần sau đua lại từ đầu</p>
      {board.length === 0 ? (
        <p className="text-sm text-slate-500">Tuần này chưa ai kiếm XP. Nộp 1 bài là lên bảng ngay!</p>
      ) : (
        <ol className="space-y-2">
          {board.slice(0, 5).map((entry) => (
            <li
              key={entry.userId}
              className="flex items-center gap-3 rounded-inner px-3 py-2.5 border"
              style={
                entry.isMe
                  ? { background: 'var(--color-warning-50)', borderColor: 'var(--color-warning-200)' }
                  : { background: '#fff', borderColor: 'var(--color-slate-200)' }
              }
            >
              <RankBadge rank={entry.rank} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {entry.fullName} {entry.isMe && <span style={{ color: 'var(--color-warning-700)' }}>(Bạn)</span>}
                </p>
                <p className="text-[11px] text-slate-500">{entry.tests} bài thi • {entry.sessions} phiên luyện</p>
              </div>
              <span className="text-sm font-semibold" style={{ color: 'var(--color-warning-700)' }}>{entry.weekXp} XP</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function RankBadge({ rank }: { rank: number }) {  const style =
    rank === 1
      ? { background: 'var(--color-warning-500)', color: '#fff' }
      : rank === 2
        ? { background: 'var(--color-slate-200)', color: 'var(--color-slate-700)' }
        : rank === 3
          ? { background: 'var(--color-warning-100)', color: 'var(--color-warning-700)' }
          : { background: 'var(--color-background)', color: 'var(--color-slate-500)' };
  return (
    <span className="badge justify-center min-w-7" style={style}>
      {rank === 1 ? '1 ★' : `#${rank}`}
    </span>
  );
}
