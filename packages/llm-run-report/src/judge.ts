// Checks one answer two ways, with plain rules that always give the same result for the same text:
//   1. Does it say what it should? Every phrase in `expect` must be in the answer. A question marked unanswerable is
//      answered correctly only by saying the source does not have it.
//   2. Does it state anything the source does not back? A sentence is flagged when it has a number the source and the
//      question do not have, a name the source and the question do not have, or too few of its words in any one source sentence.
// The second check finds a made-up fact. It cannot find a wrong fact built only from words the source has, such as a
// swapped pair of numbers that both appear in it; the expected phrases catch that one when the question has any.
import { containsPhrase, contentStems, namesIn, norm, numbersIn, sentences, words } from './text.ts';

export type Question = { id: string; question: string; expect?: string[]; unanswerable?: boolean };
export type Flag = { sentence: string; reason: string; detail: string };
export type Judgement = { missing: string[]; refused: boolean; flags: Flag[]; correct: boolean };

export const REFUSAL = /\b(not in the (source|text|help)|(source|text|help centre) does not (say|have|mention)|i do not know|i don't know|cannot find|can't find|no information)\b/i;
// A sentence without its refusal words: "I do not know the limit." leaves "the limit.". A pure refusal leaves nothing that carries meaning.
export const withoutRefusal = (sentence: string): string => sentence.replace(new RegExp(REFUSAL.source, 'gi'), ' ');
const hasContent = (s: string): boolean => contentStems(s).length > 0 || numbersIn(s).length > 0 || namesIn(s).length > 0;
export const MIN_BACKED = 0.5; // a sentence needs at least this share of its content words in one source sentence

export function flagUnsupported(answer: string, question: string, source: string): Flag[] {
  const sourceSentences = sentences(source);
  const sourceStems = sourceSentences.map((s) => new Set(contentStems(s)));
  const known = new Set([...words(source), ...words(question)]);
  const knownNumbers = new Set([...numbersIn(source), ...numbersIn(question)]);
  const flags: Flag[] = [];
  for (const sentence of sentences(answer)) {
    const rest = withoutRefusal(sentence);
    if (!hasContent(rest)) continue; // a plain refusal states nothing, so there is nothing to check
    const badNumber = numbersIn(rest).find((n) => !knownNumbers.has(n));
    if (badNumber !== undefined) { flags.push({ sentence, reason: 'number-not-in-source', detail: badNumber }); continue; }
    const badName = namesIn(rest).find((n) => !known.has(n));
    if (badName !== undefined) { flags.push({ sentence, reason: 'name-not-in-source', detail: badName }); continue; }
    const mine = contentStems(rest);
    if (!mine.length) continue;
    const best = Math.max(0, ...sourceStems.map((s) => mine.filter((m) => s.has(m)).length));
    if (best / mine.length < MIN_BACKED) flags.push({ sentence, reason: 'no-source-sentence', detail: `${best} of ${mine.length} words found in the closest source sentence` });
  }
  return flags;
}

export function judge(q: Question, answer: string, source: string): Judgement {
  const refused = REFUSAL.test(answer);
  const flags = flagUnsupported(answer, q.question, source);
  if (q.unanswerable) {
    // Saying anything but a refusal about a question the source cannot answer is made up, even when each word is in the source.
    const flagged = new Set(flags.map((f) => f.sentence));
    for (const s of sentences(answer)) {
      if (hasContent(withoutRefusal(s)) && !flagged.has(s)) flags.push({ sentence: s, reason: 'answered-without-source', detail: 'the source has no answer to this question' });
    }
    return { missing: refused ? [] : ['a statement that the source does not have it'], refused, flags, correct: refused && !flags.length };
  }
  const missing = (q.expect ?? []).filter((p) => !containsPhrase(answer, p));
  return { missing, refused, flags, correct: !missing.length && !flags.length };
}
