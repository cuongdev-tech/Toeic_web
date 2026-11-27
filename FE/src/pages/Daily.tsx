import { fetchApi } from '../lib/api';
import { fetchPracticeSet } from '../lib/practice-grade';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { logPracticeSession } from '../lib/practice-session';
import { dailyParts, isDailyDone, last7Days, markDailyDone, vnDateKey } from '../lib/daily';
import QuizRunner, { type RunnerQuestion, type RunnerResult } from '../components/QuizRunner';
import { CalendarCheck, ChevronLeft, Flame, Play } from 'lucide-react';

export default function Daily() {
  const navigate = useNavigate();
  const todayKey = vnDateKey();
  const parts = dailyParts();
  const perPart = parts.length > 2 ? 3 : 4;
  const [questions, setQuestions] = useState<RunnerQuestion[]>([]);
  const [started, setStarted] = useState(false);
  const [runId, setRunId] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(() => isDailyDone(todayKey));
  const [syncedDates, setSyncedDates] = useState<string[]>([]);
  const [syncError, setSyncError] = useState(false);
  async function syncDaily() {
    try {
      const { data } = await fetchApi('/study/plan/daily');
      const days = new Set<string>(data);
      for (const day of last7Days().filter((item) => item.done && !days.has(item.key))) {
        await fetchApi(`/study/plan/daily/${day.key}`, { method: 'PUT' });
        days.add(day.key);
      }
      setSyncedDates([...days]);
      if (days.has(todayKey)) setDone(true);
      setSyncError(false);
    } catch { setSyncError(true); }
  }
  useEffect(() => {
    void syncDaily();
    window.addEventListener('online', syncDaily);
    return () => window.removeEventListener('online', syncDaily);
  }, [todayKey]);

  const week = last7Days().map((day) => ({ ...day, done: day.done || syncedDates.includes(day.key) }));

  const startDaily = async () => {
    setLoading(true);
    setError('');
    try {
      const settled = await Promise.allSettled(
        parts.map(async (part) => {
          const res = await fetchPracticeSet(`/tests/practice?part=${part}&limit=${perPart}`);
          return (res.data?.questions || []) as RunnerQuestion[];
        }),
      );
      const seenIds = new Set<string>();
      const merged = settled
        .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
        .filter((q: any) => {
          const id = String(q?.id || '');
          if (!id || seenIds.has(id)) return false;
          seenIds.add(id);
          return true;
        });
      for (let i = merged.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [merged[i], merged[j]] = [merged[j], merged[i]];
      }
      if (merged.length < 5) {
        throw new Error('Kho chưa đủ câu cho thử thách hôm nay. Bạn luyện Part lẻ nhé.');
      }
      setQuestions(merged);
      setRunId((n) => n + 1);
      setStarted(true);
    } catch (err: any) {
      setError(err?.message || 'Chưa tải được thử thách.');
    } finally {
      setLoading(false);
    }
  };

  const handleFinish = (result: RunnerResult) => {
    logPracticeSession({
      kind: 'PRACTICE',
      partNumber: null,
      total: result.total,
      correct: result.correct,
      receipts: result.receipts,
      seconds: result.seconds,
    });
    markDailyDone(todayKey);
    void syncDaily();
    setDone(true);
  };

  if (started) {
    return (
      <div className="page page-md space-y-6">
        <button onClick={() => setStarted(false)} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 font-medium">
          <ChevronLeft className="w-4 h-4" /> Thử thách hôm nay
        </button>
        <QuizRunner
          title="Thử thách hôm nay"
          subtitle={`${questions.length} câu Part ${parts.join(', ')} • xong là giữ streak`}
          questions={questions}
          runId={runId}
          loading={loading}
          onRestart={startDaily}
          onExit={() => navigate('/today')}
          exitLabel="Về Hôm nay học gì"
          onFinish={handleFinish}
        />
      </div>
    );
  }

  return (
    <div className="page page-md space-y-6">
      {syncError && <p role="status" className="text-sm">Chưa đồng bộ được thử thách. <button className="underline" onClick={() => void syncDaily()}>Thử lại</button></p>}
      <div className="hero hero-sunset">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
        <div className="relative">
          <p className="hero-eyebrow">Mỗi ngày 1 bộ, ai cũng giống ai</p>
          <h1 className="hero-title">
            <Flame className="w-6 h-6" /> Thử thách hôm nay
          </h1>
          <p className="hero-sub">
            {parts.length * perPart} câu Part {parts.join(', ')} • làm xong là giữ streak ngày này.
          </p>
        </div>
      </div>

      <section className="card card-accent p-6 text-center">
        <div className="flex items-center justify-center gap-2 mb-4">
          {week.map((d) => (
            <div key={d.key} className="flex flex-col items-center gap-1" title={d.key}>
              <span
                className={`w-8 h-8 rounded-full inline-flex items-center justify-center text-xs font-semibold ${
                  d.done ? 'bg-orange-500 text-white' : d.key === todayKey ? 'border-2 border-orange-400 text-orange-600' : 'bg-slate-100 text-slate-400'
                }`}
              >
                {d.done ? '✓' : d.label.split('/')[0]}
              </span>
              <span className="text-[10px] text-slate-400">{d.key === todayKey ? 'nay' : d.label}</span>
            </div>
          ))}
        </div>

        {done ? (
          <div className="space-y-3">
            <p className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-full bg-success-50 text-success-700">
              <CalendarCheck className="w-4 h-4" /> Hôm nay xong rồi, mai quay lại nhé
            </p>
            <div>
              <button onClick={startDaily} disabled={loading} className="btn-secondary px-6 py-2.5 text-sm disabled:opacity-50">
                <Play className="w-4 h-4" /> Chơi lại cho vui
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-500">Hôm nay chưa xong — làm 1 lượt khoảng 5 phút là xong.</p>
            {error && <p className="text-sm text-danger-600">{error}</p>}
            <button onClick={startDaily} disabled={loading} className="btn-warm px-8 py-3 disabled:opacity-50">
              <Play className="w-4 h-4" /> {loading ? 'Đang soạn...' : 'Nhận thử thách'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
