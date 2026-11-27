import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { QDef, TestDef } from '../add-tests';
import { STANDARD_PART_COUNTS } from '../../src/utils/toeic-standard';
import { validateOptions } from '../../src/utils/exam-validation';

const base = '/exam-media/mock-01';
const letters = 'ABCD';
const source = (file: string) => readFileSync(join(__dirname, file), 'utf8').trim();
const rows = (raw: string) => raw.trim().split(/\r?\n/).filter(Boolean).map(row => row.split('|').map(field => field.trim()));

export function loadFullMock(withMedia = true) {
  const cues: { file: string; lines: string[]; pause: number }[] = [];
  const groups: TestDef['groups'] = [];
  const solo: QDef[] = [];
  const counts: Record<number, number> = {};
  const timing = withMedia ? JSON.parse(readFileSync(join(__dirname, 'timing.json'), 'utf8')) : {};
  const answer = (part: number, fields: string[]): QDef => {
    const [prompt, correct, ...rest] = fields;
    const explanation = rest.pop();
    counts[part] = (counts[part] ?? 0) + 1;
    const order = createHash('sha256').update(`${part}|${prompt}|${correct}`).digest();
    const index = order[0] % (rest.length + 1);
    const offset = order[1] % rest.length;
    const distractors = [...rest.slice(offset), ...rest.slice(0, offset)];
    const ordered = [...distractors.slice(0, index), correct, ...distractors.slice(index)];
    const formatted = ordered.map((text, position) => `${letters[position]}. ${text}`);
    const checked = validateOptions(formatted, part);
    if (!prompt || !explanation || !checked.ok || ordered.length !== (part === 2 ? 3 : 4) || new Set(ordered).size !== ordered.length) {
      throw new Error(`Invalid Part ${part} question ${counts[part]}: ${prompt}`);
    }
    return {
      part, text: prompt, options: formatted, correct: letters[index],
      explanation, tags: [part <= 4 ? 'Listening' : part === 5 ? 'Grammar' : 'Reading'], difficulty: 'MEDIUM',
    };
  };
  function listening(part: number, file: string, title: string, lines: string[], questions: QDef[], image?: string, passage?: string) {
    cues.push({ file, lines, pause: part <= 2 ? 0.85 : 0.5 });
    const transcript = timing[file];
    if (withMedia && (!Array.isArray(transcript) || transcript.length !== lines.length ||
        transcript.some((segment, index) => segment.text !== lines[index] || segment.endTime <= segment.startTime))) {
      throw new Error(`Invalid transcript for ${file}`);
    }
    const audioUrl = `${base}/${file}.mp3`;
    if (withMedia) {
      for (const url of [audioUrl, image]) {
        if (url && statSync(join(__dirname, '..', '..', 'public', url.slice(1))).size < 512) {
          throw new Error(`Invalid media for ${file}: ${url}`);
        }
      }
    }
    groups.push({ part, title, transcript, audioUrl, imageUrl: image, passage, questions });
  }
  for (const [index, row] of rows(source('photos.txt')).entries()) {
    const number = index + 1;
    const q = answer(1, ['Which statement best describes the photograph?', ...row]);
    listening(1, `photo-${number}`, `Photograph ${number}`, q.options, [q], `${base}/photo-${number}.jpg`);
  }
  for (const [index, row] of rows(source('responses.txt')).entries()) {
    const number = index + 1;
    const q = answer(2, row);
    listening(2, `response-${number}`, `Short response ${number}`, [q.text, ...q.options], [q]);
  }
  for (const part of [3, 4, 6, 7]) {
    for (const [index, block] of source(`part-${part}.txt`).split(/^%%\s*$/m).entries()) {
      const [heading, body, rawQuestions] = block.trim().split(/^--\s*$/m).map(section => section.trim());
      const [title, graphic] = heading.split(/^\+\+\s*$/m).map(section => section.trim());
      const questions = rows(rawQuestions).map(row => answer(part, row));
      if (part <= 4) {
        listening(part, `part-${part}-${index + 1}`, title,
          [...body.split(/\r?\n/).filter(Boolean), ...questions.map(q => q.text)], questions, undefined, graphic);
      } else groups.push({ part, title, passage: body, questions });
    }
  }
  solo.push(...rows(source('part-5.txt')).map(row => answer(5, row)));
  for (const [part, expected] of Object.entries(STANDARD_PART_COUNTS)) {
    if (counts[Number(part)] !== expected) throw new Error(`Part ${part} has ${counts[Number(part)]} questions; expected ${expected}`);
  }
  const definition: TestDef = {
    id: 'toeic-full-mock-01',
    data: { title: 'Thi thử TOEIC 01 | Listening & Reading 200 câu', description: 'Đề mô phỏng tự soạn. Listening 100 câu với ảnh và audio tổng hợp. Reading 100 câu. Có giải thích tiếng Việt.', duration: 120 },
    format: 'STANDARD', solo, groups,
  };
  return { definition, cues };
}
