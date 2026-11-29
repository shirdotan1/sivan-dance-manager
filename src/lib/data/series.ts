import "server-only";
import type { requireUser } from "@/lib/supabase/server";
import { testFault } from "@/lib/testFaults";
import type { LessonSeries } from "@/lib/types";
import { renewSeries, type RenewResult } from "./series-core";

/** Weekly slots for the app (server-only). The logic lives in ./series-core. */
export * from "./series-core";

/**
 * Renews one space's slots for a page view. Call it with the client from
 * requireUser (a real request). A failure is returned, not thrown: the page
 * still renders and shows it (it is logged too).
 */
export async function renewSpace(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  spaceId: string,
): Promise<{ result: RenewResult | null; error: string | null }> {
  try {
    if (await testFault("renewal")) throw new Error("Injected test fault: renewal");
    return { result: await renewSeries(supabase, [spaceId]), error: null };
  } catch (e) {
    console.error("series renewal failed", e);
    return { result: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Slots that still run. */
export const activeSlots = (series: LessonSeries[], today: string) => series.filter((s) => !s.stopsOn || s.stopsOn > today).length;

/** Distinct dates the renewal could not fill (conflicts, or a lesson that changed meanwhile). */
export const attentionDates = (r: RenewResult | null) => new Set([...(r?.conflicts ?? []), ...(r?.changed ?? [])].map((x) => x.date)).size;
