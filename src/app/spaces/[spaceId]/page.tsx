import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { MaterialTitle } from "@/components/materials/MaterialText";
import { PoolManager } from "@/components/PoolManager";
import { RenewalAlert } from "@/components/RenewalAlert";
import { ScheduleStrip } from "@/components/ScheduleStrip";
import { SpaceOverview } from "@/components/SpaceOverview";
import { getLessonsForSpace, getProjects, getMaterials, getSpace, getSpaceAttendance, type SpaceAttendance } from "@/lib/data/queries";
import { activeSlots, attentionDates, getSeriesForSpace, renewSpace } from "@/lib/data/series";
import { hasStarted, nowInIsrael, tookPlace } from "@/lib/lessonTime";
import { requireUser } from "@/lib/supabase/server";
import { formatCurrency, formatDate, projectTypeLabel, todayIso } from "@/lib/format";
import { activeStudents, studentsByIds } from "@/lib/lookup";
import { readStudentSort, sortStudents, studentNumbers, type StudentSort } from "@/lib/studentSort";
import type { Lesson, PrivateSpace, Space, StudioSpace } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/spaces/[spaceId]">): Promise<Metadata> {
  const { spaceId } = await params;
  return { title: (await getSpace(spaceId))?.name ?? "מרחב לא נמצא" };
}

export default async function SpacePage({ params, searchParams }: PageProps<"/spaces/[spaceId]">) {
  const { spaceId } = await params;
  const space = await getSpace(spaceId);
  if (!space) notFound();
  const sort = readStudentSort((await searchParams).sort);

  return (
    <>
      <Breadcrumbs items={[{ label: space.name }]} />
      <h1 className="mb-2">{space.name}</h1>
      <p className="mb-6 text-muted">{space.description}</p>

      {space.kind === "studio" ? <StudioSpaceView space={space} sort={sort} /> : <PrivateSpaceView space={space} sort={sort} />}
    </>
  );
}

/** The pool with each student's numbers in this space, sorted. */
function sortedPool(space: Space, { recordsByStudent }: SpaceAttendance, sort: StudentSort) {
  const now = nowInIsrael();
  return sortStudents(
    activeStudents(space.students).map((s) => ({ ...s, ...studentNumbers(recordsByStudent.get(s.id) ?? [], now) })),
    sort,
  );
}

async function StudioSpaceView({ space, sort }: { space: StudioSpace; sort: StudentSort }) {
  const { supabase } = await requireUser();
  // Weekly slots: fill the next 8 weeks before showing the lessons. A failure
  // must not hide the page: it is shown under the strip, and the next view renews again.
  const { result: renewal, error: renewalError } = await renewSpace(supabase, space.id);
  const [spaceLessons, series, attendance] = await Promise.all([
    getLessonsForSpace(space.id),
    getSeriesForSpace(supabase, space.id),
    getSpaceAttendance(space),
  ]);
  const pool = sortedPool(space, attendance, sort);
  // The shared rule (src/lib/lessonTime.ts): a lesson has "happened" once its
  // start (date + time, Israel) passed; it counts if it also isn't cancelled.
  const now = nowInIsrael();
  // Newest first from the query: upcoming (not started) nearest first, then past.
  const upcoming = spaceLessons.filter((l) => !hasStarted(l, now)).reverse();
  const past = spaceLessons.filter((l) => hasStarted(l, now));
  const held = past.filter((l) => tookPlace(l, now)).length;
  const groupName = (id?: string) => space.groups.find((g) => g.id === id)?.name;
  const seriesTime = (id: string) => series.find((x) => x.id === id)?.time;

  return (
    <>
      <ScheduleStrip spaceId={space.id} slots={activeSlots(series, todayIso())} groups={space.groups.length} attention={attentionDates(renewal)} />
      {renewalError && <RenewalAlert error={renewalError} />}

      <section aria-labelledby="lessons-heading" className="mb-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="lessons-heading">שיעורים ({held} התקיימו)</h2>
          <Link href={`/spaces/${space.id}/lessons/new`} className="btn btn-secondary btn-compact max-sm:hidden">
            + שיעור חדש
          </Link>
        </div>
        {spaceLessons.length === 0 ? (
          <p className="empty-state">עדיין אין שיעורים במרחב הזה. אפשר ליצור שיעור חדש או משבצת שבועית.</p>
        ) : (
          <>
            <h3 id="upcoming-heading" className="mb-2 text-base">
              קרובים ({upcoming.length})
            </h3>
            {upcoming.length === 0 ? (
              <p className="empty-state mb-6">אין שיעורים קרובים.</p>
            ) : (
              <>
                <LessonList spaceId={space.id} lessons={upcoming.slice(0, 4)} groupName={groupName} seriesTime={seriesTime} labelledBy="upcoming-heading" />
                {upcoming.length > 4 && (
                  <details className="disclosure mt-3">
                    <summary>עוד {upcoming.length - 4} שיעורים קרובים</summary>
                    <div className="px-4 pb-4">
                      <LessonList spaceId={space.id} lessons={upcoming.slice(4)} groupName={groupName} seriesTime={seriesTime} />
                    </div>
                  </details>
                )}
              </>
            )}
            <h3 id="past-heading" className="mt-6 mb-2 text-base">
              קודמים ({past.length})
            </h3>
            {past.length === 0 ? (
              <p className="empty-state">עדיין אין שיעורים שהתקיימו.</p>
            ) : (
              <LessonList spaceId={space.id} lessons={past} groupName={groupName} seriesTime={seriesTime} labelledBy="past-heading" />
            )}
          </>
        )}
      </section>

      <SpaceOverview space={space} attendance={attendance} />

      <section aria-labelledby="students-heading">
        <h2 id="students-heading" className="mb-3">
          מאגר התלמידות ({pool.length})
        </h2>
        <div className="card py-2">
          <PoolManager spaceId={space.id} students={pool} sort={sort} isPrivate={false} />
        </div>
      </section>
    </>
  );
}

async function PrivateSpaceView({ space, sort }: { space: PrivateSpace; sort: StudentSort }) {
  const [projects, songs, attendance] = await Promise.all([getProjects(), getMaterials(), getSpaceAttendance(space)]);
  const pool = sortedPool(space, attendance, sort);
  const openTotal = projects
    .flatMap((p) => p.sessions.flatMap((se) => se.payments))
    .filter((p) => !p.paid)
    .reduce((sum, p) => sum + p.amount, 0);
  return (
    <>
      <Link href={`/spaces/${space.id}/payments`} className="card card-link mb-8 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">תשלומים פתוחים</span>
        <span className={`font-bold ${openTotal > 0 ? "text-danger" : "text-success"}`}>
          {openTotal > 0 ? `${formatCurrency(openTotal)} טרם שולמו` : "✓ הכול שולם"}
        </span>
      </Link>

      <section aria-labelledby="projects-heading" className="mb-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="projects-heading">פרויקטים ({projects.length})</h2>
          <Link href={`/spaces/${space.id}/projects/new`} className="btn btn-secondary btn-compact max-sm:hidden">
            + פרויקט חדש
          </Link>
        </div>
        {projects.length === 0 && <p className="empty-state">אין עדיין פרויקטים. אפשר ליצור פרויקט חדש.</p>}
        <ul className="grid gap-4 sm:grid-cols-2" role="list">
          {projects.map((project) => {
            const mainMaterial = songs.find((s) => s.id === project.mainMaterialId);
            const participants = studentsByIds(space.students, project.participantIds);
            const unpaid = project.sessions
              .flatMap((s) => s.payments)
              .filter((p) => !p.paid)
              .reduce((sum, p) => sum + p.amount, 0);
            return (
              <li key={project.id}>
                <Link
                  href={`/spaces/${space.id}/projects/${project.id}`}
                  className="card card-link h-full"
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-lg font-semibold">{project.name}</span>
                    <span className="chip">
                      {projectTypeLabel[project.type]}
                    </span>
                  </span>
                  <span className="mt-1 block text-sm">{participants.map((p) => p.name).join(", ")}</span>
                  {mainMaterial && (
                    <span className="mt-1 block text-sm text-muted">
                      חומר מרכזי: <MaterialTitle material={mainMaterial} />
                    </span>
                  )}
                  <span className="mt-2 block text-sm">
                    {project.sessions.length} מפגשים
                    {unpaid > 0 && ` · ${formatCurrency(unpaid)} טרם שולמו`}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <SpaceOverview space={space} attendance={attendance} />

      <section aria-labelledby="students-heading">
        <h2 id="students-heading" className="mb-3">
          מאגר התלמידות ({pool.length})
        </h2>
        <div className="card py-2">
          <PoolManager spaceId={space.id} students={pool} sort={sort} isPrivate />
        </div>
      </section>
    </>
  );
}

function LessonList({
  spaceId,
  lessons,
  groupName,
  seriesTime,
  labelledBy,
}: {
  spaceId: string;
  lessons: Lesson[];
  groupName: (id?: string) => string | undefined;
  /** A slot's time (for the "moved" mark: the original day and time). */
  seriesTime: (id: string) => string | undefined;
  labelledBy?: string;
}) {
  return (
    <ul className="grid gap-3" role="list" aria-labelledby={labelledBy}>
      {lessons.map((lesson) => (
        <li key={lesson.id}>
          <Link
            href={`/spaces/${spaceId}/lessons/${lesson.id}`}
            className={`card card-link flex flex-wrap items-center justify-between gap-2 ${lesson.cancelled ? "opacity-75" : ""}`}
          >
            <span>
              <span className={`block font-semibold ${lesson.cancelled ? "line-through" : ""}`}>{formatDate(lesson.date)}</span>
              <span className="text-sm text-muted">
                בשעה <time dateTime={`${lesson.date}T${lesson.time}`}>{lesson.time}</time>
                {groupName(lesson.groupId) && ` · ${groupName(lesson.groupId)}`}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2 text-sm">
              {lesson.cancelled && <span className="rounded-full bg-danger-soft px-2.5 py-0.5 font-medium">מבוטל</span>}
              {lesson.seriesId && <span className="rounded-full bg-brand-soft px-2.5 py-0.5">משבצת שבועית</span>}
              {lesson.seriesId && (lesson.dateOverridden || lesson.timeOverridden) && (
                <span className="rounded-full bg-coral-soft px-2.5 py-0.5">
                  הוזז מהמשבצת · במקור {formatDate(lesson.seriesDate!)}
                  {seriesTime(lesson.seriesId) && (
                    <>
                      {" "}
                      בשעה <bdi dir="ltr">{seriesTime(lesson.seriesId)}</bdi>
                    </>
                  )}
                </span>
              )}
              <span>
                {lesson.participantIds.length} משתתפות · {lesson.materialIds.length} חומרים
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
