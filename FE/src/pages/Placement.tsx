import { accountKey } from '../lib/account-storage';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchApi, resolveMediaUrl } from '../lib/api';
import { fetchPracticeSet, usePracticeGrades } from '../lib/practice-grade';
import { letterOf, parseOptionsList as parseOptions, stripPrefix } from '../lib/options';
import { PART_NAMES } from '../lib/parts';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Play,
  RotateCcw,
  Target,
  Timer,
  XCircle,
} from 'lucide-react';

interface PlacementQuestion {
  id: string;
  questionText: string;
  options: unknown;
  /** Optional: GET /practice không còn trả đáp án (chấm qua server). */
  correctAnswer?: string;
  explanation?: string | null;
  partNumber: number;
  difficulty: string;
  groupId?: string | null;
  group?: {
    audioUrl?: string | null;
    imageUrl?: string | null;
    passageText?: string | null;
  } | null;
}

// Bốc mỗi Part vài câu, trộn lại thành 1 đề mini đo trình độ (không cần audio nên chỉ lấy Part chữ).
const PLAN: Array<{ part: number; limit: number }> = [
  { part: 2, limit: 3 },
  { part: 5, limit: 5 },
  { part: 6, limit: 2 },
  { part: 7, limit: 4 },
];

const DONE_KEY = 'toeic-placement-done';

function suggestTarget(pct: number): number {
  if (pct < 35) return 500;
  if (pct < 55) return 650;
  if (pct < 75) return 800;
  return 900;
}

function formatElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

type Phase = 'setup' | 'quiz' | 'result';

export default function Placement() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('setup');
  const [latestResult, setLatestResult] = useState<{ correct: number; total: number } | null>(null);
  const [syncMessage, setSyncMessage] = useState('');
  const savedRun = useRef<string | null>(null);
  useEffect(() => { void fetchApi('/study/plan/placement').then(({ data }) => setLatestResult(data?.value ?? null)).catch(() => undefined); }, []);
  const [questions, setQuestions] = useState<PlacementQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);
  // Chấm qua server (đáp án chỉ lộ sau khi trả lời, chống cào kho).
  const { grades, gradingIds, errors, grade, reset, countCorrect, waitForSettled } = usePracticeGrades();

  // Đặt mục tiêu gợi ý.
  const [targetSaved, setTargetSaved] = useState(false);
  const [savingTarget, setSavingTarget] = useState(false);

  useEffect(() => {
    if (phase !== 'quiz') return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startRef.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const startTest = async () => {
    setLoading(true);
    setError('');
    setTargetSaved(false);
    try {
      const settled = await Promise.allSettled(
        PLAN.map(async ({ part, limit }) => {
          const res = await fetchPracticeSet(`/tests/practice?part=${part}&limit=${limit}`);
          return (res.data?.questions || []) as PlacementQuestion[];
        }),
      );
      // Dedup câu trùng giữa các Part + xáo trộn để không làm theo cụm Part.
      const seenIds = new Set<string>();
      const merged = settled
        .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
        .filter((q) => {
          if (!q?.id || seenIds.has(q.id)) return false;
          seenIds.add(q.id);
          return true;
        });
      for (let i = merged.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [merged[i], merged[j]] = [merged[j], merged[i]];
      }
      if (merged.length < 5) {
        throw new Error('Kho chưa đủ câu để làm test đầu vào. Bạn làm 1 đề thi thử trước nhé.');
      }
      setQuestions(merged);
      setIndex(0);
      setPicks({});
      reset();
      startRef.current = Date.now();
      setElapsed(0);
      setPhase('quiz');
    } catch (err: any) {
      setError(err?.message || 'Chưa tải được test đầu vào.');
    } finally {
      setLoading(false);
    }
  };

  const finish = () => {
    const unanswered = questions.length - Object.keys(picks).length;
    if (unanswered > 0 && !window.confirm(`Còn ${unanswered} câu chưa trả lời. Xem kết quả luôn?`)) return;
    try {
      localStorage.setItem(accountKey(DONE_KEY), '1');
    } catch { /* bỏ qua */ }
    // Chờ chấm xong câu vừa trả lời để không mất điểm oan.
    void waitForSettled().then(() => setPhase('result'));
  };

  const correctCount = countCorrect(questions, picks);
  const savePlacement = async () => {
    const id = savedRun.current ??= crypto.randomUUID();
    try {
      await fetchApi(`/study/plan/placement/${id}`, { method: 'PUT', body: JSON.stringify({ total: questions.length, correct: correctCount }) });
      setLatestResult({ total: questions.length, correct: correctCount });
      setSyncMessage('Đã đồng bộ kết quả.');
    } catch { setSyncMessage('Chưa đồng bộ được kết quả.'); }
  };
  useEffect(() => {
    if (phase !== 'result') { savedRun.current = null; return; }
    if (!savedRun.current && questions.length) void savePlacement();
  }, [phase, correctCount, questions.length]);

  const saveTarget = async (target: number) => {
    setSavingTarget(true);
    try {
      await fetchApi('/auth/profile', { method: 'PATCH', body: JSON.stringify({ targetScore: target }) });
      try {
        localStorage.setItem(accountKey('toeicTargetScore'), String(target));
      } catch { /* bỏ qua */ }
      setTargetSaved(true);
    } catch (err: any) {
      alert(err?.message || 'Chưa lưu được mục tiêu.');
    } finally {
      setSavingTarget(false);
    }
  };

  if (phase === 'setup') {
    const doneBefore = (() => {
      try {
        return !!localStorage.getItem(accountKey(DONE_KEY));
      } catch {
        return false;
      }
    })();
    return (
      <div className="page page-md space-y-6">
        {latestResult && <p className="card text-sm">Kết quả gần nhất: {latestResult.correct}/{latestResult.total} câu đúng.</p>}
        <div className="hero hero-plum">
          <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
          <div className="relative">
            <p className="hero-eyebrow">Mới bắt đầu? Đo trình độ trước</p>
            <h1 className="hero-title">
              <Target className="w-6 h-6" /> Test đầu vào
            </h1>
            <p className="hero-sub">14 câu Part 2/5/6/7, khoảng 10 phút. Xong là biết mình đang ở đâu và nên ôn Part nào.</p>
          </div>
        </div>

        <section className="card card-accent p-6 text-center">
          <p className="text-sm text-slate-500">Không bấm giờ, sai không sao — cứ làm hết sức là được.</p>
          {doneBefore && (
            <p className="text-xs text-slate-400 mt-1">Bạn đã làm test này rồi, làm lại để đo lại trình độ cũng được.</p>
          )}
          {error && (
            <div className="mt-3">
              <p className="text-sm text-danger-600">{error}</p>
              <button onClick={() => navigate('/tests')} className="btn-secondary px-5 py-2 text-sm mt-3">
                Qua thư viện đề thi <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
          {!error && (
            <button onClick={startTest} disabled={loading} className="btn-primary px-8 py-3 mt-4 disabled:opacity-50">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              {loading ? 'Đang soạn câu hỏi...' : 'Bắt đầu test'}
            </button>
          )}
        </section>
      </div>
    );
  }

  if (phase === 'result') {
    const pct = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
    const target = suggestTarget(pct);
    const byPart = PLAN.map(({ part }) => {
      const list = questions.filter((q) => q.partNumber === part);
      const ok = countCorrect(list, picks);
      return { part, total: list.length, correct: ok, acc: list.length ? Math.round((ok / list.length) * 100) : 0 };
    }).filter((r) => r.total > 0);
    const weakest = [...byPart].sort((a, b) => a.acc - b.acc).slice(0, 2);

    return (
      <div className="page page-md space-y-6">
        {syncMessage && <p role="status">{syncMessage} {syncMessage.startsWith('Chưa') && <button className="underline" onClick={() => void savePlacement()}>Thử lại</button>}</p>}
        <section className="card card-accent p-8 text-center">
          <p className="hero-eyebrow !text-slate-500">Kết quả test đầu vào</p>
          <p className="text-4xl font-semibold text-slate-900 mt-2">
            {correctCount}/{questions.length} <span className="text-base font-medium text-slate-500">({pct}% đúng)</span>
          </p>
          <p className="text-sm text-slate-500 mt-2 flex items-center justify-center gap-1.5">
            <Timer className="w-4 h-4" /> Làm trong {formatElapsed(elapsed)}
          </p>

          <div className="mt-5 rounded-inner border border-primary-100 bg-primary-50/60 p-4">
            <p className="text-sm text-slate-600">
              Với trình độ này, mục tiêu hợp lý tiếp theo là <strong className="text-primary-700 text-base">{target}</strong> điểm.
            </p>
            {targetSaved ? (
              <p className="text-sm font-medium text-success-600 mt-2 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Đã đặt mục tiêu {target} cho bạn
              </p>
            ) : (
              <button onClick={() => saveTarget(target)} disabled={savingTarget} className="btn-primary px-6 py-2 text-sm mt-3 disabled:opacity-50">
                {savingTarget ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
                Đặt mục tiêu {target}
              </button>
            )}
          </div>

          {weakest.length > 0 && (
            <div className="mt-4 text-left">
              <p className="section-label mb-2">Nên ôn trước</p>
              <div className="flex flex-wrap gap-2">
                {weakest.map((w) => (
                  <Link
                    key={w.part}
                    to={`/practice?part=${w.part}`}
                    className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-full bg-white border border-slate-200 text-slate-700 hover:border-primary-300 hover:text-primary-700 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5" /> Part {w.part} — {PART_NAMES[w.part] ?? ''} ({w.acc}%)
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 mt-6">
            <button onClick={startTest} disabled={loading} className="btn-secondary flex-1">
              <RotateCcw className="w-4 h-4" /> Làm lại test
            </button>
            <button onClick={() => navigate('/today')} className="btn-primary flex-1">
              Xem hôm nay học gì <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="section-label mb-3">Đúng sai từng Part</h2>
          <div className="space-y-2.5">
            {byPart.map((r) => (
              <div key={r.part} className="flex items-center gap-3">
                <span className="w-28 text-sm text-slate-600 shrink-0">Part {r.part}</span>
                <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${r.acc}%`,
                      background: r.acc < 50 ? 'var(--color-danger-500)' : r.acc < 75 ? 'var(--color-warning-500)' : 'var(--color-success-500)',
                    }}
                  />
                </div>
                <span className="w-24 text-right text-sm text-slate-600 shrink-0">{r.correct}/{r.total} ({r.acc}%)</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const current = questions[index];
  if (!current) return null;
  const picked = picks[current.id];
  const answered = Object.keys(picks).length;
  // Đang chấm thì khóa nút Xong để không chốt thiếu điểm.
  const gradingAny = Object.keys(gradingIds).length > 0;
  const prev = index > 0 ? questions[index - 1] : undefined;
  const showContext = current && (index === 0 || current.groupId !== prev?.groupId) && current.group &&
    (current.group.audioUrl || current.group.imageUrl || current.group.passageText);

  return (
    <div className="page page-md space-y-6">
      <div>
        <div className="flex items-center justify-between text-sm mb-2">
          <span className="font-medium text-slate-600">Part {current.partNumber} • Câu {index + 1}/{questions.length}</span>
          <span className="flex items-center gap-1.5 text-slate-500">
            <Timer className="w-4 h-4" /> {formatElapsed(elapsed)}
          </span>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={index + 1} aria-valuemin={1} aria-valuemax={questions.length}>
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(((index + 1) / questions.length) * 100)}%`, background: 'var(--color-primary-600)' }} />
        </div>
      </div>

      <div className="card md:p-6">
        {showContext && (
          <div className="mb-5 space-y-3">
            {current.group?.audioUrl && (
              <audio controls controlsList="nodownload" src={resolveMediaUrl(current.group.audioUrl)} className="w-full h-12" />
            )}
            {current.group?.imageUrl && (
              <img src={resolveMediaUrl(current.group.imageUrl)} alt="Hình minh họa" className="max-w-full h-auto rounded-lg border border-slate-200" />
            )}
            {current.group?.passageText && (
              <div className="whitespace-pre-wrap font-reading text-slate-700 bg-slate-50 p-4 rounded-inner border border-slate-100 leading-relaxed">
                {current.group.passageText}
              </div>
            )}
          </div>
        )}
        <p className="text-lg text-slate-900 font-medium mb-5">{current.questionText}</p>
        <div className="space-y-2.5">
          {parseOptions(current.options).map((opt, oi) => {
            const letter = letterOf(opt, oi);
            const isPicked = picked === letter;
            const g = grades[current.id];
            const isRight = !!g && letter === g.correctAnswer;
            const grading = gradingIds[current.id] && isPicked;
            let cls = 'border-slate-200 bg-white hover:border-primary-300';
            if (g && picked === g.picked) {
              if (isRight) cls = 'border-success-400 bg-success-50 font-medium';
              else if (isPicked) cls = 'border-danger-400 bg-danger-50 font-medium';
              else cls = 'border-slate-100 text-slate-400';
            } else if (isPicked) {
              cls = 'border-primary-300 bg-primary-50/50 font-medium';
            }
            return (
              <button
                key={oi}
                type="button"
                disabled={!!picked}
                onClick={() => {
                  setPicks((p) => ({ ...p, [current.id]: letter }));
                  grade(current.id, letter).catch(() => undefined);
                }}
                className={`w-full flex items-center p-4 rounded-xl border-2 text-left transition-all ${cls} disabled:cursor-default`}
              >
                <span className="w-7 h-7 rounded-full border-2 flex items-center justify-center mr-3 shrink-0 font-semibold text-sm border-current">{letter}</span>
                <span className="flex-1">{stripPrefix(opt)}</span>
                {grading && <Loader2 className="w-5 h-5 animate-spin text-primary-500 shrink-0" />}
                {g && picked === g.picked && isRight && <CheckCircle2 className="w-5 h-5 text-success-600 shrink-0" />}
                {g && picked === g.picked && isPicked && !isRight && <XCircle className="w-5 h-5 text-danger-500 shrink-0" />}
              </button>
            );
          })}
        </div>
        {errors[current.id] && picked && (
          <button
            type="button"
            onClick={() => grade(current.id, picked).catch(() => undefined)}
            className="mt-3 text-sm font-medium text-danger-600 hover:underline"
          >
            {errors[current.id]} Bấm để chấm lại.
          </button>
        )}
        {grades[current.id] && picked === grades[current.id].picked && grades[current.id].explanation && (
          <p className="mt-4 text-sm text-slate-600 bg-primary-50/50 border border-primary-100 rounded-inner p-3">
            <strong className="text-primary-700">Giải thích: </strong>{grades[current.id].explanation}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3">
        <button onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0} className="btn-secondary px-4">
          <ChevronLeft className="w-4 h-4" /> Trước
        </button>
        <span className="text-sm text-slate-500">Đã trả lời {answered}/{questions.length}</span>
        {index < questions.length - 1 ? (
          <button onClick={() => setIndex((i) => i + 1)} className="btn-primary px-4">
            Tiếp <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <button onClick={finish} disabled={gradingAny} title={gradingAny ? 'Đang chấm, chờ một chút...' : undefined} className="btn-success px-4 disabled:opacity-50">
            {gradingAny ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Xong
          </button>
        )}
      </div>
    </div>
  );
}
