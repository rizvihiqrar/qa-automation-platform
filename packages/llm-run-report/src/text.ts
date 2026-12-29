// Plain text helpers shared by the checks. No clock, no randomness: the same text always gives the same answer.

const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'can', 'could', 'do', 'does', 'did', 'how', 'what', 'who', 'when', 'where', 'which', 'there', 'by', 'of', 'on', 'in', 'to', 'up', 'i', 'it', 'its', 'with', 'for', 'and', 'or', 'at', 'as', 'that', 'this', 'they', 'them', 'you', 'your', 'from', 'have', 'has', 'will', 'then', 'also', 'so', 'if', 'but']);
const NUMBER_WORDS = new Set(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'twenty', 'thirty', 'fifty', 'hundred', 'thousand']);

// Lower-case words made of letters and digits. An apostrophe inside a word stays out ("person's" is "person", "s").
export function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// A crude word stem: one common ending comes off, so "locked", "locks" and "lock" compare equal.
export function stem(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 4 || /^\d/.test(w)) return w;
  return w.replace(/(ing|ed|es|s|e)$/, '');
}

// The stems of the words that carry meaning: stop words and one-letter words are dropped, numbers are kept.
export function contentStems(text: string): string[] {
  return words(text).filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w))).map(stem);
}

// A text as sentences. A full stop between two digits ("3.5") is not a sentence end.
export function sentences(text: string): string[] {
  // A blank line and a list item each start a new sentence, so a list of facts is never merged into one long sentence.
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n')
    .replace(/\n(?=\s*\n|\s*(?:[-*+]|\d+[.)])\s)/g, '\n\n')
    .split(/\n\s*\n/)
    .map((block) => block.replace(/\n/g, ' '))
    .map((block) => block.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''))
    .flatMap((block) => block.split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/))
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// Numbers an answer states: digit strings such as 30 or 3.5, and number words such as one or twelve.
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const w of text.toLowerCase().match(/\d+(?:\.\d+)?|[\p{L}]+/gu) ?? []) {
    if (/^\d/.test(w) || NUMBER_WORDS.has(w)) out.push(w);
  }
  return out;
}

// Capitalised words that are not the first word of a sentence: names of things ("Admin Console", "Visa").
export function namesIn(sentence: string): string[] {
  const parts = sentence.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 1; i < parts.length; i += 1) {
    const w = (parts[i] ?? '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (/^\p{Lu}[\p{L}\p{N}]*$/u.test(w) && w !== 'I' && !/^\p{Lu}+$/u.test(w)) out.push(w.toLowerCase());
  }
  return out;
}

// Makes a phrase comparable: lower case, one space between words, no punctuation at the ends.
export function norm(text: string): string {
  return words(text).join(' ');
}

export function containsPhrase(text: string, phrase: string): boolean {
  return ` ${norm(text)} `.includes(` ${norm(phrase)} `);
}
