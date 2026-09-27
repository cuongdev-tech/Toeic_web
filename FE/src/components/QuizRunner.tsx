import React, { useEffect, useRef, useState } from 'react';
import { letterOf, parseOptionsList as parseOptions, stripPrefix } from '../lib/options';
import { usePracticeGrades } from '../lib/practice-grade';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  Timer,
  XCircle,
} from 'lucide-react';

export interface RunnerQuestion {
  id: string;
  questionText: string;
  options: unknown;
  /** Optional: GET /practice không còn trả đáp án (chấm qua server), giữ optional cho tương thích. */
  correctAnswer?: string;
  explanation?: string | null;
  partNumber: number;
  groupId?: string | null;
  group?: {
    audioUrl?: string | null;
    imageUrl?: string | null;
    passageText?: string | null;
  } | null;
}

export interface RunnerResult {
  total: number;
  correct: number;
  seconds: number;
}

interface QuizRunnerProps {
  title: string;
  subtitle?: string;
  questions: RunnerQuestion[];
  /** Giới hạn giờ (giây). Hết giờ tự nộp. Null = chỉ bấm giờ xuôi, không giới hạn. */
  timeLimitSec?: number | null;
  loading?: boolean;
  onRestart?: () => void;
  onExit?: () => void;
  exitLabel?: string;
  onFinish?: (result: RunnerResult) => void;
  /** Đổi mỗi lần bấm "luyện bộ mới" để chắc chắn reset, kể cả khi kho trả về y hệt bộ cũ. */
  runId?: number | string;
  /** Nội dung thêm trong thẻ kết quả (ví dụ: nút đặt mục tiêu, link luyện tiếp). */
  resultExtra?: React.ReactNode;
  hideDefaultActions?: boolean;
}

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Khung chạy quiz dùng chung (Ngữ pháp / Đề mini / Thử thách ngày):
 * trả lời biết đúng sai ngay, có giải thích, hết giờ tự nộp.
 */
export default function QuizRunner({
  title,
  subtitle,
  questions,
  timeLimitSec = null,
  loading = false,
  onRestart,
  onExit,
  exitLabel = 'Thoát',
  onFinish,
  runId = 0,
  resultExtra,
  hideDefaultActions = false,
}: QuizRunnerProps) {
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [timeLeft, setTimeLeft] = useState<number | null>(timeLimitSec);
  const startRef = useRef(Date.now());
  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  // Chấm qua server (đáp án chỉ lộ sau khi trả lời, chống cào kho).
  const { grades, gradingIds, errors, grade, reset, countCorrect, waitForSettled } = usePracticeGrades();

  // Đổi bộ câu hỏi (luyện bộ mới) thì reset toàn bộ state.
  const firstId = questions[0]?.id;
  const count = questions.length;
  useEffect(() => {
    setIndex(0);
    setPicks({});
    setDone(false);
    setElapsed(0);
    setTimeLeft(timeLimitSec);
    startRef.current = Date.now();
    finishedRef.current = false;
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstId, count, runId]);

  const finish = React.useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    // Chờ chấm xong câu vừa trả lời để không mất điểm oan khi bấm Xong quá nhanh.
    await waitForSettled();
    const correct = countCorrect(questions, picks);
    const seconds = Math.floor((Date.now() - startRef.current) / 1000);
    setDone(true);
    onFinishRef.current?.({ total: questions.length, correct, seconds });
  }, [picks, questions, countCorrect, waitForSettled]);

  // Bấm giờ xuôi + đếm ngược khi có giới hạn.
  useEffect(() => {
    if (done) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setElapsed(Math.floor((now - startRef.current) / 1000));
      if (timeLimitSec !== null && timeLimitSec !== undefined) {
        const left = timeLimitSec - Math.floor((now - startRef.current) / 1000);
        setTimeLeft(Math.max(0, left));
        if (left <= 0) finish();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [done, timeLimitSec, finish]);

  const finishEarly = () => {
    const unanswered = questions.length - Object.keys(picks).length;
    if (unanswered > 0 && !window.confirm(`Còn ${unanswered} câu chưa trả lời. Xem kết quả luôn?`)) return;
    void finish();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-14 text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin text-primary-600" /> Đang soạn câu hỏi...
      </div>
    );
  }

  const correctCount = countCorrect(questions, picks);

  if (done) {
    const pct = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
    const byPart = [...new Set(questions.map((q) => q.partNumber))].sort((a, b) => a - b).map((part) => {
      const list = questions.filter((q) => q.partNumber === part);
      const ok = countCorrect(list, picks);
      return { part, total: list.length, correct: ok, acc: list.length ? Math.round((ok / list.length) * 100) : 0 };
    });
    return (
      <div className="space-y-6">
        <section className="card card-accent p-8 text-center">
          <p className="hero-eyebrow !text-slate-500">{title}</p>
          <p className="text-4xl font-semibold text-slate-900 mt-2">
            {correctCount}/{questions.length} <span className="text-base font-medium text-slate-500">({pct}% đúng)</span>
          </p>
          <p className="text-sm text-slate-500 mt-2 flex items-center justify-center gap-1.5">
            <Timer className="w-4 h-4" /> Làm trong {formatClock(elapsed)}
            {pct === 100 ? ' • Không sai câu nào!' : pct >= 70 ? ' • Giữ phong độ!' : ' • Ôn thêm chút nữa!'}
          </p>
          {byPart.length > 1 && (
            <div className="mt-5 space-y-2 text-left max-w-md mx-auto">
              {byPart.map((r) => (
                <div key={r.part} className="flex items-center gap-3">
                  <span className="w-20 text-sm text-slate-600 shrink-0">Part {r.part}</span>
                  <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${r.acc}%`,
                        background: r.acc < 50 ? 'var(--color-danger-500)' : r.acc < 75 ? 'var(--color-warning-500)' : 'var(--color-success-500)',
                      }}
                    />
                  </div>
                  <span className="w-20 text-right text-sm text-slate-600 shrink-0">{r.correct}/{r.total}</span>
                </div>
              ))}
            </div>
          )}
          {resultExtra}
          {!hideDefaultActions && (
            <div className="flex flex-col sm:flex-row gap-3 mt-6">
              {onRestart && (
                <button onClick={onRestart} className="btn-primary flex-1">
                  <RotateCcw className="w-4 h-4" /> Luyện bộ mới
                </button>
              )}
              {onExit && (
                <button onClick={onExit} className="btn-secondary flex-1">
                  {exitLabel}
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    );
  }

  const current = questions[index];
  if (!current) return null;
  const picked = picks[current.id];
  const answered = Object.keys(picks).length;
  // Đang chấm thì khóa nút Xong để không chốt thiếu điểm (waitForSettled là lưới phụ).
  const gradingAny = Object.keys(gradingIds).length > 0;
  const urgent = timeLeft !== null && timeLeft <= 60;
  // Đoạn dùng chung (audio/ảnh/bài đọc Part 6-7): chỉ hiện 1 lần ở câu đầu mỗi nhóm.
  const prev = index > 0 ? questions[index - 1] : undefined;
  const showContext = current && (index === 0 || current.groupId !== prev?.groupId) && current.group &&
    (current.group.audioUrl || current.group.imageUrl || current.group.passageText);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center justify-between text-sm mb-2">
          <span className="font-medium text-slate-600">
            {title} • Part {current.partNumber} • Câu {index + 1}/{questions.length}
          </span>
          <span className={`flex items-center gap-1.5 font-medium ${urgent ? 'text-danger-600' : 'text-slate-500'}`}>
            <Timer className="w-4 h-4" /> {timeLeft !== null ? formatClock(timeLeft) : formatClock(elapsed)}
          </span>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={index + 1} aria-valuemin={1} aria-valuemax={questions.length}>
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(((index + 1) / questions.length) * 100)}%`, background: 'var(--color-primary-600)' }} />
        </div>
        {subtitle && <p className="text-xs text-slate-400 mt-1.5">{subtitle}</p>}
      </div>

      <div className="card md:p-6">
        {showContext && (
          <div className="mb-5 space-y-3">
            {current.group?.audioUrl && (
              <audio controls controlsList="nodownload" src={current.group.audioUrl} className="w-full h-12" />
            )}
            {current.group?.imageUrl && (
              <img src={current.group.imageUrl} alt="Hình minh họa" className="max-w-full h-auto rounded-lg border border-slate-200" />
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
            // Đáp án đúng chỉ biết sau khi server chấm (grades), chưa chấm thì không đoán.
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
          <button onClick={finishEarly} disabled={gradingAny} title={gradingAny ? 'Đang chấm, chờ một chút...' : undefined} className="btn-success px-4 disabled:opacity-50">
            {gradingAny ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Xong
          </button>
        )}
      </div>
    </div>
  );
}
