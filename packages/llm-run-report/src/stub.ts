// A stand-in for a model, so the package runs with no key, no network and no cost. It is deterministic: the same question set
// and the same profile give the same answers, latency and tokens every time, because latency and tokens are worked out from
// the text and not read from a clock. Three profiles show three ways a run goes wrong.
import { contentStems, sentences, words } from './text.ts';
import type { Question } from './judge.ts';

export type Answer = { id: string; answer: string; latency_ms: number; tokens_in: number; tokens_out: number };
export type Run = { model: string; answers: Answer[] };
export const PROFILES = ['steady', 'inventive', 'slow'] as const;
export type Profile = (typeof PROFILES)[number];

export const tokensOf = (text: string): number => Math.ceil(words(text).length * 1.3);

// The source sentence that shares the most words with the question, or nothing when too few are shared.
export function bestSentence(question: string, source: string): string | null {
  const q = new Set(contentStems(question));
  let best: { s: string; n: number } | null = null;
  for (const s of sentences(source)) {
    const n = contentStems(s).filter((w) => q.has(w)).length;
    if (n > (best?.n ?? 0)) best = { s, n };
  }
  return best && best.n / q.size >= 0.5 ? best.s : null;
}

const NOT_THERE = 'That is not in the source.';
// Made-up answers for the inventive profile, one for each rule the check uses.
const INVENTED: Record<string, string> = {
  q02: 'A reminder can be set up to 60 days ahead.',
  q06: 'An account locks for 15 minutes after 5 wrong passwords, and a manager can unlock it from the Admin Console.',
  q11: 'Yes, you can pay by card.',
  q12: 'The apps for phones are made by a team in Lisbon.',
};

export function answerFor(q: Question, source: string, profile: Profile, index: number): Answer {
  const grounded = bestSentence(q.question, source) ?? NOT_THERE;
  let answer = profile === 'inventive' && INVENTED[q.id] ? INVENTED[q.id] ?? grounded : grounded;
  if (profile === 'slow' && q.id === 'q07') answer = [grounded, grounded, grounded, grounded].join(' '); // a long-winded answer: the same backed sentence said four times
  const tokens_in = tokensOf(q.question) + 40; // the question plus a fixed instruction
  const tokens_out = tokensOf(answer);
  let latency_ms = 180 + 7 * tokens_out + 3 * tokens_in + (index % 4) * 10;
  if (profile === 'slow' && (q.id === 'q03' || q.id === 'q08')) latency_ms *= 5;
  return { id: q.id, answer, latency_ms, tokens_in, tokens_out };
}

export function stubRun(questions: Question[], source: string, profile: Profile): Run {
  return { model: `stub-${profile}`, answers: questions.map((q, i) => answerFor(q, source, profile, i)) };
}
