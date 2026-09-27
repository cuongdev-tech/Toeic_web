import { useCallback, useRef, useState } from 'react';
import { fetchApi } from './api';

/**
 * Chấm luyện tập phía server (POST /tests/practice/grade).
 * GET /practice không còn trả đáp án nên mọi màn luyện (Part/Nghe/Quiz/Mini/Daily/
 * Placement) chấm qua đây: đáp án + giải thích chỉ lộ sau khi học viên đã trả lời.
 */

export interface PracticeGrade {
  isCorrect: boolean;
  correctAnswer: string;
  explanation: string | null;
  /** Đáp án đã nộp để ra kết quả này (đối chiếu khi đếm điểm). */
  picked: string;
}

// Cache theo câu + đáp án đã nộp: cùng câu trả lời lại y hệt thì khỏi gọi server.
const cache = new Map<string, { isCorrect: boolean; correctAnswer: string; explanation: string | null }>();
// Single-flight: cùng câu+đáp án đang chấm thì các caller chờ chung 1 request.
const inflight = new Map<string, Promise<{ isCorrect: boolean; correctAnswer: string; explanation: string | null }>>();

export async function gradePracticeAnswer(
  questionId: string,
  selectedOption: string,
): Promise<{ isCorrect: boolean; correctAnswer: string; explanation: string | null }> {
  const key = `${questionId}:${selectedOption}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const ongoing = inflight.get(key);
  if (ongoing) return ongoing;
  const task = (async () => {
    try {
      const res = await fetchApi('/tests/practice/grade', {
        method: 'POST',
        body: JSON.stringify({ answers: [{ questionId, selectedOption }] }),
      });
      const r = res.data?.results?.[0] ?? res.results?.[0];
      if (!r || typeof r.correctAnswer !== 'string') throw new Error('Không chấm được câu này.');
      const out = { isCorrect: !!r.isCorrect, correctAnswer: r.correctAnswer, explanation: r.explanation ?? null };
      cache.set(key, out);
      return out;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}

/** State chấm cho 1 buổi luyện: grades theo questionId + cờ đang chấm + lỗi từng câu. */
export function usePracticeGrades() {
  const [grades, setGrades] = useState<Record<string, PracticeGrade>>({});
  const [gradingIds, setGradingIds] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pendingRef = useRef(0);
  // Mỗi reset tăng 1 thế hệ: response của run cũ về trễ thì bỏ, không ghi đè run mới.
  const genRef = useRef(0);

  const grade = useCallback(async (questionId: string, letter: string): Promise<void> => {
    const gen = genRef.current;
    pendingRef.current += 1;
    setGradingIds((p) => ({ ...p, [questionId]: true }));
    setErrors((p) => {
      if (!p[questionId]) return p;
      const next = { ...p };
      delete next[questionId];
      return next;
    });
    try {
      const g = await gradePracticeAnswer(questionId, letter);
      if (genRef.current !== gen) return;
      setGrades((p) => ({ ...p, [questionId]: { ...g, picked: letter } }));
    } catch (e: any) {
      if (genRef.current !== gen) return;
      setErrors((p) => ({ ...p, [questionId]: e?.message || 'Không chấm được, bấm thử lại.' }));
      throw e;
    } finally {
      // Kẹp >= 0: reset() giữa chuyến bay đã đưa về 0, request cũ về trễ không được kéo âm.
      pendingRef.current = Math.max(0, pendingRef.current - 1);
      if (genRef.current !== gen) return;
      setGradingIds((p) => {
        const next = { ...p };
        delete next[questionId];
        return next;
      });
    }
  }, []);

  /** Chờ các request chấm đang bay xong (tối đa timeoutMs) để bấm "Xong" không mất điểm oan. */
  const waitForSettled = useCallback(async (timeoutMs = 5000): Promise<void> => {
    const start = Date.now();
    while (pendingRef.current > 0 && Date.now() - start < timeoutMs) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }, []);

  const reset = useCallback(() => {
    // Đổi bộ mới giữa lúc request cũ đang bay: tăng thế hệ để response cũ về trễ
    // thì bỏ (không ghi đè run mới), reset chờ + xóa grades cũ.
    genRef.current += 1;
    pendingRef.current = 0;
    setGrades({});
    setGradingIds({});
    setErrors({});
  }, []);

  /** Số câu đúng trong danh sách (chỉ tính câu đã chấm xong và khớp đáp án đang chọn). */
  const countCorrect = useCallback(
    (questions: Array<{ id: string }>, picks: Record<string, string>): number =>
      questions.filter((q) => {
        const g = grades[q.id];
        return !!g && g.isCorrect && g.picked === picks[q.id];
      }).length,
    [grades],
  );

  return { grades, gradingIds, errors, grade, reset, countCorrect, waitForSettled };
}
