import { TEST_PROJECT_REF, journalFetch } from "./journal.mjs";

/** `node --import`: every insert this process sends is journaled first. Test project only. */
if (!(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").includes(`//${TEST_PROJECT_REF}.`)) {
  throw new Error(`E2E journal refused: NEXT_PUBLIC_SUPABASE_URL is not the test project (${TEST_PROJECT_REF}).`);
}
globalThis.fetch = journalFetch(globalThis.fetch);
