import VoicePicker from '../components/VoicePicker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchApi, resolveMediaUrl } from '../lib/api';
import TagFilter from '../components/TagFilter';
import { logPracticeSession } from '../lib/practice-session';
import { fetchPracticeSet, practiceTicketFor, receiptsFor, usePracticeGrades } from '../lib/practice-grade';
import { fetchSmartPreset } from '../lib/smart-preset';
import {
  findActiveSegment,
  formatClock,
  makeClozeBlanks,
  scoreDictation,
  type TranscriptSegment,
} from '../lib/listening';
import { letterOf, parseOptionsList as parseOptions, stripPrefix } from '../lib/options';
import { PART_NAMES } from '../lib/parts';
import { speakEnglish as speak, stopSpeaking as stopSpeak } from '../lib/speech';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Ear,
  FileText,
  Loader2,
  Repeat,
  RotateCcw,
  Sparkles,
  Timer,
  Volume2,
  XCircle,
} from 'lucide-react';

type ListeningMode = 'choice' | 'cloze' | 'dictation' | 'full';
type AudioSource = 'auto' | 'audio' | 'tts';
type Phase = 'setup' | 'quiz' | 'result';

interface ListeningGroup {
  audioUrl: string | null;
  imageUrl: string | null;
  passageText: string | null;
  transcript: unknown;
}

interface ListeningQuestion {
  id: string;
  questionText: string;
  options: unknown;
  /** Optional: GET /practice không còn trả đáp án (chấm qua server). */
  correctAnswer?: string;
  explanation?: string | null;
  partNumber: number;
  difficulty: string;
  groupId: string | null;
  group: ListeningGroup | null;
}

const MODES: Array<{ id: ListeningMode; name: string; desc: string }> = [
  { id: 'choice', name: 'Nghe — chọn', desc: 'Nghe audio rồi chọn A/B/C/D như thi thật.' },
  { id: 'cloze', name: 'Điền từ khi nghe', desc: 'Điền từ còn thiếu trong transcript khi nghe.' },
  { id: 'dictation', name: 'Nghe — chép chính tả', desc: 'Nghe từng câu rồi gõ lại chính xác.' },
  { id: 'full', name: 'Nghe full + karaoke', desc: 'Hiện transcript karaoke, chỉnh tốc độ, lặp đoạn A–B.' },
];

const SPEEDS = [0.75, 1, 1.25, 1.5];

/** Chuẩn hóa transcript thô từ API thành mảng segment an toàn cho UI. */
function parseTranscript(raw: unknown): TranscriptSegment[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    .map((e) => ({
      startTime: typeof e.startTime === 'number' && Number.isFinite(e.startTime) ? e.startTime : 0,
      endTime: typeof e.endTime === 'number' && Number.isFinite(e.endTime) ? e.endTime : undefined,
      text: typeof e.text === 'string' ? e.text : typeof e.en === 'string' ? e.en : '',
    }))
    .filter((s) => s.text.trim());
}

export default function ListeningPractice() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('setup');
  const [part, setPart] = useState(3);
  const [mode, setMode] = useState<ListeningMode>('choice');
  const [limit, setLimit] = useState(10);
  const [difficulty, setDifficulty] = useState('');
  const [audioSource, setAudioSource] = useState<AudioSource>('auto');
  const [tags, setTags] = useState<string[]>([]);

  const [questions, setQuestions] = useState<ListeningQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [clozeInputs, setClozeInputs] = useState<Record<string, string>>({});
  const [dictationInputs, setDictationInputs] = useState<Record<string, string>>({});
  const [showTranscriptChoice, setShowTranscriptChoice] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Gợi ý 1-chạm (Đợt C): Part Nghe yếu nhất + tag + độ khó.
  const [presetLoading, setPresetLoading] = useState(false);
  const [presetReason, setPresetReason] = useState('');

  const applyPreset = async () => {
    setPresetLoading(true);
    try {
      const preset = await fetchSmartPreset([1, 2, 3, 4]);
      if (!preset) {
        setPresetReason('Chưa đủ dữ liệu — làm 1 đề Nghe để hệ thống biết bạn yếu đâu.');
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

  // Ghi phiên luyện cho streak mở rộng (mọi mode đều tính; cloze/dictation
  // lấy điểm phụ, choice lấy điểm trắc nghiệm chấm qua server).
  const sessionLoggedRef = useRef(false);
  // Chấm trắc nghiệm qua server (đáp án chỉ lộ sau khi trả lời, chống cào kho).
  const { grades, gradingIds, errors, grade, reset, countCorrect, waitForSettled } = usePracticeGrades();
  useEffect(() => {
    if (phase === 'result' && !sessionLoggedRef.current && questions.length) {
      sessionLoggedRef.current = true;
      const choiceCorrect = countCorrect(questions, picks);
      const extra = mode === 'cloze' ? (clozeScore?.correct ?? 0)
        : mode === 'dictation' ? Math.round(((dictationScore?.avg ?? 0) / 100) * (dictationScore?.answered ?? 0))
        : 0;
      logPracticeSession({
        kind: 'LISTENING',
        partNumber: part,
        receipts: mode === 'choice' || mode === 'full' ? receiptsFor(picks) : [],
        total: questions.length,
        correct: mode === 'choice' || mode === 'full' ? choiceCorrect : Math.min(questions.length, Math.max(choiceCorrect, extra)),
        seconds: elapsed,
      });
    }
  });

  useEffect(() => {
    if (phase !== 'quiz') return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startRef.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Đổi câu thì ẩn transcript ở mode choice (buộc nghe trước khi xem).
  useEffect(() => {
    setShowTranscriptChoice(false);
  }, [index]);

  const startQuiz = async (retry = false) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ part: String(part), limit: String(limit), listeningMode: mode });
      if (difficulty) params.set('difficulty', difficulty);
      if (tags.length) params.set('tags', tags.join(','));
      const res = await fetchPracticeSet(`/tests/practice?${params.toString()}`);
      const list: ListeningQuestion[] = res.data?.questions || [];
      if (!list.length) throw new Error('Kho chưa có câu hỏi phù hợp.');
      setQuestions(list);
      setIndex(0);
      setPicks({});
      setClozeInputs({});
      setDictationInputs({});
      setShowTranscriptChoice(false);
      reset();
      sessionLoggedRef.current = false;
      startRef.current = Date.now();
      setElapsed(0);
      setPhase('quiz');
    } catch (err: any) {
      setError(err.message || 'Không tải được bộ câu luyện.');
      if (retry) setPhase('setup');
    } finally {
      setLoading(false);
    }
  };

  const current = questions[index];
  const picked = current ? picks[current.id] : undefined;

  const currentTranscript = useMemo(() => {
    if (!current) return [];
    // Câu solo (Part 2, không group): dùng chính questionText làm transcript 1 đoạn để cloze/dictation vẫn chạy bằng TTS.
    if (!current.group) return [{ startTime: 0, text: current.questionText }];
    return parseTranscript(current.group.transcript);
  }, [current]);

  const currentBlanks = useMemo(
    () => makeClozeBlanks(currentTranscript, 8),
    [currentTranscript],
  );

  const blankKey = (qId: string, b: { segmentIndex: number; tokenIndex: number }) =>
    `${qId}:${b.segmentIndex}:${b.tokenIndex}`;

  const clozeScore = useMemo(() => {
    if (!questions.length || mode !== 'cloze') return null;
    let correct = 0;
    let total = 0;
    // Nhiều câu chung 1 group (Part 3/4) dùng chung transcript: dedup theo group
    // để không đếm 3x số chỗ trống và tra đúng key ClozeBlock đã ghi (groupId||id).
    const seen = new Set<string>();
    for (const q of questions) {
      const groupKey = q.groupId || q.id;
      const segs = q.group ? parseTranscript(q.group.transcript) : [{ startTime: 0, text: q.questionText }];
      for (const b of makeClozeBlanks(segs, 8)) {
        const key = `${groupKey}:${b.segmentIndex}:${b.tokenIndex}`;
        if (seen.has(key)) continue;
        seen.add(key);
        total += 1;
        const v = (clozeInputs[key] || '').trim().toLowerCase().replace(/[^a-z0-9']/g, '');
        if (v && v === b.answer.toLowerCase()) correct += 1;
      }
    }
    return { correct, total };
  }, [questions, clozeInputs, mode]);

  const dictationScore = useMemo(() => {
    if (!questions.length || mode !== 'dictation') return null;
    let sum = 0;
    let n = 0;
    // Dedup theo group: các câu chung đoạn hội thoại không bị cộng điểm trùng.
    const seenSeg = new Set<string>();
    for (const q of questions) {
      const segs = q.group ? parseTranscript(q.group.transcript) : [{ startTime: 0, text: q.questionText }];
      const keyBase = q.groupId || q.id;
      segs.forEach((seg, si) => {
        const k = `${keyBase}:${si}`;
        if (seenSeg.has(k)) return;
        seenSeg.add(k);
        if (dictationInputs[k] !== undefined) {
          sum += scoreDictation(seg.text, dictationInputs[k]).accuracy;
          n += 1;
        }
      });
    }
    return n ? { avg: Math.round(sum / n), answered: n } : { avg: 0, answered: 0 };
  }, [questions, dictationInputs, mode]);

  const correctCount = countCorrect(questions, picks);

  // Số câu đã tương tác theo mode (choice=picks, cloze/dictation=inputs) để
  // cảnh báo nộp sớm + ghi session đúng, không báo sai số câu chưa làm.
  const answeredCount = mode === 'cloze'
    ? Object.values(clozeInputs).filter((v) => String(v || '').trim()).length
    : mode === 'dictation'
      ? Object.values(dictationInputs).filter((v) => String(v || '').trim()).length
      : Object.keys(picks).length;
  const totalUnits = mode === 'cloze'
    ? (clozeScore?.total ?? questions.length)
    : mode === 'dictation'
      ? (() => {
          const segs = new Set<string>();
          for (const q of questions) {
            const list = q.group ? parseTranscript(q.group.transcript) : [{ startTime: 0, text: q.questionText }];
            list.forEach((_, si) => segs.add(`${q.groupId || q.id}:${si}`));
          }
          return segs.size || questions.length;
        })()
      : questions.length;

  const finishEarly = () => {
    const unanswered = totalUnits - answeredCount;
    if (unanswered > 0 && !window.confirm(`Còn ${unanswered} câu chưa trả lời. Xem kết quả luôn?`)) return;
    // Chờ chấm xong câu vừa trả lời để không mất điểm oan.
    void waitForSettled().then(() => setPhase('result'));
  };

  if (phase === 'setup') {
    return (
      <div className="page page-lg space-y-6">
        <Link className="btn-secondary w-fit" to="/listening/saved">Đoạn nghe đã lưu</Link><VoicePicker />
        <div className="hero hero-sky">
          <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
          <div className="relative">
          <p className="hero-eyebrow">Luyện nghe</p>
          <h1 className="hero-title">
            <Ear className="w-6 h-6" /> Nghe theo cách bạn thích
          </h1>
          <p className="hero-sub">Nghe rồi chọn, điền từ còn thiếu, chép chính tả, hoặc mở karaoke nghe chậm rãi.</p>
          </div>
        </div>

        <section className="card">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
            <h2 className="section-label">1. Chọn Part (Nghe)</h2>
            <button onClick={applyPreset} disabled={presetLoading} className="btn-secondary px-4 py-2 text-sm disabled:opacity-50">
              {presetLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {presetLoading ? 'Đang xem điểm yếu...' : 'Để hệ thống chọn giúp'}
            </button>
          </div>
          {presetReason && <p className="text-xs text-primary-700 bg-primary-50/50 border border-primary-100 rounded-inner p-2.5 mb-4">{presetReason}</p>}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPart(p)}
                aria-pressed={part === p}
                className="rounded-inner border-2 p-4 text-left transition-all"
                style={part === p
                  ? { borderColor: 'var(--color-primary-600)', background: 'var(--color-primary-50)' }
                  : { borderColor: 'var(--color-slate-200)', background: '#fff' }}
              >
                <span className="block font-semibold text-slate-900">Part {p}</span>
                <span className="block text-xs text-slate-500 mt-0.5">{PART_NAMES[p]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <h2 className="section-label mb-4">2. Chế độ luyện</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                aria-pressed={mode === m.id}
                className="rounded-inner border-2 p-4 text-left transition-all"
                style={mode === m.id
                  ? { borderColor: 'var(--color-primary-600)', background: 'var(--color-primary-50)' }
                  : { borderColor: 'var(--color-slate-200)', background: '#fff' }}
              >
                <span className="block font-semibold text-slate-900">{m.name}</span>
                <span className="block text-xs text-slate-500 mt-1">{m.desc}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <h2 className="section-label mb-4">3. Số câu, độ khó & nguồn phát</h2>
          <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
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
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Nguồn phát
              <select value={audioSource} onChange={(e) => setAudioSource(e.target.value as AudioSource)} className="input sm:w-auto">
                <option value="auto">Tự động (audio có sẵn, thiếu thì TTS)</option>
                <option value="audio">Audio có sẵn</option>
                <option value="tts">Giọng đọc trình duyệt (TTS)</option>
              </select>
            </label>
          </div>
          <TagFilter selected={tags} onChange={setTags} />
          {error && <p className="text-sm text-danger-600 mt-3">{error}</p>}
          <button onClick={() => startQuiz()} disabled={loading} className="btn-primary w-full sm:w-auto px-8 mt-4">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ear className="w-4 h-4" />}
            {loading ? 'Đang bốc câu hỏi...' : `Bắt đầu luyện Part ${part}`}
          </button>
          <p className="text-xs text-slate-500 mt-3">Mẹo: câu solo Part 2 không có audio nhóm sẽ tự dùng TTS để vẫn điền từ / chép chính tả được.</p>
        </section>
      </div>
    );
  }

  if (phase === 'result') {
    const pct = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
    return (
      <div className="page page-md space-y-6">
        <section className="card p-8 text-center">
          <h2 className="text-xl font-semibold text-slate-900">Part {part}{tags.length ? ` • ${tags.join(', ')}` : ''} — {MODES.find((m) => m.id === mode)?.name}</h2>
          <p className="text-4xl font-semibold text-slate-900 mt-4">{correctCount}/{questions.length} <span className="text-base font-medium text-slate-500">({pct}% đúng trắc nghiệm)</span></p>
          {clozeScore && <p className="text-sm text-slate-600 mt-2">Điền từ: đúng {clozeScore.correct}/{clozeScore.total} chỗ trống.</p>}
          {dictationScore && <p className="text-sm text-slate-600 mt-2">Chép chính tả: trung bình {dictationScore.avg}% ({dictationScore.answered} câu đã gõ).</p>}
          <p className="text-sm text-slate-500 mt-2">Hoàn thành trong {formatClock(elapsed)}</p>
          <div className="flex flex-col sm:flex-row gap-3 mt-6">
            <button onClick={() => startQuiz(true)} className="btn-primary flex-1"><RotateCcw className="w-4 h-4" /> Luyện bộ mới</button>
            <button onClick={() => setPhase('setup')} className="btn-secondary flex-1">Đổi chế độ</button>
            <button onClick={() => navigate('/practice')} className="btn-secondary flex-1">Sang luyện Part</button>
          </div>
        </section>
      </div>
    );
  }

  if (!current) return null;
  const answered = Object.keys(picks).length;
  // Đang chấm trắc nghiệm thì khóa nút Xong để không chốt thiếu điểm.
  const gradingAny = Object.keys(gradingIds).length > 0;
  const useAudio = audioSource === 'audio' || (audioSource === 'auto' && !!current.group?.audioUrl);
  const groupKey = current.groupId || current.id;

  return (
    <div className="page page-md space-y-6">
      <div>
        <div className="flex items-center justify-between text-sm mb-2">
          <span className="font-medium text-slate-600">Part {part}{tags.length ? ` • ${tags.join(', ')}` : ''} • {MODES.find((m) => m.id === mode)?.name} • Câu {index + 1}/{questions.length}</span>
          <span className="flex items-center gap-1.5 text-slate-500 font-mono"><Timer className="w-4 h-4" /> {formatClock(elapsed)}</span>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(((index + 1) / questions.length) * 100)}%`, background: 'var(--color-primary-600)' }} />
        </div>
      </div>

      <AudioBlock
        question={current}
        transcript={currentTranscript}
        useAudio={useAudio}
        audioSource={audioSource}
        mode={mode}
      />

      {mode === 'cloze' && (
        <ClozeBlock
          groupKey={groupKey}
          transcript={currentTranscript}
          blanks={currentBlanks}
          inputs={clozeInputs}
          onChange={(k, v) => setClozeInputs((p) => ({ ...p, [k]: v }))}
          onSpeak={(text) => speak(text)}
        />
      )}

      {mode === 'dictation' && (
        <DictationBlock
          groupKey={groupKey}
          transcript={currentTranscript}
          inputs={dictationInputs}
          onChange={(k, v) => setDictationInputs((p) => ({ ...p, [k]: v }))}
          onSpeak={(text) => speak(text)}
          useAudio={useAudio}
        />
      )}

      {(mode === 'choice' || mode === 'full' || mode === 'cloze') && (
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
          {mode === 'choice' && currentTranscript.length > 0 && (
            <div className="mt-4">
              {!picked && !showTranscriptChoice ? (
                <p className="text-xs text-slate-500">Nghe xong hãy chọn đáp án — transcript sẽ mở sau khi trả lời để chống nhìn trước.</p>
              ) : (
                <button onClick={() => setShowTranscriptChoice((v) => !v)} className="text-sm font-medium text-primary-600 hover:underline">
                  {showTranscriptChoice ? 'Ẩn transcript' : 'Hiện transcript'}
                </button>
              )}
              {showTranscriptChoice && picked && (
                <div className="mt-2 space-y-1 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-inner p-3">
                  {currentTranscript.map((s, i) => <p key={i}>{s.text}</p>)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {mode === 'dictation' && (
        <div className="card md:p-6">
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
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <button onClick={() => { stopSpeak(); setIndex((i) => Math.max(0, i - 1)); }} disabled={index === 0} className="btn-secondary px-4">
          <ChevronLeft className="w-4 h-4" /> Trước
        </button>
        <span className="text-sm text-slate-500">Đã trả lời {answered}/{questions.length}</span>
        {index < questions.length - 1 ? (
          <button onClick={() => { stopSpeak(); setIndex((i) => i + 1); }} className="btn-primary px-4">
            Tiếp <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <button onClick={() => { stopSpeak(); finishEarly(); }} disabled={gradingAny} title={gradingAny ? 'Đang chấm, chờ một chút...' : undefined} className="btn-success px-4 disabled:opacity-50">
            {gradingAny ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Xong
          </button>
        )}
      </div>

      <button onClick={() => { stopSpeak(); setPhase('setup'); }} className="text-sm text-slate-500 hover:text-slate-800 font-medium">
        ← Thoát buổi luyện
      </button>
    </div>
  );
}

function AudioBlock({ question, transcript, useAudio, audioSource, mode }: {
  question: ListeningQuestion;
  transcript: TranscriptSegment[];
  useAudio: boolean;
  audioSource: AudioSource;
  mode: ListeningMode;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [pointA, setPointA] = useState<number | null>(null);
  const [pointB, setPointB] = useState<number | null>(null);
  const [loopAB, setLoopAB] = useState(false);
  const [clipMessage, setClipMessage] = useState('');
  async function saveClip() {
    const segment = transcript[Math.max(0, active)];
    const start = pointA ?? segment?.startTime ?? 0;
    const end = pointB ?? segment?.endTime ?? audioRef.current?.duration ?? 0;
    try {
      await fetchApi('/study/listening', { method: 'POST', body: JSON.stringify({
        questionId: question.id, practiceTicket: practiceTicketFor(question.id), start, end, label: segment?.text.slice(0, 300) ?? '',
      }) });
      setClipMessage('Đã lưu đoạn nghe.');
    } catch (error) { setClipMessage(error instanceof Error ? error.message : 'Chưa lưu được đoạn nghe.'); }
  }


  const active = findActiveSegment(transcript, currentTime);
  const showKaraoke = mode === 'full';

  useEffect(() => {
    setCurrentTime(0);
    setPointA(null);
    setPointB(null);
    setLoopAB(false);
    setClipMessage('');
  }, [question.id]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, question.id]);

  const onTimeUpdate = () => {
    const t = audioRef.current?.currentTime ?? 0;
    if (loopAB && pointA !== null && pointB !== null && pointB > pointA && t >= pointB) {
      if (audioRef.current) {
        audioRef.current.currentTime = pointA;
        void audioRef.current.play().catch(() => undefined);
      }
      return;
    }
    setCurrentTime(t);
  };

  const seek = (t: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = t;
      setCurrentTime(t);
    }
  };

  const fullText = transcript.map((s) => s.text).join(' ') || question.questionText;

  return (
    <div className="card">
      <h4 className="text-sm font-semibold text-primary-600 mb-3 flex items-center gap-2">
        <FileText className="w-4 h-4" /> Đoạn nghe — Part {question.partNumber}
      </h4>
      {question.group?.imageUrl && (
        <img src={resolveMediaUrl(question.group.imageUrl)} alt="Hình minh họa" className="max-w-full h-auto rounded-lg border border-slate-200 mb-3" />
      )}
      {useAudio && question.group?.audioUrl ? (
        <div className="space-y-3">
          <audio
            ref={audioRef}
            controls
            controlsList="nodownload"
            src={resolveMediaUrl(question.group.audioUrl)}
            className="w-full h-12"
            onTimeUpdate={onTimeUpdate}
            onLoadedMetadata={onTimeUpdate}
          />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500 font-medium">Tốc độ:</span>
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                className={`px-3 py-1.5 rounded-full border font-mono ${speed === s ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-600 border-slate-200'}`}
              >
                {s}x
              </button>
            ))}
            <span className="text-slate-400 font-mono ml-1">{formatClock(Math.floor(currentTime))}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" onClick={() => setPointA(currentTime)} className="btn-secondary px-3 py-1.5 text-xs">Đặt A ({pointA !== null ? `${pointA.toFixed(1)}s` : 'chưa'})</button>
            <button type="button" onClick={() => setPointB(currentTime)} className="btn-secondary px-3 py-1.5 text-xs">Đặt B ({pointB !== null ? `${pointB.toFixed(1)}s` : 'chưa'})</button>
            <button
              type="button"
              disabled={pointA === null || pointB === null || pointB <= (pointA ?? 0)}
              onClick={() => {
                if (!loopAB && pointA !== null) seek(pointA);
                setLoopAB((v) => !v);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${loopAB ? 'bg-primary-600 text-white' : 'bg-slate-100 text-slate-600'}`}
            >
              <Repeat className="w-3.5 h-3.5" /> {loopAB ? 'Đang lặp A–B' : 'Lặp A–B'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">
            {audioSource === 'tts' ? 'Đang dùng giọng đọc trình duyệt.' : 'Đoạn này chưa có audio — tự dùng giọng đọc trình duyệt.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => speak(fullText, speed)} className="btn-secondary px-4 py-2 text-sm">
              <Volume2 className="w-4 h-4" /> Nghe toàn đoạn (TTS)
            </button>
            <button type="button" onClick={stopSpeak} className="btn-secondary px-4 py-2 text-sm">Dừng đọc</button>
            <span className="flex items-center gap-1 text-sm">
              <span className="text-slate-500">Tốc độ TTS:</span>
              {SPEEDS.map((s) => (
                <button key={s} type="button" onClick={() => setSpeed(s)} className={`px-2 py-1 rounded-full border font-mono text-xs ${speed === s ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-600 border-slate-200'}`}>{s}x</button>
              ))}
            </span>
          </div>
        </div>
      )}

      {showKaraoke && transcript.length > 0 && (
        <div className="mt-4 space-y-1.5 max-h-64 overflow-y-auto bg-slate-50 border border-slate-200 rounded-inner p-3">
          {transcript.map((seg, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                if (useAudio && question.group?.audioUrl) seek(seg.startTime);
                else speak(seg.text, speed);
              }}
              className={`block w-full text-left text-sm leading-relaxed px-2 py-1.5 rounded ${i === active ? 'bg-primary-600 text-white font-medium' : 'text-slate-700 hover:bg-white'}`}
            >
              {seg.text}
            </button>
          ))}
        </div>
      )}
      {question.group?.passageText && (
        <div className="mt-3 whitespace-pre-wrap font-reading text-slate-700 bg-slate-50 p-4 rounded-inner border border-slate-100 leading-relaxed text-sm">
          {question.group.passageText}
        </div>
      )}
      <div className="mt-3 flex gap-3 flex-wrap">
        <button type="button" className="btn-secondary" onClick={() => void saveClip()}>Lưu đoạn khó</button>
        <Link to="/listening/saved" className="underline self-center text-sm">Xem đoạn đã lưu</Link>
      </div>
      {clipMessage && <p role="status" className="mt-2 text-sm">{clipMessage}</p>}
      {!showKaraoke && (
        <p className="text-xs text-slate-400 mt-3 flex items-center gap-1"><BookOpen className="w-3.5 h-3.5" /> Chế độ này ẩn transcript để luyện nghe thật — mode Full sẽ hiện karaoke.</p>
      )}
    </div>
  );
}

function ClozeBlock({ groupKey, transcript, blanks, inputs, onChange, onSpeak }: {
  groupKey: string;
  transcript: TranscriptSegment[];
  blanks: Array<{ segmentIndex: number; tokenIndex: number; answer: string; hint: string }>;
  inputs: Record<string, string>;
  onChange: (k: string, v: string) => void;
  onSpeak: (text: string) => void;
}) {
  const [checked, setChecked] = useState(false);
  useEffect(() => setChecked(false), [groupKey]);
  if (!transcript.length) return null;
  const blankSet = new Set(blanks.map((b) => `${b.segmentIndex}:${b.tokenIndex}`));
  const keyOf = (si: number, ti: number) => `${groupKey}:${si}:${ti}`;
  // Lưu nhanh từ ở chỗ trống về sổ tay (prompt nghĩa như TestRoom, trùng thì BE báo 409).
  const saveBlank = async (answer: string) => {
    const meaning = window.prompt(`Nhập nghĩa tiếng Việt của "${answer}":`);
    if (!meaning?.trim()) return;
    try {
      await fetchApi('/vocab', { method: 'POST', body: JSON.stringify({ word: answer, meaning: meaning.trim() }) });
      alert('Đã lưu vào sổ tay!');
    } catch (err: any) {
      alert(err?.message || 'Không lưu được (có thể từ đã có trong sổ tay).');
    }
  };
  let correct = 0;
  if (checked) {
    for (const b of blanks) {
      const v = (inputs[keyOf(b.segmentIndex, b.tokenIndex)] || '').trim().toLowerCase().replace(/[^a-z0-9']/g, '');
      if (v === b.answer.toLowerCase()) correct += 1;
    }
  }
  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <h4 className="font-semibold text-slate-900">Điền từ khi nghe ({blanks.length} chỗ trống)</h4>
        <button type="button" onClick={() => onSpeak(transcript.map((s) => s.text).join(' '))} className="btn-secondary px-3 py-1.5 text-xs">
          <Volume2 className="w-3.5 h-3.5" /> Nghe lại (TTS)
        </button>
      </div>
      <div className="space-y-2 text-[15px] leading-relaxed text-slate-800">
        {transcript.map((seg, si) => (
          <p key={si}>
            {seg.text.split(/\s+/).map((tok, ti) => {
              const b = blanks.find((x) => x.segmentIndex === si && x.tokenIndex === ti);
              if (!b || !blankSet.has(`${si}:${ti}`)) return <span key={ti}>{tok} </span>;
              const k = keyOf(si, ti);
              const v = inputs[k] || '';
              const norm = v.trim().toLowerCase().replace(/[^a-z0-9']/g, '');
              const ok = norm === b.answer.toLowerCase();
              return (
                <span key={ti} className="inline-flex items-center">
                  <input
                    value={v}
                    onChange={(e) => onChange(k, e.target.value)}
                    placeholder={b.hint}
                    aria-label={`Chỗ trống ${si + 1}-${ti + 1}, gợi ý ${b.hint}`}
                    className={`inline-block w-28 mx-1 px-2 py-1 rounded border font-medium ${checked ? (ok ? 'border-success-400 bg-success-50 text-success-800' : 'border-danger-400 bg-danger-50') : 'border-slate-300 bg-white'}`}
                  />
                  <button
                    type="button"
                    onClick={() => saveBlank(b.answer)}
                    title={`Lưu "${b.answer}" vào sổ tay từ vựng`}
                    aria-label={`Lưu từ ${b.answer} vào sổ tay`}
                    className="px-1.5 py-0.5 text-sm font-semibold text-primary-600 hover:bg-primary-50 rounded"
                  >
                    +
                  </button>{' '}
                </span>
              );
            })}
          </p>
        ))}
      </div>
      <div className="flex items-center gap-3 mt-3">
        <button type="button" onClick={() => setChecked(true)} className="btn-primary px-5 py-2 text-sm">Kiểm tra</button>
        {checked && <span className="text-sm text-slate-600">Đúng {correct}/{blanks.length} chỗ.</span>}
      </div>
    </div>
  );
}

function DictationBlock({ groupKey, transcript, inputs, onChange, onSpeak, useAudio }: {
  groupKey: string;
  transcript: TranscriptSegment[];
  inputs: Record<string, string>;
  onChange: (k: string, v: string) => void;
  onSpeak: (text: string) => void;
  useAudio: boolean;
}) {
  const [checked, setChecked] = useState(false);
  useEffect(() => setChecked(false), [groupKey]);
  if (!transcript.length) return null;
  return (
    <div className="card space-y-4">
      <h4 className="font-semibold text-slate-900">Nghe — chép chính tả ({transcript.length} câu)</h4>
      {transcript.map((seg, si) => {
        const k = `${groupKey}:${si}`;
        const v = inputs[k] || '';
        const r = scoreDictation(seg.text, v);
        return (
          <div key={si} className="border border-slate-200 rounded-inner p-3">
            <div className="flex items-center gap-2 mb-2">
              <button type="button" onClick={() => onSpeak(seg.text)} className="btn-secondary px-3 py-1.5 text-xs">
                <Volume2 className="w-3.5 h-3.5" /> Nghe câu {si + 1}
              </button>
              {useAudio && <span className="text-[11px] text-slate-400">Mẹo: dùng lặp A–B ở player trên để nghe đi nghe lại câu này.</span>}
              {checked && v.trim() && <span className={`text-xs font-semibold ${r.accuracy >= 80 ? 'text-success-600' : r.accuracy >= 50 ? 'text-warning-600' : 'text-danger-600'}`}>{r.accuracy}% đúng ({r.correct}/{r.total} từ)</span>}
            </div>
            <textarea
              value={v}
              onChange={(e) => onChange(k, e.target.value)}
              rows={2}
              placeholder={`Gõ lại câu ${si + 1} bạn vừa nghe...`}
              className="input w-full"
            />
            {checked && (
              <p className="text-xs text-slate-500 mt-1">Đáp án: <span className="text-slate-700">{seg.text}</span></p>
            )}
          </div>
        );
      })}
      <button type="button" onClick={() => setChecked(true)} className="btn-primary px-5 py-2 text-sm">Chấm bài chép</button>
    </div>
  );
}
