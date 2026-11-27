import MistakeAnnotation, { type Annotation } from '../components/MistakeAnnotation';
import { downloadJson } from '../lib/download';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { formatVnDate } from '../lib/vn-date';
import { letterOf, parseOptionsList as parseOptions, stripPrefix } from '../lib/options';
import {
  BookX,
  CheckCircle2,
  ChevronLeft,
  Dumbbell,
  GraduationCap,
  Loader2,
  MessageCircle,
  RotateCcw,
  Search,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';

interface Mistake {
  questionId: string;
  questionText: string;
  options: unknown;
  correctAnswer: string;
  explanation: string | null;
  partNumber: number;
  tags: string[];
  difficulty: string;
  timesSeen: number;
  wrongCount: number;
  resolved: boolean;
  lastSelected: string | null;
  lastTestTitle: string;
  lastAt: string | null;
  annotation?: Annotation;
  reviewCount?: number;
  correctCount?: number;
  nextReviewAt?: string | null;
}

type StatusTab = 'unresolved' | 'resolved' | 'all' | 'pinned';

export default function Mistakes() {
  const navigate = useNavigate();
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  const [summary, setSummary] = useState({ total: 0, unresolved: 0, resolved: 0 });
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<StatusTab>('unresolved');
  const [part, setPart] = useState(0);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loadError, setLoadError] = useState('');

  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [retryMode, setRetryMode] = useState(false);
  const [retryAnswers, setRetryAnswers] = useState<Record<string, string>>({});
  const [retryChecked, setRetryChecked] = useState(false);
  const [retrySaving, setRetrySaving] = useState(false);
  const [retryError, setRetryError] = useState('');
  const [retryScore, setRetryScore] = useState(0);
  const [reloadReviews, setReloadReviews] = useState(0);
  // Phân trang server (BE trả pagination): "Xem thêm" thay vì tưởng hết ở 100 câu.
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const PAGE_LIMIT = 100;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const filterKey = `${tab}|${part}|${debouncedQuery}`;
  const appliedFilterRef = useRef(filterKey);

  useEffect(() => {
    setOffset(0);
  }, [tab, part, debouncedQuery]);

  useEffect(() => {
    let cancelled = false;
    // Đổi bộ lọc khi đang ở trang sâu: chờ reset offset về 0 rồi mới fetch (tránh fetch nhầm trang cũ).
    if (filterKey !== appliedFilterRef.current && offset !== 0) return;
    appliedFilterRef.current = filterKey;
    if (offset === 0) setLoading(true);
    else setLoadingMore(true);
    const params = new URLSearchParams({ status: tab, limit: String(PAGE_LIMIT), offset: String(offset) });
    if (part) params.set('part', String(part));
    if (debouncedQuery) params.set('search', debouncedQuery);
    fetchApi(`/analytics/mistakes?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const list = res.data?.mistakes || [];
        setMistakes((prev) => (offset === 0 ? list : [...prev, ...list]));
        setSummary(res.data?.summary || { total: 0, unresolved: 0, resolved: 0 });
        setHasMore(Boolean(res.data?.pagination?.hasMore));
        setLoadError('');
      })
      .catch((err: any) => {
        // Lỗi tải thì báo inline kèm nút về thư viện — không đá trang mù (mất bộ lọc + thông báo).
        if (cancelled) return;
        if (err?.status === 401) navigate('/login');
        else setLoadError(err?.message || 'Không tải được sổ tay câu sai.');
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setLoadingMore(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [tab, part, debouncedQuery, offset, filterKey, navigate, reloadReviews]);

  // Dropdown Part cố định 1-7: suy từ trang đã tải sẽ giấu Part nằm ở trang sau.
  const parts = useMemo(() => [1, 2, 3, 4, 5, 6, 7], []);
  // Summary BE tính trên toàn sổ (chỉ chịu lọc part/search), KHÔNG theo tab trạng thái.
  const filtering = part !== 0 || debouncedQuery.trim() !== '';
  const retryList = useMemo(() => mistakes.filter((m) => !m.resolved), [mistakes]);
  const finishReview = async () => {
    setRetrySaving(true);
    setRetryError('');
    try {
      const result = await fetchApi('/analytics/mistakes/reviews', {
        method: 'POST',
        body: JSON.stringify({ answers: Object.entries(retryAnswers).map(([questionId, selectedOption]) => ({ questionId, selectedOption })) }),
      });
      setRetryScore(result.data.reviews.filter((review: { isCorrect: boolean }) => review.isCorrect).length);
      setRetryChecked(true);
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : 'Không lưu được kết quả ôn.');
    } finally {
      setRetrySaving(false);
    }
  };

  const exitReview = () => {
    setRetryMode(false);
    setRetryError('');
    setOffset(0);
    setReloadReviews((value) => value + 1);
  };

  const toggleReveal = (id: string) =>
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center">
        <Loader2 className="w-12 h-12 animate-spin text-primary-600 mb-4" />
        <p className="text-lg font-medium text-slate-600">Đang mở sổ tay câu sai...</p>
      </div>
    );
  }

  return (
    <div className="page page-lg space-y-6">
      <button className="btn-secondary" onClick={async () => {
        try { const { data } = await fetchApi('/study/mistakes/export'); downloadJson('toeic-cau-da-ghim.json', data); }
        catch (error) { setLoadError(error instanceof Error ? error.message : 'Chưa xuất được câu đã ghim.'); }
      }}>Xuất câu đã ghim</button>
      <div className="hero hero-rose">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
        <div className="relative">
        <p className="hero-eyebrow">Học từ lỗi sai</p>
        <h1 className="hero-title">
          <BookX className="w-6 h-6" /> Câu hay sai
        </h1>
        <p className="hero-sub">Câu nào làm sai sẽ nằm ở đây. Làm đúng ở đề sau thì tự gạch khỏi sổ.</p>
        </div>
      </div>

      {/* Tổng quan */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card p-5 border-danger-200" style={{ background: 'var(--color-danger-50)' }}>
          <p className="text-sm text-slate-500">Cần ôn lại{filtering ? ' (đang lọc)' : ''}</p>
          <p className="text-3xl font-semibold text-danger-600 mt-1">{summary.unresolved}</p>
        </div>
        <div className="card p-5" style={{ background: 'var(--color-success-50)', borderColor: 'var(--color-success-200)' }}>
          <p className="text-sm text-slate-500">Đã vững{filtering ? ' (đang lọc)' : ''}</p>
          <p className="text-3xl font-semibold mt-1" style={{ color: 'var(--color-success-600)' }}>{summary.resolved}</p>
        </div>
        <div className="card p-5">
          <p className="text-sm text-slate-500">{filtering ? 'Từng sai (đang lọc)' : 'Từng sai (tổng)'}</p>
          <p className="text-3xl font-semibold text-slate-900 mt-1">{summary.total}</p>
        </div>
      </section>

      {retryMode ? (
        <section className="space-y-6">
          <div className="card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-900">Ôn nhanh câu chưa vững</h2>
              <p className="text-sm text-slate-500 mt-1" aria-live="polite">
                {retryChecked ? `Kết quả: ${retryScore}/${retryList.length} câu đúng` : `Đã trả lời ${Object.keys(retryAnswers).length}/${retryList.length} câu đã tải`}
                {hasMore ? ` (tổng ${summary.unresolved} câu cần ôn — thoát ra bấm "Xem thêm" để tải hết)` : ''}
              </p>
            </div>
            <div className="flex gap-2">
              {!retryChecked ? (
                <button onClick={finishReview} disabled={retrySaving || Object.keys(retryAnswers).length === 0} className="btn-success px-6">
                  <CheckCircle2 className="w-4 h-4" /> Kiểm tra
                </button>
              ) : (
                <button onClick={() => { setRetryAnswers({}); setRetryChecked(false); }} className="btn-secondary px-6">
                  <RotateCcw className="w-4 h-4" /> Làm lại
                </button>
              )}
              <button onClick={exitReview} className="btn-secondary px-4" aria-label="Thoát ôn tập">
                <X className="w-4 h-4" /> Thoát
              </button>
            </div>
          </div>
          {retryError && <p role="alert" className="text-danger-600">{retryError}</p>}
          {retryChecked && retryScore === retryList.length && retryList.length > 0 && (
            <div className="card p-5 text-center" style={{ background: 'var(--color-success-50)', borderColor: 'var(--color-success-200)' }}>
              <Sparkles className="w-8 h-8 mx-auto" style={{ color: 'var(--color-success-600)' }} />
              <p className="font-semibold mt-2" style={{ color: 'var(--color-success-700)' }}>Đúng hết! Nộp thêm bài thi để hệ thống ghi nhận đã vững.</p>
            </div>
          )}
          {retryList.map((m, i) => {
            const picked = retryAnswers[m.questionId];
            const showResult = retryChecked && picked;
            const ok = picked === m.correctAnswer;
            return (
              <div key={m.questionId} className="card md:p-6">
                <div className="flex gap-4 mb-4">
                  <div className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center font-semibold text-sm ${showResult ? (ok ? 'bg-success-100 text-success-700' : 'bg-danger-100 text-danger-700') : 'bg-primary-100 text-primary-700'}`}>
                    {i + 1}
                  </div>
                  <p className="flex-1 text-slate-900 font-medium">{m.questionText}</p>
                </div>
                <div className="space-y-2" style={{ paddingLeft: '3.25rem' }}>
                  {parseOptions(m.options).map((opt, oi) => {
                    const letter = letterOf(opt, oi);
                    const isPicked = picked === letter;
                    const isRight = letter === m.correctAnswer;
                    let cls = 'border-slate-200 bg-white hover:border-primary-300';
                    if (retryChecked && isRight) cls = 'border-success-300 bg-success-50 font-medium';
                    else if (retryChecked && isPicked && !isRight) cls = 'border-danger-300 bg-danger-50 font-medium';
                    else if (isPicked) cls = 'border-primary-600 bg-primary-50/50 font-medium';
                    return (
                      <button key={oi} type="button" disabled={retryChecked} onClick={() => setRetryAnswers((p) => ({ ...p, [m.questionId]: letter }))}
                        className={`w-full flex items-center p-3.5 rounded-xl border-2 text-left text-sm transition-all ${cls} disabled:cursor-default`}>
                        <span className="w-6 h-6 rounded-full border-2 flex items-center justify-center mr-3 shrink-0 font-semibold text-xs border-current">{letter}</span>
                        {stripPrefix(opt)}
                      </button>
                    );
                  })}
                </div>
                {showResult && !ok && m.explanation && (
                  <p className="mt-3 text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-inner p-3" style={{ marginLeft: '3.25rem' }}>{m.explanation}</p>
                )}
              </div>
            );
          })}
        </section>
      ) : (
        <>
          {/* Toolbar */}
          <div className="card p-4 flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="flex bg-slate-100 p-1 rounded-xl w-full lg:w-auto">
              {(['unresolved', 'resolved', 'all', 'pinned'] as StatusTab[]).map((t) => (
                <button key={t} onClick={() => setTab(t)}
                  className={`flex-1 lg:flex-none px-4 py-2 rounded-lg text-sm font-medium transition-all ${tab === t ? 'bg-white text-primary-600 shadow-sm' : 'text-slate-600'}`}>
                  {t === 'unresolved' ? `Cần ôn (${summary.unresolved})` : t === 'resolved' ? `Đã vững (${summary.resolved})` : t === 'pinned' ? 'Đã ghim' : 'Tất cả'}
                </button>
              ))}
            </div>
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm trong câu hỏi..." aria-label="Tìm câu sai" className="input pl-10" />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Part
              <select value={part} onChange={(e) => setPart(Number(e.target.value))} className="input sm:w-auto">
                <option value={0}>Tất cả</option>
                {parts.map((p) => <option key={p} value={p}>Part {p}</option>)}
              </select>
            </label>
            <button onClick={() => { setRetryAnswers({}); setRetryChecked(false); setRetryMode(true); }} disabled={retryList.length === 0} className="btn-primary whitespace-nowrap">
              <GraduationCap className="w-4 h-4" /> Ôn nhanh
            </button>
            <button
              onClick={() => navigate(part ? `/practice?part=${part}` : '/practice')}
              title={part ? `Bốc câu Part ${part} để vá đúng chỗ đang sai` : 'Chọn Part để luyện'}
              className="btn-secondary whitespace-nowrap"
            >
              <Dumbbell className="w-4 h-4" /> {part ? `Luyện Part ${part}` : 'Luyện Part'}
            </button>
          </div>

          {loadError && (
            <div className="card p-4 text-sm text-danger-600 bg-danger-50 border-danger-200" role="alert">
              {loadError}{' '}
              <button onClick={() => navigate('/tests')} className="font-semibold underline">Về thư viện đề thi</button>
            </div>
          )}

          {mistakes.length === 0 ? (
            <div className="card p-12 text-center space-y-3">
              {tab === 'unresolved' ? (
                <>
                  <CheckCircle2 className="w-10 h-10 mx-auto" style={{ color: 'var(--color-success-500)' }} />
                  <p className="text-lg font-semibold text-slate-800">Sạch câu sai!</p>
                  <p className="text-sm text-slate-500">Bạn không còn câu nào cần ôn. Thi thêm đề mới để tiếp tục lên trình.</p>
                </>
              ) : (
                <>
                  <BookX className="w-10 h-10 text-slate-300 mx-auto" />
                  <p className="text-lg font-semibold text-slate-800">Chưa có dữ liệu.</p>
                  <p className="text-sm text-slate-500">Nộp bài thi để hệ thống ghi lại các câu bạn làm sai.</p>
                </>
              )}
            </div>
          ) : (
            <section className="space-y-4">
              {mistakes.map((m) => {
                const open = revealed.has(m.questionId);
                return (
                  <article key={m.questionId} className="card md:p-6 relative overflow-hidden">
                    <div className={`absolute top-0 left-0 w-1.5 h-full ${m.resolved ? 'bg-success-500' : 'bg-danger-500'}`} />
                    <div className="flex flex-wrap items-center gap-2 mb-3">
                      <span className="badge bg-primary-50 text-primary-700">Part {m.partNumber}</span>
                      {m.resolved ? (
                        <span className="badge" style={{ background: 'var(--color-success-50)', color: 'var(--color-success-700)' }}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Đã vững
                        </span>
                      ) : (
                        <span className="badge" style={{ background: 'var(--color-danger-50)', color: 'var(--color-danger-700)' }}>
                          <XCircle className="w-3.5 h-3.5" /> Sai {m.wrongCount}/{m.timesSeen} lần gặp
                        </span>
                      )}
                      <span className="text-xs text-slate-400 ml-auto">
                        {m.lastTestTitle}{m.lastAt ? ` • ${formatVnDate(m.lastAt)}` : ''}{m.nextReviewAt && ` • Ôn lại ${formatVnDate(m.nextReviewAt)}`}
                      </span>
                    </div>
                    <p className="text-slate-900 font-medium mb-4">{m.questionText}</p>
                      <MistakeAnnotation id={m.questionId} annotation={m.annotation} reviewCount={m.reviewCount} correctCount={m.correctCount} />


                    {open ? (
                      <div className="space-y-2">
                        {parseOptions(m.options).map((opt, oi) => {
                          const letter = letterOf(opt, oi);
                          const isRight = letter === m.correctAnswer;
                          const wasPicked = letter === m.lastSelected && !m.resolved;
                          return (
                            <div key={oi} className={`flex items-center p-3 rounded-xl border-2 text-sm ${isRight ? 'border-success-300 bg-success-50 font-medium' : wasPicked ? 'border-danger-300 bg-danger-50' : 'border-slate-100 text-slate-500'}`}>
                              <span className="w-6 h-6 rounded-full border-2 flex items-center justify-center mr-3 shrink-0 font-semibold text-xs border-current">{letter}</span>
                              {stripPrefix(opt)}
                            </div>
                          );
                        })}
                        {m.explanation && (
                          <p className="text-sm text-slate-600 bg-primary-50/50 border border-primary-100 rounded-inner p-3 flex gap-2">
                            <MessageCircle className="w-4 h-4 shrink-0 mt-0.5 text-primary-600" /> {m.explanation}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-400">Đáp án đang ẩn — tự trả lời trong đầu rồi hãy mở.</p>
                    )}

                    <button onClick={() => toggleReveal(m.questionId)} className="mt-3 text-sm font-medium text-primary-600 hover:underline">
                      {open ? 'Ẩn đáp án' : 'Hiện đáp án đúng'}
                    </button>
                  </article>
                );
              })}
            </section>
          )}

          {hasMore && (
            <div className="text-center">
              <p className="text-xs text-slate-500 mb-2" aria-live="polite">
                Đang hiển thị {mistakes.length} câu — còn nữa trong sổ tay.
              </p>
              <button
                onClick={() => setOffset((o) => o + PAGE_LIMIT)}
                disabled={loadingMore}
                className="btn-secondary px-6"
              >
                {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Xem thêm câu sai'}
              </button>
            </div>
          )}

          <button onClick={() => navigate('/tests')} className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900 font-medium">
            <ChevronLeft className="w-4 h-4" /> Về thư viện đề thi
          </button>
        </>
      )}
    </div>
  );
}
