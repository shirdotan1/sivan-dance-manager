import { respond } from "@/lib/api/json";
import { isSignedIn } from "@/lib/auth/access";

/** Projects for the bottom bar's "+" menu, read only when it is opened. */
export async function GET() {
  const { supabase, signedIn } = await isSignedIn();
  if (!signedIn) return respond({ ok: false, status: 401, error: "יש להתחבר מחדש." });
  const { data, error } = await supabase.from("projects").select("id, name").order("created_at").order("id");
  if (error) return respond({ ok: false, status: 500, error: "טעינת הפרויקטים נכשלה." });
  const result = { ok: true as const, projects: data };
  return respond(result);
}
