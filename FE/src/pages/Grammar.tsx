import { fetchPracticeSet } from '../lib/practice-grade';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { logPracticeSession } from '../lib/practice-session';
import { GRAMMAR_TOPICS, type GrammarTopic } from '../lib/grammar-topics';
import QuizRunner, { type RunnerQuestion, type RunnerResult } from '../components/QuizRunner';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Dumbbell,
  LibraryBig,
  Play,
} from 'lucide-react';

export default function Grammar() {
  const navigate = useNavigate();
  const [topic, setTopic] = useState<GrammarTopic | null>(null);
  const [questions, setQuestions] = useState<RunnerQuestion[]>([]);
  const [started, setStarted] = useState(false);
  const [runId, setRunId] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fallbackNote, setFallbackNote] = useState('');

  const startPractice = async (t: GrammarTopic) => {
    setLoading(true);
    setError('');
    setFallbackNote('');
    try {
      // Ưu tiên câu đã được admin gắn tag đúng chủ điểm, thử lần lượt các Part của topic
      // (topic Part 5&6 trước đây chỉ luyện Part 5 nên bỏ sót Part 6).
      const topicParts = t.parts.length ? t.parts : [5];
      let list: RunnerQuestion[] = [];
      for (const part of topicParts) {
        try {
          const res = await fetchPracticeSet(`/tests/practice?part=${part}&limit=10&tags=${encodeURIComponent(t.tag)}`);
          const got: RunnerQuestion[] = res.data?.questions || [];
          if (got.length) {
            list = list.concat(got);
            if (list.length >= 10) break;
          }
        } catch {
          /* Part này thiếu tag thì thử Part tiếp theo */
        }
      }
      list = list.slice(0, 10);
      // Kho chưa gắn tag thì rớt về luyện Part chung để không chặn người học.
      if (!list.length) {
        for (const part of topicParts) {
          try {
            const res = await fetchPracticeSet(`/tests/practice?part=${part}&limit=10`);
            const got: RunnerQuestion[] = res.data?.questions || [];
            if (got.length) {
              list = got.slice(0, 10);
              break;
            }
          } catch {
            /* thử Part tiếp theo */
          }
        }
        if (list.length) setFallbackNote('Kho chưa gắn tag chủ điểm này nên lấy câu Part chung — bạn cứ luyện, vẫn trúng dạng bài.');
      }
      if (!list.length) throw new Error('Kho chưa có câu hỏi phù hợp. Thử chủ điểm khác nhé.');
      setQuestions(list);
      setRunId((n) => n + 1);
      setStarted(true);
    } catch (err: any) {
      setError(err?.message || 'Chưa tải được câu hỏi.');
    } finally {
      setLoading(false);
    }
  };

  const openTopic = (t: GrammarTopic) => {
    setTopic(t);
    setQuestions([]);
    setStarted(false);
    setError('');
    setFallbackNote('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFinish = (t: GrammarTopic) => (result: RunnerResult) => {
    logPracticeSession({
      kind: 'PRACTICE',
      partNumber: t.parts.length === 1 ? t.parts[0] : null,
      total: result.total,
      correct: result.correct,
      receipts: result.receipts,
      seconds: result.seconds,
    });
  };

  // Màn luyện: theory gọn phía trên + khung quiz.
  if (topic && (started || loading)) {
    return (
      <div className="page page-md space-y-6">
        <button onClick={() => openTopic(topic)} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 font-medium">
          <ChevronLeft className="w-4 h-4" /> {topic.title}
        </button>
        {fallbackNote && (
          <p className="text-xs text-warning-700 bg-warning-50 border border-warning-200 rounded-inner p-2.5">{fallbackNote}</p>
        )}
        {error && (
          <div className="card p-6 text-center space-y-3">
            <p className="text-sm text-danger-600">{error}</p>
            <button onClick={() => setTopic(null)} className="btn-secondary px-5 py-2 text-sm">Chọn chủ điểm khác</button>
          </div>
        )}
        <QuizRunner
          title={topic.title}
          subtitle={`Tag kho câu hỏi: ${topic.tag}`}
          questions={questions}
          runId={runId}
          loading={loading}
          onRestart={() => startPractice(topic)}
          onExit={() => openTopic(topic)}
          exitLabel="Xem lại lý thuyết"
          onFinish={handleFinish(topic)}
        />
      </div>
    );
  }

  // Màn chi tiết 1 chủ điểm: lý thuyết ngắn + nút luyện.
  if (topic) {
    return (
      <div className="page page-md space-y-6">
        <button onClick={() => setTopic(null)} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 font-medium">
          <ArrowLeft className="w-4 h-4" /> Tất cả chủ điểm
        </button>
        <div className="hero hero-indigo">
          <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/10" />
          <div className="relative">
            <p className="hero-eyebrow">Ngữ pháp TOEIC • Part {topic.parts.join(' & ')}</p>
            <h1 className="hero-title">{topic.title}</h1>
            <p className="hero-sub">{topic.summary}</p>
          </div>
        </div>

        <section className="card card-accent p-6">
          <h2 className="section-label mb-3">Nhớ nhanh</h2>
          <ul className="space-y-2.5">
            {topic.points.map((p, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[15px] text-slate-700 leading-relaxed">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary-50 text-primary-700 text-xs font-semibold shrink-0 mt-0.5">{i + 1}</span>
                {p}
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-inner bg-slate-50 border border-slate-200 p-3.5 text-sm text-slate-700">
            <span className="font-medium text-slate-500">Ví dụ: </span>{topic.example}
          </div>
          {error && <p className="text-sm text-danger-600 mt-3">{error}</p>}
          <button onClick={() => startPractice(topic)} disabled={loading} className="btn-primary px-8 py-3 mt-4 disabled:opacity-50">
            <Play className="w-4 h-4" /> Luyện 10 câu chủ điểm này
          </button>
        </section>
      </div>
    );
  }

  // Màn danh sách chủ điểm.
  return (
    <div className="page page-lg space-y-6">
      <div className="hero hero-indigo">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/10" />
        <div className="relative">
          <p className="hero-eyebrow">Lý thuyết ngắn + luyện ngay</p>
          <h1 className="hero-title">
            <LibraryBig className="w-6 h-6" /> Ngữ pháp TOEIC
          </h1>
          <p className="hero-sub">{GRAMMAR_TOPICS.length} chủ điểm hay ra nhất Part 5/6 — mỗi cái đọc 1 phút là luyện được.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {GRAMMAR_TOPICS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            onClick={() => openTopic(t)}
            className="card card-accent p-5 text-left hover:shadow-card-hover hover:-translate-y-0.5 transition-all"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-primary-50 text-primary-600 font-semibold shrink-0">
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-slate-900">{t.title}</span>
                <span className="block text-xs text-slate-500 mt-0.5">{t.summary}</span>
                <span className="inline-flex items-center gap-1.5 mt-2">
                  <span className="badge bg-slate-100 text-slate-600">Part {t.parts.join(' & ')}</span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary-600">
                    Học + luyện <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </span>
              </span>
            </div>
          </button>
        ))}
      </div>

      <div className="card card-peach p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
        <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-white text-orange-600 shrink-0 shadow-sm">
          <Dumbbell className="w-5 h-5" />
        </span>
        <div className="flex-1">
          <p className="font-semibold text-slate-900">Muốn trộn nhiều Part một lúc?</p>
          <p className="text-sm text-slate-500 mt-0.5">Tự chọn Part, số câu và giờ làm đề mini riêng.</p>
        </div>
        <button onClick={() => navigate('/mini-test')} className="btn-warm px-5 py-2.5 text-sm shrink-0">
          <Play className="w-4 h-4" /> Tạo đề mini
        </button>
      </div>

      <p className="text-xs text-slate-400 flex items-center gap-1.5">
        <BookOpen className="w-3.5 h-3.5" /> Ghi chú cho admin: gõ đúng tag của chủ điểm vào ô Tags khi soạn câu hỏi để kho luyện đúng bài.
        <span className="inline-flex items-center gap-1 font-medium text-success-600"><CheckCircle2 className="w-3.5 h-3.5" /> Tag khớp là luyện trúng bài</span>
      </p>
    </div>
  );
}
