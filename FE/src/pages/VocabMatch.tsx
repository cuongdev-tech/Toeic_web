import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import {
  readMatchBest,
  saveMatchBest,
  shuffle,
  type MatchBest,
  type VocabItem,
} from '../lib/vocab-quiz';
import { speakEnglish as speak, stopSpeaking } from '../lib/speech';
import {
  CheckCircle2,
  Eye,
  Loader2,
  RotateCcw,
  Timer,
  Trophy,
  Volume2,
  XCircle,
  Zap,
} from 'lucide-react';
import WordContextPanel from '../components/WordContextPanel';
import { logPracticeSession } from '../lib/practice-session';

type Phase = 'setup' | 'game' | 'result';

interface Card {
  key: string;
  vocabId: string;
  text: string;
  side: 'word' | 'meaning';
}

interface TopicOption {
  id: string;
  title: string;
  total: number;
}

const PENALTY_SEC = 3;

export default function VocabMatch() {
  const [phase, setPhase] = useState<Phase>('setup');
  const [source, setSource] = useState('due');
  const [topics, setTopics] = useState<TopicOption[]>([]);
  const [pairCount, setPairCount] = useState(8);
  const [muted, setMuted] = useState(false);

  const [pairs, setPairs] = useState<VocabItem[]>([]);
  const [isPersonal, setIsPersonal] = useState(true);
  const [deck, setDeck] = useState<Card[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [mismatches, setMismatches] = useState<Record<string, number>>({});
  const [moves, setMoves] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [best, setBest] = useState<MatchBest | null>(null);
  const [newBest, setNewBest] = useState(false);
  const [saving, setSaving] = useState(false);
  // Panel ngữ cảnh cho từ hay nhầm (tra theo chữ, dùng được cả nguồn chủ đề)
  const [contextWord, setContextWord] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const lockRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetchApi('/vocab/topics')
      .then((res) => setTopics(res.data?.topics || []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setBest(readMatchBest(pairCount));
  }, [pairCount, phase]);

  // Đếm ngược khi đang chơi.
  useEffect(() => {
    if (phase !== 'game' || status !== 'playing') return;
    if (timeLeft <= 0) {
      setStatus('lost');
      setPhase('result');
      return;
    }
    const t = setInterval(() => setTimeLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [phase, status, timeLeft]);

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    stopSpeaking();
  }, []);

  // Ghi phiên luyện cho streak mở rộng (fire-and-forget, đúng 1 lần mỗi ván).
  const sessionLoggedRef = useRef(false);
  useEffect(() => {
    if (phase === 'result' && !sessionLoggedRef.current && pairs.length) {
      sessionLoggedRef.current = true;
      const clean = pairs.filter((v) => matched.has(`${v.id}:word`) && !(mismatches[v.id] > 0)).length;
      logPracticeSession({
        kind: 'MATCH',
        partNumber: null,
        total: pairs.length,
        correct: clean,
        seconds: Math.max(0, pairs.length * 10 - timeLeft),
      });
    }
  });

  const startGame = async () => {
    setLoading(true);
    setError('');
    // Dọn timeout lật thẻ còn sót từ ván trước (bỏ ván giữa chừng).
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    lockRef.current = false;
    try {
      let list: VocabItem[] = [];
      let personal = true;
      if (source.startsWith('topic:')) {
        const topicId = source.slice('topic:'.length);
        const res = await fetchApi(`/vocab/topics/${topicId}`);
        list = (res.data?.topic?.words || []).map((w: any) => ({ id: w.id, word: w.word, meaning: w.meaning }));
        personal = false;
      } else if (source === 'all') {
        const res = await fetchApi('/vocab');
        list = (res.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
      } else {
        const res = await fetchApi('/vocab?due=true');
        list = (res.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
        if (list.length < pairCount) {
          const allRes = await fetchApi('/vocab');
          const all = (allRes.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
          const seen = new Set(list.map((v) => v.id));
          for (const v of all) {
            if (!seen.has(v.id)) {
              list.push(v);
              seen.add(v.id);
            }
            if (list.length >= pairCount) break;
          }
        }
      }
      if (list.length < 4) throw new Error('Cần ít nhất 4 từ vựng để chơi. Hãy thêm từ hoặc nạp từ mẫu ở trang Từ vựng.');
      const chosen = shuffle(list).slice(0, Math.min(pairCount, list.length));
      const cards = shuffle(
        chosen.flatMap((v): Card[] => [
          { key: `${v.id}:word`, vocabId: v.id, text: v.word, side: 'word' },
          { key: `${v.id}:meaning`, vocabId: v.id, text: v.meaning, side: 'meaning' },
        ]),
      );
      setPairs(chosen);
      setIsPersonal(personal);
      setDeck(cards);
      setPicked([]);
      setMatched(new Set());
      setMismatches({});
      setMoves(0);
      setTimeLeft(chosen.length * 10);
      setStatus('playing');
      setNewBest(false);
      sessionLoggedRef.current = false;
      setPhase('game');
    } catch (err: any) {
      setError(err.message || 'Không tải được bộ từ.');
    } finally {
      setLoading(false);
    }
  };

  const finishWin = (finalMoves: number, finalTimeLeft: number) => {
    // Hủy timeout trừ giờ còn treo (nối sai trước đó) để không trừ -3s sau khi thắng.
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    lockRef.current = false;
    setStatus('won');
    const gotBest = saveMatchBest(pairs.length, finalTimeLeft, finalMoves);
    setNewBest(gotBest);
    setBest(readMatchBest(pairs.length));
    // Đồng bộ SRS cho từ personal: không vấp lỗi nào coi như thuộc.
    if (isPersonal) {
      for (const v of pairs) {
        const bad = (mismatches[v.id] || 0) > 0;
        void fetchApi(`/vocab/${v.id}/review`, {
          method: 'PATCH',
          body: JSON.stringify({ isRemembered: !bad }),
        }).catch(() => undefined);
      }
    }
    setPhase('result');
  };

  const pickCard = (idx: number) => {
    if (status !== 'playing' || lockRef.current) return;
    const card = deck[idx];
    if (!card || matched.has(card.key) || picked.includes(idx)) return;
    if (!muted && card.side === 'word') speak(card.text);

    const next = [...picked, idx];
    setPicked(next);
    if (next.length < 2) return;

    const [a, b] = next;
    const ca = deck[a];
    const cb = deck[b];
    const nextMoves = moves + 1;
    setMoves(nextMoves);

    if (ca.vocabId === cb.vocabId && ca.side !== cb.side) {
      const nm = new Set(matched);
      nm.add(ca.key);
      nm.add(cb.key);
      setMatched(nm);
      setPicked([]);
      if (nm.size === deck.length) finishWin(nextMoves, timeLeft);
    } else {
      lockRef.current = true;
      setMismatches((p) => ({
        ...p,
        [ca.vocabId]: (p[ca.vocabId] || 0) + 1,
        [cb.vocabId]: (p[cb.vocabId] || 0) + 1,
      }));
      timeoutRef.current = setTimeout(() => {
        setPicked([]);
        setTimeLeft((t) => Math.max(0, t - PENALTY_SEC));
        lockRef.current = false;
      }, 650);
    }
  };

  const weakWords = useMemo(
    () =>
      pairs
        .filter((v) => (mismatches[v.id] || 0) > 0)
        .sort((a, b) => (mismatches[b.id] || 0) - (mismatches[a.id] || 0)),
    [pairs, mismatches],
  );

  const saveWeakToNotebook = async () => {
    if (!weakWords.length) return;
    setSaving(true);
    let added = 0;
    const detail = await (async () => {
      // Lấy đủ nghĩa khi nguồn personal chỉ lưu id (pairs đã có word+meaning sẵn).
      return weakWords;
    })();
    for (const w of detail) {
      try {
        await fetchApi('/vocab', { method: 'POST', body: JSON.stringify({ word: w.word, meaning: w.meaning }) });
        added += 1;
      } catch { /* trùng (409) bỏ qua */ }
    }
    setSaving(false);
    alert(`Đã lưu ${added}/${detail.length} từ hay nhầm về sổ tay.`);
  };

  if (phase === 'setup') {
    return (
      <div className="page page-lg space-y-6">
        <div className="hero hero-sunset">
          <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
          <div className="relative">
          <p className="hero-eyebrow">Vừa học vừa chơi</p>
          <h1 className="hero-title">
            <Zap className="w-6 h-6" /> Nối từ với nghĩa
          </h1>
          <p className="hero-sub">Lật 2 thẻ để ghép cặp. Nối sai trừ {PENALTY_SEC} giây. Kỷ lục lưu trên máy này.</p>
          </div>
        </div>
        <section className="card space-y-4">
          <div>
            <h2 className="section-label mb-2">1. Nguồn từ</h2>
            <select value={source} onChange={(e) => setSource(e.target.value)} className="input sm:w-auto">
              <option value="due">Sổ tay — từ đến hạn</option>
              <option value="all">Sổ tay — toàn bộ</option>
              {topics.map((t) => (
                <option key={t.id} value={`topic:${t.id}`}>Chủ đề: {t.title} ({t.total} từ)</option>
              ))}
            </select>
          </div>
          <div>
            <h2 className="section-label mb-2">2. Số cặp</h2>
            <div className="flex gap-2">
              {[6, 8, 12].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPairCount(n)}
                  aria-pressed={pairCount === n}
                  className={`px-4 py-2 rounded-full border text-sm font-medium ${pairCount === n ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-600 border-slate-200'}`}
                >
                  {n} cặp
                </button>
              ))}
            </div>
            {best && <p className="text-xs text-slate-500 mt-2 flex items-center gap-1"><Trophy className="w-3.5 h-3.5" /> Kỷ lục {pairCount} cặp: còn {best.timeLeft}s, {best.moves} lượt lật.</p>}
          </div>
          {error && <p className="text-sm text-danger-600">{error}</p>}
          <button onClick={startGame} disabled={loading} className="btn-primary w-full sm:w-auto px-8">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
            {loading ? 'Đang xào bài...' : 'Bắt đầu chơi'}
          </button>
        </section>
        <Link to="/vocab" className="text-sm text-slate-500 hover:text-slate-800 font-medium">← Về sổ tay từ vựng</Link>
      </div>
    );
  }

  if (phase === 'result') {
    const won = status === 'won';
    return (
      <div className="page page-md space-y-6">
        <section className="card p-8 text-center">
          {won ? <Trophy className="w-10 h-10 text-warning-500 mx-auto" /> : <XCircle className="w-10 h-10 text-danger-500 mx-auto" />}
          <h2 className="text-xl font-semibold text-slate-900 mt-3">{won ? 'Hoàn thành!' : 'Hết giờ!'}</h2>
          <p className="text-sm text-slate-500 mt-1">
            {won ? `Còn ${timeLeft}s sau ${moves} lượt lật.` : `Đã nối ${matched.size / 2}/${pairs.length} cặp sau ${moves} lượt lật.`}
            {newBest && ' Kỷ lục mới!'}
          </p>
          {weakWords.length > 0 && (
            <div className="mt-3">
              <p className="text-sm text-slate-500">Từ hay nhầm — bấm để xem ngữ cảnh:</p>
              <div className="flex flex-wrap justify-center gap-1.5 mt-1.5">
                {weakWords.slice(0, 8).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setContextWord(w.word)}
                    className="inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full bg-primary-50 text-primary-700 hover:bg-primary-100"
                  >
                    <Eye className="w-3 h-3" /> {w.word}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-3 mt-6">
            <button onClick={startGame} className="btn-primary flex-1"><RotateCcw className="w-4 h-4" /> Chơi ván mới</button>
            {!isPersonal && weakWords.length > 0 && (
              <button onClick={saveWeakToNotebook} disabled={saving} className="btn-success flex-1">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Lưu từ nhầm về sổ tay
              </button>
            )}
            <button onClick={() => setPhase('setup')} className="btn-secondary flex-1">Đổi bộ</button>
          </div>
        </section>
        <Link to="/vocab" className="text-sm text-slate-500 hover:text-slate-800 font-medium">← Về sổ tay từ vựng</Link>
        {contextWord && (
          <WordContextPanel word={contextWord} displayWord={contextWord} onClose={() => setContextWord(null)} />
        )}
      </div>
    );
  }

  const cols = pairs.length >= 12 ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6' : 'grid-cols-3 sm:grid-cols-4';
  return (
    <div className="page page-lg space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className={`flex items-center gap-2 font-mono text-xl font-semibold px-4 py-1.5 rounded-lg ${timeLeft <= 10 ? 'bg-danger-50 text-danger-600' : 'bg-slate-100 text-slate-700'}`}>
          <Timer className="w-5 h-5" /> {timeLeft}s
        </div>
        <p className="text-sm text-slate-500">Đã nối {matched.size / 2}/{pairs.length} cặp • {moves} lượt lật • Sai trừ {PENALTY_SEC}s</p>
        <button onClick={() => setMuted((m) => !m)} className="btn-secondary px-3 py-1.5 text-xs">
          <Volume2 className="w-3.5 h-3.5" /> {muted ? 'Bật tiếng' : 'Tắt tiếng'}
        </button>
      </div>
      <div className={`grid ${cols} gap-2.5`}>
        {deck.map((card, idx) => {
          const isMatched = matched.has(card.key);
          const isPicked = picked.includes(idx);
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => pickCard(idx)}
              disabled={isMatched}
              className={`min-h-[76px] rounded-xl border-2 px-2 py-3 text-sm font-medium transition-all break-words ${
                isMatched
                  ? 'border-success-300 bg-success-50 text-success-700'
                  : isPicked
                    ? 'border-primary-600 bg-primary-50 text-primary-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-primary-300'
              } disabled:cursor-default`}
            >
              {card.text}
            </button>
          );
        })}
      </div>
      <button onClick={() => { if (timeoutRef.current) clearTimeout(timeoutRef.current); lockRef.current = false; stopSpeaking(); setPhase('setup'); }} className="text-sm text-slate-500 hover:text-slate-800 font-medium">
        ← Bỏ ván này
      </button>
    </div>
  );
}
