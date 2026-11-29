/**
 * Song suggestions: pure rules over search results (shared, no I/O).
 * The search matches whole words only, so a word still being typed returns
 * unrelated songs, and Israeli songs may come back in Latin letters
 * ("בואי" → "Bo'ee"). Rules (PM ruling 29.11):
 *  - same script as typed: the title must begin with what was typed;
 *  - another script can't be compared, so it is kept only where the results
 *    themselves show the typed text is a whole title, and only above it.
 */
export type Suggestion = { title: string; artist: string };

export type Script = "he" | "latin" | "other";
export const scriptOf = (s: string): Script => (/[֐-׿]/.test(s) ? "he" : /[A-Za-z]/.test(s) ? "latin" : "other");

/** Comparable form: no case, niqqud, quotes or punctuation; single spaces. */
export const normalize = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’"״׳`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The words that are certainly complete: all of them after a space, otherwise all but the last. */
export function completeWords(typed: string): string {
  const words = typed.trim().split(/\s+/).filter(Boolean);
  return (/\s$/.test(typed) ? words : words.slice(0, -1)).join(" ");
}

/** The whole title, ignoring additions like "(Live)" or "- remix". */
const isTitle = (title: string, typed: string) => normalize(title) === typed || normalize(title.split(/[([]| - /)[0]) === typed;

const MAX = 6;

function unique(list: Suggestion[]) {
  const seen = new Set<string>();
  return list
    .filter((s) => {
      const k = `${normalize(s.title)}|${normalize(s.artist)}`;
      return s.title && !seen.has(k) && Boolean(seen.add(k));
    })
    .slice(0, MAX);
}

/** Results of searching the full typed text. */
export function matchTyped(typed: string, results: Suggestion[]): Suggestion[] {
  const t = normalize(typed);
  if (!t) return [];
  const script = scriptOf(typed);
  const whole = results.findIndex((r) => scriptOf(r.title) === script && isTitle(r.title, t));
  return unique(results.filter((r, i) => (scriptOf(r.title) === script ? normalize(r.title).startsWith(t) : i < whole)));
}

/** Suggestions for what was typed: the full text if it finds anything, else its complete words. */
export async function suggest(typed: string, search: (term: string) => Promise<Suggestion[]>): Promise<Suggestion[]> {
  const full = typed.trim().replace(/\s+/g, " ");
  const direct = matchTyped(full, await search(full));
  const words = completeWords(full);
  if (direct.length || !words) return direct;
  const t = normalize(full);
  const script = scriptOf(full);
  return unique((await search(words)).filter((r) => scriptOf(r.title) === script && normalize(r.title).startsWith(t)));
}

/** A Hebrew title stays as typed when the chosen result spells it in Latin letters. */
export const titleToFill = (typed: string, s: Suggestion) => (scriptOf(typed) === "he" && scriptOf(s.title) !== "he" ? typed.trim() : s.title);

/** Search-page links built from the title and artist. */
export function searchLinks(title: string, artist: string) {
  const q = encodeURIComponent([title.trim(), artist.trim()].filter(Boolean).join(" "));
  return q ? { youtube: `https://www.youtube.com/results?search_query=${q}`, spotify: `https://open.spotify.com/search/${q}` } : null;
}

export const VIDEO_ID = /^[\w-]{11}$/;

/** The video id of a YouTube link (watch, youtu.be, shorts, music), or null. */
export function youtubeId(link: string): string | null {
  try {
    const u = new URL(link.trim());
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    const id = host === "youtu.be" ? u.pathname.slice(1) : host !== "youtube.com" ? "" : u.pathname === "/watch" ? (u.searchParams.get("v") ?? "") : (u.pathname.match(/^\/shorts\/([^/]+)/)?.[1] ?? "");
    return VIDEO_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}
