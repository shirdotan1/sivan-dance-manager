import { suggest, VIDEO_ID, type Suggestion } from "@/lib/songs/suggest";

/**
 * Keyless lookups: the iTunes Search API and YouTube's oEmbed. Rate-limited
 * and cached for a day in this server instance's memory (PM ruling 29.11).
 * Any trouble — limit, network, bad answer — is "nothing found": the forms
 * then work exactly as without it.
 */
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const PER_MINUTE = 20;
const MAX_CACHED = 500;
const TIMEOUT = 3000;

type Deps = { fetch: (url: string, init: { signal: AbortSignal }) => Promise<Response>; now: () => number };

export function createLookup({ fetch, now }: Deps) {
  const cache = new Map<string, { at: number; value: unknown }>();
  let calls: number[] = [];

  /** Throws when the limit is reached or the service fails; failures are never cached. */
  async function getJson(url: string): Promise<unknown> {
    const hit = cache.get(url);
    if (hit && now() - hit.at < DAY) return hit.value;
    calls = calls.filter((t) => now() - t < MINUTE);
    if (calls.length >= PER_MINUTE) throw new Error("lookup limit reached");
    calls.push(now());
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) throw new Error(`lookup failed: ${res.status}`);
    const value: unknown = await res.json();
    cache.delete(url);
    cache.set(url, { at: now(), value });
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
    return value;
  }

  async function itunes(term: string): Promise<Suggestion[]> {
    const params = new URLSearchParams({ term, country: "IL", media: "music", entity: "song", limit: "12" });
    const json = (await getJson(`https://itunes.apple.com/search?${params}`)) as { results?: { trackName?: unknown; artistName?: unknown }[] };
    return (json?.results ?? []).flatMap(({ trackName, artistName }) =>
      typeof trackName === "string" ? [{ title: trackName.slice(0, 200), artist: typeof artistName === "string" ? artistName.slice(0, 200) : "" }] : [],
    );
  }

  return {
    async songs(typed: string): Promise<Suggestion[]> {
      const q = typed.slice(0, 100);
      if (q.trim().length < 2) return [];
      try {
        return await suggest(q, itunes);
      } catch {
        return [];
      }
    },
    /** Takes a video id only — never a URL from the client. */
    async videoTitle(id: string): Promise<string> {
      if (!VIDEO_ID.test(id)) return "";
      try {
        const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
        const json = (await getJson(url)) as { title?: unknown };
        return typeof json?.title === "string" ? json.title.slice(0, 200) : "";
      } catch {
        return "";
      }
    },
  };
}
