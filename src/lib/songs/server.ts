import "server-only";
import { isSignedIn } from "@/lib/auth/access";
import { respond } from "@/lib/api/json";
import { createLookup } from "@/lib/songs/lookup";
import { noOutbound, testFault } from "@/lib/testFaults";

/** One per server instance: its cache and rate limit live in memory. */
const lookup = createLookup({ fetch: (url, init) => fetch(url, init), now: () => Date.now() });

/** Signed-in only (the proxy checks too). The e2e servers never call out. */
export async function lookupResponse<T extends object>(empty: T, run: (l: typeof lookup) => Promise<T>) {
  const { signedIn } = await isSignedIn();
  if (!signedIn) return respond({ ok: false, status: 401, error: "יש להתחבר מחדש." });
  if (noOutbound() || (await testFault("songLookup"))) return respond({ ok: true, ...empty });
  return respond({ ok: true, ...(await run(lookup)) });
}
