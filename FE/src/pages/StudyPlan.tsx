import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi } from '../lib/api';

type PartSummary = { part: number; difficulty: string; total: number; correct: number };
type Plan = {
  today: string;
  profile: { targetScore: number; examDate: string | null };
  baseline: { daysLeft: number | null; gap: number };
  missed: number;
  plan: { date: string; part: number; questions: number; vocabs: number }[];
  history: { date: string; active: boolean; daily: boolean }[];
  checked: string[];
  practiceToday?: number;
  placement: { value: { total: number; correct: number } } | null;
  goals: { createdAt: string; value: { targetScore: number; examDate: string | null } }[];
};
type Report = {
  from: string; until: string; submitted: number; previousSubmitted: number; practice: number; due: number;
  current: PartSummary[]; previous: PartSummary[]; weak: { part: number }[];
  reasonCounts: Record<string, number>; previousReasonCounts: Record<string, number>;
  readiness: { samples: number; target: number; marks: number[] };
};

const tasks = [
  { id: 'vocab', title: 'Ôn từ đến hạn', href: '/vocab' },
  { id: 'mistakes', title: 'Làm lại câu sai', href: '/mistakes' },
  { id: 'practice', title: 'Luyện Part hôm nay', href: '/practice' },
];
const reasons: Record<string, string> = { VOCAB: 'Thiếu từ', GRAMMAR: 'Sai ngữ pháp', LISTENING: 'Nghe nhầm', TIME: 'Thiếu thời gian', OTHER: 'Khác' };
const dateLabel = (value: string) => value.slice(0, 10).split('-').reverse().join('/');

export default function StudyPlan({ weekly = false }: { weekly?: boolean }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void fetchApi(weekly ? '/study/report' : '/study/plan', { signal: controller.signal })
      .then(({ data }) => weekly ? setReport(data) : setPlan(data))
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [weekly, reload]);

  async function check(task: string, done: boolean) {
    const before = plan?.checked ?? [];
    setBusy(true);
    setError('');
    setPlan(current => current && ({
      ...current, checked: done ? [...new Set([...current.checked, task])] : current.checked.filter(item => item !== task),
    }));
    try {
      await fetchApi(`/study/plan/tasks/${task}`, { method: 'PUT', body: JSON.stringify({ done }) });
    } catch (error) {
      setPlan(current => current && ({ ...current, checked: before }));
      setError(error instanceof Error ? error.message : 'Chưa lưu được mục này.');
    } finally { setBusy(false); }
  }

  return <main className="page page-lg space-y-6 py-6">
    <header className="hero hero-indigo">
      <h1 className="hero-title">{weekly ? 'Báo cáo tuần' : 'Lộ trình học'}</h1>
      <p className="hero-sub">{weekly ? 'Xem kết quả 7 ngày và việc nên làm tiếp.' : 'Lịch 7 ngày theo kỳ thi, điểm mục tiêu và Part cần ưu tiên.'}</p>
    </header>
    <nav className="flex flex-wrap gap-3" aria-label="Kế hoạch học">
      <Link className={weekly ? 'btn-secondary' : 'btn-primary'} to="/study-plan">Lộ trình</Link>
      <Link className={weekly ? 'btn-primary' : 'btn-secondary'} to="/weekly-report">Báo cáo tuần</Link>
    </nav>
    {error && <div role="alert" className="card text-danger-600">{error} <button className="btn-secondary" onClick={() => setReload((n) => n + 1)}>Thử lại</button></div>}
    {!error && (weekly ? !report : !plan) && <p role="status">Đang tải dữ liệu…</p>}
    {!weekly && plan && <>
      <section className="card space-y-3">
        <h2 className="font-semibold text-xl">Checklist hôm nay</h2>
        <p className="text-sm text-slate-600">Mục tiêu {plan.profile.targetScore} điểm · {plan.baseline.daysLeft === null ? 'Chưa đặt ngày thi' : plan.baseline.daysLeft >= 0 ? `Còn ${plan.baseline.daysLeft} ngày` : 'Đã qua ngày thi'} · {plan.missed} ngày nghỉ trong 6 ngày đã qua. <Link to="/student-dashboard" className="underline">Chỉnh mục tiêu</Link></p>
        {tasks.map((task) => <div key={task.id} className="flex items-center justify-between gap-4 rounded-lg bg-slate-50 px-4 py-3">
          <label className="flex items-center gap-3"><input type="checkbox" disabled={busy || (task.id === 'practice' && !!plan.practiceToday)} checked={plan.checked.includes(task.id)} onChange={(event) => void check(task.id, event.target.checked)} />{task.title}
            {task.id === 'practice' && !!plan.practiceToday && <small className="text-slate-600">Đã chấm {plan.practiceToday} câu</small>}
          </label>
          <Link className="text-sm text-primary-700 underline" to={task.id === 'practice' ? `/mini-test?part=${plan.plan[0]?.part ?? 5}&count=${Math.min(plan.plan[0]?.questions ?? 5, 20)}` : task.href}>Mở</Link>
        </div>)}
        <Link className="text-sm text-primary-700 underline" to="/daily">Thử thách mỗi ngày</Link>
      </section>
      <section className="card space-y-4">
        <h2 className="font-semibold text-xl">Lịch 7 ngày tới</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{plan.plan.map((day) => <li key={day.date} className="rounded-lg border p-3"><p className="font-semibold">{dateLabel(day.date)}</p><p className="text-sm text-slate-600">Part {day.part} · {day.questions} câu · {day.vocabs} từ</p></li>)}</ul>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-3"><h2 className="font-semibold">Hoạt động 7 ngày qua</h2>
          <ul className="space-y-1 text-sm">{plan.history.map((day) => <li key={day.date}>{dateLabel(day.date)} · {day.active ? 'Có học' : 'Nghỉ'}{day.daily ? ' · Xong thử thách' : ''}</li>)}</ul>
        </section>
        <section className="card space-y-3"><h2 className="font-semibold">Kết quả đầu vào và mục tiêu</h2>
          <Link className="text-primary-700 underline" to="/placement">{plan.placement ? `Gần nhất: ${plan.placement.value.correct}/${plan.placement.value.total} câu đúng` : 'Làm bài đầu vào'}</Link>
          <ul className="text-sm space-y-1">{plan.goals.map((goal) => <li key={goal.createdAt}>{dateLabel(goal.createdAt)} · {goal.value.targetScore} điểm{goal.value.examDate && ` · Thi ${dateLabel(goal.value.examDate)}`}</li>)}</ul>
        </section>
      </div>
    </>}
    {weekly && report && <>
      <section className="card space-y-2"><h2 className="font-semibold text-xl">{dateLabel(report.from)} – {dateLabel(report.until)}</h2>
        <p>{report.submitted} bài nộp, {report.practice} phiên luyện, {report.due} từ đến hạn. Tuần trước nộp {report.previousSubmitted} bài.</p>
        <p>{report.weak.length ? `Tuần tới ưu tiên ${[...new Set(report.weak.map(({ part }) => `Part ${part}`))].join(', ')}.` : 'Làm thêm đề để có dữ liệu xác định Part yếu.'}</p>
        <div className="flex gap-4 flex-wrap"><Link className="underline" to="/practice">Luyện Part</Link><Link className="underline" to="/vocab">Ôn từ</Link><Link className="underline" to="/mistakes">Ôn câu sai</Link></div>
      </section>
      <section className="card space-y-3"><h2 className="font-semibold">Độ chính xác theo Part và độ khó</h2>
        <ul className="grid gap-2 sm:grid-cols-3">{report.current.map(row => {
          const prior = report.previous.find(item => item.part === row.part && item.difficulty === row.difficulty);
          const change = prior ? Math.round((row.correct / row.total - prior.correct / prior.total) * 100) : null;
          return <li className="rounded-inner border border-slate-200 p-2 text-sm" key={`${row.part}:${row.difficulty}`}>
            Part {row.part} · {row.difficulty} · {row.correct}/{row.total} đúng
            {change !== null && <p>{change > 0 ? '+' : ''}{change} điểm phần trăm so với tuần trước</p>}
          </li>;
        })}</ul>
        {!report.current.length && <p>Chưa có lượt thi được chấm trong tuần.</p>}
        <p className="text-sm text-slate-600">Lỗi được ghi chú, tuần trước → tuần này</p>
        <ul className="flex flex-wrap gap-3 text-sm">{Object.entries(report.reasonCounts).map(([key, value]) =>
          <li key={key}>{reasons[key]} {report.previousReasonCounts[key]} → {value}</li>)}</ul>
      </section>
      <section className="card space-y-2"><h2 className="font-semibold">Mức sẵn sàng trước ngày thi</h2>
        <p>{report.readiness.samples >= 3 ? `Điểm ước tính từ ${Math.min(...report.readiness.marks)} đến ${Math.max(...report.readiness.marks)}. Mục tiêu ${report.readiness.target}.` : 'Cần ít nhất 3 lượt đề chuẩn đầy đủ trong 7 ngày để hiển thị khoảng điểm.'}</p>
        <p className="text-sm text-slate-600">Dữ liệu gồm {report.readiness.samples} lượt đề chuẩn đầy đủ đã nộp trong tuần. Khoảng điểm phản ánh các lượt đã làm và độ tin cậy tăng khi có nhiều lượt độc lập.</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{report.readiness.samples >= 3 ? 'Đã đủ lượt đề chuẩn để ước tính' : 'Làm thêm đề chuẩn đầy đủ'}</li>
          <li>{report.readiness.marks.filter(mark => mark >= report.readiness.target).length} lượt đạt mục tiêu</li>
          <li>{report.due ? `Ôn ${report.due} từ đến hạn` : 'Đã ôn hết từ đến hạn'}</li>
        </ul>
      </section>
    </>}
  </main>;
}
