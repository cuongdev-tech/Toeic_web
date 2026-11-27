import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { resolveMediaUrl } from '../lib/api';
import TagFilter from '../components/TagFilter';
import { logPracticeSession } from '../lib/practice-session';
import { fetchPracticeSet, receiptsFor, usePracticeGrades } from '../lib/practice-grade';
import { fetchSmartPreset } from '../lib/smart-preset';
import { letterOf, parseOptionsList as parseOptions, stripPrefix } from '../lib/options';
import { PART_NAMES, isListeningPart as isListening } from '../lib/parts';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Ear,
  FileText,
  Loader2,
  RotateCcw,
  Sparkles,
  Timer,
  XCircle,
} from 'lucide-react';

interface PracticeQuestion {
  id: string;
  questionText: string;
  options: unknown;
  /** Optional: GET /practice không còn trả đáp án (chấm qua server). */
  correctAnswer?: string;
  explanation?: string | null;
  partNumber: number;
  difficulty: string;
  groupId: string | null;
  group: { audioUrl: string | null; imageUrl: string | null; passageText: string | null } | null;
}

function formatElapsed(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

type Phase = 'setup' | 'quiz' | 'result';

export default function Practice() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('setup');
  // Deep link từ panel ngữ cảnh: /practice?part=3 mở sẵn đúng Part.
  const [part, setPart] = useState(() => {
    try {
      const p = Number(new URLSearchParams(window.location.search).get('part'));
      return Number.isInteger(p) && p >= 1 && p <= 7 ? p : 5;
    } catch {
      return 5;
    }
  });
  const [limit, setLimit] = useState(10);
  const [difficulty, setDifficulty] = useState('');
  const [tags, setTags] = useState<string[]>([]);

  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Gợi ý 1-chạm (Đợt C): hệ thống chọn Part + tag + độ khó yếu nhất giúp.
  const [presetLoading, setPresetLoading] = useState(false);
  const [presetReason, setPresetReason] = useState('');

  const applyPreset = async () => {
    setPresetLoading(true);
    try {
      const preset = await fetchSmartPreset([1, 2, 3, 4, 5, 6, 7]);
      if (!preset) {
        setPresetReason('Chưa đủ dữ liệu — làm 1 đề để hệ thống biết bạn yếu đâu.');
        return;
      }
      setPart(preset.part);
      setTags(preset.tags);
      setDifficulty(preset.difficulty);
      setPresetReason(preset.reason);
    } catch {
      setPresetReason('Không lấy được gợi ý lúc này.');
    } finally {
      setPresetLoading(false);
    }
  };

  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);
  // Chấm qua server (đáp án chỉ lộ sau khi trả lời, chống cào kho).
  const { grades, gradingIds, errors, grade, reset, countCorrect, waitForSettled } = usePracticeGrades();

  // Ghi phiên luyện cho streak mở rộng (fire-and-forget, đúng 1 lần mỗi bộ).
  const sessionLoggedRef = useRef(false);
  useEffect(() => {
    if (phase === 'result' && !sessionLoggedRef.current && questions.length) {
      sessionLoggedRef.current = true;
      logPracticeSession({
        kind: 'PRACTICE',
        partNumber: part,
        receipts: receiptsFor(picks),
        total: questions.length,
        correct: countCorrect(questions, picks),
        seconds: elapsed,
      });
    }
  });

  // Bấm giờ nhẹ: chỉ đo thời gian luyện, không giới hạn.
  useEffect(() => {
    if (phase !== 'quiz') return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startRef.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const startQuiz = async (retry = false) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ part: String(part), limit: String(limit) });
      if (difficulty) params.set('difficulty', difficulty);
      if (tags.length) params.set('tags', tags.join(','));
      const res = await fetchPracticeSet(`/tests/practice?${params.toString()}`);
      const list: PracticeQuestion[] = res.data?.questions || [];
      if (!list.length) throw new Error('Kho chưa có câu hỏi phù hợp.');
      setQuestions(list);
      setIndex(0);
      setPicks({});
      reset();
      sessionLoggedRef.current = false;
      startRef.current = Date.now();
      setElapsed(0);
      setPhase('quiz');
    } catch (err: any) {
      // Luôn hiện lỗi (kể cả bấm "Luyện bộ mới" từ màn kết quả) để không im lặng về setup.
      setError(err.message || 'Không tải được bộ câu luyện.');
      if (retry) setPhase('setup');
    } finally {
      setLoading(false);
    }
  };

  const finishEarly = () => {
    const unanswered = questions.length - Object.keys(picks).length;
    if (unanswered > 0 && !window.confirm(`Còn ${unanswered} câu chưa trả lời. Xem kết quả luôn?`)) return;
    // Chờ chấm xong câu vừa trả lời để không mất điểm oan.
    void waitForSettled().then(() => setPhase('result'));
  };

  const correctCount = countCorrect(questions, picks);
  const current = questions[index];
  const picked = current ? picks[current.id] : undefined;
  const prev = index > 0 ? questions[index - 1] : undefined;
  const showContext = current && (index === 0 || current.groupId !== prev?.groupId) && current.group &&
    (current.group.audioUrl || current.group.passageText || current.group.imageUrl);

  if (phase === 'setup') {
    return (
      <div className="page page-lg space-y-6">
        <div className="hero hero-sunset">
          <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
          <div className="relative">
          <p className="hero-eyebrow">Luyện ngắn mỗi ngày</p>
          <h1 className="hero-title">
            <Dumbbell className="w-6 h-6" /> Luyện theo Part
          </h1>
          <p className="hero-sub">Chọn 1 Part, bốc câu ngẫu nhiên trong kho, biết đúng sai ngay từng câu.</p>
          </div>
        </div>

        <section className="card card-lavender">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <h2 className="section-label">1. Muốn luyện Part mấy?</h2>            <button onClick={applyPreset} disabled={presetLoading} className="btn-secondary px-4 py-2 text-sm disabled:opacity-50">
              {presetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {presetLoading ? 'Đang xem điểm yếu...' : 'Để hệ thống chọn giúp'}
            </button>
          </div>
          {presetReason && <p className="text-xs text-primary-700 bg-primary-50/50 border border-primary-100 rounded-inner p-2.5 mb-4">{presetReason}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4, 5, 6, 7].map((p) => {
              const active = part === p;
              const listening = isListening(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPart(p)}
                  aria-pressed={active}
                  className="rounded-inner border-2 p-4 text-left transition-all"
                  style={active
                    ? { borderColor: 'var(--color-primary-600)', background: 'var(--color-primary-50)' }
                    : { borderColor: 'var(--color-slate-200)', background: '#fff' }}
                >
                  <span
                    className="inline-flex items-center justify-center w-9 h-9 rounded-full mb-2"
                    style={listening
                      ? { background: 'var(--color-info-50)', color: 'var(--color-info-600)' }
                      : { background: 'var(--color-success-50)', color: 'var(--color-success-600)' }}
                  >
                    {listening ? <Ear className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
                  </span>
                  <span className="block font-semibold text-slate-900">Part {p}</span>
                  <span className="block text-xs text-slate-500 mt-0.5">{PART_NAMES[p]}</span>
                  <span className={`badge mt-2 ${listening ? 'bg-info-50 text-info-600' : 'bg-success-50 text-success-600'}`}>
                    {listening ? 'Nghe' : 'Đọc'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="card card-peach">
          <h2 className="section-label mb-4">2. Mấy câu, khó cỡ nào?</h2>
          <div className="flex flex-col sm:flex-row gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Số câu
              <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="input sm:w-auto">
                {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n} câu</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Độ khó
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="input sm:w-auto">
                <option value="">Tất cả</option>
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
              </select>
            </label>
          </div>
          <TagFilter selected={tags} onChange={setTags} />
          {error && <p className="text-sm text-danger-600 mt-3">{error}</p>}
          <button onClick={() => startQuiz()} disabled={loading} className="btn-primary w-full sm:w-auto px-8 mt-4">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Dumbbell className="w-4 h-4" />}
            {loading ? 'Đang bốc câu hỏi...' : `Bắt đầu luyện Part ${part}`}
          </button>
        </section>
      </div>
    );
  }

  if (phase === 'result') {
    const pct = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
    return (
      <div className="page page-md space-y-6">
        <section className="card p-8 text-center">
          <div
            className="w-24 h-24 rounded-full mx-auto flex items-center justify-center"
            style={{ background: `conic-gradient(var(--color-success-500) ${pct}%, var(--color-slate-100) ${pct}%)` }}
          >
            <div className="w-20 h-20 rounded-full bg-white flex flex-col items-center justify-center">
              <span className="text-2xl font-semibold text-slate-900">{correctCount}/{questions.length}</span>
            </div>
          </div>
          <h2 className="text-xl font-semibold text-slate-900 mt-4">Part {part}{tags.length ? ` • ${tags.join(', ')}` : ''} — đúng {pct}%</h2>
          <p className="text-sm text-slate-500 mt-1 flex items-center justify-center gap-1.5">
            <Timer className="w-4 h-4" /> Hoàn thành trong {formatElapsed(elapsed)}
            {pct === 100 ? ' • Tuyệt đối!' : pct >= 70 ? ' • Giữ phong độ!' : ' • Ôn thêm nhé!'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 mt-6">
            <button onClick={() => startQuiz(true)} className="btn-primary flex-1">
              <RotateCcw className="w-4 h-4" /> Luyện bộ mới
            </button>
            <button onClick={() => setPhase('setup')} className="btn-secondary flex-1">Đổi Part</button>
            <button onClick={() => navigate('/tests')} className="btn-secondary flex-1">Về thư viện đề</button>
          </div>
        </section>
      </div>
    );
  }

  if (!current) return null;
  const answered = Object.keys(picks).length;
  // Đang chấm thì khóa nút chốt để không mất điểm câu vừa trả lời.
  const gradingAny = Object.keys(gradingIds).length > 0;

  return (
    <div className="page page-md space-y-6">
      {/* Tiến độ + giờ */}
      <div>
        <div className="flex items-center justify-between text-sm mb-2">
          <span className="font-medium text-slate-600">Part {part} • Câu {index + 1}/{questions.length}</span>
          <span className="flex items-center gap-1.5 text-slate-500 font-mono">
            <Timer className="w-4 h-4" /> {formatElapsed(elapsed)}
          </span>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={index + 1} aria-valuemin={1} aria-valuemax={questions.length}>
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(((index + 1) / questions.length) * 100)}%`, background: 'var(--color-primary-600)' }} />
        </div>
      </div>

      {showContext && (
        <div className="card">
          <h4 className="text-sm font-semibold text-primary-600 mb-3 flex items-center gap-2">
            <FileText className="w-4 h-4" /> Đoạn chung cho mấy câu này
          </h4>
          {current.group?.audioUrl && (
            <audio controls controlsList="nodownload" src={resolveMediaUrl(current.group.audioUrl)} className="w-full h-12 mb-3" />
          )}
          {current.group?.imageUrl && (
            <img src={resolveMediaUrl(current.group.imageUrl)} alt="Hình minh họa" className="max-w-full h-auto rounded-lg border border-slate-200 mb-3" />
          )}
          {current.group?.passageText && (
            <div className="whitespace-pre-wrap font-reading text-slate-700 bg-slate-50 p-4 rounded-inner border border-slate-100 leading-relaxed">
              {current.group.passageText}
            </div>
          )}
        </div>
      )}

      <div className="card md:p-6">
        <p className="text-lg text-slate-900 font-medium mb-5">{current.questionText}</p>
        <div className="space-y-2.5">
          {parseOptions(current.options).map((opt, oi) => {
            const letter = letterOf(opt, oi);
            const isPicked = picked === letter;
            // Đáp án đúng chỉ biết sau khi server chấm, chưa chấm thì không đoán.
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
          <button onClick={finishEarly} disabled={gradingAny} title={answered < questions.length ? `Còn ${questions.length - answered} câu chưa trả lời — bấm để xem kết quả sớm` : gradingAny ? 'Đang chấm, chờ một chút...' : 'Xem kết quả'} className="btn-success px-4 disabled:opacity-50">
            {gradingAny ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} {answered < questions.length ? 'Xem KQ sớm' : 'Xong'}
          </button>
        )}
      </div>

      <button onClick={() => setPhase('setup')} className="text-sm text-slate-500 hover:text-slate-800 font-medium">
        ← Thoát buổi luyện
      </button>
    </div>
  );
}
