// The short story everybody reads for their first video. PURE: no React Native or Expo imports, so Node can import this file directly.
// The film for it is prepared on the Mac and hangs on these very words (studio/kit/first/), so change both or neither.

export const STORY = "Right now, I’m just talking to my phone. No camera. No editing. But watch what happens to my words. They turn into pictures. They find their own music. They even write themselves on the screen. And all I did was talk.";

export const WORDS: string[] = STORY.split(" ");
/** One after the other, for somebody who hears the story instead of seeing it, and for the speech recognition. */
export const SENTENCES: string[] = STORY.match(/[^.]+\./g)!.map((s) => s.trim());

/** How wide a letter is, as a share of the letter size. Measured in San Francisco, medium, and right to a few percent. */
const NARROW = "iljtfrI.,’'";
const WIDE = "mwMW";
export function wordWidth(word: string): number {
  let w = 0;
  for (const ch of word) w += NARROW.includes(ch) ? 0.29 : WIDE.includes(ch) ? 0.81 : /[A-Z]/.test(ch) ? 0.66 : 0.53;
  return w;
}
/** The space between two words and the height of a line, as shares of the letter size. */
export const GAP = 0.23;
export const LINE = 1.22;

/** How many lines the words take at this size. */
export function linesAt(words: string[], size: number, width: number): number {
  let lines = 1;
  let at = 0;
  for (const word of words) {
    const w = wordWidth(word) * size;
    if (at && at + GAP * size + w > width) {
      lines++;
      at = w;
    } else at += (at ? GAP * size : 0) + w;
  }
  return lines;
}

/** The largest letters with which all words fit into this room. Between `min` and `max`, whatever the room says: then it scrolls. */
export function fitWords(words: string[], width: number, height: number, min: number, max: number): number {
  const longest = Math.max(...words.map(wordWidth));
  const top = Math.floor(Math.min(max, width / (longest * 1.04)));
  for (let size = top; size > min; size--) if (linesAt(words, size * 1.03, width) * Math.round(size * LINE) <= height) return size;
  return Math.min(min, top);
}
