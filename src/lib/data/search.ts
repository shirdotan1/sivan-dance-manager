import "server-only";
import { formatDate, materialKindLabel, shortTime } from "@/lib/format";
import { nowInIsrael } from "@/lib/lessonTime";
import { allRows as all, EXACT } from "@/lib/paging";
import { parseQuery, rank, type Field, type HitGroup, type Searchable } from "@/lib/search";
import { requireUser } from "@/lib/supabase/server";
import type { MaterialKind } from "@/lib/types";

/*
 * Global search — TEACHER ONLY, and it must stay so. Stage 5 (student
 * accounts): requireUser only checks that someone is signed in, and RLS
 * gives every signed-in user full access. Before any student account
 * exists, this file needs a teacher check and RLS must be rewritten.
 * Reads only the searched fields: never a payment's amount or status.
 */

type Named = { name: string } | null;
type Media = { caption: string; storage_key: string | null; uploaded_at: string | null };
type StudentRow = { id: string; name: string; phone: string; parent_name: string; parent_phone: string; archived_at: string | null; space_id: string; spaces: Named };
type MaterialRow = {
  id: string; kind: MaterialKind; title: string; artist: string; note: string | null;
  lesson_songs: { lessons: { space_id: string } | null }[];
  session_songs: { sessions: { projects: { space_id: string } | null } | null }[];
  projects: { space_id: string }[];
};
type LessonRow = {
  id: string; space_id: string; date: string; time: string; notes: string; cancelled_at: string | null;
  spaces: Named; groups: Named; lesson_participants: { students: Named }[]; media_items: Media[];
};
type SessionRow = {
  id: string; date: string; time: string; notes: string;
  projects: { id: string; name: string; space_id: string; spaces: Named } | null;
  session_payments: { students: Named }[]; media_items: Media[];
};
type GroupRow = { id: string; name: string; space_id: string; spaces: Named };

/** Uploads not finished yet are never shown, so they are not found either. */
const captions = (media: Media[]): Field[] =>
  media.filter((m) => !m.storage_key || m.uploaded_at).map((m) => ({ label: "כיתוב מדיה", value: m.caption }));
const participants = (rows: { students: Named }[]): Field[] => rows.map((r) => ({ label: "שם משתתפת", value: r.students?.name ?? "" }));

/** Result groups in page order, empty ones left out; null when the query is empty or too short. */
export async function searchAll(q: string, space: string): Promise<HitGroup[] | null> {
  const { supabase } = await requireUser();
  const query = parseQuery(q);
  if (query.state !== "ready") return null;

  const [students, materials, lessons, sessions, groups, projects] = await Promise.all([
    all<StudentRow>("search students", (a, b) =>
      supabase.from("students").select("id, name, phone, parent_name, parent_phone, archived_at, space_id, spaces(name)", EXACT).order("id").range(a, b)),
    all<MaterialRow>("search materials", (a, b) =>
      supabase
        .from("songs")
        .select("id, kind, title, artist, note, lesson_songs(lessons(space_id)), session_songs(sessions(projects(space_id))), projects(space_id)", EXACT)
        .order("id")
        .range(a, b)),
    all<LessonRow>("search lessons", (a, b) =>
      supabase
        .from("lessons")
        .select("id, space_id, date, time, notes, cancelled_at, spaces(name), groups(name), lesson_participants(students(name)), media_items(caption, storage_key, uploaded_at)", EXACT)
        .order("id")
        .range(a, b)),
    // A session's participants are its payment rows (PM ruling), so a former project member is still found.
    all<SessionRow>("search sessions", (a, b) =>
      supabase
        .from("sessions")
        .select("id, date, time, notes, projects(id, name, space_id, spaces(name)), session_payments(students(name)), media_items(caption, storage_key, uploaded_at)", EXACT)
        .order("id")
        .range(a, b)),
    all<GroupRow>("search groups", (a, b) => supabase.from("groups").select("id, name, space_id, spaces(name)", EXACT).order("id").range(a, b)),
    all<GroupRow>("search projects", (a, b) => supabase.from("projects").select("id, name, space_id, spaces(name)", EXACT).order("id").range(a, b)),
  ]);

  const studentRows: Searchable[] = students.map((s) => ({
    key: s.id,
    href: `/students/${s.id}`,
    spaces: [s.space_id],
    title: s.name,
    context: [s.spaces?.name ?? ""],
    ...(s.archived_at ? { mark: "בארכיון" } : {}),
    fields: [
      { label: "שם", value: s.name },
      { label: "שם ההורה", value: s.parent_name },
      { label: "טלפון", value: s.phone, phone: true },
      { label: "טלפון ההורה", value: s.parent_phone, phone: true },
    ],
  }));

  const materialRows: Searchable[] = materials.map((m) => ({
    key: m.id,
    href: `/materials?item=${m.id}`,
    spaces: [
      ...m.lesson_songs.map((l) => l.lessons?.space_id ?? ""),
      ...m.session_songs.map((s) => s.sessions?.projects?.space_id ?? ""),
      ...m.projects.map((p) => p.space_id),
    ],
    title: m.title,
    context: [m.artist || materialKindLabel[m.kind]],
    fields: [
      { label: "כותרת", value: m.title },
      { label: "אמן", value: m.artist },
      { label: "הערה", value: m.note ?? "" },
    ],
  }));

  const eventRows: Searchable[] = [
    ...lessons.map((l) => ({
      key: l.id,
      href: `/spaces/${l.space_id}/lessons/${l.id}`,
      spaces: [l.space_id],
      title: formatDate(l.date),
      context: ["שיעור", l.spaces?.name ?? "", l.groups?.name ?? ""],
      ...(l.cancelled_at ? { mark: "מבוטל" } : {}),
      when: { date: l.date, time: shortTime(l.time) },
      fields: [{ label: "הערה", value: l.notes }, { label: "שם הקבוצה", value: l.groups?.name ?? "" }, ...participants(l.lesson_participants), ...captions(l.media_items)],
    })),
    ...sessions.flatMap((s) =>
      s.projects
        ? [
            {
              key: s.id,
              href: `/spaces/${s.projects.space_id}/projects/${s.projects.id}/sessions/${s.id}`,
              spaces: [s.projects.space_id],
              title: formatDate(s.date),
              context: ["מפגש", s.projects.spaces?.name ?? "", s.projects.name],
              when: { date: s.date, time: shortTime(s.time) },
              fields: [{ label: "הערה", value: s.notes }, { label: "שם הפרויקט", value: s.projects.name }, ...participants(s.session_payments), ...captions(s.media_items)],
            },
          ]
        : [],
    ),
  ];

  const placeRow = (kind: string, href: string, r: GroupRow): Searchable => ({
    key: r.id,
    href,
    spaces: [r.space_id],
    title: r.name,
    context: [kind, r.spaces?.name ?? ""],
    fields: [{ label: "שם", value: r.name }],
  });
  const placeRows = [
    ...groups.map((g) => placeRow("קבוצה", `/spaces/${g.space_id}/manage#group-${g.id}`, g)),
    ...projects.map((p) => placeRow("פרויקט", `/spaces/${p.space_id}/projects/${p.id}`, p)),
  ];

  const now = nowInIsrael();
  return [
    { id: "students", title: "תלמידות", rows: studentRows },
    { id: "materials", title: "חומרים", rows: materialRows },
    { id: "events", title: "שיעורים ומפגשים", rows: eventRows },
    { id: "places", title: "קבוצות ופרויקטים", rows: placeRows },
  ]
    .map(({ id, title, rows }) => ({ id, title, ...rank(rows, query, space, now) }))
    .filter((g) => g.hits.length > 0);
}
