import type { ExamSection } from '../generated/prisma/client';

export function parseExamSection(value: unknown): ExamSection | null {
  if (value === undefined || value === 'FULL') return 'FULL';
  return value === 'LISTENING' || value === 'READING' ? value : null;
}

export function partInSection(part: number, section: ExamSection): boolean {
  return section === 'FULL' || (section === 'LISTENING' ? part <= 4 : part >= 5);
}
