import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { speakEnglish as speak } from '../lib/speech';
import { BookOpen, FileText, Loader2, Quote, Volume2, X } from 'lucide-react';

interface TopicWordCtx {
  id: string;
  word: string;
  meaning: string;
  example: string | null;
  topicTitle: string;
}

interface QuestionCtx {
  id: string;
  questionText: string;
  partNumber: number;
  explanation: string | null;
  passageText: string | null;
  audioUrl: string | null;
}

interface Props {
  /** Ưu tiên vocabId (sổ tay, có check ownership); thiếu thì tra theo chữ. */
  vocabId?: string;
  word?: string;
  displayWord: string;
  onClose: () => void;
}

/**
 * Panel "Từ trong ngữ cảnh" (Phase 5): câu ví dụ kho chung + câu hỏi TOEIC
 * cùng chủ điểm do admin gắn (QuestionWord) + link luyện Part đó.
 */
export default function WordContextPanel({ vocabId, word, displayWord, onClose }: Props) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [topicWords, setTopicWords] = React.useState<TopicWordCtx[]>([]);
  const [questions, setQuestions] = React.useState<QuestionCtx[]>([]);
  const [meaning, setMeaning] = React.useState('');

  useEffect(() => {
    const url = vocabId ? `/vocab/${vocabId}/context` : `/vocab/context?word=${encodeURIComponent(word || displayWord)}`;
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchApi(url)
      .then((res) => {
        if (cancelled) return;
        setTopicWords(res.data?.topicWords || []);
        setQuestions(res.data?.questions || []);
        if (res.data?.meaning) setMeaning(res.data.meaning);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Không tải được ngữ cảnh.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [vocabId, word, displayWord]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parts = [...new Set(questions.map((q) => q.partNumber))].sort((a, b) => a - b);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Ngữ cảnh của từ ${displayWord}`}
    >
      <div
        className="bg-white w-full sm:max-w-lg sm:rounded-card rounded-t-card shadow-2xl max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <p className="section-label">Học từ trong ngữ cảnh</p>
            <h3 className="text-2xl font-semibold text-slate-900 flex items-center gap-2">
              {displayWord}
              <button onClick={() => speak(displayWord)} aria-label={`Nghe phát âm ${displayWord}`} className="p-1.5 text-primary-600 hover:bg-primary-50 rounded-full">
                <Volume2 className="w-4 h-4" />
              </button>
            </h3>
            {meaning && <p className="text-sm text-slate-500 mt-0.5">{meaning}</p>}
          </div>
          <button onClick={onClose} aria-label="Đóng" className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5">
          {loading && (
            <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Đang tải ngữ cảnh...</p>
          )}
          {error && <p className="text-sm text-danger-600">{error}</p>}

          {!loading && !error && (
            <>
              <div>
                <h4 className="font-semibold text-slate-900 text-sm flex items-center gap-1.5 mb-2">
                  <Quote className="w-4 h-4 text-primary-600" /> Câu ví dụ
                </h4>
                {topicWords.length === 0 ? (
                  <p className="text-sm text-slate-500">Từ này chưa có trong kho chủ đề — thử lưu đúng chính tả hoặc xem câu hỏi bên dưới.</p>
                ) : (
                  <div className="space-y-2">
                    {topicWords.map((t) => (
                      <div key={t.id} className="bg-slate-50 border border-slate-200 rounded-inner p-3">
                        <p className="text-sm text-slate-800 italic">“{t.example || t.word}”</p>
                        <p className="text-xs text-slate-500 mt-1">{t.word} — {t.meaning} • Chủ đề: {t.topicTitle}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-semibold text-slate-900 text-sm flex items-center gap-1.5 mb-2">
                  <FileText className="w-4 h-4 text-primary-600" /> Câu hỏi TOEIC cùng chủ điểm
                </h4>
                {questions.length === 0 ? (
                  <p className="text-sm text-slate-500">Admin chưa gắn từ này vào câu hỏi nào.</p>
                ) : (
                  <div className="space-y-2">
                    {questions.map((q) => (
                      <div key={q.id} className="border border-slate-200 rounded-inner p-3">
                        <span className="badge bg-primary-50 text-primary-700 text-[11px]">Part {q.partNumber}</span>
                        {q.passageText && (
                          <p className="text-xs text-slate-500 whitespace-pre-wrap mt-2 line-clamp-3">{q.passageText}</p>
                        )}
                        <p className="text-sm text-slate-800 mt-1.5">{q.questionText}</p>
                        {q.explanation && <p className="text-xs text-slate-500 mt-1">{q.explanation}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {parts.length > 0 && (
                <div>
                  <h4 className="font-semibold text-slate-900 text-sm flex items-center gap-1.5 mb-2">
                    <BookOpen className="w-4 h-4 text-primary-600" /> Luyện Part này
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {parts.map((p) => (
                      <Link key={p} to={`/practice?part=${p}`} className="btn-secondary px-4 py-2 text-sm">
                        Luyện Part {p}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
