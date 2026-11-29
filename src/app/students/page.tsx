import type { Metadata } from "next";
import { StudentDirectory } from "@/components/StudentDirectory";
import { summarizeStudent, type Participation } from "@/lib/attendance";
import { getSpaceAttendance, getSpaces } from "@/lib/data/queries";
import { nowInIsrael } from "@/lib/lessonTime";
import { activeStudents } from "@/lib/lookup";
import { readStudentSort, sortStudents } from "@/lib/studentSort";

export const metadata: Metadata = { title: "תלמידות" };

/**
 * Every active student by space: how many lessons or sessions held she was on
 * and the last one — the student card's own counting (src/lib/attendance.ts).
 * Sorted within each space (?sort=, by name unless asked), with a name search. Read only.
 */
export default async function StudentsPage({ searchParams }: PageProps<"/students">) {
  const sort = readStudentSort((await searchParams).sort);
  const spaces = await getSpaces();
  const attendance = await Promise.all(spaces.map(getSpaceAttendance));
  // Like the card: all her records, whichever space they are in.
  const recordsOf = (id: string): Participation[] => attendance.flatMap((a) => a.recordsByStudent.get(id) ?? []);
  const now = nowInIsrael();
  return (
    <>
      <h1 className="mb-4">תלמידות</h1>
      <StudentDirectory
        sort={sort}
        spaces={spaces.map((s) => ({
          id: s.id,
          name: s.name,
          isPrivate: s.kind === "private",
          students: sortStudents(
            activeStudents(s.students).map(({ id, name }) => {
              const { held, lastHeld } = summarizeStudent(recordsOf(id), now);
              return { id, name, held, ...(lastHeld ? { last: lastHeld.date } : {}) };
            }),
            sort,
          ),
        }))}
      />
    </>
  );
}
