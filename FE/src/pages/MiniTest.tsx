import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { logPracticeSession } from '../lib/practice-session';
import { PART_NAMES, isListeningPart } from '../lib/parts';
import QuizRunner, { type RunnerQuestion, type RunnerResult } from '../components/QuizRunner';
import { BookOpen, ChevronLeft, Ear, Play, Shuffle } from 'lucide-react';

const TIME_OPTIONS = [10, 15, 20, 30];
const COUNT_OPTIONS = [3, 5, 10];

export default function MiniTest() {
  const navigate = useNavigate();
  const [parts, setParts] = useState<number[]>([5, 6, 7]);
  const [perPart, setPerPart] = useState(5);
  const [minutes, setMinutes] = useState(15);
  const [questions, setQuestions] = useState<RunnerQuestion[]>([]);
  const [started, setStarted] = useState(false);
  const [runId, setRunId] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const togglePart = (p: number) => {
    setParts((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort((a, b) => a - b)));
  };

  const startMini = async () => {
    if (!parts.length) {
      setError('Chọn ít nhất 1 Part để trộn đề.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const settled = await Promise.allSettled(
        parts.map(async (part) => {
          const res = await fetchApi(`/tests/practice?part=${part}&limit=${perPart}`);
          return (res.data?.questions || []) as RunnerQuestion[];
        }),
      );
      const failed = settled.filter((r) => r.status === 'rejected');
      const mergedRaw = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      // Dedup câu trùng giữa các Part + xáo trộn để không làm theo cụm Part.
      const seenIds = new Set<string>();
      const merged = mergedRaw.filter((q: any) => {
        const id = String((q as any)?.id || '');
        if (!id || seenIds.has(id)) return false;
        seenIds.add(id);
        return true;
      });
      for (let i = merged.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [merged[i], merged[j]] = [merged[j], merged[i]];
      }
      if (merged.length < 5) {
        throw new Error('Kho chưa đủ câu cho combo này. Bớt Part lại hoặc giảm số câu rồi thử lại.');
      }
      if (failed.length) {
        setError(`Có ${failed.length}/${parts.length} Part tải thiếu — đề đã trộn từ Part còn lại.`);
      }
      setQuestions(merged);
      setRunId((n) => n + 1);
      setStarted(true);
    } catch (err: any) {
      setError(err?.message || 'Chưa trộn được đề.');
    } finally {
      setLoading(false);
    }
  };

  const handleFinish = (result: RunnerResult) => {
    logPracticeSession({
      kind: 'PRACTICE',
      partNumber: parts.length === 1 ? parts[0] : null,
      total: result.total,
      correct: result.correct,
      seconds: result.seconds,
    });
  };

  if (started) {
    const label = `Đề mini Part ${parts.join(', ')}`;
    return (
      <div className="page page-md space-y-6">
        <button onClick={() => setStarted(false)} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 font-medium">
          <ChevronLeft className="w-4 h-4" /> Trộn đề khác
        </button>
        {error && <p className="text-sm text-danger-600">{error}</p>}
        <QuizRunner
          title={label}
          subtitle={`${questions.length} câu • ${minutes} phút • hết giờ tự nộp`}
          questions={questions}
          runId={runId}
          timeLimitSec={minutes * 60}
          loading={loading}
          onRestart={startMini}
          onExit={() => navigate('/tests')}
          exitLabel="Về thư viện đề"
          onFinish={handleFinish}
        />
      </div>
    );
  }

  const total = parts.length * perPart;

  return (
    <div className="page page-lg space-y-6">
      <div className="hero hero-sunset">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
        <div className="relative">
          <p className="hero-eyebrow">Tự tay trộn đề theo ý mình</p>
          <h1 className="hero-title">
            <Shuffle className="w-6 h-6" /> Đề mini
          </h1>
          <p className="hero-sub">Tick Part muốn luyện, chọn số câu và giờ — app trộn thành 1 đề bấm giờ đàng hoàng.</p>
        </div>
      </div>

      <section className="card card-accent p-6 space-y-5">
        <div>
          <h2 className="section-label mb-2">1. Trộn Part nào?</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[1, 2, 3, 4, 5, 6, 7].map((p) => {
              const active = parts.includes(p);
              const listening = isListeningPart(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => togglePart(p)}
                  aria-pressed={active}
                  className={`rounded-inner border-2 px-3 py-2.5 text-left transition-all ${active ? 'border-primary-600 bg-primary-50' : 'border-slate-200 bg-white hover:border-primary-300'}`}
                >
                  <span className="flex items-center gap-1.5 font-semibold text-slate-900 text-sm">
                    {listening ? <Ear className="w-3.5 h-3.5 text-info-600" /> : <BookOpen className="w-3.5 h-3.5 text-success-600" />}
                    Part {p}
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-0.5 truncate">{PART_NAMES[p]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Mỗi Part
            <select value={perPart} onChange={(e) => setPerPart(Number(e.target.value))} className="input sm:w-auto">
              {COUNT_OPTIONS.map((n) => <option key={n} value={n}>{n} câu</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Giờ làm bài
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="input sm:w-auto">
              {TIME_OPTIONS.map((m) => <option key={m} value={m}>{m} phút</option>)}
            </select>
          </label>
        </div>

        <p className="text-sm text-slate-500">
          {parts.length === 0
            ? 'Chưa chọn Part nào.'
            : `Đề sẽ có khoảng ${total} câu Part ${parts.join(', ')} • làm trong ${minutes} phút.`}
        </p>

        {error && <p className="text-sm text-danger-600">{error}</p>}
        <button onClick={startMini} disabled={loading || !parts.length} className="btn-warm px-8 py-3 disabled:opacity-50">
          <Play className="w-4 h-4" /> {loading ? 'Đang trộn đề...' : 'Trộn đề và làm ngay'}
        </button>
      </section>
    </div>
  );
}
