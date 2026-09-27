import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { API_BASE_URL, fetchApi, getAccessToken } from '../lib/api';
import { parseOptionsStrict } from '../lib/options';
import { 
  Clock, 
  AlertTriangle, 
  CheckCircle2, 
  Volume2, 
  Send,
  ChevronLeft,
  X,
  Loader2,
  FileText,
  Maximize,
  Minimize
} from 'lucide-react';

interface QuestionGroup {
  id?: string;
  partNumber: number;
  audioUrl?: string;
  imageUrl?: string;
  passageText?: string;
}

interface Question {
  id: string;
  groupId?: string;
  partNumber: number;
  questionText: string;
  options: string;
  group?: QuestionGroup;
}

interface AnswerState {
  questionId: string;
  selectedOption: string;
}

export default function TestRoom() {
  const { id: testId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  // --- STATES ---
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [testInfo, setTestInfo] = useState<{ title: string; duration: number; format?: string } | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [attemptId, setAttemptId] = useState<string | null>(null);

  const [answers, setAnswers] = useState<AnswerState[]>([]);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [cheatCount, setCheatCount] = useState<number>(0);
  const [savedQuestionIds, setSavedQuestionIds] = useState<string[]>([]);
  // Đề STANDARD chia giờ như thi thật: hết 45' phần Nghe thì khóa đáp án Part 1-4.
  const [testFormat, setTestFormat] = useState<'STANDARD' | 'CUSTOM'>('CUSTOM');
  const [listeningLocked, setListeningLocked] = useState(false);
  const [listeningLeft, setListeningLeft] = useState<number | null>(null);
  const listeningDeadlineRef = useRef<number>(0);
  
  // Modal states
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [showCheatModal, setShowCheatModal] = useState(false);

  // #16 Chế độ tập trung: toàn màn hình + ẩn bớt UI (nút thoát, tiêu đề, bảng đáp án).
  const [focusMode, setFocusMode] = useState(false);
  const roomRef = useRef<HTMLDivElement>(null);

  const toggleFocus = () => {
    if (!focusMode) {
      setFocusMode(true);
      try {
        const el = roomRef.current;
        if (el && el.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
      } catch { /* không fullscreen được vẫn ẩn bớt UI */ }
    } else {
      setFocusMode(false);
      try {
        if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen().catch(() => undefined);
      } catch { /* bỏ qua */ }
    }
  };

  // Thoát fullscreen bằng Esc/phím hệ thống thì đồng bộ state (không kẹt UI ẩn).
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setFocusMode(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // --- REFS (Dành cho Background Sync & Timer không gây re-render) ---
  const answersRef = useRef<AnswerState[]>([]);
  const cheatCountRef = useRef<number>(0);
  // deadlineAt do SERVER chốt (epoch ms, đã bù lệch đồng hồ client/server).
  // Đồng hồ hiển thị suy ra từ mốc này, không tin timeLeft trong localStorage.
  const deadlineAtRef = useRef<number>(0);
  // Lệch đồng hồ client - server (ms), đo lúc start để đếm ngược chính xác.
  const clockSkewRef = useRef<number>(0);
  const submittingRef = useRef<boolean>(false);

  // Đồng bộ Ref với State
  useEffect(() => { answersRef.current = answers; }, [answers]);
  useEffect(() => { cheatCountRef.current = cheatCount; }, [cheatCount]);

  // Draft theo attemptId (thi lại cùng testId không hiện đáp án kỳ trước).
  // Key cũ `toeic-draft-${testId}` chỉ dùng để migrate 1 lần (có check attemptId), sai là xóa.
  const legacyDraftKey = `toeic-draft-${testId}`;
  const draftKeyFor = (id: string) => `toeic-draft-attempt-${id}`;

  // --- 1. KHỞI TẠO PHÒNG THI (MOUNT) ---
  useEffect(() => {
    const initRoom = async () => {
      try {
        // 1. Lấy thông tin đề thi
        const testRes = await fetchApi(`/tests/${testId}`);
        if (!testRes.success && testRes.status !== 'success') throw new Error(testRes.message || 'Không tải được đề thi.');
        
        const data = testRes.data.test || testRes.data;
        setTestInfo({ title: data.title, duration: data.duration, format: data.format });
        if (data.format === 'STANDARD') setTestFormat('STANDARD');
        
        
        const rawQuestions = data.questions || [];
        const formattedQuestions = rawQuestions.map((item: any) => item.question || item);
        setQuestions(formattedQuestions);
        
        // Reuse the existing in-progress attempt when the student returns.
        const startRes = await fetchApi('/tests/attempts/start', {
          method: 'POST',
          body: JSON.stringify({ testId })
        });
        if (!startRes.success && startRes.status !== 'success') throw new Error(startRes.message || 'Không thể bắt đầu lượt thi.');
        const attempt = startRes.data;
        // Chốt deadline theo giờ server (bù lệch đồng hồ client). Fallback cho BE cũ.
        const skew = attempt.serverTime ? Date.now() - new Date(attempt.serverTime).getTime() : 0;
        clockSkewRef.current = skew;
        const deadlineMs = attempt.deadlineAt
          ? new Date(attempt.deadlineAt).getTime()
          : Date.now() - skew + (attempt.timeRemaining ?? data.duration * 60) * 1000;
        deadlineAtRef.current = deadlineMs;
        const attemptFormat = (attempt.test?.format || data.format) === 'STANDARD' ? 'STANDARD' : 'CUSTOM';
        setTestFormat(attemptFormat);
        if (attempt.listeningDeadlineAt) {
          listeningDeadlineRef.current = new Date(attempt.listeningDeadlineAt).getTime();
        } else if (attemptFormat === 'STANDARD') {
          // Fallback lượt cũ thiếu mốc Nghe: phần Nghe 45' đầu của tổng 120' => hết trước deadline 75'.
          listeningDeadlineRef.current = deadlineMs - 75 * 60 * 1000;
        }
        if (attempt.listeningLocked) setListeningLocked(true);
        const initialTime = Math.max(0, Math.floor((deadlineMs - (Date.now() - skew)) / 1000));
        let restoredAnswers = (attempt.answers || []).filter((answer: AnswerState) => answer.selectedOption);
        const attemptDraftKey = draftKeyFor(attempt.id);
        try {
          // Ưu tiên draft của đúng attempt hiện tại; draft lạ (kỳ thi trước) thì bỏ.
          const rawNew = localStorage.getItem(attemptDraftKey);
          const rawLegacy = localStorage.getItem(legacyDraftKey);
          let draft: any = {};
          if (rawNew) {
            draft = JSON.parse(rawNew);
          } else if (rawLegacy) {
            const legacy = JSON.parse(rawLegacy);
            if (legacy && legacy.attemptId === attempt.id) {
              draft = legacy;
              // Migrate sang key mới rồi xóa key cũ.
              localStorage.setItem(attemptDraftKey, rawLegacy);
            }
            localStorage.removeItem(legacyDraftKey);
          }
          if (draft && draft.attemptId && draft.attemptId !== attempt.id) {
            // Draft của lượt khác lọt vào: bỏ, không đè đáp án server.
          } else {
            if (Array.isArray(draft.answers) && draft.answers.length > restoredAnswers.length) restoredAnswers = draft.answers;
            if (Array.isArray(draft.savedQuestionIds)) setSavedQuestionIds(draft.savedQuestionIds);
          }
          // Không phục hồi timeLeft từ draft: đồng hồ duy nhất là deadlineAt của server.
        } catch { /* Ignore a corrupted offline draft and use server state. */ }
        setTimeLeft(initialTime);
        setCheatCount(attempt.cheatWarningCount || 0);
        cheatCountRef.current = attempt.cheatWarningCount || 0;
        setAnswers(restoredAnswers);
        answersRef.current = restoredAnswers;
        setAttemptId(attempt.id);

      } catch (err: any) {
        alert(err.message || 'Lỗi khởi tạo phòng thi! Vui lòng thử lại.');
        navigate('/tests');
      } finally {
        setLoading(false);
      }
    };

    if (testId) initRoom();
  }, [testId, navigate]);

  // --- 2. HỆ THỐNG ANTI-CHEAT ---
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && attemptId) { // Chỉ tính khi đã vào phòng thi thành công
        setCheatCount(prev => prev + 1);
        setShowCheatModal(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [attemptId]);

  // --- 3. NỘP BÀI (idempotent: timer + sync hết giờ + nút nộp cùng gọi) ---
  const handleSubmit = async (autoSubmit = false) => {
    if (!attemptId || submittingRef.current) return;
    submittingRef.current = true;
    setShowSubmitModal(false);
    setSubmitting(true);

    try {
      // Sync cuối (không gửi timeRemaining: server tự tính từ deadlineAt).
      // Sync có thể 409 hết giờ -> vẫn nộp tiếp trong ân hạn 30s của server.
      try {
        await fetchApi(`/tests/attempts/${attemptId}/sync`, {
          method: 'PATCH',
          body: JSON.stringify({
            cheatWarningCount: cheatCountRef.current,
            answers: answersRef.current,
          }),
        });
      } catch (syncErr) {
        console.warn('Sync cuối thất bại, vẫn nộp bài:', syncErr);
      }
      const res = await fetchApi(`/tests/attempts/${attemptId}/submit`, {
        method: 'POST',
        // Nộp đề 200 câu + transaction chấm có thể quá 15s mặc định → nới riêng 60s.
        // BE idempotent (nộp 2 lần trả alreadySubmitted) nên timeout rồi bấm lại vẫn an toàn.
        timeoutMs: 60000,
        body: JSON.stringify({
          answers: answersRef.current,
          // Gửi cả 2 key để khớp sync (cheatWarningCount) lẫn submit (cheatCount) của BE.
          cheatCount: cheatCountRef.current,
          cheatWarningCount: cheatCountRef.current,
        })
      });

      if (res.success || res.status === 'success') {
        if (res.data?.isLate) alert('Bài đã hết giờ nhưng vẫn nộp kịp trong thời gian ân hạn của hệ thống.');
        setShowSubmitModal(false);
        navigate(`/tests/review/${attemptId}`);
        localStorage.removeItem(draftKeyFor(attemptId));
        localStorage.removeItem(legacyDraftKey);
      } else {
        throw new Error(res.message);
      }
    } catch (err: any) {
      const expired = /hết giờ|quá hạn|expired/i.test(err.message || '') || err?.status === 410;
      if (expired || autoSubmit) {
        alert('Bài thi đã hết giờ theo giờ hệ thống. Lượt thi này đã được đóng.');
        navigate('/tests');
        if (attemptId) {
          localStorage.removeItem(draftKeyFor(attemptId));
          localStorage.removeItem(legacyDraftKey);
        }
        return;
      }
      alert(err.message || 'Lỗi trong quá trình nộp bài.');
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // --- 4. ĐỒNG HỒ ĐẾM NGƯỢC (suy ra từ deadlineAt của server) ---
  useEffect(() => {
    if (loading || !attemptId || submitting) return;

    const tick = () => {
      const remaining = Math.max(0, Math.floor((deadlineAtRef.current - (Date.now() - clockSkewRef.current)) / 1000));
      setTimeLeft(remaining);
      // Đề chuẩn: đồng hồ Nghe riêng — hết 45' thì khóa Part 1-4 (vẫn làm tiếp phần Đọc).
      if (testFormat === 'STANDARD' && listeningDeadlineRef.current) {
        const listenLeft = Math.max(0, Math.floor((listeningDeadlineRef.current - (Date.now() - clockSkewRef.current)) / 1000));
        setListeningLeft(listenLeft);
        if (listenLeft <= 0) setListeningLocked(true);
      }
      if (remaining <= 0) void handleSubmit(true); // Hết giờ (giờ server) -> tự động nộp
    };
    tick();
    const timer = setInterval(tick, 1000);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, attemptId, submitting, testFormat]);

  useEffect(() => {
    if (!attemptId || submitting) return;
    // Chỉ lưu đáp án + cheat + saved; KHÔNG lưu timeLeft (giờ do server quản lý).
    try {
      localStorage.setItem(
        draftKeyFor(attemptId),
        JSON.stringify({ attemptId, answers, cheatCount, savedQuestionIds, updatedAt: Date.now() }),
      );
    } catch { /* quota đầy: bỏ qua, server autosave vẫn giữ bài */ }
  }, [answers, cheatCount, savedQuestionIds, attemptId, submitting]);

  useEffect(() => {
    if (!attemptId || submitting) return;

    const saveBeforeExit = () => {
      const token = getAccessToken();
      if (!token) return;
      void fetch(`${API_BASE_URL}/tests/attempts/${attemptId}/sync`, {
        method: 'PATCH',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          cheatWarningCount: cheatCountRef.current,
          answers: answersRef.current,
        }),
      });
    };

    window.addEventListener('beforeunload', saveBeforeExit);
    return () => window.removeEventListener('beforeunload', saveBeforeExit);
  }, [attemptId, submitting]);

  // --- 5. AUTO-SAVE NGẦM (BACKGROUND SYNC) MỖI 30S ---
  useEffect(() => {
    if (loading || !attemptId || submitting) return;

    const syncInterval = setInterval(() => {
      fetchApi(`/tests/attempts/${attemptId}/sync`, {
        method: 'PATCH',
        body: JSON.stringify({
          cheatWarningCount: cheatCountRef.current,
          answers: answersRef.current
        })
      }).then((res) => {
        // Đồng bộ deadline từ server (chống lệch đồng hồ), rồi mới suy giờ hiển thị.
        if (res?.deadlineAt) {
          const ms = new Date(res.deadlineAt).getTime();
          if (Number.isFinite(ms)) deadlineAtRef.current = ms;
        }
        if (res?.listeningLocked) setListeningLocked(true);
        // Server hết giờ hoặc cheat vượt ngưỡng -> nộp ngay, không chờ timer.
        if (res?.forceSubmit) void handleSubmit(true);
        else if (typeof res?.serverRemaining === 'number') {
          const remaining = Math.max(0, res.serverRemaining);
          setTimeLeft(remaining);
          if (remaining <= 0) void handleSubmit(true);
        }
      }).catch((err) => {
        // fetchApi ném Error khi 409: hết giờ -> tự nộp để kịp ân hạn server.
        if (/hết giờ|expired/i.test(err?.message || '')) void handleSubmit(true);
        else console.error('Lỗi Auto-save ngầm:', err); // Silent fail
      });
    }, 30000); // 30 giây

    return () => clearInterval(syncInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, attemptId, submitting]);

  // --- HANDLERS ---
  const handleSelectAnswer = useCallback((questionId: string, option: string) => {
    // Phòng thủ sâu: Part Nghe đã chốt giờ thì bỏ qua chọn mới ngay ở client
    // (kể cả khi radio bị bật lại bằng devtools) để UI không hiện đáp án mà server sẽ loại.
    if (listeningLocked) {
      const target = questions.find((q) => q.id === questionId);
      if (target && target.partNumber >= 1 && target.partNumber <= 4) return;
    }
    setAnswers(prev => {
      const existing = prev.find(a => a.questionId === questionId);
      if (existing) {
        return prev.map(a => a.questionId === questionId ? { ...a, selectedOption: option } : a);
      }
      return [...prev, { questionId, selectedOption: option }];
    });
  }, [listeningLocked, questions]);

  const saveQuestionAsVocabulary = async (question: Question) => {
    if (savedQuestionIds.includes(question.id)) return;
    const word = window.prompt('Nhập từ/cụm từ muốn lưu:', question.questionText.slice(0, 80));
    if (!word) return;
    const meaning = window.prompt('Nhập nghĩa tiếng Việt:');
    if (!meaning) return;
    try {
      await fetchApi('/vocab', { method: 'POST', body: JSON.stringify({ word, meaning }) });
    } catch {
      // Offline: xếp hàng đồng bộ lại khi vào trang Vocab (cùng key).
      try {
        const pending = JSON.parse(localStorage.getItem('toeic-pending-vocab') || '[]');
        localStorage.setItem('toeic-pending-vocab', JSON.stringify([...pending, { word, meaning }]));
      } catch { /* localStorage hỏng/đầy: bỏ qua, vẫn đánh dấu đã lưu */ }
    }
    setSavedQuestionIds((current) => [...current, question.id]);
  };

  const getSelectedOption = useCallback((questionId: string) => {
    return answers.find(a => a.questionId === questionId)?.selectedOption;
  }, [answers]);
  // Tiện ích
  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const scrollToQuestion = (qId: string) => {
    const el = document.getElementById(`question-${qId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // Phụ trách phát audio: trong phòng thi nhiều đoạn audio, play đoạn mới thì dừng các đoạn khác.
  const pauseOtherAudios = (current: HTMLAudioElement) => {
    document.querySelectorAll('audio').forEach((el) => {
      if (el !== current && !el.paused) {
        try {
          el.pause();
        } catch { /* bỏ qua */ }
      }
    });
  };

  // parseOptions strict dùng chung từ lib/options (trả null khi hỏng để báo rõ).
  const parseOptions = parseOptionsStrict;

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center">
        <Loader2 className="w-12 h-12 animate-spin text-primary-600 mb-4" />
        <p className="text-lg font-medium text-slate-600">Đang khởi tạo phòng thi...</p>
      </div>
    );
  }

  return (
    <div ref={roomRef} className="min-h-screen flex flex-col font-sans">
      {/* --- HEADER --- */}
      <header className="bg-[#fffaf3]/95 border-b border-orange-100 sticky top-0 z-40 shadow-sm backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {!focusMode ? (
              <>
                <button 
                  onClick={() => {
                    if(window.confirm('Thoát giờ? Bài làm đã tự lưu, còn giờ thì vô làm tiếp được.')) {
                      navigate('/tests');
                    }
                  }}
                  className="text-slate-500 hover:text-slate-900 transition-colors"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <span className="badge bg-gradient-to-r from-indigo-600 to-violet-600 text-white">Đang thi</span>
                <h1 className="font-semibold text-lg text-slate-900 hidden sm:block">
                  {testInfo?.title || 'Đề thi thử'}
                </h1>
              </>
            ) : (
              <span className="badge text-white text-xs" style={{ background: 'var(--color-primary-600)' }}>
                Đang ở chế độ tập trung
              </span>
            )}
          </div>
          
          <div className="flex items-center gap-3 sm:gap-6">
            {testFormat === 'STANDARD' && (
              <div
                title={listeningLocked ? 'Đã hết 45 phút phần Nghe — đáp án Part 1-4 đã chốt' : 'Phần Nghe (Part 1-4) còn lại — hết giờ sẽ chốt đáp án Nghe, vẫn làm tiếp phần Đọc'}
                className={`flex items-center gap-2 font-mono text-base sm:text-xl font-semibold px-3 sm:px-4 py-1.5 rounded-lg ${listeningLocked || (listeningLeft !== null && listeningLeft < 300) ? 'bg-danger-50 text-danger-600' : 'bg-info-50 text-info-600'}`}
              >
                <Volume2 className="w-5 h-5" />
                {listeningLocked ? 'Nghe: hết giờ' : `Nghe ${formatTime(listeningLeft ?? 45 * 60)}`}
              </div>
            )}
            <div title="Giờ thi do server quản lý — chỉnh đồng hồ máy không kéo dài được giờ làm bài" className={`flex items-center gap-2 font-mono text-xl font-semibold px-4 py-1.5 rounded-lg ${timeLeft < 300 ? 'bg-danger-50 text-danger-600' : 'bg-slate-100 text-slate-700'}`}>
              <Clock className="w-5 h-5" />
              {formatTime(timeLeft)}
            </div>

            <button
              onClick={toggleFocus}
              title={focusMode ? 'Thoát chế độ tập trung' : 'Thi tập trung (toàn màn hình, ẩn bớt giao diện)'}
              className="p-2 text-slate-500 hover:text-primary-600 transition-colors rounded-lg hover:bg-primary-50"
            >
              {focusMode ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
            
            <button 
              onClick={() => setShowSubmitModal(true)}
              disabled={submitting}
              className="btn-primary px-6 py-2"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {submitting ? 'Đang nộp...' : 'Nộp bài'}
            </button>
          </div>
        </div>
      </header>

      {/* --- MAIN LAYOUT --- */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 flex flex-col lg:flex-row gap-8">
        
        {/* CỘT TRÁI: NỘI DUNG THI (70%) */}
        <div className="flex-1 w-full lg:w-[70%] space-y-8 pb-32 lg:pb-0">
          {listeningLocked && (
            <div className="card border-danger-200 bg-danger-50 text-danger-700 text-sm font-medium" role="status">
              Đã hết 45 phút phần Nghe — đáp án Part 1–4 đã được chốt theo giờ hệ thống. Bạn vẫn làm tiếp phần Đọc bình thường.
            </div>
          )}
          {questions.map((q, index) => {
            // Xác định xem câu hỏi này có cần hiển thị Audio hoặc Passage mới không
            const prevQ = questions[index - 1];
            const isNewGroup = !prevQ || prevQ.groupId !== q.groupId;
            const hasMedia = isNewGroup && q.group && (q.group.audioUrl || q.group.passageText || q.group.imageUrl);
            const parsedOptions = parseOptions(q.options);

            return (
              <div key={q.id} className="space-y-6">
                
                {/* Khu vực Nhóm Câu hỏi (Audio / Đoạn văn) */}
                {hasMedia && (
                  <div className="card sticky top-20 z-30">
                    <h4 className="text-sm font-semibold text-primary-600 mb-4 flex items-center gap-2">
                      <FileText className="w-4 h-4" /> Đoạn chung — Part {q.partNumber}
                    </h4>
                    
                    {q.group?.audioUrl && (
                      <div className="mb-4">
                        <audio
                          controls
                          controlsList="nodownload"
                          className="w-full h-12 outline-none"
                          onPlay={(e) => pauseOtherAudios(e.currentTarget)}
                        >
                          <source src={q.group.audioUrl} type="audio/mpeg" />
                          Trình duyệt của bạn không hỗ trợ thẻ audio.
                        </audio>
                      </div>
                    )}

                    {q.group?.imageUrl && (
                      <div className="mb-4 flex justify-center">
                        <img src={q.group.imageUrl} alt="Hình minh họa" className="max-w-full h-auto rounded-lg border border-slate-200" />
                      </div>
                    )}

                    {q.group?.passageText && (
                      <div className="max-w-none text-slate-700 whitespace-pre-wrap font-reading text-lg leading-relaxed bg-slate-50 p-6 rounded-inner border border-slate-100">
                        {q.group.passageText}
                      </div>
                    )}
                  </div>
                )}

                {/* Câu hỏi trắc nghiệm */}
                <div id={`question-${q.id}`} className="card sm:p-8 scroll-mt-24">
                  <div className="flex gap-4">
                    <div className="shrink-0 w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-semibold">
                      {index + 1}
                    </div>
                    <div className="flex-1">
                      <p className="text-lg text-slate-900 font-medium mb-6">
                        {q.questionText}
                      </p>
                      <button type="button" onClick={() => saveQuestionAsVocabulary(q)} disabled={savedQuestionIds.includes(q.id)} className="mb-4 text-xs text-primary-600 disabled:text-success-600">
                        {savedQuestionIds.includes(q.id) ? 'Đã lưu vào từ vựng' : 'Lưu từ/cụm từ'}
                      </button>
                      <div className="space-y-3">
                        {parsedOptions === null && (
                          <p className="text-sm text-danger-600 bg-danger-50 border border-danger-200 rounded-inner p-3" role="alert">
                            Câu hỏi này bị lỗi định dạng đáp án — đáp án của bạn sẽ không được tính. Hãy báo quản trị viên.
                          </p>
                        )}
                        {(parsedOptions ?? []).map((optionText, optIdx) => {
                          // Strict: chỉ nhận prefix "A. "/"(B)"..., không đoán từ chữ đầu
                          // ("Despite..." không phải đáp án A — fallback theo vị trí).
                          const letterMatch = optionText.match(/^\s*\(?([A-D])[\.\):\-]/);
                          const letter = letterMatch ? letterMatch[1] : String.fromCharCode(65 + optIdx);
                          const isSelected = getSelectedOption(q.id) === letter;
                          const lockedQuestion = listeningLocked && q.partNumber >= 1 && q.partNumber <= 4;
                          return (
                            <label
                              key={optIdx}
                              title={lockedQuestion ? 'Đã hết giờ phần Nghe — đáp án câu này đã chốt' : undefined}
                              className={`flex items-center p-4 rounded-xl border-2 transition-all ${
                                lockedQuestion ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                              } ${
                                isSelected
                                  ? 'border-primary-600 bg-primary-50/50'
                                  : 'border-slate-100 hover:border-primary-200 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`question-${q.id}`}
                                className="hidden"
                                checked={isSelected}
                                disabled={lockedQuestion}
                                onChange={() => handleSelectAnswer(q.id, letter)}
                              />
                              <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center mr-4 shrink-0 transition-colors ${
                                isSelected ? 'border-primary-600' : 'border-slate-300'
                              }`}>
                                {isSelected && <div className="w-3 h-3 rounded-full bg-primary-600" />}
                              </div>
                              <span className={`text-base ${isSelected ? 'text-primary-900 font-medium' : 'text-slate-700'}`}>
                                {optionText}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* CỘT PHẢI: BUBBLE SHEET (30% - STICKY, ẩn ở chế độ tập trung) */}
        <div className={`w-full lg:w-[30%] hidden lg:block ${focusMode ? 'lg:hidden' : ''}`}>
          <div className="card sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto">
            <h3 className="font-semibold text-slate-900 mb-4 flex items-center justify-between sticky top-0 bg-white pb-2 z-10 border-b border-slate-100">
              Bảng trả lời
              <span className="text-sm font-medium text-primary-600 bg-primary-50 px-3 py-1 rounded-full">
                {answers.length} / {questions.length}
              </span>
            </h3>
            
            <div className="grid grid-cols-5 gap-3">
              {questions.map((q, index) => {
                const hasAnswer = !!getSelectedOption(q.id);
                return (
                  <button
                    key={q.id}
                    onClick={() => scrollToQuestion(q.id)}
                    title={hasAnswer ? `Đã chọn: ${getSelectedOption(q.id)}` : 'Chưa làm'}
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold transition-all border ${
                      hasAnswer 
                        ? 'bg-primary-600 border-primary-600 text-white shadow-sm shadow-primary-200' 
                        : 'bg-white border-slate-200 text-slate-500 hover:border-primary-400 hover:text-primary-600'
                    }`}
                  >
                    {index + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        
        {/* Mobile Toolbar */}
        <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 p-4 z-40 shadow-[0_-4px_6px_-1px_rgb(0,0,0,0.05)]">
           <div className="flex items-center justify-between max-w-md mx-auto">
             <div className="text-sm font-medium text-slate-600">
               Đã làm: <span className="text-primary-600 font-semibold">{answers.length}/{questions.length}</span>
             </div>
             <button 
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="text-primary-600 font-medium text-sm flex items-center gap-1"
             >
                Trở lên đầu
             </button>
           </div>
        </div>
      </main>

      {/* --- MODAL XÁC NHẬN NỘP BÀI --- */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="card w-full max-w-sm shadow-xl">
            <div className="w-12 h-12 rounded-full bg-primary-50 text-primary-600 flex items-center justify-center mb-4">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-xl font-semibold text-slate-900 mb-2">Nộp bài nhé?</h3>
            <p className="text-slate-500 mb-6">
              Bạn làm được <b>{answers.length}/{questions.length}</b> câu. Nộp luôn hay làm tiếp chút nữa?
            </p>
            <div className="flex gap-3">
              <button 
                onClick={() => setShowSubmitModal(false)}
                disabled={submitting}
                className="btn-secondary flex-1"
              >
                Tiếp tục làm
              </button>
              <button 
                onClick={() => handleSubmit(false)}
                disabled={submitting}
                className="btn-primary flex-1"
              >
                {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
                Nộp bài
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL ANTI-CHEAT --- */}
      {showCheatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-danger-900/40 backdrop-blur-sm">
          <div className="bg-white rounded-card w-full max-w-md shadow-2xl overflow-hidden border border-danger-100">
            <div className="bg-danger-50 p-6 text-center border-b border-danger-100 relative">
               <button 
                 onClick={() => setShowCheatModal(false)}
                 className="absolute top-4 right-4 text-danger-400 hover:text-danger-600 transition-colors"
               >
                 <X className="w-5 h-5" />
               </button>
               <div className="w-16 h-16 rounded-full bg-danger-100 text-danger-600 flex items-center justify-center mx-auto mb-4">
                 <AlertTriangle className="w-8 h-8" />
               </div>
                <h3 className="text-xl font-semibold text-danger-900 mb-1">Nhắc nhẹ một chút</h3>
             </div>
             <div className="p-6">
               <p className="text-slate-600 text-center mb-6">
                 Bạn vừa <b>rời khỏi màn hình làm bài</b>.
                 <br/><br/>
                 Số lần rời màn hình: <span className="font-semibold text-danger-600 text-lg">{cheatCount}</span>
                 <br/><br/>
                 <span className="text-sm">Lần này app bỏ qua. Từ lần thứ 5 app sẽ tự nộp bài, bạn tập trung làm tiếp nhé.</span>
               </p>
              <button 
                onClick={() => setShowCheatModal(false)}
                className="btn-danger w-full py-3"
              >
                 Quay lại làm bài
              </button>
            </div>
          </div>
        </div>
)}
    </div>
  );
}

