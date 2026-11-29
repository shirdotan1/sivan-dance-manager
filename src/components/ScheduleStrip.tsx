import Link from "next/link";
import { attentionText, groupsText, slotsText } from "@/lib/scheduleText";

/**
 * Studio space page: one slim line with the true counts of weekly slots and
 * groups, and the way to manage them. Dates a renewal could not fill are
 * announced here, since the slots themselves live on the management page.
 */
export function ScheduleStrip({ spaceId, slots, groups, attention }: { spaceId: string; slots: number; groups: number; attention: number }) {
  const href = `/spaces/${spaceId}/manage`;
  return (
    <section aria-label="משבצות וקבוצות" className="mb-8 rounded-2xl border border-border px-4 py-2">
      <div className="flex items-center justify-between gap-3">
        <p>
          {slotsText(slots)} · {groupsText(groups)}
        </p>
        <Link href={href} className="btn btn-secondary btn-compact shrink-0">
          עריכה<span className="visually-hidden"> של משבצות וקבוצות</span>
        </Link>
      </div>
      {attention > 0 && (
        <Link href={href} className="tap-link text-sm font-medium text-danger underline underline-offset-4">
          {attentionText(attention)}
        </Link>
      )}
    </section>
  );
}
