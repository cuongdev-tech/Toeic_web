/**
 * Chấm đáp án luyện tập phía server (pure, dễ test).
 * Chỉ chấm những câu hỏi tìm thấy trong kho; câu lạ bị bỏ qua để
 * đề bị admin sửa giữa buổi luyện không làm hỏng cả lượt chấm.
 */
import { normalizeOption } from './exam-validation';

export interface GradeableQuestion {
  id: string;
  correctAnswer: string;
  explanation: string | null;
}

export interface PracticeAnswerInput {
  questionId: string;
  selectedOption: string | null;
}

export interface PracticeGradeResult {
  questionId: string;
  isCorrect: boolean;
  correctAnswer: string;
  explanation: string | null;
}

export function buildPracticeGradeResults(
  questions: GradeableQuestion[],
  answers: PracticeAnswerInput[],
): PracticeGradeResult[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const out: PracticeGradeResult[] = [];
  for (const ans of answers) {
    const q = byId.get(ans.questionId);
    if (!q) continue;
    // Chuẩn hóa lại trong này để hàm đúng dù caller quên (controller đã normalize trước).
    const picked = normalizeOption(ans.selectedOption);
    out.push({
      questionId: q.id,
      isCorrect: picked !== null && picked === q.correctAnswer,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
    });
  }
  return out;
}
