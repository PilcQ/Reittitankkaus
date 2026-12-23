import { withSupabase } from "@supabase/server";
import { Photon } from "../_shared/photon.ts";
import { requireEnv } from "../_shared/providers.ts";
import { parsePlaceQuery } from "../_shared/request.ts";
import { InputError, UpstreamError } from "../_shared/types.ts";

const fail = (status: number, error: string) => Response.json({ error }, { status });

// Paikkahaku uuden matkan lomakkeelle. Kulkee palvelimen kautta, jotta avain ei näy selaimessa.
export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "Käytä POST-kutsua");

    let query: string;
    try {
      query = parsePlaceQuery(await req.json());
    } catch (error) {
      return fail(400, error instanceof InputError ? error.message : "Pyyntö ei ole JSON-muodossa");
    }

    const quota = await ctx.supabaseAdmin.rpc("consume_place_search", {
      p_user_id: ctx.userClaims!.id,
      p_daily_limit: Number(Deno.env.get("PLACE_SEARCH_DAILY_LIMIT") ?? 200),
    });
    if (quota.error) throw quota.error;
    if (!quota.data) return fail(429, "Päivän hakuraja on täynnä");

    try {
      const photon = new Photon(requireEnv("ORS_API_KEY"), Deno.env.get("PHOTON_BASE_URL"));
      return Response.json({ places: await photon.search(query) });
    } catch (error) {
      if (!(error instanceof UpstreamError)) throw error;
      console.error(error.message);
      return fail(502, "Paikkahaku ei vastaa juuri nyt");
    }
  }),
};
