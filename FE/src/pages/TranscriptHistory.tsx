import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { fetchApi } from '../lib/api';
import { useNavigate } from 'react-router-dom';
import { Award, Calendar, CheckCircle, FileText, ArrowRight, Loader2, TrendingUp, TrendingDown, Minus, GitCompare, Printer, X } from 'lucide-react';
import ChartLoading from '../components/ChartLoading';
import { formatVnDate } from '../lib/vn-date';

// Tái dùng biểu đồ đường đã tách chunk riêng cho Recharts.
const ScoreHistoryChart = lazy(() => import('../components/charts/ScoreHistoryChart'));

export default function TranscriptHistory() {
  const [attempts, setAttempts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [status, setStatus] = useState('');
  const [minScore, setMinScore] = useState('');
  const [maxScore, setMaxScore] = useState('');
  const [testId, setTestId] = useState('');
  // Phân trang server (BE clamp page về safePage khi lọc co lại).
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 0 });
  // Toàn bộ bài đã nộp theo bộ lọc (tối đa 100 — BE cap) cho biểu đồ/dự đoán/so sánh.
  const [allSubmitted, setAllSubmitted] = useState<any[]>([]);
  // Đề đã từng thi (nguồn độc lập với trang lịch sử đang xem).
  const [testOptions, setTestOptions] = useState<Array<[string, string]>>([]);
  const navigate = useNavigate();

  // #12a Mục tiêu (đồng bộ profile, fallback localStorage) để dự đoán ngày chạm mốc.
  const [targetScore, setTargetScore] = useState(() => Number(localStorage.getItem('toeicTargetScore') || 700) || 700);

  // #12b So sánh 2 bài thi (chi tiết lấy từ review đã có, tính theo Part ở client).
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState('');
  const [compareResult, setCompareResult] = useState<{
    aLabel: string;
    bLabel: string;
    a: { total: number; listening: number; reading: number };
    b: { total: number; listening: number; reading: number };
    parts: Array<{ part: number; aCorrect: number; aTotal: number; bCorrect: number; bTotal: number }>;
  } | null>(null);
  const compareInitRef = React.useRef(false);

  // Debounce điểm số 400ms để không spam API từng ký tự (status đổi là lọc ngay).
  const [debouncedMin, setDebouncedMin] = useState('');
  const [debouncedMax, setDebouncedMax] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedMin(minScore.trim());
      setDebouncedMax(maxScore.trim());
    }, 400);
    return () => clearTimeout(t);
  }, [minScore, maxScore]);

  // Lần đầu loader toàn trang; đổi filter/trang chỉ loading inline (giữ scroll, hết flicker).
  // Đổi bộ lọc thì về trang 1 (kẻo kẹt trang 3 của tập cũ đã co lại).
  const firstLoadRef = React.useRef(true);
  useEffect(() => {
    let cancelled = false;
    const isFirst = firstLoadRef.current;
    firstLoadRef.current = false;
    if (isFirst) setLoading(true);
    else setFetching(true);
    const buildParams = (withPage: boolean) => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (debouncedMin) params.set('minScore', debouncedMin);
      if (debouncedMax) params.set('maxScore', debouncedMax);
      if (testId) params.set('testId', testId);
      if (withPage) {
        params.set('page', String(page));
        params.set('limit', '20');
      } else {
        // Gom cho biểu đồ/dự đoán/so sánh: chỉ bài đã nộp, tối đa 100 (BE cap).
        params.set('status', 'SUBMITTED');
        params.set('limit', '100');
      }
      return params;
    };
    const loadHistory = async () => {
      try {
        const [pageRes, statsRes] = await Promise.all([
          fetchApi(`/tests/attempts/my-history?${buildParams(true).toString()}`),
          fetchApi(`/tests/attempts/my-history?${buildParams(false).toString()}`),
        ]);
        if (cancelled) return;
        if (pageRes.success || pageRes.status === 'success') {
          setAttempts(pageRes.data?.attempts || []);
          const pg = pageRes.data?.pagination;
          if (pg) {
            setPagination(pg);
            // BE clamp safePage khi lọc co lại → đồng bộ page local (ổn định, không loop).
            if (pg.page !== page) setPage(pg.page);
          }
        }
        if (statsRes.success || statsRes.status === 'success') {
          setAllSubmitted(statsRes.data?.attempts || []);
        }
      } catch (error) {
        if (!cancelled) console.error('Lỗi tải lịch sử thi:', error);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setFetching(false);
        }
      }
    };
    loadHistory();
    return () => { cancelled = true; };
  }, [status, debouncedMin, debouncedMax, testId, page]);

  // Đề đã thi (độc lập với trang đang xem để dropdown lọc không bị thiếu).
  useEffect(() => {
    fetchApi('/tests?attempted=yes&limit=50')
      .then((res) => {
        const list = res.data?.tests || [];
        setTestOptions(list.map((t: any) => [t.id, t.title] as [string, string]));
      })
      .catch(() => undefined);
  }, []);

  // Lấy mục tiêu từ server cho dự đoán (rớt thì giữ localStorage).
  useEffect(() => {
    fetchApi('/auth/profile')
      .then((response) => {
        const t = response.data?.user?.targetScore;
        if (t) setTargetScore(t);
      })
      .catch(() => undefined);
  }, []);

  // Bài đã nộp có điểm (nguồn cho so sánh + dự đoán + biểu đồ), đã lọc ở server.
  const submitted = useMemo(
    () =>
      allSubmitted
        .filter((a) => a.status === 'SUBMITTED' && typeof a.totalScore === 'number')
        .sort((a, b) => new Date(a.submittedAt || a.startedAt).getTime() - new Date(b.submittedAt || b.startedAt).getTime()),
    [allSubmitted],
  );

  // Dữ liệu biểu đồ: các bài đã nộp có điểm theo bộ lọc, xếp cũ-trước để vẽ đường tiến bộ.
  // Khai báo TRƯỚC prediction/trend vì 2 memo đó đọc chartData ngay lúc render.
  const chartData = useMemo(
    () =>
      submitted
        .map((a) => ({ date: a.submittedAt || a.startedAt, score: a.totalScore || 0 }))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [submitted],
  );

  // Mặc định chọn 2 bài mới nhất để so sánh (chỉ 1 lần, user đổi sau thì giữ).
  useEffect(() => {
    if (!compareInitRef.current && submitted.length >= 2) {
      compareInitRef.current = true;
      setCompareA(submitted[submitted.length - 2].id);
      setCompareB(submitted[submitted.length - 1].id);
    }
  }, [submitted]);

  // #12a Dự đoán chạm mục tiêu: hồi quy tuyến tính theo thứ tự bài làm.
  // Cần ≥3 bài (2 điểm hồi quy quá nhiễu) — kết quả chỉ là ước tính tham khảo.
  const prediction = useMemo(() => {
    if (chartData.length < 3) return null;
    const n = chartData.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    chartData.forEach((d, i) => {
      sx += i; sy += d.score; sxx += i * i; sxy += i * d.score;
    });
    const denom = n * sxx - sx * sx;
    if (!denom) return null;
    const slope = (n * sxy - sx * sy) / denom;
    const last = chartData[n - 1].score;
    if (last >= targetScore) return { verdict: 'reached' as const, slope };
    if (slope <= 0) return { verdict: 'flat' as const, slope };
    const needed = Math.ceil((targetScore - last) / slope);
    // Ngày dự kiến = nhịp nộp bài trung bình (5 khoảng gần nhất) × số bài còn thiếu.
    const times = chartData.map((d) => new Date(d.date).getTime()).sort((a, b) => a - b);
    const gaps = times.slice(-6).slice(1).map((t, i) => t - times.slice(-6)[i]);
    const avgGap = gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 86400000;
    const eta = new Date(times[times.length - 1] + Math.max(avgGap, 86400000) * needed);
    return { verdict: 'date' as const, slope, needed, eta };
  }, [chartData, targetScore]);

  const attemptLabel = (a: any) =>
    `${a.test?.title || 'Đề thi'} — ${formatVnDate(a.submittedAt || a.startedAt)} (${a.totalScore}đ)`;

  // #12b So sánh: gom đúng/tổng theo Part từ review chi tiết của 2 bài.
  const runCompare = async () => {
    if (!compareA || !compareB || compareA === compareB || comparing) return;
    setComparing(true);
    setCompareError('');
    setCompareResult(null);
    try {
      const [ra, rb] = await Promise.all([
        fetchApi(`/tests/attempts/${compareA}/review`),
        fetchApi(`/tests/attempts/${compareB}/review`),
      ]);
      const agg = (details: any[]) => {
        const m = new Map<number, { correct: number; total: number }>();
        for (const d of details || []) {
          const e = m.get(d.partNumber) ?? { correct: 0, total: 0 };
          e.total += 1;
          if (d.isCorrect) e.correct += 1;
          m.set(d.partNumber, e);
        }
        return m;
      };
      const ma = agg(ra.data?.details);
      const mb = agg(rb.data?.details);
      const parts = [...new Set([...ma.keys(), ...mb.keys()])].sort((x, y) => x - y).map((part) => ({
        part,
        aCorrect: ma.get(part)?.correct ?? 0,
        aTotal: ma.get(part)?.total ?? 0,
        bCorrect: mb.get(part)?.correct ?? 0,
        bTotal: mb.get(part)?.total ?? 0,
      }));
      const a = allSubmitted.find((x) => x.id === compareA) || attempts.find((x) => x.id === compareA);
      const b = allSubmitted.find((x) => x.id === compareB) || attempts.find((x) => x.id === compareB);
      setCompareResult({
        aLabel: a ? attemptLabel(a) : 'Bài A',
        bLabel: b ? attemptLabel(b) : 'Bài B',
        a: { total: a?.totalScore || 0, listening: a?.listeningScore || 0, reading: a?.readingScore || 0 },
        b: { total: b?.totalScore || 0, listening: b?.listeningScore || 0, reading: b?.readingScore || 0 },
        parts,
      });
    } catch (err: any) {
      setCompareError(err?.message || 'Không so sánh được 2 bài này.');
    } finally {
      setComparing(false);
    }
  };

  const trend = useMemo(() => {
    if (chartData.length < 2) return null;
    const diff = chartData[chartData.length - 1].score - chartData[chartData.length - 2].score;
    return diff;
  }, [chartData]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary-600" />
      </div>
    );
  }

  return (
    <div className="page page-md space-y-6">
      <div className="hero hero-sky">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
        <div className="relative flex items-center justify-between gap-3 flex-wrap">
        <div>
        <p className="hero-eyebrow">Lịch sử làm bài</p>
        <h1 className="hero-title">
          <Award className="w-6 h-6" /> Bảng điểm
        </h1>
        <p className="hero-sub">Bài nào cũng lưu lại để xem điểm lên ra sao.</p>
        </div>
        <button onClick={() => window.print()} className="px-4 py-2 text-sm rounded-inner bg-white/15 border border-white/25 text-white font-semibold hover:bg-white/25" title="In báo cáo tiến độ (lưu thành PDF)">
          <span className="inline-flex items-center gap-2"><Printer className="w-4 h-4" /> In báo cáo</span>
        </button>
        </div>
      </div>

      {/* Biểu đồ tiến bộ điểm số */}
      {chartData.length > 0 && (
        <section className="card">
          <div className="flex items-center justify-between mb-4 gap-3">
            <h2 className="font-semibold text-slate-900">Tiến bộ điểm số</h2>
            {trend !== null && (
              <span
                className="badge"
                style={
                  trend > 0
                    ? { background: 'var(--color-success-50)', color: 'var(--color-success-700)' }
                    : trend < 0
                      ? { background: 'var(--color-danger-50)', color: 'var(--color-danger-700)' }
                      : { background: 'var(--color-background)', color: 'var(--color-slate-500)' }
                }
              >
                {trend > 0 ? <TrendingUp className="w-3.5 h-3.5" /> : trend < 0 ? <TrendingDown className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
                {trend > 0 ? `+${trend}` : trend} điểm vs bài trước
              </span>
            )}
          </div>
          <Suspense fallback={<ChartLoading />}>
            <ScoreHistoryChart data={chartData} />
          </Suspense>
          <p className="text-xs text-slate-500 mt-2">
            Tính trên {chartData.length} bài đã nộp{testId ? ' của đề đang lọc' : ''}.
            {chartData.length < 3 && ' Nộp ít nhất 3 bài để mở dự đoán ngày chạm mục tiêu.'}
          </p>
          {prediction && (
            <div className="mt-3 text-sm rounded-inner border border-primary-100 bg-primary-50/50 p-3">
              {prediction.verdict === 'reached' && (
                <span className="text-success-700 font-medium">Đã chạm mục tiêu {targetScore}! Giữ phong độ để vượt xa hơn.</span>
              )}
              {prediction.verdict === 'flat' && (
                <span className="text-slate-600">Điểm đang đi ngang/giảm ({prediction.slope >= 0 ? '+' : ''}{prediction.slope.toFixed(1)} điểm/bài) — thử đổi Part yếu hoặc tăng số buổi/tuần.</span>
              )}
              {prediction.verdict === 'date' && (
                <span className="text-slate-700">
                  Tốc độ hiện tại <strong>+{prediction.slope.toFixed(1)} điểm/bài</strong> — cần thêm khoảng{' '}
                  <strong>{prediction.needed} bài</strong>, dự kiến chạm {targetScore} vào{' '}
                  <strong>{formatVnDate(prediction.eta)}</strong> nếu giữ nhịp.{' '}
                  <span className="text-slate-500">(ước tính tham khảo)</span>
                </span>
              )}
            </div>
          )}
        </section>
      )}

      {/* #12b So sánh 2 bài thi theo từng Part */}
      {submitted.length >= 2 && (
        <section className="card">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-1">
            <GitCompare className="w-4 h-4" style={{ color: 'var(--color-primary-600)' }} /> So sánh 2 bài thi
          </h2>
          <p className="text-xs text-slate-500 mb-3">Chọn 2 bài đã nộp để đối chiếu điểm và độ chính xác từng Part.</p>
          <div className="flex flex-col sm:flex-row gap-2">
            <select value={compareA} onChange={(e) => setCompareA(e.target.value)} className="input sm:w-auto" aria-label="Bài thi A">
              {submitted.map((a) => <option key={a.id} value={a.id}>A: {attemptLabel(a)}</option>)}
            </select>
            <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="input sm:w-auto" aria-label="Bài thi B">
              {submitted.map((a) => <option key={a.id} value={a.id}>B: {attemptLabel(a)}</option>)}
            </select>
            <button onClick={runCompare} disabled={comparing || !compareA || !compareB || compareA === compareB} className="btn-primary px-5 disabled:opacity-50">
              {comparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompare className="w-4 h-4" />}
              {comparing ? 'Đang so...' : 'So sánh'}
            </button>
            {compareResult && (
              <button onClick={() => setCompareResult(null)} className="btn-secondary px-4" aria-label="Đóng so sánh">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {compareA === compareB && <p className="text-xs text-danger-600 mt-2">Chọn 2 bài khác nhau.</p>}
          {compareError && <p className="text-sm text-danger-600 mt-2">{compareError}</p>}
          {compareResult && (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                {([
                  { label: 'Tổng', a: compareResult.a.total, b: compareResult.b.total },
                  { label: 'Nghe', a: compareResult.a.listening, b: compareResult.b.listening },
                  { label: 'Đọc', a: compareResult.a.reading, b: compareResult.b.reading },
                ] as const).map((row) => {
                  const d = row.b - row.a;
                  return (
                    <div key={row.label} className="rounded-inner border border-slate-200 p-3">
                      <p className="text-xs text-slate-500">{row.label}</p>
                      <p className="font-semibold text-slate-900">{row.a} → {row.b}</p>
                      <p className={`text-xs font-semibold ${d > 0 ? 'text-success-600' : d < 0 ? 'text-danger-600' : 'text-slate-400'}`}>
                        {d > 0 ? `+${d}` : d}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-2">Part</th>
                      <th className="py-2 pr-2">Bài A</th>
                      <th className="py-2 pr-2">Bài B</th>
                      <th className="py-2">Chênh lệch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareResult.parts.map((p) => {
                      const pa = p.aTotal ? Math.round((p.aCorrect / p.aTotal) * 100) : null;
                      const pb = p.bTotal ? Math.round((p.bCorrect / p.bTotal) * 100) : null;
                      const d = pa !== null && pb !== null ? pb - pa : null;
                      return (
                        <tr key={p.part} className="border-b border-slate-100">
                          <td className="py-2 pr-2 font-medium">Part {p.part}</td>
                          <td className="py-2 pr-2">{pa !== null ? `${p.aCorrect}/${p.aTotal} (${pa}%)` : '—'}</td>
                          <td className="py-2 pr-2">{pb !== null ? `${p.bCorrect}/${p.bTotal} (${pb}%)` : '—'}</td>
                          <td className={`py-2 font-semibold ${d === null ? 'text-slate-400' : d > 0 ? 'text-success-600' : d < 0 ? 'text-danger-600' : 'text-slate-400'}`}>
                            {d === null ? '—' : d > 0 ? `+${d}%` : `${d}%`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-slate-500">A: {compareResult.aLabel} • B: {compareResult.bLabel}</p>
            </div>
          )}
        </section>
      )}

      <div className="card p-4 flex flex-wrap gap-3 items-center">
        {fetching && <span className="text-xs text-slate-500" aria-live="polite">Đang cập nhật...</span>}
        <select value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }} className="input w-auto" aria-label="Lọc trạng thái">
          <option value="">Tất cả trạng thái</option><option value="SUBMITTED">Đã nộp</option><option value="IN_PROGRESS">Đang làm</option><option value="ABANDONED">Đã bỏ</option>
        </select>
        <select value={testId} onChange={(event) => { setPage(1); setTestId(event.target.value); }} className="input w-auto" aria-label="Lọc theo đề thi">
          <option value="">Tất cả đề thi</option>
          {testOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>
        <input value={minScore} onChange={(event) => { setPage(1); setMinScore(event.target.value); }} type="number" min="0" max="990" placeholder="Điểm từ" className="input w-28" />
        <input value={maxScore} onChange={(event) => { setPage(1); setMaxScore(event.target.value); }} type="number" min="0" max="990" placeholder="Điểm đến" className="input w-28" />
      </div>

      {(() => {
        const hasFilter = status !== '' || testId !== '' || debouncedMin !== '' || debouncedMax !== '';
        const emptyTitle = attempts.length === 0 && !hasFilter && pagination.total === 0
          ? 'Bạn chưa có lịch sử làm bài thi nào!'
          : 'Không có bài nào khớp bộ lọc!';
        const emptyHint = attempts.length === 0 && !hasFilter && pagination.total === 0
          ? 'Hãy tham gia các bài thi TOEIC để ghi nhận kết quả và bảng điểm chi tiết tại đây.'
          : 'Thử đổi trạng thái, đề thi hoặc khoảng điểm.';
        return attempts.length === 0 ? (
          <div className="card p-12 text-center space-y-3">
            <FileText className="w-10 h-10 text-primary-400 mx-auto" />
            <p className="text-lg font-semibold text-slate-800">{emptyTitle}</p>
            <p className="text-sm text-slate-500">{emptyHint}</p>
          </div>
        ) : (
          <>
            <p className="text-sm text-slate-500" aria-live="polite">
              Hiển thị {attempts.length}/{pagination.total} bài
              {pagination.totalPages > 1 && <> — trang {pagination.page}/{pagination.totalPages}</>}
            </p>
            <div className="space-y-4">
              {attempts.map((item) => (
                <div key={item.id} className="card flex flex-col md:flex-row justify-between items-start md:items-center gap-4 hover:border-primary-200 transition-all">
                  <div className="space-y-1">
                    <h3 className="font-semibold text-slate-900 text-lg">{item.test?.title || 'Đề thi TOEIC'}</h3>
                    <div className="flex items-center gap-4 text-xs text-slate-500">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" /> {formatVnDate(item.submittedAt || item.startedAt)}
                      </span>
                      <span className="flex items-center gap-1">
                        <CheckCircle className="w-3.5 h-3.5 text-success-500" /> {item.status === 'SUBMITTED' ? 'Đã nộp' : item.status === 'IN_PROGRESS' ? 'Đang làm dở' : item.status === 'ABANDONED' ? 'Đã bỏ' : item.status}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 w-full md:w-auto justify-between md:justify-end border-t md:border-t-0 pt-3 md:pt-0 border-slate-100">
                    <div className="text-right">
                      <div className="text-2xl font-semibold text-primary-600">
                        {item.totalScore || 0} <span className="text-xs font-normal text-slate-400">điểm</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        Listening: {item.listeningScore || 0} | Reading: {item.readingScore || 0}
                      </div>
                    </div>
                    <button
                      onClick={() => navigate(item.status === 'IN_PROGRESS'
                        ? `/tests/${item.testId}/room?section=${item.section ?? 'FULL'}` : `/tests/review/${item.id}`)}
                      className="btn-primary"
                    >
                      {item.status === 'IN_PROGRESS' ? 'Tiếp tục' : 'Xem chi tiết'} <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {pagination.totalPages > 1 && (
              <nav aria-label="Phân trang lịch sử thi" className="flex items-center justify-center gap-3">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || fetching}
                  className="btn-secondary px-3 py-2"
                  aria-label="Trang trước"
                >
                  ← Trước
                </button>
                <span className="text-sm text-slate-600">Trang <strong>{pagination.page}</strong>/{pagination.totalPages}</span>
                <button
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  disabled={page >= pagination.totalPages || fetching}
                  className="btn-secondary px-3 py-2"
                  aria-label="Trang sau"
                >
                  Sau →
                </button>
              </nav>
            )}
          </>
        );
      })()}
    </div>
  );
}
