import { hasStarted, type Moment } from "@/lib/lessonTime";
import type { SpaceId } from "@/lib/types";

/** Global search: matching, ranking and the page's URL (pure; the rows come from src/lib/data/search.ts). */

export const GROUP_CAP = 8;
const MAX_QUERY = 100;

export const SEARCH_SPACES: { id: SpaceId; label: string }[] = [
  { id: "balance-studio", label: "באלאנס" },
  { id: "new-high-school", label: "תיכון חדש" },
  { id: "private-lessons", label: "פרטי" },
];

// ---------- The URL ----------

type Param = string | string[] | undefined;
const first = (v: Param) => (Array.isArray(v) ? v[0] : v) ?? "";

export function readSearchParams(params: Record<string, Param>): { q: string; space: SpaceId | "" } {
  const space = first(params.space);
  return { q: first(params.q).trim().slice(0, MAX_QUERY), space: SEARCH_SPACES.find((s) => s.id === space)?.id ?? "" };
}

export function searchHref(q: string, space: string): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (space) params.set("space", space);
  const s = params.toString();
  return s ? `/search?${s}` : "/search";
}

// ---------- Matching ----------

const BIDI_MARKS = /[‎‏‪-‮⁦-⁩]/g;

/** Spaces collapsed, Latin lower-cased, Hebrew and typographic quotes equal to the plain ones. */
export function normalizeText(s: string): string {
  return s
    .replace(BIDI_MARKS, "")
    .replace(/[״“”„]/g, '"')
    .replace(/[׳‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** 3 = the whole field, 2 = the start of a word, 1 = inside a word, 0 = no match. */
export type Quality = 0 | 1 | 2 | 3;

const inWord = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}\p{M}]/u.test(c);

export function textQuality(field: string, needle: string): Quality {
  const text = normalizeText(field);
  if (!needle || !text) return 0;
  if (text === needle) return 3;
  let found = false;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) {
    found = true;
    // A quote between letters (חנ"ך, don't) is part of the word.
    const before = text[i - 1] === '"' || text[i - 1] === "'" ? text[i - 2] : text[i - 1];
    if (!inWord(before)) return 2;
  }
  return found ? 1 : 0;
}

/** A stored number's digits as dialed locally and internationally (050… and 97250…). */
export function phoneForms(stored: string): string[] {
  const digits = stored.replace(/\D/g, "").replace(/^00(?=[1-9])/, "").replace(/^9720/, "972");
  if (!digits) return [];
  if (digits.startsWith("972")) return [digits, `0${digits.slice(3)}`];
  if (digits.startsWith("0")) return [digits, `972${digits.slice(1)}`];
  return [digits];
}

export function phoneQuality(stored: string, digits: string): Quality {
  const forms = phoneForms(stored);
  if (!digits || !forms.some((f) => f.includes(digits))) return 0;
  return forms.includes(digits) ? 3 : forms.some((f) => f.startsWith(digits)) ? 2 : 1;
}

export type Query = { state: "empty" } | { state: "short"; phone: boolean } | { state: "ready"; text: string; digits: string };

/** Digits (with phone punctuation) search numbers and text, from 3 digits; anything else is text, from 2 characters. */
export function parseQuery(raw: string): Query {
  const text = normalizeText(raw);
  if (!text) return { state: "empty" };
  const phoneLike = /^[\d\s\-+().\/‐-―־]+$/.test(text) && /\d/.test(text);
  const typed = phoneLike ? text.replace(/\D/g, "") : "";
  if (phoneLike ? typed.length < 3 : text.length < 2) return { state: "short", phone: phoneLike };
  return { state: "ready", text, digits: typed.replace(/^00(?=[1-9])/, "").replace(/^9720/, "972") };
}

// ---------- Ranking ----------

/** A searched field: what matched is named on the result's context line. */
export type Field = { label: string; value: string; phone?: boolean };
type Ready = Extract<Query, { state: "ready" }>;

/** The best field (the first one, among equals). */
export function bestField(fields: Field[], query: Ready): { quality: Quality; label: string } {
  let best: { quality: Quality; label: string } = { quality: 0, label: "" };
  for (const f of fields) {
    const quality = f.phone ? phoneQuality(f.value, query.digits) : textQuality(f.value, query.text);
    if (quality > best.quality) best = { quality, label: f.label };
  }
  return best;
}

export type Searchable = {
  key: string;
  href: string;
  /** Spaces it belongs to (a material: where it was used). */
  spaces: string[];
  title: string;
  /** Pieces of the context line. */
  context: string[];
  mark?: string;
  fields: Field[];
  /** Lessons and sessions only: they are ordered by time. */
  when?: Moment;
};

export type Hit = { key: string; href: string; title: string; context: string[]; mark?: string };
export type HitGroup = { id: string; title: string; hits: Hit[]; more: boolean };

/** Started first, newest first; then the coming ones, soonest first. */
export function compareWhen(a: Moment, b: Moment, now: Moment): number {
  const [pastA, pastB] = [hasStarted(a, now), hasStarted(b, now)];
  if (pastA !== pastB) return pastA ? -1 : 1;
  const [ka, kb] = [a.date + a.time, b.date + b.time];
  const order = ka < kb ? -1 : ka > kb ? 1 : 0;
  return pastA ? -order : order;
}

export function rank(rows: Searchable[], query: Ready, space: string, now: Moment): { hits: Hit[]; more: boolean } {
  const found = rows
    .filter((r) => !space || r.spaces.includes(space))
    .map((r) => ({ r, match: bestField(r.fields, query) }))
    .filter(({ match }) => match.quality > 0)
    .sort(
      (a, b) =>
        b.match.quality - a.match.quality ||
        (a.r.when && b.r.when ? compareWhen(a.r.when, b.r.when, now) : a.r.title.localeCompare(b.r.title, "he")),
    );
  return {
    hits: found.slice(0, GROUP_CAP).map(({ r: { key, href, title, context, mark }, match }) => ({
      key,
      href,
      title,
      context: [...context.filter(Boolean), `נמצא ב${match.label}`],
      ...(mark ? { mark } : {}),
    })),
    more: found.length > GROUP_CAP,
  };
}
