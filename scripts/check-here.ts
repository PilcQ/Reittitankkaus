// Tarkistaa, kattaako HERE Suomen polttoainehinnat. Tulostaa vain lukumääriä: repon lokit ovat julkisia,
// eikä niihin saa päätyä HEREn aineistoa. Tekee 3 hakua.
import { type HereStation, mapHerePrices } from "../supabase/functions/_shared/here.ts";

const key = Deno.env.get("HERE_API_KEY");
if (!key) {
  console.error("HERE_API_KEY puuttuu. Lisää se: Settings > Secrets and variables > Actions");
  Deno.exit(1);
}

const areas: Record<string, string> = {
  Helsinki: "60.20,24.94",
  Tampere: "61.50,23.79",
  Oulu: "65.01,25.47",
};
const count = (map: Map<string, number>, k: string) => map.set(k, (map.get(k) ?? 0) + 1);

let usable = 0;
for (const [name, center] of Object.entries(areas)) {
  let response: Response;
  try {
    response = await fetch(
      `https://fuel.hereapi.com/v3/stations?in=circle:${center};r=15000&returnAllStations=true&limit=100&apiKey=${key}`,
      { signal: AbortSignal.timeout(20_000) },
    );
  } catch {
    console.error(`${name}: HERE ei vastannut`); // Ei alkuperäistä virhettä: siinä voi olla avain.
    Deno.exit(1);
  }
  if (!response.ok) {
    await response.body?.cancel();
    console.error(`${name}: HERE vastasi virheellä ${response.status}`);
    Deno.exit(1);
  }
  const { total = 0, stations = [] } = await response.json() as { total?: number; stations?: HereStation[] };
  const codes = new Map<string, number>();
  const mapped = new Map<string, number>();
  let real = 0, estimated = 0, unpriced = 0, fresh = 0;
  for (const s of stations) {
    for (const p of s.prices ?? []) {
      count(codes, `${p.fuelType} (${p.currency ?? "-"}/${p.unit ?? "-"})`);
      if (p.price === undefined) unpriced++;
      else if (p.errorMargin !== undefined) estimated++;
      else {
        real++;
        if (p.modified && Date.now() - Date.parse(p.modified) < 72 * 3600_000) fresh++;
      }
    }
    for (const p of mapHerePrices(s.prices)) count(mapped, p.fuel_type);
  }
  usable += [...mapped.values()].reduce((a, b) => a + b, 0);
  console.log(`\n${name}: ${total} asemaa, tarkistettu ${stations.length}`);
  console.log(`  Hintoja ${real} (alle 72 h vanhoja ${fresh}), arvioita ${estimated}, ilman hintaa ${unpriced}`);
  console.log("  HEREn polttoainekoodit:", Object.fromEntries(codes));
  console.log("  Meidän polttoaineet:", Object.fromEntries(mapped));
}
console.log(usable > 0 ? "\nHERE antaa Suomen hintoja." : "\nHERE ei anna Suomen hintoja näillä alueilla.");
Deno.exit(usable > 0 ? 0 : 1);
