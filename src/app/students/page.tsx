import type { Metadata } from "next";
import { StudentDirectory } from "@/components/StudentDirectory";
import { getSpaces } from "@/lib/data/queries";
import { activeStudents } from "@/lib/lookup";

export const metadata: Metadata = { title: "תלמידות" };

/** Every active student by space, with a name search. Read only. */
export default async function StudentsPage() {
  const spaces = await getSpaces();
  return (
    <>
      <h1 className="mb-4">תלמידות</h1>
      <StudentDirectory
        spaces={spaces.map((s) => ({ id: s.id, name: s.name, students: activeStudents(s.students).map(({ id, name }) => ({ id, name })) }))}
      />
    </>
  );
}
