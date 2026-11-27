import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Eye } from 'lucide-react';
import { fetchApi, resolveMediaUrl } from '../lib/api';
import { AccuracyBadge } from '../components/DistBar';

/** Chu cai dap an (A-D), ho tro ca chuoi "A. ..." lan object {id, text}. */
function optionLetter(option: any, idx: number): string {
  if (typeof option === 'string') {
    const m = option.match(/^\s*\(?([A-D])[\.\):\-]/);
    return m ? m[1] : String.fromCharCode(65 + idx);
  }
  if (option && typeof option === 'object') {
    const id = typeof option.id === 'string' ? option.id.trim().toUpperCase() : '';
    if (['A', 'B', 'C', 'D'].includes(id)) return id;
    const text = typeof option.text === 'string' ? option.text : '';
    const m = text.match(/^\s*\(?([A-D])[\.\):\-]/);
    if (m) return m[1];
  }
  return String.fromCharCode(65 + idx);
}

function optionText(option: any): string {
  if (typeof option === 'string') return option;
  if (option && typeof option === 'object') {
    const id = typeof option.id === 'string' ? option.id : '';
    const text = typeof option.text === 'string' ? option.text : '';
    if (id && text) return `${id}. ${text}`;
    return text || JSON.stringify(option);
  }
  return String(option ?? '');
}

function QuestionBlock({ question, index, accuracyByQuestion }: {
  question: any;
  index: number;
  accuracyByQuestion: Record<string, { accuracy: number | null; answered: number }>;
}) {
  return (
    <div key={question.id} className="border-t border-slate-100 pt-4">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium text-slate-900">{index + 1}. {question.questionText}</p>
        <AccuracyBadge accuracy={accuracyByQuestion[question.id]?.accuracy ?? null} answered={accuracyByQuestion[question.id]?.answered ?? 0} />
      </div>
      <div className="grid sm:grid-cols-2 gap-2 mt-3">
        {(Array.isArray(question.options) ? question.options : []).map((option: any, optionIndex: number) => (
          <div
            key={optionIndex}
            className={`rounded-inner border p-3 text-sm ${optionLetter(option, optionIndex) === question.correctAnswer ? 'border-success-300 bg-success-50' : 'border-slate-200'}`}
          >
            {optionText(option)}
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500 mt-2">Đáp án: {question.correctAnswer}{question.explanation ? ` - ${question.explanation}` : ''}</p>
    </div>
  );
}

export default function AdminTestPreview() {
  const { testId } = useParams<{ testId: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [accuracyByQuestion, setAccuracyByQuestion] = useState<Record<string, { accuracy: number | null; answered: number }>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    setLoadError('');
    Promise.all([
      fetchApi(`/admin/tests/${testId}/details`),
      fetchApi(`/admin/tests/${testId}/question-stats`).catch(() => null),
    ])
      .then(([details, stats]) => {
        setData(details.data);
        const map: Record<string, { accuracy: number | null; answered: number }> = {};
        for (const s of stats?.data?.stats || []) {
          map[s.questionId] = { accuracy: s.accuracy, answered: s.answered };
        }
        setAccuracyByQuestion(map);
      })
      .catch((err: any) => setLoadError(err?.message || 'Không tải được đề thi.'))
      .finally(() => setLoading(false));
  }, [testId]);
  if (loading) return <div className="p-10 text-center"><Loader2 className="animate-spin mx-auto text-primary-600" /></div>;
  if (!data) return <p className="p-10 text-center">{loadError || 'Không tải được đề thi.'}</p>;

  const standalone = (data.questions || []).filter((q: any) => !q.groupId);
  const groups = data.groups || [];
  const structure = data.structure;
  const expectedTotal = structure?.expectedTotal ?? 200;
  // Đánh số liên tục theo orderIndex toàn đề để đối soát với Editor/reorder.
  const orderOf = (qid: string, fallback: number) => {
    const found = (data.questions || []).find((q: any) => q.id === qid || q.questionId === qid);
    return typeof found?.orderIndex === 'number' ? found.orderIndex : fallback;
  };
  let running = 0;

  return (
    <div className="page page-lg space-y-6">
      <div className="flex items-center justify-between">
        <button onClick={() => navigate(`/admin/tests/${testId}/edit`)} className="flex items-center gap-2 text-sm text-slate-600">
          <ArrowLeft className="w-4 h-4" /> Quay lại chỉnh sửa
        </button>
        <span className={`badge ${data.test.status === 'PUBLISHED' ? 'bg-success-50 text-success-700' : 'bg-warning-50 text-warning-700'}`}>{data.test.status}</span>
      </div>
      <div>
        <h1 className="text-3xl font-semibold text-slate-900 flex items-center gap-2"><Eye className="text-primary-600" /> {data.test.title}</h1>
        <p className="text-slate-500 mt-2">{data.test.description}</p>
        <p className="text-sm text-slate-500 mt-1">
          Thời gian: {data.test.duration} phút
          {data.test.format === 'STANDARD' ? ' • Đề chuẩn TOEIC 200 câu' : ' • Đề luyện'}
          {structure ? ` • Cấu trúc: ${structure.total}/${expectedTotal} câu${structure.compliant ? ' (đạt chuẩn)' : ' (chưa chuẩn)'}` : ''}
        </p>
      </div>
      {standalone.length > 0 && (
        <section className="card space-y-4">
          <h2 className="font-semibold text-primary-700">Câu rời không thuộc nhóm ({standalone.length})</h2>
          {standalone.map((question: any) => {
            running += 1;
            return <QuestionBlock key={question.id} question={question} index={orderOf(question.id, running) - 1} accuracyByQuestion={accuracyByQuestion} />;
          })}
        </section>
      )}
      <div className="space-y-6">
        {groups.map((group: any, groupIndex: number) => (
          <section key={group.id} className="card space-y-4">
            <h2 className="font-semibold text-primary-700">Nhóm {groupIndex + 1} - Part {group.partNumber}</h2>
            {group.audioUrl && <audio controls src={resolveMediaUrl(group.audioUrl)} className="w-full" />}
            {group.imageUrl && <img src={resolveMediaUrl(group.imageUrl)} alt="Question group" className="max-h-64 rounded-lg" />}
            {group.passageText && <p className="whitespace-pre-wrap bg-slate-50 rounded-inner p-4 text-slate-700">{group.passageText}</p>}
            {(group.questions || []).map((question: any) => {
              running += 1;
              return <QuestionBlock key={question.id} question={question} index={orderOf(question.id, running) - 1} accuracyByQuestion={accuracyByQuestion} />;
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
