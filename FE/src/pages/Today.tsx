import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { PART_NAMES } from '../lib/parts';
import { formatVnDate } from '../lib/vn-date';
import { dailyParts, isDailyDone, vnDateKey } from '../lib/daily';
import {
  ArrowRight,
  BookOpen,
  BookX,
  Calendar,
  CheckCircle2,
  Ear,
  Flame,
  Loader2,
  Play,
} from 'lucide-react';

interface TodayData {
  studyPlan?: Array<{
    partNumber: number;
    accuracy: number;
    answered: number;
    correct: number;
    unresolvedMistakes: number;
    recommendedTest: { id: string; title: string } | null;
  }>;
  examPlan?: {
    examDate: string | null;
    daysLeft: number | null;
    arrived: boolean;
    dueVocabCount: number;
    unresolvedTotal: number;
  } | null;
  streak?: { todayDone: boolean; currentStreak: number };
  inProgress?: Array<{ id: string; testId: string; section?: string; test?: { title: string } }>;
}

/**
 * #6 Lịch ôn hôm nay: gom từ đến hạn + câu sai + Part yếu + streak + bài dở
 * trong một màn hình. Số liệu tái dùng GET /dashboard/student, không API mới.
 */
export default function Today() {
  const [serverDailyDone, setServerDailyDone] = useState(false);
  useEffect(() => { void fetchApi('/study/plan/daily').then(({ data }) => setServerDailyDone(data.includes(vnDateKey()))).catch(() => undefined); }, []);
  const [data, setData] = useState<TodayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    fetchApi('/dashboard/student')
      .catch(() => fetchApi('/admin/dashboard/student'))
      .then((response) => setData(response.data))
      .catch((error: any) => {
        if (error?.status === 401) navigate('/login');
        else setLoadError(error?.message || 'Không tải được lịch ôn. Hãy thử lại.');
      })
      .finally(() => setLoading(false));
  }, [navigate]);

  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="animate-spin text-primary-600" /></div>;
  if (!data) {
    return (
      <div className="page page-md py-20 text-center space-y-3">
        <p className="font-semibold text-slate-800">{loadError || 'Không tải được lịch ôn.'}</p>
        <button onClick={() => window.location.reload()} className="btn-secondary px-6">Tải lại</button>
      </div>
    );
  }

  const due = data.examPlan?.dueVocabCount ?? 0;
  const unresolved = data.examPlan?.unresolvedTotal ?? 0;
  const weakest = (data.studyPlan ?? [])[0];
  const todayDone = data.streak?.todayDone ?? false;
  const inProgress = data.inProgress ?? [];
  const exam = data.examPlan;

  const dailyDone = serverDailyDone || isDailyDone(vnDateKey());
  // User mới (chưa có studyPlan, chưa giữ streak): due/unresolved = 0 là do
  // sổ trống chứ không phải đã làm xong — không tự tick để khỏi hiện 2/4 oan.
  const hasHistory = (data.studyPlan?.length ?? 0) > 0 || todayDone;
  const dueDone = due === 0 && hasHistory;
  const unresolvedDone = unresolved === 0 && hasHistory;
  const doneCount = (dueDone ? 1 : 0) + (unresolvedDone ? 1 : 0) + (todayDone ? 1 : 0) + (dailyDone ? 1 : 0);
  const todayLabel = formatVnDate(new Date(), true);

  return (
    <div className="page page-md space-y-6">
      <Link to="/study-plan" className="btn-secondary w-fit">Lộ trình 7 ngày</Link>
      <div className="hero hero-indigo">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/10" />
        <div className="relative">
        <p className="hero-eyebrow flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5" /> {todayLabel}
        </p>
        <h1 className="hero-title">Hôm nay học gì</h1>
        <p className="hero-sub">
          Xong {doneCount}/4 việc là ổn
          {todayDone ? ' — hôm nay giữ lửa rồi, mai học tiếp.' : ' — làm 1 bài hoặc 1 phiên luyện là giữ được lửa.'}
        </p>
        </div>
      </div>

      {exam?.examDate && (
        <div className="card flex items-center gap-3" style={{ background: 'var(--color-info-50)', borderColor: 'var(--color-info-200)' }}>
          <Flame className="w-5 h-5 shrink-0" style={{ color: 'var(--color-warning-500)' }} />
          <p className="text-sm text-slate-700">
            {exam.arrived
              ? 'Đã đến ngày thi — giữ bình tĩnh, làm 1 đề nhẹ giữ nhịp!'
              : <>Còn <strong>{exam.daysLeft} ngày</strong> đến kỳ thi. <Link to="/student-dashboard" className="text-primary-600 font-semibold hover:underline">Xem lộ trình chi tiết</Link></>}
          </p>
        </div>
      )}

      <div className="space-y-3">
        <DailyTaskRow />
        <TaskRow
          done={dueDone}
          icon={<BookOpen className="w-5 h-5" />}
          title={due === 0 ? (hasHistory ? 'Không có từ nào đến hạn' : 'Thêm từ đầu tiên vào sổ tay') : `Ôn ${due} từ đến hạn`}
          detail={due === 0 ? (hasHistory ? 'Sổ tay đang sạch — thêm từ mới hoặc chơi game nối từ.' : 'Lưu vài từ khi làm đề, hệ thống sẽ nhắc ôn đúng lúc.') : 'Flashcard SRS nhắc đúng lúc để nhớ lâu.'}
          to="/vocab"
          cta="Ôn từ"
        />
        <TaskRow
          done={unresolvedDone}
          icon={<BookX className="w-5 h-5" />}
          title={unresolved === 0 ? (hasHistory ? 'Không còn câu sai cần ôn' : 'Làm 1 đề để phát hiện lỗ hổng') : `Ôn ${unresolved} câu sai chưa vững`}
          detail={unresolved === 0 ? (hasHistory ? 'Làm thêm đề để phát hiện lỗ hổng mới.' : 'Nộp 1 bài là sổ câu sai tự hiện ở đây.') : 'Sai ở đâu, vá ở đó — đừng để mất điểm oan.'}
          to="/mistakes"
          cta="Ôn câu sai"
        />
        {weakest ? (
          <TaskRow
            done={false}
            icon={<Ear className="w-5 h-5" />}
            title={`Luyện Part ${weakest.partNumber} — ${PART_NAMES[weakest.partNumber] ?? ''} (đúng ${weakest.correct}/${weakest.answered})`}
            detail={weakest.unresolvedMistakes > 0 ? `${weakest.unresolvedMistakes} câu Part này cần ôn lại.` : 'Part yếu nhất của bạn lúc này.'}
            to={weakest.recommendedTest ? `/tests/${weakest.recommendedTest.id}/room` : '/practice'}
            cta="Luyện ngay"
          />
        ) : (
          <TaskRow
            done={false}
            icon={<Play className="w-5 h-5" />}
            title="Làm test đầu vào (~10 phút)"
            detail="Xong là biết trình độ hiện tại, Part nào yếu và mục tiêu hợp lý."
            to="/placement"
            cta="Làm test"
          />
        )}
        <TaskRow
          done={todayDone}
          icon={<Flame className="w-5 h-5" />}
          title={todayDone ? `Chuỗi ${data.streak?.currentStreak ?? 0} ngày — hôm nay giữ lửa rồi` : 'Giữ lửa hôm nay'}
          detail={todayDone ? 'Quá ổn, mai học tiếp nhé!' : 'Nộp 1 bài thi hoặc luyện 1 phiên (Part/Nghe/Quiz/Nối từ).'}
          to="/tests"
          cta="Làm bài ngay"
        />
      </div>

      {inProgress.length > 0 && (
        <section className="card">
          <h2 className="font-semibold text-slate-900 mb-3">Bài đang làm dở ({inProgress.length})</h2>
          <div className="space-y-2">
            {inProgress.slice(0, 3).map((a) => (
              <Link key={a.id} to={`/tests/${a.testId}/room?section=${a.section ?? 'FULL'}`} className="flex items-center justify-between gap-3 rounded-inner border border-slate-200 px-4 py-3 hover:border-primary-300 transition-colors">
                <span className="text-sm font-medium text-slate-800 truncate">{a.test?.title || 'Đề thi'}</span>
                <span className="text-sm font-semibold text-primary-600 flex items-center gap-1 shrink-0">Tiếp tục <ArrowRight className="w-4 h-4" /></span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function DailyTaskRow() {
  const parts = dailyParts();
  const done = isDailyDone(vnDateKey());
  return (
    <TaskRow
      done={done}
      icon={<Flame className="w-5 h-5" />}
      title={done ? 'Xong thử thách hôm nay' : `Thử thách hôm nay: Part ${parts.join(', ')}`}
      detail={done ? 'Mai có bộ mới, quay lại nhé.' : 'Mỗi ngày 1 bộ, làm 1 lượt ~5 phút là giữ streak.'}
      to="/daily"
      cta={done ? 'Chơi lại' : 'Nhận thử thách'}
    />
  );
}

function TaskRow({ done, icon, title, detail, to, cta }: {
  done: boolean;
  icon: React.ReactNode;
  title: string;
  detail: string;
  to: string;
  cta: string;
}) {
  return (
    <div className="card p-4 flex items-center gap-4">
      <span
        className="inline-flex items-center justify-center w-11 h-11 rounded-full shrink-0"
        style={done ? { background: 'var(--color-success-50)', color: 'var(--color-success-600)' } : { background: 'var(--color-primary-50)', color: 'var(--color-primary-600)' }}
      >
        {done ? <CheckCircle2 className="w-5 h-5" /> : icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-900 flex items-center gap-2">
          {title}
          {!done && <span className="w-2 h-2 rounded-full bg-slate-300" />}
        </p>
        <p className="text-xs text-slate-500 mt-0.5">{detail}</p>
      </div>
      <Link to={to} className={`${done ? 'btn-secondary' : 'btn-primary'} px-4 py-2 text-sm shrink-0`}>
        {cta} <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
}
