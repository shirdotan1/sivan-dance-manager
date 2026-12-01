import Link from "next/link";
import { formatShortDate } from "@/lib/format";
import { STUDENT_SORTS, studentSortHref, type DirectoryStudent, type StudentSort } from "@/lib/studentSort";

/** "3 שיעורים · אחרון 16.11.26" (sessions in the private space). */
export function StudentNumbers({ student, isPrivate }: { student: Pick<DirectoryStudent, "held" | "last">; isPrivate: boolean }) {
  if (!student.last) return <>{isPrivate ? "עדיין אין מפגשים שהתקיימו" : "עדיין אין שיעורים שהתקיימו"}</>;
  const n = student.held;
  return (
    <>
      {isPrivate ? (n === 1 ? "מפגש אחד" : `${n} מפגשים`) : n === 1 ? "שיעור אחד" : `${n} שיעורים`} · אחרון{" "}
      <time dateTime={student.last}>{formatShortDate(student.last)}</time>
    </>
  );
}

/** The sort chips; the sort is in the URL (?sort=) of `path`. */
export function StudentSortNav({ sort, path }: { sort: StudentSort; path?: string }) {
  return (
    <nav aria-label="מיון התלמידות" className="mb-4 flex flex-wrap items-center gap-2">
      <span className="font-medium">מיון לפי</span>
      {STUDENT_SORTS.map((s) => (
        <Link key={s.id} href={studentSortHref(s.id, path)} prefetch={false} scroll={false} className="filter-chip no-underline" aria-current={s.id === sort ? "true" : undefined}>
          {s.label}
        </Link>
      ))}
    </nav>
  );
}
