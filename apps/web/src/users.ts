// Suuntaa-antava käyttäjämäärä samalla mallilla kuin Sveitsin rinteet -sovelluksessa: laite luo
// satunnaisen tunnisteen ja kertoo enintään kerran päivässä olevansa käytössä. Palvelu palauttaa,
// montako eri laitetta on näkynyt 7 päivän aikana. Tunnistetta ei yhdistetä käyttäjätiliin.
const DEVICE = "reittitankkaus:device";
const COUNT = "reittitankkaus:users";

type Store = Pick<Storage, "getItem" | "setItem">;

/**
 * Palauttaa viikon käyttäjämäärän tai null. Ilman tallennustilaa (yksityinen selaus) ei kirjata
 * mitään, koska joka avaus näyttäisi uudelta laitteelta.
 */
export async function weeklyUsers(
  storage: Store,
  fetchFn: typeof fetch = fetch,
  now = new Date(),
): Promise<number | null> {
  const day = now.toLocaleDateString("sv", { timeZone: "Europe/Helsinki" });
  let device: string | null;
  let saved: { day: string; n: number } | null;
  try {
    device = storage.getItem(DEVICE);
    if (!device) {
      device = crypto.randomUUID();
      storage.setItem(DEVICE, device);
    }
    saved = JSON.parse(storage.getItem(COUNT) || "null");
  } catch {
    return null;
  }
  const previous = Number.isInteger(saved?.n) ? saved!.n : null;
  if (saved?.day === day && previous !== null) return previous;
  try {
    const response = await fetchFn(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/record_visit`, {
      method: "POST",
      headers: { apikey: import.meta.env.VITE_SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ device }),
      signal: AbortSignal.timeout(8000),
    });
    const n: unknown = response.ok ? await response.json() : null;
    if (!Number.isInteger(n)) return previous;
    storage.setItem(COUNT, JSON.stringify({ day, n }));
    return n as number;
  } catch {
    return previous;
  }
}
