import { SeriesChangeForm } from "@/components/SeriesManager";
import { slotDates, type Conflict } from "@/lib/data/series";
import { addDays, formatDate, WEEKDAYS } from "@/lib/format";
import type { LessonSeries } from "@/lib/types";

/** A weekly slot: its day and time, dates that need attention, and "from here on" changes. */
export function SeriesItem({
  spaceId,
  series,
  groupName,
  today,
  conflicts,
  changed,
}: {
  spaceId: string;
  series: LessonSeries;
  groupName?: string;
  today: string;
  conflicts: Conflict[];
  /** Dates whose planned adoption was skipped: the lesson changed meanwhile. */
  changed: string[];
}) {
  const stopped = Boolean(series.stopsOn && series.stopsOn <= today);
  return (
    <li className="card flex flex-wrap items-center justify-between gap-2">
      <span>
        <span className="block font-semibold">
          כל יום {WEEKDAYS[series.weekday]} · <bdi dir="ltr">{series.time}</bdi>
          {groupName && <span className="font-normal"> · {groupName}</span>}
        </span>
        <span className="text-sm text-muted">
          החל מ־{formatDate(series.startsOn)}
          {series.stopsOn && ` · ${stopped ? "הופסקה" : "תיפסק"} מ־${formatDate(series.stopsOn)}`}
        </span>
      </span>
      {stopped && <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-sm">הופסקה</span>}
      {conflicts.length + changed.length > 0 && (
        <ul className="basis-full text-sm font-medium text-danger" role="list">
          {conflicts.map((c) => (
            <li key={c.date}>
              לא נוצר שיעור ב־{formatDate(c.date)}:{" "}
              {c.kind === "ambiguous" ? "יש באותה שעה כמה שיעורים, ולא ברור לאיזה לצרף." : "באותה שעה כבר יש שיעור של משבצת אחרת."}
            </li>
          ))}
          {changed.map((d) => (
            <li key={`changed-${d}`}>השיעור של {formatDate(d)} לא צורף למשבצת: הוא השתנה בזמן החידוש. בפתיחה הבאה של הדף זה ייבדק שוב.</li>
          ))}
        </ul>
      )}
      {!stopped && (
        <details className="disclosure basis-full">
          <summary>שינוי המשבצת מכאן והלאה</summary>
          <SeriesChangeForm
            spaceId={spaceId}
            seriesId={series.id}
            weekday={series.weekday}
            time={series.time}
            today={today}
            nextDate={slotDates(series, today, addDays(today, 7))[0] ?? today}
          />
        </details>
      )}
    </li>
  );
}
