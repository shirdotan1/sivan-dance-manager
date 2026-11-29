import { lookupResponse } from "@/lib/songs/server";
import type { Suggestion } from "@/lib/songs/suggest";

/** Title and artist suggestions for a song being typed (?q=). Nothing found or any failure: an empty list. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return lookupResponse<{ results: Suggestion[] }>({ results: [] }, async (l) => ({ results: await l.songs(q) }));
}
