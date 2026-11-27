import { useEffect, useState } from 'react';
import { fetchApi } from '../lib/api';

export type Annotation = { note?: string; reason?: string | null; pinned?: boolean };
export default function MistakeAnnotation({ id, annotation, reviewCount = 0, correctCount = 0 }: {
  id: string; annotation?: Annotation; reviewCount?: number; correctCount?: number;
}) {
  const [draft, setDraft] = useState(annotation ?? {});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(annotation ?? {}), [annotation]);
  return <details className="rounded-lg border px-3 py-2 text-sm">
    <summary className="cursor-pointer font-medium">{draft.pinned ? 'Đã ghim · ' : ''}Ghi chú và nguyên nhân {reviewCount > 0 && `· Đúng ${correctCount}/${reviewCount} lần ôn`}</summary>
    <form className="mt-3 space-y-2" onSubmit={async (event) => {
      event.preventDefault();
      setSaving(true);
      try {
        await fetchApi(`/study/mistakes/${id}`, {
          method: 'PUT', body: JSON.stringify({ note: draft.note ?? '', reason: draft.reason || null, pinned: draft.pinned === true }),
        });
        setMessage('Đã lưu.');
      } catch (error) { setMessage(error instanceof Error ? error.message : 'Chưa lưu được.'); }
      finally { setSaving(false); }
    }}>
      <label className="block">Nguyên nhân <select className="input" value={draft.reason ?? ''} onChange={(event) => setDraft({ ...draft, reason: event.target.value })}>
        <option value="">Chưa chọn</option><option value="VOCAB">Thiếu từ</option><option value="GRAMMAR">Sai ngữ pháp</option>
        <option value="LISTENING">Nghe nhầm</option><option value="TIME">Thiếu thời gian</option><option value="OTHER">Khác</option>
      </select></label>
      <label className="block">Ghi chú cá nhân <textarea className="input" rows={2} maxLength={1500} value={draft.note ?? ''} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /></label>
      <label className="flex gap-2"><input type="checkbox" checked={draft.pinned ?? false} onChange={(event) => setDraft({ ...draft, pinned: event.target.checked })} />Ghim câu</label>
      <button className="btn-secondary" disabled={saving}>Lưu ghi chú</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}
