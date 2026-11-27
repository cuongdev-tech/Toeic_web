import VoicePicker from '../components/VoicePicker';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { logPracticeSession } from '../lib/practice-session';
import { speakEnglish as speak, stopSpeaking } from '../lib/speech';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Mic,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';

interface SpeakWord {
  id: string;
  word: string;
  meaning: string;
}

interface WordScore {
  pct: number;
  heard: string;
  missed: string[];
}

/** So khớp có xét thứ tự (LCS): đọc thừa từ xen vào không còn được 100%,
 * đọc thiếu/đảo thứ tự bị trừ đúng phần lệch. */
export function scorePronunciation(target: string, heard: string): WordScore {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9'\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  const targetWords = norm(target);
  const heardWords = norm(heard);
  if (!targetWords.length) return { pct: 0, heard, missed: [] };
  if (!heardWords.length) return { pct: 0, heard, missed: [...targetWords] };
  // LCS trên 2 dãy từ để chịu được từ thừa xen vào nhưng vẫn phạt đảo/thiếu.
  const m = targetWords.length;
  const n = heardWords.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = targetWords[i] === heardWords[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lcs = dp[0][0];
  // Truy vết 1 LCS để biết từ nào của mục tiêu bị miss.
  const missed: string[] = [];
  let i = 0;
  let j = 0;
  while (i < m) {
    if (j < n && targetWords[i] === heardWords[j]) {
      i += 1;
      j += 1;
    } else if (j < n && dp[i][j + 1] >= dp[i + 1][j]) {
      j += 1; // từ thừa trong câu nghe được: bỏ qua, không tính miss
    } else {
      missed.push(targetWords[i]);
      i += 1;
    }
  }
  // Từ thừa xen vào vẫn bị trừ nhẹ (mỗi từ thừa = 1/4 từ miss) để đọc bừa không đậu.
  const extra = Math.max(0, n - lcs);
  const penalty = Math.min(lcs, extra * 0.25);
  const pct = Math.max(0, Math.round(((lcs - penalty) / Math.max(m, n)) * 100));
  return { pct, heard, missed };
}

function getSpeechRecognition(): any | null {
  try {
    const w = window as any;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    return typeof Ctor === 'function' ? new Ctor() : null;
  } catch {
    return null;
  }
}

function micSupported(): boolean {
  try {
    return !!(navigator.mediaDevices && (window as any).MediaRecorder);
  } catch {
    return false;
  }
}

export default function Pronunciation() {
  const [words, setWords] = useState<SpeakWord[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Chấm điểm bằng nhận diện giọng nói.
  const [listening, setListening] = useState(false);
  const [scores, setScores] = useState<Record<string, WordScore>>({});
  const [recogError, setRecogError] = useState('');
  // Tự ghi âm để nghe lại giọng mình.
  const [recording, setRecording] = useState(false);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [clipFor, setClipFor] = useState<string | null>(null);
  const [recordError, setRecordError] = useState('');
  const recorderRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recogRef = useRef<any>(null);
  const sessionLoggedRef = useRef(false);

  const scoredCount = Object.keys(scores).length;

  // Lấy từ trong sổ (ưu tiên từ đến hạn, thiếu thì bù từ còn lại).
  const loadWords = async () => {
    setLoading(true);
    setError('');
    try {
      const dueRes = await fetchApi('/vocab?due=true').catch(() => null);
      let list: SpeakWord[] = (dueRes?.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
      if (list.length < 10) {
        const allRes = await fetchApi('/vocab').catch(() => null);
        const all: SpeakWord[] = (allRes?.data?.vocabs || []).map((v: any) => ({ id: v.id, word: v.word, meaning: v.meaning }));
        const seen = new Set(list.map((v) => v.id));
        for (const v of all) {
          if (!seen.has(v.id)) {
            list.push(v);
            seen.add(v.id);
          }
          if (list.length >= 20) break;
        }
      }
      if (list.length < 3) throw new Error('Sổ tay chưa đủ từ để luyện nói. Nạp từ mẫu hoặc thêm vài từ rồi quay lại.');
      setWords(list.slice(0, 20));
      setIndex(0);
      setScores({});
      stopClip();
    } catch (err: any) {
      setError(err?.message || 'Chưa tải được danh sách từ.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWords();
    return () => {
      stopClip();
      try {
        recogRef.current?.abort?.();
      } catch { /* bỏ qua */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ghi nhận phiên nói để giữ streak (fire-and-forget, 1 lần khi chấm được 5 từ).
  useEffect(() => {
    if (!sessionLoggedRef.current && scoredCount >= 5) {
      sessionLoggedRef.current = true;
      logPracticeSession({ kind: 'SPEAK', partNumber: null, total: scoredCount, correct: scoredCount, seconds: 0 });
    }
  }, [scoredCount]);

  const stopClip = () => {
    try {
      recorderRef.current?.stream?.getTracks?.().forEach((t: MediaStreamTrack) => t.stop());
    } catch { /* bỏ qua */ }
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch { /* bỏ qua */ }
    recorderRef.current = null;
    streamRef.current = null;
    setRecording(false);
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    setClipUrl(null);
    setClipFor(null);
  };

  const goWord = (i: number) => {
    stopClip();
    setRecogError('');
    setRecordError('');
    setIndex(Math.max(0, Math.min(words.length - 1, i)));
  };

  const listenAndScore = () => {
    const w = words[index];
    if (!w || listening) return;
    const recog = getSpeechRecognition();
    if (!recog) {
      setRecogError('Trình duyệt này chưa hỗ trợ chấm giọng nói (thử Chrome trên máy tính). Bạn vẫn ghi âm nghe lại được.');
      return;
    }
    setRecogError('');
    recog.lang = 'en-US';
    recog.interimResults = false;
    recog.maxAlternatives = 1;
    recogRef.current = recog;
    setListening(true);
    recog.onresult = (e: any) => {
      const heard: string = e?.results?.[0]?.[0]?.transcript || '';
      setScores((p) => ({ ...p, [w.id]: scorePronunciation(w.word, heard) }));
      setListening(false);
    };
    recog.onerror = (e: any) => {
      setListening(false);
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        setRecogError('Bạn chưa cho phép dùng mic. Bấm biểu tượng ổ khóa trên thanh địa chỉ để mở mic rồi thử lại.');
      } else if (e?.error === 'no-speech') {
        setRecogError('Chưa nghe thấy gì — đọc to, rõ hơn chút rồi thử lại.');
      } else if (e?.error !== 'aborted') {
        setRecogError('Chưa chấm được lần này, thử lại giúp mình.');
      }
    };
    recog.onend = () => setListening(false);
    try {
      recog.start();
    } catch {
      setListening(false);
    }
  };

  const toggleRecord = async () => {
    const w = words[index];
    if (!w) return;
    if (recording) {
      try {
        recorderRef.current?.stop?.();
      } catch { /* bỏ qua */ }
      setRecording(false);
      return;
    }
    if (!micSupported()) {
      setRecordError('Trình duyệt này chưa ghi âm được. Bạn vẫn nghe mẫu và đọc theo được.');
      return;
    }
    setRecordError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const rec = new (window as any).MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e: any) => {
        if (e?.data?.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch { /* bỏ qua */ }
        if (chunks.length) {
          if (clipUrl) URL.revokeObjectURL(clipUrl);
          setClipUrl(URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })));
          setClipFor(w.id);
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setRecordError('Bạn chưa cho phép dùng mic. Mở mic rồi thử lại nhé.');
    }
  };

  if (loading) {
    return (
      <div className="page page-md py-20 text-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mx-auto text-primary-600" />
        <p className="text-sm mt-3">Đang lấy từ trong sổ...</p>
      </div>
    );
  }

  if (error || !words.length) {
    return (
      <div className="page page-md space-y-6">
        <div className="card p-8 text-center space-y-3">
          <p className="font-semibold text-slate-800">{error || 'Chưa có từ để luyện.'}</p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <button onClick={loadWords} className="btn-secondary px-5 py-2 text-sm">
              <RotateCcw className="w-4 h-4" /> Thử lại
            </button>
            <Link to="/vocab" className="btn-primary px-5 py-2 text-sm">Mở sổ tay từ vựng</Link>
          </div>
        </div>
      </div>
    );
  }

  const w = words[index];
  const score = scores[w.id];

  return (
    <div className="page page-md space-y-6">
      <div className="hero hero-sky">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
        <div className="relative">
          <p className="hero-eyebrow">Nghe — đọc theo — chấm điểm</p>
          <h1 className="hero-title">
            <Mic className="w-6 h-6" /> Luyện phát âm
          </h1>
          <p className="hero-sub">Đọc từ trong sổ, máy chấm sơ ngay. Chấm được 5 từ là giữ streak hôm nay.</p>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-sm mb-2">
          <span className="font-medium text-slate-600">Từ {index + 1}/{words.length} • Đã chấm {scoredCount}</span>
          <button onClick={loadWords} className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 font-medium">
            <RotateCcw className="w-3.5 h-3.5" /> Đổi bộ từ
          </button>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={index + 1} aria-valuemin={1} aria-valuemax={words.length}>
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(((index + 1) / words.length) * 100)}%`, background: 'var(--color-primary-600)' }} />
        </div>
      </div>

      <section className="card card-accent p-6 sm:p-8 text-center">
        <p className="text-4xl sm:text-5xl font-semibold text-slate-900 break-words leading-tight">{w.word}</p>
        <p className="text-slate-600 mt-2">{w.meaning}</p>
        <button
          type="button"
          onClick={() => speak(w.word)}
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium px-5 py-2.5 rounded-full transition-colors"
          style={{ color: 'var(--color-primary-600)', background: 'var(--color-primary-50)' }}
        >
          <Volume2 className="w-4 h-4" /> Nghe mẫu
        </button>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-6 text-left">
          <div className="rounded-inner border border-slate-200 p-4">
            <p className="section-label mb-1">Đọc để chấm điểm</p>
            <p className="text-xs text-slate-500 mb-3">Bấm rồi đọc to từ trên, máy nghe và chấm.</p>
            <button
              type="button"
              onClick={listenAndScore}
              disabled={listening}
              className={`${listening ? 'btn-danger' : 'btn-primary'} w-full py-2.5 text-sm disabled:opacity-70`}
            >
              {listening ? (
                <>
                  <span className="relative flex h-3 w-3"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" /><span className="relative inline-flex rounded-full h-3 w-3 bg-white" /></span>
                  Đang nghe... đọc đi bạn
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" /> {score ? 'Đọc lại để chấm tiếp' : 'Bắt đầu đọc'}
                </>
              )}
            </button>
            {recogError && <p className="text-xs text-danger-600 mt-2">{recogError}</p>}
            {score && (
              <div className="mt-3 rounded-inner bg-slate-50 border border-slate-200 p-3">
                <p className={`text-2xl font-semibold ${score.pct >= 80 ? 'text-success-600' : score.pct >= 50 ? 'text-warning-600' : 'text-danger-600'}`}>
                  {score.pct}%
                </p>
                <p className="text-xs text-slate-500 mt-1">Máy nghe được: “{score.heard || '(chưa rõ)'}”</p>
                {score.missed.length > 0 && (
                  <p className="text-xs text-slate-500 mt-1">Chưa rõ: <strong>{score.missed.join(', ')}</strong> — nghe mẫu rồi đọc chậm lại.</p>
                )}
                {score.pct === 100 && (
                  <p className="text-xs font-medium text-success-600 mt-1 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Chuẩn rồi, qua từ khác thôi!</p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-inner border border-slate-200 p-4">
            <p className="section-label mb-1">Tự ghi âm nghe lại</p>
            <p className="text-xs text-slate-500 mb-3">Ghi giọng mình rồi so với bản mẫu.</p>
            <button
              type="button"
              onClick={toggleRecord}
              className={`${recording ? 'btn-danger' : 'btn-secondary'} w-full py-2.5 text-sm`}
            >
              {recording ? (
                <>
                  <Square className="w-4 h-4" /> Dừng ghi
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" /> Ghi âm
                </>
              )}
            </button>
            {recordError && <p className="text-xs text-danger-600 mt-2">{recordError}</p>}
            {clipUrl && clipFor === w.id ? (
              <div className="space-y-2"><p className="text-sm">So sánh bản ghi và giọng mẫu</p><VoicePicker />
                <button type="button" className="btn-secondary" onClick={() => speak(w.word)}>Nghe mẫu</button>
                <audio controls src={clipUrl} className="w-full h-10 mt-3" /></div>
            ) : (
              <p className="text-xs text-slate-400 mt-3">Chưa có bản ghi cho từ này.</p>
            )}
          </div>
        </div>
      </section>

      <div className="flex items-center justify-between gap-3">
        <button onClick={() => goWord(index - 1)} disabled={index === 0} className="btn-secondary px-4">
          <ChevronLeft className="w-4 h-4" /> Trước
        </button>
        <span className="text-sm text-slate-500">Đã chấm {scoredCount}/{words.length}</span>
        <button onClick={() => goWord(index + 1)} disabled={index >= words.length - 1} className="btn-primary px-4">
          Tiếp <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <Link to="/vocab" className="text-sm text-slate-500 hover:text-slate-800 font-medium">← Về sổ tay từ vựng</Link>
    </div>
  );
}
