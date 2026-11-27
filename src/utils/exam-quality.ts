import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { Prisma } from '../generated/prisma/client';
import type { readExam } from '../controllers/test-attempt.controller';
import { validateOptions } from './exam-validation';
import { buildStructureReport, STANDARD_DURATION_MIN } from './toeic-standard';

type Exam = Awaited<ReturnType<typeof readExam>>;
type Issue = { severity: 'error' | 'warning'; label: string; question?: number };
const normalize = (value: string | null | undefined) => (value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

function parseOptions(value: Prisma.JsonValue) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value) as unknown; } catch { return value.split(/\r?\n/).filter(Boolean); }
}

async function playable(url: string | undefined | null) {
  if (!url?.trim()) return false;
  if (!url.startsWith('/')) {
    try { const remote = new URL(url); return ['http:', 'https:'].includes(remote.protocol) && !!remote.hostname; }
    catch { return false; }
  }
  const rule = /^\/(uploads|exam-media)\/(.+)$/.exec(url);
  if (!rule) return false;
  try {
    const root = path.resolve('public', rule[1]);
    const file = path.resolve(root, decodeURIComponent(rule[2].split(/[?#]/, 1)[0]));
    const relative = path.relative(root, file);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false;
    const details = await stat(file);
    return details.isFile() && details.size > 0;
  } catch { return false; }
}

function transcriptText(value: Prisma.JsonValue | undefined) {
  if (!Array.isArray(value) || !value.length) return '';
  let previous = -1;
  const text: string[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.text !== 'string' ||
        !item.text.trim() || typeof item.startTime !== 'number' || typeof item.endTime !== 'number' ||
        !Number.isFinite(item.startTime) || !Number.isFinite(item.endTime) || item.startTime < 0 ||
        item.startTime < previous || item.endTime <= item.startTime) return '';
    previous = item.startTime;
    text.push(item.text);
  }
  return normalize(text.join(' '));
}

type Item = { partNumber: number; questionText: string; options: Prisma.JsonValue;
  group?: { audioUrl?: string | null; imageUrl?: string | null; passageText?: string | null; transcript?: Prisma.JsonValue } | null };

function signatures(q: Item) {
  const options = validateOptions(parseOptions(q.options), q.partNumber);
  const situation = q.partNumber <= 4 ? transcriptText(q.group?.transcript) : normalize(q.group?.passageText);
  return {
    situation,
    question: [q.partNumber, normalize(q.questionText), situation || normalize(q.group?.imageUrl),
      options.ok ? options.options.map(option => normalize(option.text)).sort().join('|') : ''].join('\n'),
  };
}

function phrases(text: string): Set<string> {
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length < 22) return new Set();
  return new Set(words.slice(2).map((word, index) => `${words[index]} ${words[index + 1]} ${word}`));
}

function closelyMatches(candidate: Set<string>, reference: Set<string>) {
  if (!candidate.size || !reference.size || Math.min(candidate.size, reference.size) / Math.max(candidate.size, reference.size) < 0.72) return false;
  let matching = 0;
  for (const phrase of candidate) if (reference.has(phrase)) matching++;
  return matching / (candidate.size + reference.size - matching) >= 0.72;
}

export async function checkExamQuality(exam: Exam, otherQuestions: Item[] = []) {
  const issues: Issue[] = [];
  if (exam.format === 'STANDARD') {
    const counts: Record<number, number> = {};
    for (const q of exam.questions) counts[q.partNumber] = (counts[q.partNumber] ?? 0) + 1;
    const structure = buildStructureReport(counts, exam.format);
    for (const part of structure.parts.filter(part => !part.ok)) {
      issues.push({ severity: 'error', label: `Part ${part.part} có ${part.actual}/${part.expected} câu.` });
    }
    if (exam.duration !== STANDARD_DURATION_MIN) issues.push({ severity: 'error', label: 'Đề chuẩn cần thời lượng 120 phút.' });
  }
  const seen = new Set<string>();
  const seenGroups = new Set<string>();
  const other = otherQuestions.map(signatures);
  const otherItems = new Set(other.map(item => item.question));
  const otherSituations = new Set(other.map(item => item.situation).filter(Boolean));
  const otherPhrases = [...otherSituations].map(phrases).filter(group => group.size);
  const media = new Map<string, Promise<boolean>>();
  const validMedia = (url: string | null | undefined) => {
    const key = url ?? '';
    if (!media.has(key)) media.set(key, playable(url));
    return media.get(key)!;
  };
  const required = exam.format === 'STANDARD' ? 'error' : 'warning';
  const mediaChecks = exam.questions.map(q => Promise.all([validMedia(q.group?.audioUrl), validMedia(q.group?.imageUrl)]));
  const results = await Promise.all(mediaChecks);
  for (const [index, q] of exam.questions.entries()) {
    const question = index + 1;
    const options = validateOptions(parseOptions(q.options), q.partNumber);
    if (!q.questionText.trim() || !options.ok || !options.options.some(option => option.id === q.correctAnswer)) {
      issues.push({ severity: required, question, label: 'Nội dung hoặc phương án đáp án không hợp lệ.' });
    }
    if (options.ok && new Set(options.options.map(option => normalize(option.text))).size !== options.options.length) {
      issues.push({ severity: required, question, label: 'Có lựa chọn trùng nội dung.' });
    }
    const [audioOk, imageOk] = results[index];
    if (q.partNumber <= 4 && !audioOk) issues.push({ severity: required, question, label: 'Thiếu audio hoặc tệp audio local không mở được.' });
    if (q.partNumber === 1 && !imageOk) issues.push({ severity: required, question, label: 'Thiếu ảnh Part 1 hoặc tệp ảnh local không mở được.' });
    if (q.partNumber <= 4 && !transcriptText(q.group?.transcript)) issues.push({ severity: required, question, label: 'Thiếu transcript hoặc mốc transcript không hợp lệ.' });
    if (q.partNumber >= 6 && !q.group?.passageText?.trim()) issues.push({ severity: required, question, label: 'Thiếu đoạn văn đi kèm.' });
    const signature = signatures(q);
    if (seen.has(signature.question)) issues.push({ severity: 'warning', question, label: 'Câu hỏi lặp trong đề.' });
    else if (otherItems.has(signature.question)) issues.push({ severity: 'warning', question, label: 'Câu hỏi trùng với đề khác.' });
    seen.add(signature.question);
    if (signature.situation && !seenGroups.has(signature.situation)) {
      seenGroups.add(signature.situation);
      if (otherSituations.has(signature.situation)) issues.push({ severity: 'warning', question, label: 'Đoạn nghe hoặc đoạn văn trùng với đề khác.' });
      else {
        const current = phrases(signature.situation);
        if (otherPhrases.some(group => closelyMatches(current, group))) {
          issues.push({ severity: 'warning', question, label: 'Tình huống gần giống với một đề khác.' });
        }
      }
    }
  }
  return { errors: issues.filter(issue => issue.severity === 'error').length,
    warnings: issues.filter(issue => issue.severity === 'warning').length, issues };
}
