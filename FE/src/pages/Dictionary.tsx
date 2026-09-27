import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { speakEnglish as speak } from '../lib/speech';
import {
  BookOpen,
  BookPlus,
  CheckCircle2,
  History,
  Loader2,
  Search,
  Volume2,
} from 'lucide-react';

interface PersonalHit {
  id: string;
  word: string;
  meaning: string;
  status: number;
}

interface TopicHit {
  id: string;
  word: string;
  meaning: string;
  example: string | null;
  topicId: string;
  topicTitle: string;
}

const RECENT_KEY = 'toeic-dict-recent';

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

export default function Dictionary() {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [personal, setPersonal] = useState<PersonalHit[]>([]);
  const [topics, setTopics] = useState<TopicHit[]>([]);
  const [savedWords, setSavedWords] = useState<Set<string>>(new Set());
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>(() => readRecent());
  // Form thêm tay khi kho chưa có từ này.
  const [newMeaning, setNewMeaning] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!debounced) {
      setPersonal([]);
      setTopics([]);
      setSearched(false);
      setNewMeaning('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetchApi(`/vocab?search=${encodeURIComponent(debounced)}`).catch(() => null),
      fetchApi(`/vocab/context?word=${encodeURIComponent(debounced)}`).catch(() => null),
    ])
      .then(([mineRes, ctxRes]) => {
        if (cancelled) return;
        const mine: PersonalHit[] = mineRes?.data?.vocabs || [];
        setPersonal(mine);
        setTopics(ctxRes?.data?.topicWords || []);
        setSavedWords(new Set(mine.map((m) => m.word.toLowerCase())));
        setSearched(true);
        setNewMeaning('');
        setRecent((prev) => {
          const next = [debounced, ...prev.filter((w) => w.toLowerCase() !== debounced.toLowerCase())].slice(0, 8);
          try {
            localStorage.setItem(RECENT_KEY, JSON.stringify(next));
          } catch { /* quota đầy: bỏ qua */ }
          return next;
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  const saveWord = async (word: string, meaning: string) => {
    const key = word.toLowerCase();
    if (savedWords.has(key)) return;
    setSavingKey(key);
    try {
      await fetchApi('/vocab', { method: 'POST', body: JSON.stringify({ word, meaning }) });
      setSavedWords((prev) => new Set(prev).add(key));
    } catch (err: any) {
      // 409 = đã có trong sổ (do người khác/refresh lệch) -> coi như đã lưu.
      if (err?.status === 409 || /đã có trong sổ/.test(err?.message || '')) {
        setSavedWords((prev) => new Set(prev).add(key));
      } else {
        alert(err?.message || 'Chưa lưu được từ này.');
      }
    } finally {
      setSavingKey(null);
    }
  };

  const addCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const meaning = newMeaning.trim();
    if (!debounced || !meaning) return;
    setAdding(true);
    try {
      const res = await fetchApi('/vocab', { method: 'POST', body: JSON.stringify({ word: debounced, meaning }) });
      const saved = res.data?.vocab;
      // Hiện ngay vào kết quả để khỏi kẹt ở màn hình trống.
      setPersonal((prev) => [
        { id: saved?.id || `local-${Date.now()}`, word: saved?.word || debounced, meaning: saved?.meaning || meaning, status: saved?.status ?? 0 },
        ...prev,
      ]);
      setSavedWords((prev) => new Set(prev).add(debounced.toLowerCase()));
      setNewMeaning('');
    } catch (err: any) {
      if (err?.status === 409 || /đã có trong sổ/.test(err?.message || '')) {
        setSavedWords((prev) => new Set(prev).add(debounced.toLowerCase()));
        setNewMeaning('');
      } else {
        alert(err?.message || 'Chưa lưu được từ này.');
      }
    } finally {
      setAdding(false);
    }
  };

  const empty = searched && !loading && personal.length === 0 && topics.length === 0;

  return (
    <div className="page page-md space-y-6">
      <div className="hero hero-sky">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
        <div className="relative">
          <p className="hero-eyebrow">Tra cứu nhanh</p>
          <h1 className="hero-title">
            <BookOpen className="w-6 h-6" /> Từ điển
          </h1>
          <p className="hero-sub">Gõ từ ra nghĩa, ví dụ và phát âm — ưng thì lưu vào sổ 1 chạm.</p>
        </div>
      </div>

      <div className="card card-accent p-4">
        <div className="relative">
          <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Gõ từ tiếng Anh cần tra, ví dụ: invoice..."
            aria-label="Từ cần tra"
            className="input pl-10"
            autoFocus
          />
        </div>
        {recent.length > 0 && !debounced && (
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <History className="w-3.5 h-3.5" /> Mới tra:
            </span>
            {recent.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setQuery(w)}
                className="text-xs font-medium px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 hover:bg-primary-50 hover:text-primary-700 transition-colors"
              >
                {w}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading && (
        <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-primary-600" /> Đang tra từ...
        </div>
      )}

      {!loading && searched && !empty && (
        <div className="space-y-4">
          {personal.length > 0 && (
            <section className="card card-mint p-5">
              <h2 className="section-label mb-3">Đã có trong sổ tay của bạn</h2>
              <div className="space-y-3">
                {personal.map((m) => (
                  <div key={m.id} className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 flex items-center gap-2 flex-wrap">
                        {m.word}
                        <span className="text-[11px] font-medium bg-white/70 text-mint-700 border border-mint-200 px-2 py-0.5 rounded-full">
                          Cấp {m.status}
                        </span>
                      </p>
                      <p className="text-sm text-slate-600 mt-0.5">{m.meaning}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => speak(m.word)}
                      aria-label={`Nghe phát âm ${m.word}`}
                      className="p-2 text-slate-400 hover:text-primary-600 rounded-lg hover:bg-white/70 transition-colors shrink-0"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <Link to="/vocab" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 hover:underline mt-3">
                Mở sổ tay để ôn <BookOpen className="w-4 h-4" />
              </Link>
            </section>
          )}

          {topics.map((t) => {
            const saved = savedWords.has(t.word.toLowerCase());
            return (
              <article key={t.id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 text-lg flex items-center gap-2 flex-wrap">
                      {t.word}
                      <button
                        type="button"
                        onClick={() => speak(t.word)}
                        aria-label={`Nghe phát âm ${t.word}`}
                        className="p-1.5 text-slate-400 hover:text-primary-600 rounded-full hover:bg-primary-50 transition-colors"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </p>
                    <p className="text-slate-700 mt-1">{t.meaning}</p>
                    {t.example && (
                      <p className="text-sm text-slate-500 italic mt-1.5">“{t.example}”</p>
                    )}
                    <p className="text-xs text-slate-400 mt-1.5">Chủ đề: {t.topicTitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => saveWord(t.word, t.meaning)}
                    disabled={saved || savingKey === t.word.toLowerCase()}
                    className={`${saved ? 'btn-secondary' : 'btn-primary'} px-4 py-2 text-sm shrink-0 disabled:opacity-70`}
                  >
                    {saved ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" /> Đã lưu
                      </>
                    ) : (
                      <>
                        <BookPlus className="w-4 h-4" /> {savingKey === t.word.toLowerCase() ? 'Đang lưu...' : 'Lưu vào sổ'}
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!loading && empty && (
        <div className="card p-8 text-center space-y-3">
          <p className="font-semibold text-slate-800">Kho chưa có từ “{debounced}”.</p>
          <p className="text-sm text-slate-500">Bạn tự thêm nghĩa rồi lưu vào sổ, lần sau tra là có ngay.</p>
          <form onSubmit={addCustom} className="flex flex-col sm:flex-row gap-2 max-w-md mx-auto pt-2">
            <input
              value={newMeaning}
              onChange={(e) => setNewMeaning(e.target.value)}
              placeholder="Nghĩa tiếng Việt của từ này..."
              className="input flex-1"
              required
            />
            <button type="submit" disabled={adding || !newMeaning.trim()} className="btn-primary px-5 disabled:opacity-50">
              {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookPlus className="w-4 h-4" />}
              Lưu từ mới
            </button>
          </form>
        </div>
      )}

      {!searched && !loading && (
        <div className="card p-8 text-center">
          <Search className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm text-slate-500 mt-3">Tra từ trong kho chung và sổ tay của bạn — khỏi mở app khác.</p>
        </div>
      )}
    </div>
  );
}
