import { useState } from 'react';
import { fetchApi } from '../lib/api';

type Section = 'FULL' | 'LISTENING' | 'READING';
type Scores = { totalScore: number | null; listeningScore: number | null; readingScore: number | null };
export type Comparison = Scores & { id: string; submittedAt: string; blank: number };

export function ReviewMetrics({ details, partSeconds, comparisons, section, scores }:
  { details: { partNumber: number; selectedOption: string | null }[]; partSeconds?: Record<string, number>;
    comparisons?: Comparison[]; section: Section; scores: Scores }) {
  const [priorId, setPriorId] = useState('');
  const prior = comparisons?.find(item => item.id === priorId);
  const toScore = (result: Scores) => {
    if (section === 'LISTENING') return result.listeningScore;
    if (section === 'READING') return result.readingScore;
    return result.totalScore;
  };
  const counts = new Map<number, { total: number; blank: number }>();
  for (const question of details) {
    const count = counts.get(question.partNumber) ?? { total: 0, blank: 0 };
    count.total += 1;
    if (question.selectedOption === null) count.blank += 1;
    counts.set(question.partNumber, count);
  }
  const blank = details.filter(question => question.selectedOption === null).length;
  const percent = details.length ? Math.round(blank / details.length * 100) : 0;
  return <section className="card space-y-3">
    <h2 className="text-lg font-semibold">Thời gian và câu bỏ trống</h2>
    <p className="text-sm">Bỏ trống {blank}/{details.length} câu ({percent}%). Thời gian theo Part được ghi khi phần đó hiển thị.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr><th scope="col">Part</th><th scope="col">Thời gian quan sát</th><th scope="col">Bỏ trống</th></tr></thead>
      <tbody>{Array.from(counts).sort(([a], [b]) => a - b).map(([part, count]) => {
        const seconds = partSeconds?.[part];
        return <tr className="border-t border-slate-100" key={part}><th scope="row" className="py-2">Part {part}</th>
          <td>{seconds === undefined ? 'Chưa ghi' : `${Math.floor(seconds / 60)} phút ${seconds % 60} giây`}</td>
          <td>{count.blank}/{count.total} ({Math.round(count.blank / count.total * 100)}%)</td></tr>;
      })}</tbody>
    </table></div>
    {!!comparisons?.length && <div className="space-y-2 border-t border-slate-100 pt-3">
      <label className="block text-sm font-medium">So sánh với lượt thi cùng phiên bản
        <select className="input" value={priorId} onChange={event => setPriorId(event.target.value)}>
          <option value="">Chọn lượt trước</option>
          {comparisons.map(item => <option key={item.id} value={item.id}>{new Date(item.submittedAt).toLocaleString('vi-VN')}</option>)}
        </select>
      </label>
      {prior && <p className="text-sm" aria-live="polite">
        Điểm {toScore(prior) ?? '—'} → {toScore(scores) ?? '—'}. Câu bỏ trống {prior.blank} → {blank}.
      </p>}
    </div>}
  </section>;
}

export function QuestionReport({ attemptId, questionId }: { attemptId: string; questionId: string }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return <details className="mt-3 text-sm">
    <summary className="cursor-pointer font-medium">Báo lỗi nội dung</summary>
    <form className="mt-2 space-y-2" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = new FormData(form);
      setBusy(true);
      try {
        await fetchApi('/content/reports', { method: 'POST', body: JSON.stringify({
          attemptId, questionId, category: values.get('category'), message: values.get('message'),
        }) });
        form.reset();
        setMessage('Đã gửi báo lỗi để duyệt.');
      } catch (error) { setMessage(error instanceof Error ? error.message : 'Không gửi được báo lỗi.'); }
      finally { setBusy(false); }
    }}>
      <label className="block">Loại lỗi<select name="category" className="input">
        <option value="QUESTION">Câu hỏi hoặc đáp án</option><option value="AUDIO">Audio</option><option value="EXPLANATION">Lời giải</option>
      </select></label>
      <label className="block">Mô tả<textarea className="input" name="message" minLength={5} maxLength={1200} required /></label>
      <button className="btn-secondary" disabled={busy}>Gửi báo lỗi</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}
