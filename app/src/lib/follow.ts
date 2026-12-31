// Finds the place in the story while somebody reads it out loud. PURE: no React Native or Expo imports, so Node can import this file directly.
//
// Two things say where they are. The speech recognition says which words it heard: exact, but half a second late, sometimes wrong,
// and usually not there at all, because the first reading only asks for the microphone. The loudness says whether somebody is speaking right
// now. So the place moves along at the speed of reading while there is a voice, and the recognition keeps it from running ahead and pulls it on.
// Without one the breaths between the sentences do that. What is shown never goes back.

/** What was read, as far as anybody can tell. unsure: there was a voice, but no word was recognised, so nobody knows. nothing: hardly even a voice. */
export type Verdict = "story" | "part" | "other" | "unsure" | "nothing";

export interface Follower {
  /** How loud it is, 0 to 1, and when, in seconds. Has to come all the time, also in silence. */
  level(value: number, at: number): void;
  /** Everything the recognition has heard so far. It may correct itself, and begin anew after a silence. */
  heard(text: string, at: number): void;
  /** Words that are said, with a share of the one that is being said. Never gets smaller. */
  place(): number;
  /** The word that is being said, or how many there are when all of them are. */
  now(): number;
  /** Seconds since the last bit of voice, or since a word was understood that was too soft to stand out. Infinity before the first. */
  quiet(): number;
  /** The last word was said, and it has been quiet for about a second. */
  done(): boolean;
  verdict(): Verdict;
  /** The words of the story that were recognised, and all words that were, as shares of the story. Both 0 without a recognition. */
  heardOf(): { story: number; all: number };
}

// ---------------------------------------------------------------------------
// Words that sound alike
// ---------------------------------------------------------------------------

/** "Right now, I’m" → right, now, im */
export const tokens = (text: string): string[] =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f'’‘`]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
export const plain = (word: string): string => tokens(word).join("");

/** What a recognition writes when it means the other one. */
const ALIKE = [
  ["right", "write", "rite", "wright", "ride"],
  ["write", "right", "rite", "ride", "white"],
  ["now", "know"],
  ["no", "know", "nah"],
  ["im", "iam", "am", "um"],
  ["just", "jus", "gist"],
  ["to", "too", "two", "2"],
  ["phone", "foam", "form"],
  ["but", "bud", "butt", "put"],
  ["what", "watt"],
  ["watch", "what", "wash"],
  ["my", "mine", "me"],
  ["words", "word", "worlds", "wards"],
  ["they", "theyre", "there", "day"],
  ["their", "there", "theyre"],
  ["turn", "turned", "turns", "term"],
  ["into", "onto"],
  ["find", "fine", "found", "fined"],
  ["own", "home", "one"],
  ["on", "own"],
  ["even", "evening"],
  ["and", "an", "end"],
  ["all", "old", "awl"],
  ["i", "eye"],
  ["did", "do"],
  ["was", "wars"],
  ["talk", "talked", "talking", "top", "took"],
];
const alike = new Set(ALIKE.flatMap(([word, ...others]) => others.map((o) => `${o} ${word}`)));

/** Words that are everywhere say little about the place. */
const COMMON = new Set("a all and but did i im in into is it my no now of on own the their they to was what".split(" "));
const weightOf = (word: string): number => (COMMON.has(word) ? 0.5 : 1);

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

const known = new Map<string, number>();
/** 1 the same word, 0 another one. */
export function likeness(heard: string, word: string): number {
  if (heard === word) return 1;
  const key = `${heard} ${word}`;
  if (alike.has(key)) return 0.85;
  if (Math.min(heard.length, word.length) < 4) return 0;
  let v = known.get(key);
  if (v === undefined) {
    const share = 1 - distance(heard, word) / Math.max(heard.length, word.length);
    v = share >= 0.6 ? share * 0.9 : 0;
    if (known.size > 5000) known.clear();
    known.set(key, v);
  }
  return v;
}

/** Two words written as one, or the other way round. Nearly as long as the other side, or a lone "talking" would also be "talking to". */
const joined = (heard: string, word: string): number => (Math.abs(heard.length - word.length) <= 1 ? likeness(heard, word) : 0);

// ---------------------------------------------------------------------------
// Where in the story what was heard ends
// ---------------------------------------------------------------------------

/** A word too many: a stumble, a repeat, an "um". */
const EXTRA = 0.2;
/** Another word in its place. */
const WRONG = 0.35;
/** Words of the story that were left out: the first one of them, and each one after it. So one common word never carries it far. */
const LEFT_OUT = 0.75;
const AND_ANOTHER = 0.2;
const NEVER = -1e9;

/**
 * Lays what was heard next to the story, as well as it fits: `end` is how many words of the story are over then, `said` are the ones
 * that were really heard. It may begin anywhere from `from` to `to`.
 */
export function lay(heard: string[], story: string[], from: number, to: number): { end: number; said: number[] } {
  const n = story.length;
  const m = heard.length;
  // best: after a word that was heard. gap: after words that were left out. The steps back are kept to find the way again.
  const best: number[][] = [];
  const gap: number[][] = [];
  const back: ([number, number, "best" | "gap", number] | null)[][] = [];
  const gapFrom: number[][] = [];
  for (let i = 0; i <= m; i++) {
    best.push(new Array<number>(n + 1).fill(NEVER));
    gap.push(new Array<number>(n + 1).fill(NEVER));
    back.push(new Array<[number, number, "best" | "gap", number] | null>(n + 1).fill(null));
    gapFrom.push(new Array<number>(n + 1).fill(-1));
    for (let j = 0; j <= n; j++) {
      if (!i) {
        if (j >= from && j <= to) best[0]![j] = 0;
      } else {
        const word = heard[i - 1]!;
        let top = best[i - 1]![j]! - EXTRA;
        let way: [number, number, "best" | "gap", number] | null = [i - 1, j, "best", 0];
        const step = (di: number, dj: number, gain: number, said: number) => {
          if (gain === 0 || i < di || j < dj) return;
          for (const kind of ["best", "gap"] as const) {
            const v = (kind === "best" ? best : gap)[i - di]![j - dj]! + gain;
            if (v > top) {
              top = v;
              way = [i - di, j - dj, kind, said];
            }
          }
        };
        if (j) {
          const like = likeness(word, story[j - 1]!);
          step(1, 1, like ? like * weightOf(story[j - 1]!) : -WRONG, like ? 1 : 0);
          // "every one" for everyone, "I am" for I'm.
          if (i > 1) step(2, 1, joined(heard[i - 2]! + word, story[j - 1]!) * weightOf(story[j - 1]!), 1);
          // "rightnow" for right now.
          if (j > 1) step(1, 2, joined(word, story[j - 2]! + story[j - 1]!) * (weightOf(story[j - 2]!) + weightOf(story[j - 1]!)), 2);
        }
        if (top > NEVER / 2) {
          best[i]![j] = top;
          back[i]![j] = way;
        }
      }
      if (j) {
        const open = best[i]![j - 1]! - LEFT_OUT;
        const on = gap[i]![j - 1]! - AND_ANOTHER;
        gap[i]![j] = Math.max(open, on);
        gapFrom[i]![j] = open >= on ? j - 1 : gapFrom[i]![j - 1]!;
      }
    }
  }
  let end = from;
  for (let j = from; j <= n; j++) if (best[m]![j]! > best[m]![end]! + 1e-9) end = j;
  const said: number[] = [];
  let [i, j, kind] = [m, end, "best" as "best" | "gap"];
  while (i > 0) {
    if (kind === "gap") {
      j = gapFrom[i]![j]!;
      kind = "best";
      continue;
    }
    const way = back[i]![j];
    if (!way) break;
    for (let k = 1; k <= way[3]; k++) said.push(j - k);
    [i, j, kind] = way;
  }
  return { end: said.length ? Math.max(...said) + 1 : from, said };
}

// ---------------------------------------------------------------------------
// The follower
// ---------------------------------------------------------------------------

/** Seconds between a word and the moment the recognition writes it. */
const LATE = 0.4;
/** How far the place may run ahead of the last word that was recognised, in seconds of reading. A little more than it is late. */
const AHEAD = 0.75;
/** Words a second when it catches up. Quick, but the eye can still see where it goes. */
const CATCH_UP = 14;
/** The recognition counts as gone when it says nothing during this many seconds of voice. */
const DEAF = 3;
/** Between two bits of voice inside a sentence. */
const BREATH = 0.14;
/** Just before the end of a word or a sentence: it is still being said. */
const NEARLY = 0.05;

// Without a recognition nobody says where they are. But people breathe between two sentences, and the sentences are not equally long.
// So every way in which the breaths so far can lie in the story is kept, and the one that needs the steadiest reader wins.
/** One of those ways. */
interface Way {
  /** Words that are over at the last breath that was the end of a sentence, and how long they have spoken since. */
  place: number;
  since: number;
  /** The logarithm of their speed in each sentence, summed up: the more it changes from one to the next, the less likely this way is. */
  weight: number;
  sum: number;
  squares: number;
  cost: number;
}
/** They go on over the end of a sentence without a breath. */
const RAN_ON = 1.2;
/** They breathe at a comma. */
const AT_COMMA = 0.4;
/** They stop in the middle of a sentence. */
const STUCK = 2;
const WAYS = 80;

/** `story`: the words as they are written, one after the other. */
export function follow(story: string[]): Follower {
  const words = story.map(plain);
  const n = words.length;
  /** When each word begins, in seconds of reading at an ordinary speed: a little for every word and a little for every letter. */
  const begins = [0];
  for (const w of words) begins.push(begins[begins.length - 1]! + 0.13 + 0.046 * w.length);
  /** Where people breathe: how many words are over then. */
  const stops = story.flatMap((w, k) => (/[.,!?]$/.test(w) ? [k + 1] : []));
  const sentences = stops.filter((s) => !story[s - 1]!.endsWith(","));
  const secondsAt = (place: number) => {
    const k = Math.min(n - 1, Math.floor(place));
    return begins[k]! + (place - k) * (begins[k + 1]! - begins[k]!);
  };
  const placeAt = (seconds: number) => {
    let k = 0;
    while (k < n - 1 && begins[k + 1]! <= seconds) k++;
    return Math.min(n, k + (seconds - begins[k]!) / (begins[k + 1]! - begins[k]!));
  };

  let clock = 0;
  // The voice, against the noise around it: people who speak are quiet for a moment every second or so, a fan or a street never is.
  let lately: { value: number; at: number; voiced: number }[] = [];
  let floor = Infinity;
  let peak = 0.45;
  let begun = false;
  let voicedAt = -Infinity;
  /** Seconds with a voice in them. */
  let voiced = 0;
  let paused = true;

  /** The last place we know of, and how much voice there had been then. From there on it is reckoned with the speed of reading. */
  interface Mark {
    place: number;
    voiced: number;
  }
  /** The last word that was recognised, and their speed until then, against an ordinary one. */
  let mark: Mark = { place: 0, voiced: 0 };
  let pace = 1;

  /** The same by the voice alone: the last breath. It is kept up to date all the time, or the two couldn't take over from each other. */
  let rest: Mark = mark;
  let ways: Way[] = [];
  /** That breath was the end of the story, and nothing else fits as well. */
  let certain = false;
  /** What is known about their speed before the first breath, and how sure that is. */
  let before = { speed: 0, weight: 8 };
  const speedOf = (w: Way) => (w.sum + before.weight * before.speed) / (w.weight + before.weight);
  const against = (w: Way) => w.cost + w.squares + before.weight * before.speed ** 2 - (w.weight + before.weight) * speedOf(w) ** 2;
  const speed = () => Math.min(2.2, Math.max(0.45, Math.exp(speedOf(ways[0]!))));
  const startAt = (from: Mark, weight: number) => {
    rest = from;
    before = { speed: Math.log(pace), weight };
    ways = [{ place: from.place, since: 0, weight: 0, sum: 0, squares: 0, cost: 0 }];
    certain = false;
  };
  startAt(mark, 8);
  /** What is shown. Only ever goes on. */
  let shown = 0;

  /** Words that are over according to the recognition. */
  let sure = 0;
  let newest: string[] = [];
  let newsAt = -Infinity;
  let newsVoiced = -Infinity;
  /** Where the text that is coming in now may have begun. */
  let from = 0;
  let to = 0;
  const saidBefore = new Set<number>();
  let saidNow: number[] = [];
  let heardBefore = 0;

  const listening = () => voiced - newsVoiced < DEAF;
  const quiet = () => clock - voicedAt;
  const learn = (seconds: number, during: number, share: number) => {
    if (during > 0.5) pace += (Math.min(1.9, Math.max(0.5, seconds / during)) - pace) * share;
  };

  /** Where the recognition says they are. */
  const wordAt = () => {
    const free = placeAt(secondsAt(mark.place) + (voiced - mark.voiced) * pace);
    const next = stops.find((s) => s > sure) ?? n;
    return Math.min(Math.max(free, sure), placeAt(secondsAt(sure) + AHEAD * pace), next - NEARLY);
  };
  /** Where the voice alone has got to. */
  const voiceAt = () => {
    const since = (voiced - rest.voiced) * speed();
    const free = placeAt(secondsAt(rest.place) + since);
    // They haven't breathed yet, so most likely this sentence isn't over: somebody who reads slowly gets a little time before it goes on.
    for (const s of sentences) {
      if (s <= rest.place || s > free) continue;
      const long = secondsAt(s) - secondsAt(rest.place);
      if (since - long < Math.min(0.7 * speed(), long * 0.35)) return s - NEARLY;
    }
    return free;
  };

  /** Where they are right now, as far as anybody can tell. May be less than what is shown. */
  const guess = () => {
    if (sure >= n) return n;
    const at = listening() ? wordAt() : voiceAt();
    // The last word stays lit until it is really over.
    return quiet() > 0.45 ? at : Math.min(at, n - NEARLY);
  };

  /** They took a breath. */
  const breathe = () => {
    const during = voiced - BREATH - rest.voiced;
    if (during < 0.25) return;
    const next: Way[] = [];
    for (const w of ways) {
      const spoke = w.since + during;
      next.push({ ...w, since: spoke, cost: w.cost + STUCK });
      let cost = w.cost;
      for (const s of stops) {
        if (s <= w.place) continue;
        const long = secondsAt(s) - secondsAt(w.place);
        const comma = !sentences.includes(s);
        // In a short piece every tenth of a second counts for more, and where the recognition left off is only roughly known.
        const weight = 1 / (0.12 + (w.place && !stops.includes(w.place) ? 0.25 : 0.08) / long) ** 2;
        const fast = Math.log(long / spoke);
        next.push({ place: s, since: 0, weight: w.weight + weight, sum: w.sum + weight * fast, squares: w.squares + weight * fast ** 2, cost: cost + (comma ? AT_COMMA : 0) });
        if (!comma) cost += RAN_ON;
      }
    }
    ways = next.sort((a, b) => against(a) - against(b)).slice(0, WAYS);
    const best = ways[0]!;
    certain = best.place === n && against(ways.find((w) => w.place < n) ?? best) - against(best) > 1.5;
    rest = { place: placeAt(secondsAt(best.place) + best.since * speed()), voiced };
  };

  const level = (value: number, at: number) => {
    const dt = lately.length ? Math.min(0.25, Math.max(0, at - clock)) : 0;
    clock = at;
    lately = [...lately.filter((l) => at - l.at < 1.6), { value, at, voiced }];
    // Somebody can speak for seconds without such a moment, so it only ever rises slowly.
    floor = Math.min(...lately.map((l) => l.value), floor + dt * 0.05);
    // It expects an ordinary voice, and less and less of one as long as there is none. After that somebody with a soft voice brings it down
    // while they speak. The silence between two sentences never does, or its own rustling would count as a voice.
    peak = value > peak ? peak + (value - peak) * Math.min(1, dt * 8) : paused && begun ? peak : Math.max(floor + 0.1, peak - dt * (begun ? 0.02 : 0.14));
    // The louder the room, the more it wavers.
    if (value > floor + Math.max(Math.min(0.09, 0.035 + floor * 0.35), (peak - floor) * 0.35)) {
      voicedAt = at;
      begun = true;
    }
    if (quiet() <= BREATH) {
      voiced += dt;
      paused = false;
    } else if (!paused && quiet() > 0.2) {
      paused = true;
      breathe();
    }
    shown = Math.max(shown, Math.min(guess(), shown + dt * CATCH_UP));
  };

  const heard = (text: string, at: number) => {
    const next = tokens(text);
    if (!next.length) return;
    clock = Math.max(clock, at);
    if (!listening()) pace = speed();
    newsVoiced = voiced;
    if (next.join(" ") === newest.join(" ")) return;
    newsAt = at;
    // Words come, but the voice is too soft to stand out: then the words say that somebody is speaking.
    if (at - LATE - voicedAt > 1.2) voicedAt = at - LATE;
    // After a silence some phones begin with an empty page, and so does a recognition that was started again.
    const share = Math.min(4, next.length, newest.length);
    const same = next.slice(0, share).filter((w, k) => likeness(w, newest[k]!) > 0 || likeness(newest[k]!, w) > 0).length;
    if (newest.length && same < share / 2) {
      for (const k of saidNow) saidBefore.add(k);
      heardBefore += newest.length;
      from = Math.max(0, sure - 8);
      to = sure;
    }
    newest = next;
    // Somebody who tells us something else for minutes: only the end of it can still become the story.
    const long = next.length > 90;
    const { end, said } = lay(long ? next.slice(-60) : next, words, long ? 0 : from, long ? sure : to);
    saidNow = said;
    // What they said since the word that was just written.
    const then = lately.find((l) => at - l.at <= LATE)?.voiced ?? voiced;
    if (end > sure) {
      if (sure) learn(secondsAt(end) - secondsAt(sure), then - mark.voiced, 0.25);
      sure = end;
    }
    mark = { place: sure, voiced: then };
    startAt(mark, 15);
  };

  const done = () => {
    const still = quiet();
    // Somewhere loud it is never quiet. Then it is over when no new words come any more.
    const silent = (seconds: number) => still >= seconds || clock - newsAt >= seconds + 1;
    if (sure >= n) return silent(0.9);
    if (sure >= n - 1 && silent(1.3)) return true;
    if (sure >= n - 4 && still >= 2.6) return true;
    // Only the voice to go by, also when they have said something and no words came for it. People also stop between two sentences, so this waits
    // longer, and longer still when it may not be the end.
    const alone = !listening() || (still > 2 && voiced - newsVoiced > 1);
    return alone && ((shown >= n - NEARLY && still >= (certain ? 1.5 : 2.2)) || (shown >= n * 0.6 && still >= 5));
  };

  const recognised = () => new Set([...saidBefore, ...saidNow]).size;
  const verdict = (): Verdict => {
    const all = heardBefore + newest.length;
    if (all < 4) return voiced < 0.8 ? "nothing" : "unsure";
    const said = recognised();
    if (said >= n * 0.6) return "story";
    return said >= all * 0.55 ? "part" : "other";
  };

  return { level, heard, place: () => shown, now: () => (shown >= n - NEARLY / 2 ? n : Math.floor(shown)), quiet, done, verdict, heardOf: () => ({ story: recognised() / n, all: (heardBefore + newest.length) / n }) };
}

// ---------------------------------------------------------------------------
// What to make of a reading
// ---------------------------------------------------------------------------

/** How it ended. read: with the last word. pressed: they ended it. cut: something else needed the microphone, or they left the app. dead: there was never any sound. */
export type End = "read" | "pressed" | "cut" | "dead";

/**
 * whole: it can become their first film. most: something is missing, but the Mac can still make the film, so they may leave it at that.
 * part, other: the Mac can't. ask: only they know whether it was all of it. soft: they spoke for a while, but hardly anything could be heard.
 */
export type Outcome = "whole" | "most" | "part" | "other" | "ask" | "soft" | "nothing";

/** The Mac needs 60 percent of the words (ENOUGH in studio/src/pipeline/first.ts), and it doesn't always hear the same ones. */
const MOST = 0.65;
/** Nobody gets through 41 words in less, not even somebody who races. */
const FASTEST = 8;

/** `share`: how much of the story was over. `heard`: from heardOf(). */
export function judge({ how, verdict, seconds, share, heard }: { how: End; verdict: Verdict; seconds: number; share: number; heard: { story: number; all: number } }): Outcome {
  if (seconds < 1.5) return "nothing";
  if (verdict === "nothing") return seconds < 5 ? "nothing" : "soft";
  if (verdict === "unsure") {
    if (seconds < FASTEST) return "part";
    if (how === "read" || share >= 0.8) return "whole";
    return how === "cut" ? "part" : "ask";
  }
  if (verdict === "other") return "other";
  // They came to the end and said enough words on the way. Then the ones that are missing were only misheard, with an accent for instance.
  if (share >= 0.8 && (heard.story >= MOST || heard.all >= 0.8)) return "whole";
  return heard.story >= MOST ? "most" : "part";
}
