// A642 Process health check: eight yes, no or sometimes questions. Three or more "no" answers flag the process.
import { asArray, asId, asObject, asText, InputError, onlyKeys, own, parseJson, type Finding } from './validate.ts';

export const QUESTION_COUNT = 8;
export const FLAG_AT = 3;
export type Answer = 'yes' | 'no' | 'sometimes';
export const ANSWERS: readonly Answer[] = ['yes', 'no', 'sometimes'];
export const POINTS: Record<Answer, number> = { yes: 2, sometimes: 1, no: 0 };
export const MAX_SCORE = QUESTION_COUNT * 2;

export interface Question {
  id: string;
  text: string;
  meansIfNo: string;
  nextStep: string;
}
export interface Answers {
  process: string;
  answeredBy: string;
  answers: Map<string, Answer>;
}

export function parseQuestions(text: string, label = 'the questions file'): Question[] {
  const root = asObject(parseJson(text, label), label);
  onlyKeys(root, ['title', 'questions'], label);
  const list = asArray(own(root, 'questions'), `${label}: questions`, 100);
  if (list.length !== QUESTION_COUNT) throw new InputError(`${label} has ${list.length} questions; the health check has exactly ${QUESTION_COUNT}.`);
  const seen = new Set<string>();
  return list.map((q, i): Question => {
    const where = `${label}: question ${i + 1}`;
    const o = asObject(q, where);
    onlyKeys(o, ['id', 'text', 'means_if_no', 'next_step'], where);
    const id = asId(own(o, 'id'), `${where} id`);
    if (seen.has(id)) throw new InputError(`${label}: the question id "${id}" appears twice.`);
    seen.add(id);
    return { id, text: asText(own(o, 'text'), `${where} text`), meansIfNo: asText(own(o, 'means_if_no'), `${where} means_if_no`), nextStep: asText(own(o, 'next_step'), `${where} next_step`) };
  });
}

export function parseAnswers(text: string, questions: readonly Question[], label = 'the answers file'): Answers {
  const root = asObject(parseJson(text, label), label);
  onlyKeys(root, ['process', 'answered_by', 'answers'], label);
  const process = asText(own(root, 'process'), `${label}: process`);
  const answeredBy = asText(own(root, 'answered_by'), `${label}: answered_by`, { required: false });
  const given = asObject(own(root, 'answers'), `${label}: answers`);
  const ids = new Set(questions.map((q) => q.id));
  for (const k of Object.keys(given)) if (!ids.has(k)) throw new InputError(`${label} answers a question "${k}" that is not in the questions file.`);
  const answers = new Map<string, Answer>();
  for (const q of questions) {
    const v = own(given, q.id);
    if (v === undefined) throw new InputError(`${label} has no answer for ${q.id}.`);
    if (typeof v !== 'string' || !(ANSWERS as readonly string[]).includes(v)) throw new InputError(`${label} question ${q.id}: the answer must be yes, no or sometimes.`);
    answers.set(q.id, v as Answer);
  }
  return { process, answeredBy, answers };
}

export interface HealthItem {
  question: Question;
  answer: Answer;
  points: number;
}
export interface HealthResult {
  process: string;
  answeredBy: string;
  items: HealthItem[];
  score: number;
  max: number;
  noCount: number;
  sometimesCount: number;
  flagged: boolean;
  findings: Finding[];
}

export function checkHealth(questions: readonly Question[], a: Answers): HealthResult {
  const items = questions.map((q): HealthItem => {
    const answer = a.answers.get(q.id) as Answer;
    return { question: q, answer, points: POINTS[answer] };
  });
  const noCount = items.filter((i) => i.answer === 'no').length;
  const flagged = noCount >= FLAG_AT;
  const findings: Finding[] = flagged ? [{ rule: 'too-many-no', key: a.process, message: `${a.process} has ${noCount} no answers; ${FLAG_AT} or more flag a process.` }] : [];
  return {
    process: a.process, answeredBy: a.answeredBy, items, score: items.reduce((n, i) => n + i.points, 0), max: MAX_SCORE, noCount,
    sometimesCount: items.filter((i) => i.answer === 'sometimes').length, flagged, findings,
  };
}
