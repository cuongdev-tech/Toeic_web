import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi, resolveMediaUrl } from '../lib/api';
import { parseOptionsList, stripPrefix } from '../lib/options';
import { downloadJson } from '../lib/download';

type Exam = {
  id: string; title: string; description: string | null; format: 'STANDARD' | 'CUSTOM';
  duration: number; status: string; reviewState: string; _count: { questions: number; versions: number };
};
type Question = {
  id: string; partNumber: number; questionText: string; difficulty: string; tags: string[]; correctAnswer: string;
  distribution: { option: string | null; correct: boolean; count: number }[];
};
type Report = { id: string; category: string; questionId: string; attemptId: string; message: string };
type Version = { id: string; number: number; createdAt: string; snapshot: unknown };
type PreviewQuestion = Question & { options: string; explanation: string | null; group: {
  audioUrl: string | null; imageUrl: string | null; passageText: string | null;
} | null };
const names: Record<string, string> = { DRAFT: 'Nháp', IN_REVIEW: 'Chờ duyệt', APPROVED: 'Đã duyệt', PUBLISHED: 'Đã xuất bản' };
const issueNames: Record<string, string> = { QUESTION: 'Câu hỏi', AUDIO: 'Audio', EXPLANATION: 'Lời giải' };

export default function ContentStudio() {
  const [staff, setStaff] = useState('');
  const [exams, setExams] = useState<Exam[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [historyId, setHistoryId] = useState('');
  const [preview, setPreview] = useState<{ id: string; questions: PreviewQuestion[] }>();
  const [quality, setQuality] = useState<{ id: string; errors: number; warnings: number;
    issues: { severity: 'error' | 'warning'; label: string; question?: number }[] }>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'tests' | 'bank' | 'reports'>('tests');
  const reviewers = staff === 'ADMIN' || staff === 'REVIEWER';
  const canEdit = staff === 'ADMIN' || staff === 'EDITOR';
  const drafts = exams.filter((exam) => exam.status === 'DRAFT' && exam.reviewState === 'DRAFT');

  async function load() {
    try {
      const { data } = await fetchApi('/content/tests');
      setStaff(data.staff);
      setExams(data.tests);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Không tải được trang.'); }
  }
  useEffect(() => { void load(); }, []);

  async function operate(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage('');
    try { await work(); setMessage(success); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Không thực hiện được.'); }
    finally { setBusy(false); }
  }
  const request = (path: string, method: string, body?: unknown) => fetchApi(`/content${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const fields = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    return new FormData(event.currentTarget);
  };
  const workflow = (id: string, action: string) => operate(async () => {
    await request(`/tests/${id}/workflow`, 'PATCH', { action });
    await load();
  }, 'Đã cập nhật trạng thái đề.');
  const copy = (id: string) => operate(async () => {
    await request(`/tests/${id}/clone`, 'POST');
    await load();
  }, 'Đã tạo bản sao ở trạng thái nháp.');
  const addFromBank = (id: string) => operate(async () => {
    await request(`/tests/${selectedId}/questions`, 'POST', { questionId: id });
    await load();
  }, 'Đã sao chép câu từ ngân hàng vào đề nháp.');

  return <main className="page page-lg py-6 space-y-5">
    <header className="hero hero-indigo"><h1 className="hero-title">Biên tập đề thi</h1>
      <p className="hero-sub">Soạn nháp, duyệt và xuất bản phiên bản đề có thể tra lại.</p>
    </header>
    {message && <p role="status" className="card text-sm">{message}</p>}
    {!staff && !message && <p role="status">Đang kiểm tra quyền…</p>}
    {!!staff && <>
      <nav aria-label="Biên tập" className="flex flex-wrap gap-2">
        <button onClick={() => setTab('tests')} className={tab === 'tests' ? 'btn-primary' : 'btn-secondary'}>Đề thi</button>
        <button onClick={() => setTab('bank')} className={tab === 'bank' ? 'btn-primary' : 'btn-secondary'}>Ngân hàng câu hỏi</button>
        {reviewers && <button onClick={() => {
          setTab('reports');
          void operate(async () => setReports((await request('/reports', 'GET')).data), 'Đã tải báo lỗi.');
        }} className={tab === 'reports' ? 'btn-primary' : 'btn-secondary'}>Báo lỗi của học viên</button>}
      </nav>
      {tab === 'tests' && <>
        <div className="grid gap-3 lg:grid-cols-2">
          {canEdit && <form className="card space-y-3" onSubmit={(event) => {
            const form = fields(event);
            void operate(async () => {
              await request('/tests', 'POST', { title: form.get('title'), duration: Number(form.get('duration')), format: form.get('format') });
              await load();
            }, 'Đã tạo đề nháp.');
          }}>
            <h2 className="font-semibold">Tạo nháp</h2>
            <label className="block">Tên đề<input name="title" className="input" maxLength={200} required /></label>
            <label className="block">Phút<input type="number" name="duration" className="input" min={1} max={240} defaultValue={30} required /></label>
            <label className="block">Định dạng<select name="format" className="input"><option value="CUSTOM">Tùy chỉnh</option><option value="STANDARD">Chuẩn · 120 phút</option></select></label>
            <button className="btn-primary" disabled={busy}>Tạo đề</button>
          </form>}
          {staff === 'ADMIN' && <form className="card space-y-3" onSubmit={(event) => {
            const form = fields(event);
            void operate(() => request('/roles', 'PATCH', { email: form.get('email'), role: form.get('role') || null }), 'Đã cập nhật quyền nội dung.');
          }}>
            <h2 className="font-semibold">Quyền nội dung</h2>
            <label className="block">Email học viên<input name="email" type="email" className="input" required /></label>
            <label className="block">Quyền<select name="role" className="input"><option value="EDITOR">Biên tập</option><option value="REVIEWER">Duyệt nội dung</option><option value="">Thu hồi</option></select></label>
            <button className="btn-secondary" disabled={busy}>Lưu quyền</button>
          </form>}
        </div>
        <section className="grid gap-3 lg:grid-cols-2">
          {!exams.length && <p>Chưa có đề. Tạo bản nháp hoặc sao chép đề đã xuất bản.</p>}
          {exams.map((exam) => <article key={exam.id} className="card space-y-3">
            <div><h2 className="font-semibold">{exam.title}</h2><p className="text-sm">{names[exam.status === 'PUBLISHED' ? 'PUBLISHED' : exam.reviewState]} · {exam._count.questions} câu · {exam.duration} phút</p></div>
            {canEdit && drafts.includes(exam) && <details>
              <summary className="cursor-pointer text-sm">Đổi tên và mô tả</summary>
              <form className="space-y-2 mt-2" onSubmit={(event) => {
                const form = fields(event);
                void operate(async () => { await request(`/tests/${exam.id}`, 'PATCH', Object.fromEntries(form)); await load(); }, 'Đã sửa mô tả đề.');
              }}>
                <input aria-label="Tên đề" name="title" defaultValue={exam.title} className="input" required maxLength={200} />
                <textarea aria-label="Mô tả" name="description" defaultValue={exam.description ?? ''} className="input" maxLength={1500} />
                <button className="btn-secondary" disabled={busy}>Lưu mô tả</button>
              </form>
            </details>}
            <div className="flex flex-wrap gap-2">
              <button disabled={busy} className="btn-secondary" onClick={() => void operate(async () => {
                const { data } = await request(`/tests/${exam.id}/quality`, 'GET');
                setQuality({ id: exam.id, ...data });
              }, 'Đã kiểm tra chất lượng đề.')}>Kiểm tra chất lượng</button>
              <button disabled={busy} className="btn-secondary" onClick={() => void operate(async () => {
                if (preview?.id === exam.id) { setPreview(undefined); return; }
                setPreview({ id: exam.id, questions: (await request(`/tests/${exam.id}/preview`, 'GET')).data });
              }, preview?.id === exam.id ? 'Đã đóng xem trước.' : 'Đã tải nội dung đề.')}>
                {preview?.id === exam.id ? 'Đóng xem trước' : 'Xem nội dung'}
              </button>
              {staff === 'ADMIN' && <Link to={`/admin/tests/${exam.id}/edit`} className="btn-secondary">Sửa đề</Link>}
              {canEdit && drafts.includes(exam) && <>
                <button disabled={busy} className="btn-secondary" onClick={() => { setSelectedId(exam.id); setTab('bank'); }}>Thêm câu</button>
                <button disabled={busy || !exam._count.questions} className="btn-primary" onClick={() => void workflow(exam.id, 'SUBMIT')}>Gửi duyệt</button>
              </>}
              {reviewers && exam.reviewState === 'IN_REVIEW' && <>
                <button disabled={busy} className="btn-primary" onClick={() => void workflow(exam.id, 'APPROVE')}>Duyệt</button>
                <button disabled={busy} className="btn-secondary" onClick={() => void workflow(exam.id, 'RETURN')}>Trả về nháp</button>
              </>}
              {reviewers && exam.reviewState === 'APPROVED' && <>
                <button disabled={busy} className="btn-primary" onClick={() => void workflow(exam.id, 'PUBLISH')}>Xuất bản</button>
                <button disabled={busy} className="btn-secondary" onClick={() => void workflow(exam.id, 'RETURN')}>Trả về nháp</button>
              </>}
              {reviewers && exam.status === 'PUBLISHED' && <button disabled={busy} className="btn-secondary" onClick={() => {
                if (window.confirm('Đưa đề về nháp để chỉnh sửa? Học viên sẽ tạm thời không bắt đầu được lượt mới.')) void workflow(exam.id, 'UNPUBLISH');
              }}>Đưa về nháp</button>}
              {canEdit && <button disabled={busy} className="btn-secondary" onClick={() => void copy(exam.id)}>Sao chép</button>}
              {exam._count.versions > 0 && <button disabled={busy} className="btn-secondary" onClick={() => void operate(async () => {
                setVersions((await request(`/tests/${exam.id}/versions`, 'GET')).data); setHistoryId(exam.id);
              }, 'Đã tải lịch sử.')}>Lịch sử</button>}
            </div>
            {quality?.id === exam.id && <section className="rounded-inner border border-slate-200 p-3 text-sm">
              <p className="font-semibold">{quality.errors} lỗi · {quality.warnings} cảnh báo</p>
              {!!quality.issues.length && <ul className="mt-2 max-h-48 space-y-1 overflow-auto">
                {quality.issues.map((issue, index) => <li key={index} className={issue.severity === 'error' ? 'text-danger-700' : 'text-slate-700'}>
                  {issue.question ? `Câu ${issue.question} · ` : ''}{issue.label}
                </li>)}
              </ul>}
            </section>}
            {preview?.id === exam.id && <ol className="max-h-96 space-y-3 overflow-y-auto text-sm">
              {preview.questions.map(question => <li key={question.id} className="rounded-inner border border-slate-200 p-3">
                <p className="font-medium">Part {question.partNumber} · {question.questionText}</p>
                {question.group?.passageText && <p className="mt-1 whitespace-pre-wrap">{question.group.passageText}</p>}
                {question.group?.imageUrl && <img className="my-2 max-h-48" src={resolveMediaUrl(question.group.imageUrl)} alt="Hình của câu hỏi" />}
                {question.group?.audioUrl && <audio controls preload="none" className="my-2 w-full" src={resolveMediaUrl(question.group.audioUrl)} />}
                <ul className="mt-1">{parseOptionsList(question.options).map((option, index) => <li key={index}>{option}</li>)}</ul>
                <p className="mt-1">Đáp án {question.correctAnswer}{question.explanation && ` · ${question.explanation}`}</p>
                {canEdit && drafts.includes(exam) && <details className="mt-2">
                  <summary className="cursor-pointer">Sửa câu hỏi</summary>
                  <form className="mt-2 space-y-2" onSubmit={event => {
                    const form = fields(event);
                    const choices = [...'ABCD'].slice(0, question.partNumber === 2 ? 3 : 4)
                      .map(id => ({ id, text: form.get(id) }));
                    void operate(async () => {
                      await request(`/tests/${exam.id}/questions/${question.id}`, 'PATCH', {
                        questionText: form.get('questionText'), explanation: form.get('explanation'), choices,
                        correctAnswer: form.get('correctAnswer'), difficulty: form.get('difficulty'), tags: String(form.get('tags')).split(','),
                      });
                      setPreview({ id: exam.id, questions: (await request(`/tests/${exam.id}/preview`, 'GET')).data });
                    }, 'Đã sửa câu hỏi.');
                  }}>
                    <label className="block">Nội dung<textarea className="input" name="questionText" defaultValue={question.questionText} required maxLength={2000} /></label>
                    {[...'ABCD'].slice(0, question.partNumber === 2 ? 3 : 4).map((id, index) =>
                      <label className="block" key={id}>Đáp án {id}<input className="input" name={id} required
                        defaultValue={stripPrefix(parseOptionsList(question.options)[index] ?? '')} /></label>)}
                    <label className="block">Đúng<select className="input" name="correctAnswer" defaultValue={question.correctAnswer}>
                      {[...'ABCD'].slice(0, question.partNumber === 2 ? 3 : 4).map(id => <option key={id}>{id}</option>)}
                    </select></label>
                    <label className="block">Độ khó<select className="input" name="difficulty" defaultValue={question.difficulty}>
                      <option value="EASY">Dễ</option><option value="MEDIUM">Vừa</option><option value="HARD">Khó</option>
                    </select></label>
                    <label className="block">Tag<input className="input" name="tags" defaultValue={question.tags?.join(', ') ?? ''} /></label>
                    <label className="block">Lời giải<textarea className="input" name="explanation" defaultValue={question.explanation ?? ''} maxLength={4000} /></label>
                    <button disabled={busy} className="btn-primary">Lưu câu hỏi</button>
                  </form>
                </details>}
              </li>)}
            </ol>}
            {historyId === exam.id && versions.map((version) => <div className="flex gap-3 items-center text-sm" key={version.id}>
              <span>Bản {version.number} · {new Date(version.createdAt).toLocaleDateString('vi-VN')}</span>
              <button className="underline" onClick={() => downloadJson(`toeic-ban-${version.number}.json`, version.snapshot)}>Tải phiên bản</button>
            </div>)}
          </article>)}
        </section>
      </>}
      {tab === 'bank' && <>
        <section className="card space-y-3">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
            const form = fields(event);
            const params = new URLSearchParams(); for (const [key, value] of form) params.set(key, String(value));
            void operate(async () => setQuestions((await request(`/questions?${params}`, 'GET')).data), 'Đã tải kết quả.');
          }}>
            <label className="text-sm">Từ khóa<input name="q" className="input" /></label>
            <label className="text-sm">Tag<input name="tag" className="input" /></label>
            <label className="text-sm">Part<input name="part" type="number" min={1} max={7} className="input" /></label>
            <button className="btn-primary" disabled={busy}>Tìm câu hỏi</button>
          </form>
          {canEdit && <label className="block">Đề nháp nhận câu<select className="input" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">Chọn đề nháp</option>{drafts.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
          </select></label>}
        </section>
        {selectedId && <details className="card">
          <summary className="cursor-pointer font-medium">Soạn câu mới cho đề đã chọn</summary>
          <form className="mt-3 space-y-2" onSubmit={(event) => {
            const form = fields(event);
            const partNumber = Number(form.get('partNumber'));
            const choices = [...'ABCD'].slice(0, partNumber === 2 ? 3 : 4).map((id) => ({ id, text: String(form.get(id) ?? '') }));
            void operate(async () => {
              await request(`/tests/${selectedId}/questions`, 'POST', {
                questionText: form.get('questionText'), partNumber, choices,
                correctAnswer: form.get('correctAnswer'), tags: String(form.get('tags')).split(','),
              });
              await load();
            }, 'Đã thêm câu mới.');
          }}>
            <label className="block">Câu hỏi<textarea name="questionText" className="input" required /></label>
            <label className="block">Part<input name="partNumber" type="number" className="input" min={1} max={7} defaultValue={5} required /></label>
            <div className="grid grid-cols-2 gap-2">{[...'ABCD'].map((option) => <label key={option}>Đáp án {option}<input name={option} className="input" /></label>)}</div>
            <label className="block">Đáp án đúng<select name="correctAnswer" className="input">{[...'ABCD'].map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="block">Tag, cách nhau bằng dấu phẩy<input name="tags" className="input" /></label>
            <button className="btn-primary" disabled={busy}>Thêm vào đề nháp</button>
          </form>
        </details>}
        <section className="grid gap-3 lg:grid-cols-2">{questions.map((question) => {
          const count = question.distribution.reduce((sum, row) => sum + row.count, 0);
          const hits = question.distribution.filter((row) => row.correct).reduce((sum, row) => sum + row.count, 0);
          return <article key={question.id} className="card space-y-2">
            <p className="font-semibold">{question.questionText}</p>
            <p className="text-sm">Part {question.partNumber} · {question.difficulty} · Đáp án {question.correctAnswer} · {question.tags.join(', ')}</p>
            <p className="text-sm">{count ? `Đúng ${hits}/${count} · ${question.distribution.map((row) => `${row.option ?? 'Bỏ trống'}: ${row.count}`).join(' / ')}` : 'Chưa có dữ liệu đáp án'}</p>
            {canEdit && <button className="btn-secondary" disabled={!selectedId || busy} onClick={() => void addFromBank(question.id)}>Thêm bản sao vào đề</button>}
          </article>;
        })}</section>
      </>}
      {tab === 'reports' && <section className="grid gap-3 lg:grid-cols-2">
        {!reports.length && <p>Chưa có báo lỗi đang chờ.</p>}
        {reports.map((report) => <article className="card space-y-2" key={report.id}>
          <h2 className="font-semibold">{issueNames[report.category] ?? report.category}</h2>
          <p className="whitespace-pre-wrap">{report.message}</p><p className="text-sm text-slate-500">Câu {report.questionId}</p>
          {staff === 'ADMIN' && <Link className="underline" to={`/tests/review/${report.attemptId}`}>Xem bài nộp</Link>}
          <button className="btn-secondary ml-2" disabled={busy} onClick={() => void operate(async () => {
            await request(`/reports/${report.id}`, 'PATCH'); setReports((items) => items.filter((item) => item.id !== report.id));
          }, 'Đã xử lý báo lỗi.')}>Đánh dấu đã xử lý</button>
        </article>)}
      </section>}
    </>}
  </main>;
}
