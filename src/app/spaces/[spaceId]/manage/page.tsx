import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { GroupCard } from "@/components/GroupCard";
import { GroupForm } from "@/components/GroupForm";
import { RenewalAlert } from "@/components/RenewalAlert";
import { SeriesItem } from "@/components/SeriesItem";
import { SeriesForm } from "@/components/SeriesManager";
import { createGroup } from "@/lib/actions/groups";
import { getSpace } from "@/lib/data/queries";
import { activeSlots, getSeriesForSpace, renewSpace } from "@/lib/data/series";
import { todayIso } from "@/lib/format";
import { activeStudents, studentsByIds } from "@/lib/lookup";
import { requireUser } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "משבצות וקבוצות" };

/**
 * Weekly slots and groups of a studio space (the space page links here).
 * Viewing it renews the slots, like the space page, so each slot shows the
 * dates that need attention. The private space has neither: 404.
 */
export default async function ManagePage({ params }: PageProps<"/spaces/[spaceId]/manage">) {
  const { spaceId } = await params;
  const space = await getSpace(spaceId);
  if (!space || space.kind !== "studio") notFound();
  const { supabase } = await requireUser();
  const { result: renewal, error: renewalError } = await renewSpace(supabase, space.id);
  const series = await getSeriesForSpace(supabase, space.id);
  const pool = activeStudents(space.students);
  const today = todayIso();
  const groupName = (id?: string) => space.groups.find((g) => g.id === id)?.name;

  return (
    <>
      <Breadcrumbs items={[{ label: space.name, href: `/spaces/${space.id}` }, { label: "משבצות וקבוצות" }]} />
      <h1 className="mb-6">משבצות וקבוצות</h1>

      <section aria-labelledby="groups-heading" className="mb-10">
        <h2 id="groups-heading" className="mb-3">
          קבוצות ({space.groups.length})
        </h2>
        {space.groups.length === 0 ? (
          <p className="empty-state mb-4">אין עדיין קבוצות במרחב. אפשר ליצור קבוצה בטופס למטה.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2" role="list">
            {space.groups.map((group) => (
              <GroupCard
                key={group.id}
                group={group}
                pool={pool}
                members={activeStudents(studentsByIds(space.students, group.studentIds))}
              />
            ))}
          </ul>
        )}
        <details className="disclosure mt-4">
          <summary>+ קבוצה חדשה</summary>
          <GroupForm action={createGroup.bind(null, space.id)} pool={pool} submitLabel="יצירת הקבוצה" />
        </details>
      </section>

      <section aria-labelledby="series-heading">
        <h2 id="series-heading" className="mb-3">
          משבצות שבועיות ({activeSlots(series, today)})
        </h2>
        {renewalError && <RenewalAlert error={renewalError} />}
        {series.length === 0 ? (
          <p className="empty-state mb-4">אין עדיין משבצות קבועות. משבצת יוצרת שיעורים לשמונה שבועות קדימה ומתחדשת לבד.</p>
        ) : (
          <ul className="mb-4 grid gap-3" role="list">
            {series.map((s) => (
              <SeriesItem
                key={s.id}
                spaceId={space.id}
                series={s}
                groupName={groupName(s.groupId)}
                today={today}
                conflicts={(renewal?.conflicts ?? []).filter((c) => c.seriesId === s.id)}
                changed={(renewal?.changed ?? []).filter((c) => c.seriesId === s.id).map((c) => c.date)}
              />
            ))}
          </ul>
        )}
        <details className="disclosure">
          <summary>+ משבצת שבועית חדשה</summary>
          <SeriesForm spaceId={space.id} groups={space.groups} today={today} />
        </details>
      </section>
    </>
  );
}
