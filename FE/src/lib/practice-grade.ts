import { useCallback, useRef, useState } from 'react';
import { fetchApi, getStoredUserRaw } from './api';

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
  receipt?: string;
}

const practiceTickets = new Map<string, string>();
const practiceReceipts = new Map<string, { option: string; receipt: string }>();
let account = '';

function getPracticeTickets() {
  let current = '';
  try { current = JSON.parse(getStoredUserRaw() || 'null')?.id ?? ''; } catch { /* Invalid cached profile. */ }
  if (current !== account) {
    practiceTickets.clear();
    practiceReceipts.clear();
    account = current;
  }
  return practiceTickets;
}

export async function fetchPracticeSet(endpoint: string) {
  const tickets = getPracticeTickets();
  const owner = account;
  const response = await fetchApi(endpoint);
  if (owner !== account || typeof response.data?.practiceTicket !== 'string') return response;
  for (const { id } of response.data.questions ?? []) tickets.set(id, response.data.practiceTicket);
  while (tickets.size > 1000) tickets.delete(tickets.keys().next().value!);
  return response;
}

export function practiceTicketFor(id: string): string | undefined {
  return getPracticeTickets().get(id);
}

export function restorePracticeTickets(bundles: { questionIds: string[]; token: string }[]) {
  const tickets = getPracticeTickets();
  for (const { questionIds, token } of bundles) {
    for (const id of questionIds) tickets.set(id, token);
  }
}

export function receiptsFor(picks: Record<string, string>): string[] {
  getPracticeTickets();
  return Object.entries(picks).flatMap(([id, option]) => {
    const result = practiceReceipts.get(id);
    return result?.option === option ? [result.receipt] : [];
  });
}

export async function gradePracticeAnswer(
  questionId: string,
  selectedOption: string,
): Promise<Omit<PracticeGrade, 'picked'>> {
  const practiceTicket = getPracticeTickets().get(questionId);
  const owner = account;
  const res = await fetchApi('/tests/practice/grade', {
    method: 'POST',
    body: JSON.stringify({ practiceTicket, answers: [{ questionId, selectedOption }] }),
  });
  const result = res.data?.results?.[0];
  if (!result || typeof result.correctAnswer !== 'string') throw new Error('Không chấm được câu này.');
  if (owner === account && typeof result.receipt === 'string') {
    practiceReceipts.set(questionId, { option: selectedOption, receipt: result.receipt });
    while (practiceReceipts.size > 1000) practiceReceipts.delete(practiceReceipts.keys().next().value!);
  }
  return { isCorrect: !!result.isCorrect, correctAnswer: result.correctAnswer, explanation: result.explanation ?? null,
    receipt: typeof result.receipt === 'string' ? result.receipt : undefined };
}

/** State chấm cho 1 buổi luyện: grades theo questionId + cờ đang chấm + lỗi từng câu. */
export function usePracticeGrades() {
  const [grades, setGrades] = useState<Record<string, PracticeGrade>>({});
  const gradesRef = useRef<Record<string, PracticeGrade>>({});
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
      gradesRef.current = { ...gradesRef.current, [questionId]: { ...g, picked: letter } };
      setGrades(gradesRef.current);
    } catch (e: any) {
      if (genRef.current !== gen) return;
      setErrors((p) => ({ ...p, [questionId]: e?.message || 'Không chấm được, bấm thử lại.' }));
      throw e;
    } finally {
      // Kẹp >= 0: reset() giữa chuyến bay đã đưa về 0, request cũ về trễ không được kéo âm.
      if (genRef.current !== gen) return;
      pendingRef.current = Math.max(0, pendingRef.current - 1);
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

  const reset = useCallback((initial: Record<string, PracticeGrade> = {}) => {
    // Đổi bộ mới giữa lúc request cũ đang bay: tăng thế hệ để response cũ về trễ
    // thì bỏ (không ghi đè run mới), reset chờ + xóa grades cũ.
    genRef.current += 1;
    pendingRef.current = 0;
    gradesRef.current = initial;
    setGrades(initial);
    setGradingIds({});
    setErrors({});
  }, []);

  /** Số câu đúng trong danh sách (chỉ tính câu đã chấm xong và khớp đáp án đang chọn). */
  const countCorrect = useCallback(
    (questions: Array<{ id: string }>, picks: Record<string, string>): number =>
      questions.filter((q) => {
        const g = gradesRef.current[q.id];
        return !!g && g.isCorrect && g.picked === picks[q.id];
      }).length,
    [],
  );

  return { grades, gradesRef, gradingIds, errors, grade, reset, countCorrect, waitForSettled };
}
