import { createHash } from 'node:crypto';
import { validateOptions } from '../../src/utils/exam-validation';
import type { QDef } from '../add-tests';

const companies = [
  'Alder', 'Bridgewell', 'Cedar Bay', 'Dunmere', 'Elmstead', 'Fairhaven', 'Glenbrook', 'Harbor Peak',
  'Ivydale', 'Juniper', 'Kingswell', 'Lakeshore', 'Meadowgate', 'Northbank', 'Oakridge', 'Parkmont',
  'Quarry Hill', 'Riverstone', 'Silver Creek', 'Thornfield', 'Union Park', 'Vale', 'Westgate', 'Yorkdale',
];
const people = ['Amara', 'Ben', 'Celeste', 'Dev', 'Elena', 'Farah', 'Hugo', 'Iris', 'Jonah', 'Keiko', 'Lars', 'Mina', 'Nadia', 'Oscar', 'Priya', 'Rafael', 'Sara', 'Tariq', 'Uma', 'Victor', 'Wendy', 'Yara', 'Zane'];
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hours = ['8:15 a.m.', '9:30 a.m.', '10:45 a.m.', '11:20 a.m.', '1:10 p.m.', '2:40 p.m.', '3:25 p.m.', '4:35 p.m.'];
const venues = ['the west lobby', 'the courtyard', 'the mezzanine', 'the visitor center', 'the reception desk', 'the side entrance', 'the loading bay', 'the meeting suite'];
const reasons = ['a power inspection', 'floor repairs', 'a supplier delay', 'an unexpected booking', 'scheduled maintenance', 'road resurfacing', 'a network upgrade', 'a staff training session'];
const objects = ['a badge', 'a receipt', 'an order number', 'a registration email', 'a paper ticket', 'a signed form', 'a booking reference', 'a photo ID'];
const contacts = ['the facilities desk', 'the service team', 'the branch manager', 'the reception staff', 'the event coordinator', 'the warehouse supervisor', 'customer support', 'the main office'];

export interface Context {
  organization: string;
  name: string;
  place: string;
  places: string[];
  day: string;
  days: string[];
  time: string;
  times: string[];
  reason: string;
  reasons: string[];
  item: string;
  items: string[];
  contact: string;
  contacts: string[];
  quantity: number;
  fee: number;
  code: string;
}

export function context(exam: number, part: number, index: number): Context {
  const hash = createHash('sha256').update(`series-01/${exam}/${part}/${index}`).digest();
  const pick = (values: string[], position: number) => {
    const start = hash[position] % values.length;
    return [values[start], values[(start + 1) % values.length], values[(start + 3) % values.length], values[(start + 5) % values.length]];
  };
  const places = pick(venues, 0);
  const days = pick(weekdays, 1);
  const times = pick(hours, 2);
  const why = pick(reasons, 3);
  const items = pick(objects, 4);
  const teams = pick(contacts, 5);
  return {
    organization: companies[(exam * 7 + index * 11 + part) % companies.length],
    name: people[(exam * 5 + index * 7 + part) % people.length],
    place: places[0], places, day: days[0], days, time: times[0], times,
    reason: why[0], reasons: why, item: items[0], items, contact: teams[0], contacts: teams,
    quantity: 8 + hash[8] % 32, fee: 8 + hash[9] % 30,
    code: `${String.fromCharCode(65 + hash[10] % 26)}${20 + hash[11] % 79}`,
  };
}

export function question(part: number, prompt: string, options: string[], explanation: string, tag?: string): QDef {
  const [correct, ...distractors] = options;
  const order = createHash('sha256').update(`${prompt}\n${options.join('\n')}`).digest();
  const offset = order[1] % distractors.length;
  const index = order[0] % options.length;
  const shuffled = [...distractors.slice(offset), ...distractors.slice(0, offset)];
  shuffled.splice(index, 0, correct);
  const labels = 'ABCD';
  const formatted = shuffled.map((choice, i) => `${labels[i]}. ${choice}`);
  const checked = validateOptions(formatted, part);
  if (!checked.ok || !prompt || !explanation || options.length !== (part === 2 ? 3 : 4) ||
      new Set(options.map(option => option.toLowerCase())).size !== options.length) {
    throw new Error(`Invalid Part ${part} question: ${prompt}`);
  }
  return { part, text: prompt, options: formatted, correct: labels[index], explanation,
    tags: [tag ?? (part <= 4 ? 'Listening' : 'Reading')], difficulty: 'MEDIUM' };
}

export function numeric(value: number, suffix = '') {
  return [value, value - 2, value + 3, value + 7].map(n => `${n}${suffix}`);
}

export const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface Scenario {
  title: string;
  lines?: string[];
  passage?: string;
  questions: QDef[];
}
