/** The students page: its sort orders (pure). The numbers come from src/lib/attendance.ts. */

export const STUDENT_SORTS = [
  { id: "name", label: "שם" },
  { id: "count", label: "כמות" },
  { id: "last", label: "תאריך אחרון" },
] as const;
export type StudentSort = (typeof STUDENT_SORTS)[number]["id"];

/** ?sort= — anything unknown is the default (by name). */
export function readStudentSort(v: string | string[] | undefined): StudentSort {
  return STUDENT_SORTS.find((s) => s.id === v)?.id ?? "name";
}
export const studentSortHref = (sort: StudentSort) => (sort === "name" ? "/students" : `/students?sort=${sort}`);

/** held: lessons or sessions that took place; last: the date of the last one (none yet: absent). */
export type DirectoryStudent = { id: string; name: string; held: number; last?: string };

/** By name; most first; or latest date first, students without one at the end. Equal: by name. */
export function sortStudents<S extends DirectoryStudent>(students: S[], sort: StudentSort): S[] {
  const byName = (a: S, b: S) => a.name.localeCompare(b.name, "he") || (a.id < b.id ? -1 : 1);
  const byLast = (a: S, b: S) => ((a.last ?? "") < (b.last ?? "") ? 1 : (a.last ?? "") > (b.last ?? "") ? -1 : 0);
  return [...students].sort((a, b) => (sort === "count" ? b.held - a.held : sort === "last" ? byLast(a, b) : 0) || byName(a, b));
}
