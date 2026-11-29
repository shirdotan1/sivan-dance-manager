/** A failed renewal of the weekly slots (space page and its management page). */
export function RenewalAlert({ error }: { error: string }) {
  return (
    <p role="alert" className="mb-4 rounded-2xl bg-danger-soft p-3 text-sm font-medium">
      חידוש השיעורים של המשבצות נכשל כרגע, ולכן ייתכן ששיעורים קרובים חסרים ברשימה. השיעורים שכבר קיימים מוצגים; פתיחה מחדש של הדף
      תנסה שוב.
      <span className="block font-normal text-muted" dir="auto">
        ({error})
      </span>
    </p>
  );
}
