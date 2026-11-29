import { isPlainDate, isYearMonth } from "@/lib/calendar";

/** The phone bottom bar: which destination a page belongs to, and what "+" offers on it (pure). */

export const STUDIOS = [
  { id: "new-high-school", name: "תיכון חדש" },
  { id: "balance-studio", name: "סטודיו באלאנס" },
] as const;
export const PRIVATE_SPACE = { id: "private-lessons", name: "שיעורים פרטיים" } as const;

export type Destination = "today" | "calendar" | "students" | "more";

export function destinationOf(pathname: string): Destination {
  if (pathname === "/") return "today";
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (under("/calendar")) return "calendar";
  if (under("/students")) return "students";
  return "more"; // spaces, materials, payments, search
}

export type QuickAddOption = { href: string; label: string };
export type QuickAddProject = { id: string; name: string };

/** The day the calendar page shows (the same rule as the page), or undefined elsewhere. */
export function calendarDay(pathname: string, search: string, today: string): string | undefined {
  if (pathname !== "/calendar") return undefined;
  const params = new URLSearchParams(search);
  const day = params.get("day");
  const m = params.get("month");
  const month = isYearMonth(m) ? m : isPlainDate(day) ? day.slice(0, 7) : today.slice(0, 7);
  return isPlainDate(day) && day.slice(0, 7) === month ? day : today.startsWith(month) ? today : `${month}-01`;
}

/** Every way to add, the one that fits the page first. On the calendar: for the day it shows. */
export function quickAddOptions(pathname: string, search: string, today: string, projects: QuickAddProject[]): QuickAddOption[] {
  const day = calendarDay(pathname, search, today);
  const q = day ? `?date=${day}` : "";
  const base = `/spaces/${PRIVATE_SPACE.id}`;
  const options = [
    ...STUDIOS.map((s) => ({ key: s.id as string, href: `/spaces/${s.id}/lessons/new${q}`, label: `שיעור חדש ב${s.name}` })),
    ...projects.map((p) => ({ key: p.id, href: `${base}/projects/${p.id}/sessions/new${q}`, label: `מפגש חדש: ${p.name}` })),
    { key: PRIVATE_SPACE.id as string, href: `${base}/projects/new`, label: "פרויקט חדש" },
  ];
  const [, root, space, section, item] = pathname.split("/");
  const fits = root !== "spaces" ? "" : section === "projects" && projects.some((p) => p.id === item) ? item : space;
  return options
    .map((o, i) => ({ o, rank: o.key === fits ? -1 : i }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ o: { href, label } }) => ({ href, label }));
}
