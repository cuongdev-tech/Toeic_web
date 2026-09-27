import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPracticeGradeResults } from './practice-grade';

const QUESTIONS = [
  { id: 'q1', correctAnswer: 'B', explanation: 'Vì B đúng.' },
  { id: 'q2', correctAnswer: 'A', explanation: null },
];

describe('buildPracticeGradeResults', () => {
  it('chấm đúng/sai từng câu và trả đáp án + giải thích', () => {
    const out = buildPracticeGradeResults(QUESTIONS, [
      { questionId: 'q1', selectedOption: 'B' },
      { questionId: 'q2', selectedOption: 'C' },
    ]);
    assert.deepEqual(out, [
      { questionId: 'q1', isCorrect: true, correctAnswer: 'B', explanation: 'Vì B đúng.' },
      { questionId: 'q2', isCorrect: false, correctAnswer: 'A', explanation: null },
    ]);
  });

  it('bỏ trống (null) thì sai nhưng vẫn trả đáp án đúng', () => {
    const out = buildPracticeGradeResults(QUESTIONS, [{ questionId: 'q1', selectedOption: null }]);
    assert.equal(out[0].isCorrect, false);
    assert.equal(out[0].correctAnswer, 'B');
  });

  it('câu lạ (đề bị sửa giữa buổi) thì bỏ qua, vẫn chấm câu còn lại', () => {
    const out = buildPracticeGradeResults(QUESTIONS, [
      { questionId: 'ghost', selectedOption: 'A' },
      { questionId: 'q2', selectedOption: 'A' },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].questionId, 'q2');
    assert.equal(out[0].isCorrect, true);
  });
});
