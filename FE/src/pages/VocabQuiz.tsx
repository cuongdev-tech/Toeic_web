import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import {
  buildQuiz,
  gradeTyping,
  type QuizItem,
  type QuizKind,
  type VocabItem,
} from '../lib/vocab-quiz';
import { logPracticeSession } from '../lib/practice-session';
import { speakEnglish as speak } from '../lib/speech';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  HelpCircle,
  Loader2,
  RotateCcw,
  Volume2,
  XCircle,
} from 'lucide-react';
import WordContextPanel from '../components/WordContextPanel';

type Phase = 'setup' | 'quiz' | 'result';

interface TopicOption {
  id: string;
  title: string;
  total: number;
}

const KIND_LABEL: Record<QuizKind, string> = {
  mcq: 'Trắc nghiệm',
  typing: 'Viết chính tả',
  tf: 'Đúng / Sai',
  listen: 'Nghe — viết',
};

/** Đồng bộ SRS sau mỗi câu (personal vocab). 400 "chưa đến hạn" là hành vi chống farm — bỏ qua im lặng. */
function syncReview(vocabId: string, isRemembered: boolean) {
  void fetchApi(`/vocab/${vocabId}/review`, {
    method: 'PATCH',
    body: JSON.stringify({ isRemembered }),
  }).catch(() => undefined);
}

export default function VocabQuiz() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('setup');
  // Deep link: /vocab/quiz?source=hard mở sẵn nguồn từ khó.
  const [source, setSource] = useState(() => {
    try {
      const s = new URLSearchParams(window.location.search).get('source') || 'due';
      return s.startsWith('topic:') || ['due', 'all', 'hard'].includes(s) ? s : 'due';
    } catch {
      return 'due';
    }
  });
  const [topics, setTopics] = useState<TopicOption[]>([]);
  const [count, setCount] = useState(10);
  const [kinds, setKinds] = useState<QuizKind[]>(['mcq', 'typing', 'tf', 'listen']);

  const [pool, setPool] = useState<VocabItem[]>([]);
  const [isPersonal, setIsPersonal] = useState(true);
  const [items, setItems] = useState<QuizItem[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Record<number, { given: string; correct: boolean }>>({});
  const [typingText, setTypingText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [savingWrong, setSavingWrong] = useState(false);
  // Panel ngữ cảnh: personal dùng vocabId, từ chủ đề dùng word
  const [contextFor, setContextFor] = useState<{ vocabId?: string; word: string } | null>(null);

  useEffect(() => {
    fetchApi('/vocab/topics')
      .then((res) => setTopics(res.data?.topics || []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setTypingText('');
    // Dạng Nghe-viết: tự phát âm khi sang câu mới (trình duyệt có thể chặn autoplay — luôn có nút Nghe lại).
    if (phase === 'quiz') {
      const item = items[index];
      if (item?.kind === 'listen' && !results[index]) {
        const t = setTimeout(() => speak(item.word), 350);
        return () => clearTimeout(t);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, phase]);

  // Ghi phiên luyện cho streak mở rộng (fire-and-forget, đúng 1 lần mỗi bộ).
  const sessionLoggedRef = React.useRef(false);
  useEffect(() => {
    if (phase === 'result' && !sessionLoggedRef.current && items.length) {
      sessionLoggedRef.current = true;
      logPracticeSession({
        kind: 'QUIZ',
        partNumber: null,
        total: items.length,
        correct: Object.values(results).filter((r) => r.correct).length,
      });
    }
  });

  const toggleKind = (k: QuizKind) => {
    setKinds((prev) => {
      if (prev.includes(k)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== k);
      }
      return [...prev, k];
    });
  };

  const startQuiz = async () => {
    if (!kinds.length) {
      setError('Chọn ít nhất 1 dạng câu hỏi.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      let list: VocabItem[] = [];
      let personal = true;
      if (source.startsWith('topic:')) {
        const topicId = source.slice('topic:'.length);
        const res = await fetchApi(`/vocab/topics/${topicId}`);
        const words = res.data?.topic?.words || [];
        list = words.map((w: any) => ({ id: w.id, word: w.word, meaning: w.meaning }));
        personal = false;
      } else if (source === 'all') {
        const res = await fetchApi('/vocab');
        list = (res.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
      } else if (source === 'hard') {
        // #5 Từ khó = Level 0 (vừa bị đánh "Chưa thuộc" / mới thêm chưa nhớ).
        const res = await fetchApi('/vocab?level=0');
        list = (res.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
        if (list.length < 2) throw new Error('Chưa có từ khó (cấp 0). Ra flashcard đánh "Chưa thuộc" để gom từ khó rồi quay lại.');
      } else {
        const res = await fetchApi('/vocab?due=true');
        list = (res.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
        // Từ đến hạn ít thì lấy thêm toàn sổ để đủ bộ (ưu tiên từ due lên trước).
        if (list.length < count) {
          const allRes = await fetchApi('/vocab');
          const all = (allRes.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
          const seen = new Set(list.map((v) => v.id));
          for (const v of all) {
            if (!seen.has(v.id)) {
              list.push(v);
              seen.add(v.id);
            }
            if (list.length >= count) break;
          }
        }
      }
      if (list.length < 2) throw new Error('Cần ít nhất 2 từ vựng. Hãy thêm từ hoặc nạp từ mẫu ở trang Từ vựng.');
      const built = buildQuiz(list, Math.min(count, list.length), kinds);
      if (!built.length) throw new Error('Không dựng được bộ câu hỏi.');
      setPool(list);
      setIsPersonal(personal);
      setItems(built);
      setIndex(0);
      setResults({});
      setTypingText('');
      sessionLoggedRef.current = false;
      setPhase('quiz');
    } catch (err: any) {
      setError(err.message || 'Không tải được bộ câu hỏi.');
    } finally {
      setLoading(false);
    }
  };

  const answerCurrent = (given: string, correct: boolean) => {
    if (results[index]) return;
    setResults((p) => ({ ...p, [index]: { given, correct } }));
    if (isPersonal) syncReview(items[index].vocabId, correct);
  };

  const current = items[index];
  const locked = current ? results[index] : undefined;
  const correctCount = Object.values(results).filter((r) => r.correct).length;

  const retryWrong = () => {
    const wrongVocabs = items
      .map((item, i) => ({ item, i }))
      .filter(({ i }) => results[i] && !results[i].correct)
      .map(({ item }) => {
        const found = pool.find((v) => v.id === item.vocabId);
        return found || { id: item.vocabId, word: item.word, meaning: item.meaning };
      });
    if (!wrongVocabs.length) return;
    // Giữ nguyên pool làm mồi nhử để retry 1-3 từ vẫn đủ MCQ/T-F (không rớt hết về typing).
    setItems(buildQuiz(wrongVocabs, wrongVocabs.length, kinds, pool));
    setIndex(0);
    setResults({});
    setTypingText('');
    sessionLoggedRef.current = false;
    setPhase('quiz');
  };

  const saveWrongToNotebook = async () => {
    const wrongs = items
      .map((item, i) => ({ item, i }))
      .filter(({ i }) => results[i] && !results[i].correct)
      .map(({ item }) => item);
    if (!wrongs.length) return;
    setSavingWrong(true);
    let added = 0;
    for (const w of wrongs) {
      try {
        await fetchApi('/vocab', { method: 'POST', body: JSON.stringify({ word: w.word, meaning: w.meaning }) });
        added += 1;
      } catch { /* trùng từ (409) thì bỏ qua */ }
    }
    setSavingWrong(false);
    alert(`Đã lưu ${added}/${wrongs.length} từ sai về sổ tay.`);
  };

  if (phase === 'setup') {
    return (
      <div className="page page-lg space-y-6">
        <div className="hero hero-plum">
          <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
          <div className="relative">
          <p className="hero-eyebrow">Ôn từ nhiều kiểu</p>
          <h1 className="hero-title">
            <HelpCircle className="w-6 h-6" /> Kiểm tra từ
          </h1>
          <p className="hero-sub">Trắc nghiệm, gõ chính tả, đúng/sai, nghe rồi viết — lấy từ sổ của bạn, làm xong thẻ tự cập nhật.</p>
          </div>
        </div>

        <section className="card space-y-4">
          <div>
            <h2 className="section-label mb-2">1. Nguồn từ</h2>
            <select value={source} onChange={(e) => setSource(e.target.value)} className="input sm:w-auto">
              <option value="due">Sổ tay — từ đến hạn (thiếu tự bù từ còn lại)</option>
              <option value="all">Sổ tay — toàn bộ</option>
              <option value="hard">Sổ tay — từ khó cấp 0 (ôn dồn)</option>
              {topics.map((t) => (
                <option key={t.id} value={`topic:${t.id}`}>Chủ đề: {t.title} ({t.total} từ)</option>
              ))}
            </select>
            {!source.startsWith('topic:') ? (
              <p className="text-xs text-slate-500 mt-1">Làm xong, mức nhớ của từng từ tự cập nhật.</p>
            ) : (
              <p className="text-xs text-slate-500 mt-1">Từ chủ đề chưa nằm trong sổ — cuối giờ có nút lưu từ sai về sổ.</p>
            )}
          </div>
          <div>
            <h2 className="section-label mb-2">2. Dạng câu hỏi</h2>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(KIND_LABEL) as QuizKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => toggleKind(k)}
                  aria-pressed={kinds.includes(k)}
                  className={`px-4 py-2 rounded-full border text-sm font-medium ${kinds.includes(k) ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-600 border-slate-200'}`}
                >
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h2 className="section-label mb-2">3. Số câu</h2>
            <select value={count} onChange={(e) => setCount(Number(e.target.value))} className="input sm:w-auto">
              {[5, 10, 15, 20].map((n) => <option key={n} value={n}>{n} câu</option>)}
            </select>
          </div>
          {error && <p className="text-sm text-danger-600">{error}</p>}
          <button onClick={startQuiz} disabled={loading} className="btn-primary w-full sm:w-auto px-8">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <HelpCircle className="w-4 h-4" />}
            {loading ? 'Đang soạn câu hỏi...' : 'Bắt đầu kiểm tra'}
          </button>
        </section>
        <Link to="/vocab" className="text-sm text-slate-500 hover:text-slate-800 font-medium">← Về sổ tay từ vựng</Link>
      </div>
    );
  }

  if (phase === 'result') {
    const pct = items.length ? Math.round((correctCount / items.length) * 100) : 0;
    const wrongCount = items.length - correctCount;
    return (
      <div className="page page-md space-y-6">
        <section className="card p-8 text-center">
          <h2 className="text-xl font-semibold text-slate-900">Đúng {correctCount}/{items.length} câu ({pct}%)</h2>
          <p className="text-sm text-slate-500 mt-1">
            {pct === 100 ? 'Tuyệt đối!' : pct >= 70 ? 'Giữ phong độ!' : 'Ôn thêm nhé!'}
            {!isPersonal && wrongCount > 0 && ' Lưu từ sai về sổ tay để SRS nhắc ôn.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 mt-6">
            {wrongCount > 0 && (
              <button onClick={retryWrong} className="btn-primary flex-1"><RotateCcw className="w-4 h-4" /> Luyện lại {wrongCount} câu sai</button>
            )}
            {!isPersonal && wrongCount > 0 && (
              <button onClick={saveWrongToNotebook} disabled={savingWrong} className="btn-success flex-1">
                {savingWrong ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Lưu từ sai về sổ tay
              </button>
            )}
            <button onClick={() => setPhase('setup')} className="btn-secondary flex-1">Đổi bộ mới</button>
            <button onClick={() => navigate('/vocab')} className="btn-secondary flex-1">Về sổ tay</button>
          </div>
        </section>
        <section className="space-y-3">
          {items.map((item, i) => {
            const r = results[i];
            return (
              <div key={i} className={`card p-4 flex items-start gap-3 ${r?.correct ? 'border-success-200' : 'border-danger-200'}`}>
                {r?.correct ? <CheckCircle2 className="w-5 h-5 text-success-600 shrink-0 mt-0.5" /> : <XCircle className="w-5 h-5 text-danger-500 shrink-0 mt-0.5" />}
                <div className="text-sm">
                  <p className="font-semibold text-slate-900">{item.word} <span className="font-normal text-slate-500">— {item.meaning}</span></p>
                  <p className="text-slate-500 mt-0.5">Bạn trả lời: {r?.given || '(bỏ trống)'} • Dạng {KIND_LABEL[item.kind]}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setContextFor(isPersonal ? { vocabId: item.vocabId, word: item.word } : { word: item.word })}
                  title="Xem từ trong ngữ cảnh"
                  className="ml-auto p-2 text-slate-400 hover:text-primary-600 transition-colors rounded-lg hover:bg-primary-50 shrink-0"
                >
                  <Eye className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </section>
        {contextFor && (
          <WordContextPanel vocabId={contextFor.vocabId} word={contextFor.word} displayWord={contextFor.word} onClose={() => setContextFor(null)} />
        )}
      </div>
    );
  }

  if (!current) return null;

  return (
    <div className="page page-md space-y-6">
      <div>
        <div className="flex items-center justify-between text-sm mb-2">
          <span className="font-medium text-slate-600">Câu {index + 1}/{items.length} • {KIND_LABEL[current.kind]} • Đúng {correctCount}</span>
          <button onClick={() => speak(current.word)} className="flex items-center gap-1 text-primary-600 font-medium">
            <Volume2 className="w-4 h-4" /> Nghe
          </button>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(((index + 1) / items.length) * 100)}%`, background: 'var(--color-primary-600)' }} />
        </div>
      </div>

      <div className="card md:p-6">
        {current.kind === 'mcq' && (
          <>
            <p className="text-sm text-slate-500">Chọn nghĩa đúng của từ:</p>
            <h2 className="text-3xl font-semibold text-slate-900 mt-1 mb-5">{current.word}</h2>
            <div className="space-y-2.5">
              {current.choices.map((c, ci) => {
                const isRight = ci === current.answerIndex;
                const isPicked = locked?.given === c;
                let cls = 'border-slate-200 bg-white hover:border-primary-300';
                if (locked) {
                  if (isRight) cls = 'border-success-400 bg-success-50 font-medium';
                  else if (isPicked) cls = 'border-danger-400 bg-danger-50 font-medium';
                  else cls = 'border-slate-100 text-slate-400';
                }
                return (
                  <button
                    key={ci}
                    type="button"
                    disabled={!!locked}
                    onClick={() => answerCurrent(c, isRight)}
                    className={`w-full p-4 rounded-xl border-2 text-left transition-all ${cls} disabled:cursor-default`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {current.kind === 'typing' && (
          <>
            <p className="text-sm text-slate-500">Gõ từ tiếng Anh tương ứng với nghĩa:</p>
            <h2 className="text-2xl font-semibold text-primary-700 mt-1 mb-4">{current.meaning}</h2>
            <div className="flex gap-2">
              <input
                value={locked ? locked.given : typingText}
                onChange={(e) => setTypingText(e.target.value)}
                disabled={!!locked}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && typingText.trim() && !locked) {
                    const ok = gradeTyping(current.word, typingText);
                    answerCurrent(typingText.trim(), ok);
                  }
                }}
                placeholder="Gõ từ vựng..."
                className="input flex-1"
                autoFocus
              />
              {!locked && (
                <button
                  onClick={() => typingText.trim() && answerCurrent(typingText.trim(), gradeTyping(current.word, typingText))}
                  disabled={!typingText.trim()}
                  className="btn-primary px-5 disabled:opacity-50"
                >
                  Chấm
                </button>
              )}
            </div>
            {locked && (
              <p className={`mt-3 text-sm font-medium ${locked.correct ? 'text-success-600' : 'text-danger-600'}`}>
                {locked.correct ? 'Chính xác!' : `Chưa đúng — đáp án: ${current.word}`}
              </p>
            )}
          </>
        )}

        {current.kind === 'tf' && (
          <>
            <p className="text-sm text-slate-500">Từ này có nghĩa như bên dưới không?</p>
            <h2 className="text-3xl font-semibold text-slate-900 mt-1">{current.word}</h2>
            <p className="text-lg text-slate-700 mt-1 mb-5">“{current.shownMeaning}”</p>
            <div className="grid grid-cols-2 gap-3">
              {([true, false] as const).map((v) => {
                const label = v ? 'Đúng' : 'Sai';
                const isRight = v === current.isTrue;
                const isPicked = locked?.given === label;
                let cls = 'border-slate-200 bg-white hover:border-primary-300';
                if (locked) {
                  if (isRight) cls = 'border-success-400 bg-success-50 font-medium';
                  else if (isPicked) cls = 'border-danger-400 bg-danger-50 font-medium';
                  else cls = 'border-slate-100 text-slate-400';
                }
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={!!locked}
                    onClick={() => answerCurrent(label, isRight)}
                    className={`p-4 rounded-xl border-2 font-semibold transition-all ${cls} disabled:cursor-default`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {locked && !locked.correct && (
              <p className="mt-3 text-sm text-slate-600">Nghĩa đúng: <strong>{current.meaning}</strong></p>
            )}
          </>
        )}

        {current.kind === 'listen' && (
          <>
            <p className="text-sm text-slate-500">Nghe từ vựng rồi gõ lại chính xác (gợi ý nghĩa bên dưới):</p>
            <div className="flex items-center gap-3 mt-2 mb-4">
              <button
                type="button"
                onClick={() => speak(current.word)}
                className="btn-secondary px-5 py-3"
              >
                <Volume2 className="w-5 h-5" /> Nghe lại
              </button>
              <span className="text-2xl font-semibold text-primary-700">{current.meaning}</span>
            </div>
            <div className="flex gap-2">
              <input
                value={locked ? locked.given : typingText}
                onChange={(e) => setTypingText(e.target.value)}
                disabled={!!locked}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && typingText.trim() && !locked) {
                    const ok = gradeTyping(current.word, typingText);
                    answerCurrent(typingText.trim(), ok);
                  }
                }}
                placeholder="Gõ từ bạn vừa nghe..."
                className="input flex-1"
                autoFocus
              />
              {!locked && (
                <button
                  onClick={() => typingText.trim() && answerCurrent(typingText.trim(), gradeTyping(current.word, typingText))}
                  disabled={!typingText.trim()}
                  className="btn-primary px-5 disabled:opacity-50"
                >
                  Chấm
                </button>
              )}
            </div>
            {locked && (
              <p className={`mt-3 text-sm font-medium ${locked.correct ? 'text-success-600' : 'text-danger-600'}`}>
                {locked.correct ? 'Chính xác!' : `Chưa đúng — đáp án: ${current.word}`}
              </p>
            )}
          </>
        )}

        {locked && (
          <button
            type="button"
            onClick={() => setContextFor(isPersonal ? { vocabId: current.vocabId, word: current.word } : { word: current.word })}
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 hover:underline"
          >
            <Eye className="w-4 h-4" /> Xem từ trong ngữ cảnh
          </button>
        )}
      </div>

      <div className="flex items-center justify-between gap-3">
        <button onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0} className="btn-secondary px-4">
          <ChevronLeft className="w-4 h-4" /> Trước
        </button>
        <span className="text-sm text-slate-500">Đã làm {Object.keys(results).length}/{items.length}</span>
        {index < items.length - 1 ? (
          <button onClick={() => setIndex((i) => i + 1)} className="btn-primary px-4">
            Tiếp <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            onClick={() => {
              const unanswered = items.length - Object.keys(results).length;
              if (unanswered > 0 && !window.confirm(`Còn ${unanswered} câu chưa trả lời. Xem kết quả luôn?`)) return;
              setPhase('result');
            }}
            className="btn-success px-4"
          >
            <CheckCircle2 className="w-4 h-4" /> Xong
          </button>
        )}
      </div>

      <button onClick={() => setPhase('setup')} className="text-sm text-slate-500 hover:text-slate-800 font-medium">
        ← Thoát bài kiểm tra
      </button>
      {contextFor && (
        <WordContextPanel vocabId={contextFor.vocabId} word={contextFor.word} displayWord={contextFor.word} onClose={() => setContextFor(null)} />
      )}
    </div>
  );
}
