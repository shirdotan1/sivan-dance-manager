import { lookupResponse } from "@/lib/songs/server";

/** A YouTube video's title by its id (?v=). Unknown or any failure: an empty title. */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("v") ?? "";
  return lookupResponse({ title: "" }, async (l) => ({ title: await l.videoTitle(id) }));
}
