import { restorePracticeTickets } from '../lib/practice-grade';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { accountKey } from '../lib/account-storage';
import { logPracticeSession } from '../lib/practice-session';
import { PART_NAMES, isListeningPart } from '../lib/parts';
import QuizRunner, { type RunnerDraft, type RunnerQuestion, type RunnerResult } from '../components/QuizRunner';
import { BookOpen, ChevronLeft, Ear, Play, Shuffle } from 'lucide-react';

const TIME_OPTIONS = [5, 10, 15, 20, 30, 45, 75];
const COUNT_OPTIONS = [3, 5, 10, 20];
type Prepared = { id: string; questions: RunnerQuestion[]; summary: { part: number; available: number; selected: number }[];
  tickets: { questionIds: string[]; token: string }[] };
type Run = Prepared & { minutes: number; draft: RunnerDraft };

function readRun(key: string): Run | null {
  try {
    const run = JSON.parse(localStorage.getItem(key) ?? 'null') as Run | null;
    if (!run?.id || !run.questions?.length || !Array.isArray(run.tickets) || !run.draft?.startedAt) return null;
    return Date.now() - run.draft.startedAt < 24 * 60 * 60_000 ? run : null;
  } catch { return null; }
}

export default function MiniTest() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const initialPart = Number(params.get('part'));
  const initialCount = Math.min(20, Math.max(1, Number(params.get('count')) || 5));
  const storageKey = accountKey('toeic-mini-draft');
  const [parts, setParts] = useState<number[]>(Number.isInteger(initialPart) && initialPart >= 1 && initialPart <= 7 ? [initialPart] : [5, 6, 7]);
  const [perPart, setPerPart] = useState(Math.floor(initialCount));
  const [minutes, setMinutes] = useState(15);
  const [difficulty, setDifficulty] = useState('');
  const [tag, setTag] = useState('');
  const [mode, setMode] = useState(params.get('mode') === 'wrong' ? 'wrong' : 'random');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [run, setRun] = useState<Run | null>(() => readRun(storageKey));
  const [runFinished, setRunFinished] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (run) restorePracticeTickets(run.tickets);
  }, [run]);
  useEffect(() => {
    setPrepared(null);
    setError('');
  }, [parts, perPart, tag, difficulty, mode]);

  const togglePart = (p: number) => {
    setParts((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort((a, b) => a - b)));
  };

  const prepareMini = async () => {
    if (!parts.length) {
      setError('Chọn ít nhất 1 Part để trộn đề.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await fetchApi('/tests/practice/mini', { method: 'POST',
        body: JSON.stringify({ parts, perPart, difficulty, tags: tag.trim(), mode,
          attemptId: mode === 'wrong' ? params.get('attempt') ?? undefined : undefined }) });
      setPrepared(response.data);
    } catch (err: any) {
      setError(err?.message || 'Chưa trộn được đề.');
    } finally {
      setLoading(false);
    }
  };

  const persist = (next: Run) => {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Quiz remains usable in this tab. */ }
  };
  const abandon = () => {
    if (!runFinished && !window.confirm('Bỏ đề mini hiện tại và chọn bộ câu mới?')) return;
    try { localStorage.removeItem(storageKey); } catch { /* Storage unavailable. */ }
    setRun(null);
    setRunFinished(false);
    setPrepared(null);
  };
  const start = () => {
    if (!prepared?.questions.length) return;
    restorePracticeTickets(prepared.tickets);
    const next = { ...prepared, minutes, draft: { startedAt: Date.now(), index: 0, picks: {}, grades: {} } };
    persist(next);
    setRun(next);
    setRunFinished(false);
    setPrepared(null);
  };

  const handleFinish = (result: RunnerResult) => {
    if (!run) return;
    const activeParts = run.summary.filter(row => row.selected).map(row => row.part);
    logPracticeSession({
      clientId: run.id,
      kind: 'PRACTICE',
      partNumber: activeParts.length === 1 ? activeParts[0] : null,
      total: result.total,
      correct: result.correct,
      receipts: result.receipts,
      seconds: result.seconds,
    });
    try { localStorage.removeItem(storageKey); } catch { /* Storage unavailable. */ }
    setRunFinished(true);
  };

  if (run) {
    const label = `Đề mini Part ${run.summary.filter(row => row.selected).map(row => row.part).join(', ')}`;
    return (
      <div className="page page-md space-y-6">
        <button onClick={abandon} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 font-medium">
          <ChevronLeft className="w-4 h-4" /> Trộn đề khác
        </button>
        {error && <p className="text-sm text-danger-600">{error}</p>}
        <QuizRunner
          title={label}
          subtitle={`${run.questions.length} câu · ${run.minutes} phút · Hết giờ tự nộp`}
          questions={run.questions}
          runId={run.id}
          timeLimitSec={run.minutes * 60}
          resume={run.draft}
          onDraftChange={draft => persist({ ...run, draft })}
          onRestart={abandon}
          onExit={() => navigate('/tests')}
          exitLabel="Về thư viện đề"
          onFinish={handleFinish}
          resultExtra={<Link to="/study-plan" className="btn-secondary">Về lộ trình học</Link>}
        />
      </div>
    );
  }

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

      <fieldset disabled={loading} className="card card-accent p-6 space-y-5">
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-secondary" onClick={() => setParts([1, 2, 3, 4])}>Chọn Listening</button>
          <button type="button" className="btn-secondary" onClick={() => setParts([5, 6, 7])}>Chọn Reading</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Độ khó <select className="input" value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
            <option value="">Tất cả</option><option value="EASY">Dễ</option><option value="MEDIUM">Vừa</option><option value="HARD">Khó</option>
          </select></label>
          <label className="text-sm">Tag chủ điểm <input className="input" value={tag} maxLength={130} onChange={(event) => setTag(event.target.value)} placeholder="Grammar, Vocabulary…" /></label>
          <label className="text-sm">Cách chọn câu <select className="input" value={mode} onChange={event => setMode(event.target.value)}>
            <option value="random">Trộn ngẫu nhiên</option><option value="unseen">Ưu tiên câu chưa làm</option><option value="wrong">Ôn lại câu sai</option>
          </select></label>
        </div>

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
              {[...new Set([...COUNT_OPTIONS, Math.floor(initialCount)])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} câu</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Giờ làm bài
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="input sm:w-auto">
              {TIME_OPTIONS.map((m) => <option key={m} value={m}>{m} phút</option>)}
            </select>
          </label>
        </div>

        {prepared && <section className="rounded-inner border border-slate-200 p-4" aria-live="polite">
          <h2 className="font-semibold">{prepared.questions.length} câu · {minutes} phút</h2>
          <ul className="mt-2 text-sm">{prepared.summary.map(row => <li key={row.part}>Part {row.part} · {row.selected} câu trong đề · {row.available} câu phù hợp</li>)}</ul>
          {prepared.summary.some(row => row.selected !== perPart) && <p className="mt-2 text-sm text-amber-800">Số câu đã điều chỉnh theo kho và các cụm dùng chung audio hoặc đoạn văn.</p>}
        </section>}

        {error && <p className="text-sm text-danger-600">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={prepareMini} disabled={loading || !parts.length} className="btn-secondary">
            <Shuffle className="w-4 h-4" /> {loading ? 'Đang trộn đề…' : prepared ? 'Trộn lại' : 'Xem số câu và trộn đề'}
          </button>
          {prepared && <button type="button" onClick={start} disabled={!prepared.questions.length} className="btn-warm">
            <Play className="w-4 h-4" /> Bắt đầu {prepared.questions.length} câu
          </button>}
        </div>
      </fieldset>
    </div>
  );
}
