import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * The write-ahead journal of the rows a test run creates. The id is chosen
 * here, written to e2e/.state, and only then is the insert sent — so a run
 * that is cut at any moment leaves no row that the cleanup doesn't know.
 * Used by the tests' own client (env.ts) and, preloaded
 * (journal-preload.mjs), by the app servers and the scripts the tests spawn.
 */

/** The Supabase TEST project. */
export const TEST_PROJECT_REF = "gapprimwuxufzdjcnwwm";

/** The test project's address, whole: a look-alike host or plain http is another project. @param {string | undefined} url */
export function isTestProject(url) {
  return URL.canParse(url ?? "") && new URL(url ?? "").origin === `https://${TEST_PROJECT_REF}.supabase.co`;
}

/** Tables with an id of their own. Link tables go with their parents. */
export const JOURNALED = ["students", "groups", "songs", "lesson_series", "lessons", "projects", "sessions", "media_items"];

// Every process of a run starts in the repo's root; anywhere else would write a journal nobody reads.
if (!fs.existsSync("e2e/support/journal.mjs")) throw new Error("E2E journal: not running from the repo's root.");
const DIR = path.resolve("e2e/.state");
const CURRENT = "journal.jsonl";

/** @param {string} table @param {string[]} ids */
export function record(table, ids) {
  if (!ids.length) return;
  fs.mkdirSync(DIR, { recursive: true });
  fs.appendFileSync(path.join(DIR, CURRENT), JSON.stringify({ table, ids }) + "\n");
}

/**
 * Takes everything recorded so far: `ids` per table, and `done()` to call once
 * it is all deleted. Until then the files stay, and the next cleanup takes them again.
 */
export function takeJournal() {
  fs.mkdirSync(DIR, { recursive: true });
  const current = path.join(DIR, CURRENT);
  if (fs.existsSync(current)) fs.renameSync(current, path.join(DIR, `journal-taken-${randomUUID()}.jsonl`));
  const files = fs.readdirSync(DIR).filter((f) => /^journal-taken-.*\.jsonl$/.test(f)).map((f) => path.join(DIR, f));
  return { ids: parse(files), done: () => files.forEach((f) => fs.rmSync(f)) };
}

/** Whether a row is in the journal right now (for the suite's own tests). @param {string} table @param {string} id */
export const isRecorded = (table, id) => fs.existsSync(path.join(DIR, CURRENT)) && parse([path.join(DIR, CURRENT)])[table].includes(id);

/** @param {string[]} files @returns {Record<string, string[]>} */
function parse(files) {
  /** @type {Record<string, Set<string>>} */
  const out = Object.fromEntries(JOURNALED.map((t) => [t, new Set()]));
  for (const f of files)
    for (const line of fs.readFileSync(f, "utf8").split("\n")) {
      if (!line) continue;
      // A line cut by a kill was never followed by its insert.
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      for (const id of e.ids) out[e.table].add(id);
    }
  return Object.fromEntries(Object.entries(out).map(([t, s]) => [t, [...s]]));
}

/**
 * `base`, with every insert into a journaled table recorded before it is sent.
 * Refuses any request to a Supabase project but the test one, and an insert
 * it can't record.
 * @param {typeof fetch} base
 * @returns {typeof fetch}
 */
export function journalFetch(base) {
  return async function (input, init) {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    // Anything that is Supabase's (by path or host), sign-in and reads included. The rest is files and song services.
    const supabase = /^\/(rest|auth|storage|realtime|functions|graphql)\/v1(\/|$)/.test(url.pathname) || /supabase/i.test(url.hostname);
    if (supabase && !isTestProject(url.href)) throw new Error(`E2E journal: request refused, ${url.host} is not the test project.`);
    const rest = url.pathname.match(/^\/rest\/v1\/(.+)$/);
    if (!rest || method === "GET" || method === "HEAD") return base(input, init);
    const table = rest[1];
    if (method !== "POST" || !JOURNALED.includes(table)) return base(input, init);

    const headers = new Headers(init?.headers);
    if (typeof init?.body !== "string") throw new Error(`E2E journal: an insert into ${table} that can't be recorded.`);
    // A merging upsert would move an existing row to the id chosen here.
    if (/resolution=merge-duplicates/.test(headers.get("prefer") ?? "")) throw new Error(`E2E journal: a merging upsert into ${table} is refused.`);
    const body = JSON.parse(init.body);
    const rows = Array.isArray(body) ? body : [body];

    // Ids the caller chose: one that already exists is someone else's row, and must never be recorded.
    const given = rows.map((r) => r.id).filter(Boolean);
    const taken = new Set();
    for (let i = 0; i < given.length; i += 100) {
      const check = new Headers(headers);
      for (const h of ["prefer", "content-type", "accept"]) check.delete(h);
      const res = await base(`${url.origin}/rest/v1/${table}?select=id&id=in.(${given.slice(i, i + 100).join(",")})`, { headers: check, cache: "no-store" });
      if (!res.ok) throw new Error(`E2E journal: checking ${table} failed (${res.status}).`);
      for (const r of await res.json()) taken.add(r.id);
    }
    for (const r of rows) r.id ??= randomUUID();
    const columns = url.searchParams.get("columns");
    if (columns && !columns.split(",").includes('"id"')) url.searchParams.set("columns", `${columns},"id"`);

    record(table, rows.map((r) => r.id).filter((id) => !taken.has(id)));
    return base(url.href, { ...init, body: JSON.stringify(body) });
  };
}
