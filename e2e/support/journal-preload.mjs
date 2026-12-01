import { TEST_PROJECT_REF, isTestProject, journalFetch } from "./journal.mjs";

/** `node --import`: every insert this process sends is journaled first. Test project only. */
if (!isTestProject(process.env.NEXT_PUBLIC_SUPABASE_URL)) {
  throw new Error(`E2E journal refused: NEXT_PUBLIC_SUPABASE_URL is not the test project (${TEST_PROJECT_REF}).`);
}
globalThis.fetch = journalFetch(globalThis.fetch);
