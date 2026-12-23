import { assert, assertAlmostEquals, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { distanceM, simplifyLine, splitLine } from "./geo.ts";
import { HERE_MAX_RADIUS_M, HerePriceProvider, mapHerePrices } from "./here.ts";
import { LitrahintaPriceProvider } from "./litrahinta.ts";
import { OpenRouteService, RouteNotFoundError } from "./ors.ts";
import { parseRouteSearch, secretsMatch } from "./request.ts";
import { InputError, type Position, UpstreamError } from "./types.ts";

const price = (over = {}) => ({
  fuelType: "13", unit: "Liter", currency: "EUR", modified: "2026-12-20T10:00:00.000Z", price: 1.759, ...over,
});
const station = (id: string, prices = [price()]) => ({
  id, name: "Asema", position: { lat: 60.7, lng: 24.5 }, prices,
  address: { street: "Tie", houseNumber: "1", city: "Lahti" },
});
type Call = { url: URL; body: { corridor: { lat: number; lng: number }[]; width: number } };
function mockFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const fn = (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: new URL(String(url)), body: JSON.parse(String(init?.body)) };
    calls.push(call);
    return Promise.resolve(respond(call));
  };
  return { calls, fn: fn as typeof fetch };
}

Deno.test("etäisyys pohjoisessa", () => {
  assertAlmostEquals(distanceM([24, 60], [25, 60]), 55_660, 200);
});

Deno.test("yksinkertaistus säilyttää mutkan ja poistaa turhat pisteet", () => {
  const line: Position[] = [[24, 60], [24.1, 60.0001], [24.2, 60], [24.3, 60.1], [24.4, 60]];
  assertEquals(simplifyLine(line, 200), [[24, 60], [24.2, 60], [24.3, 60.1], [24.4, 60]]);
});

Deno.test("jako pitää osat rajassa ja viivan yhtenäisenä", () => {
  const parts = splitLine([[24, 60], [27, 60], [27, 61]], 50_000);
  for (const part of parts) {
    let length = 0;
    for (let i = 1; i < part.length; i++) length += distanceM(part[i - 1], part[i]);
    assert(length <= 50_001);
  }
  for (let i = 1; i < parts.length; i++) assertEquals(parts[i][0], parts[i - 1].at(-1));
  assertEquals(parts[0][0], [24, 60]);
  assertEquals(parts.at(-1)!.at(-1), [27, 61]);
});

Deno.test("HERE: polttoaineet, arviot ja muut valuutat", () => {
  assertEquals(
    mapHerePrices([
      price({ fuelType: "56", price: 1.8 }),
      price(),
      price({ fuelType: 1, price: 1.6 }),
      price({ fuelType: "60", errorMargin: 0.02 }),
    ]).map((p) => [p.fuel_type, p.price_eur]),
    [["95E10", 1.759], ["Diesel", 1.6]],
  );
  assertEquals(mapHerePrices([price({ currency: "SEK" }), price({ price: undefined }), price({ modified: undefined })]), []);
});

Deno.test("HERE: sivutus, kaksoiskappaleet ja koordinaattien järjestys", async () => {
  const mock = mockFetch(({ url }) =>
    url.searchParams.get("offset") === "0"
      ? Response.json({ total: 101, stations: Array.from({ length: 100 }, (_, i) => station(`s${i}`)) })
      : Response.json({ total: 101, stations: [station("s0")] })
  );
  const result = await new HerePriceProvider("k", "https://here.test", mock.fn)
    .fetchAlongLine([[24, 60.7], [25, 60.7]], 2000);
  assertEquals(result.length, 100);
  assertEquals(result[0].address, "Tie 1");
  assertEquals(mock.calls.length, 2);
  assertEquals(mock.calls[0].body, { corridor: [{ lat: 60.7, lng: 24 }, { lat: 60.7, lng: 25 }], width: 5000 });
});

Deno.test("HERE: pitkä reitti jaetaan ja kustannuskatto pitää", async () => {
  const mock = mockFetch(() => Response.json({ total: 0, stations: [] }));
  const provider = new HerePriceProvider("k", "https://here.test", mock.fn);
  await provider.fetchAlongLine([[25, 60.2], [27, 68]], 5000);
  assert(mock.calls.length > 1);
  for (const { body } of mock.calls) {
    const line = body.corridor.map((p) => [p.lng, p.lat] as Position);
    let length = 0;
    for (let i = 1; i < line.length; i++) length += distanceM(line[i - 1], line[i]);
    assert(2 * length * body.width <= 5000e6);
  }
  await assertRejects(() => provider.fetchAlongLine([[0, 0], [60, 0]], 9000), UpstreamError);
  await assertRejects(() => provider.fetchAlongLine([[24, 60], [25, 60]], HERE_MAX_RADIUS_M + 1), RangeError);
});

Deno.test("HERE: virhe ei paljasta avainta", async () => {
  for (const fn of [
    mockFetch(() => new Response("SALAINEN", { status: 403 })).fn,
    (() => Promise.reject(new Error("https://x?apiKey=SALAINEN"))) as typeof fetch,
  ]) {
    const error = await assertRejects(
      () => new HerePriceProvider("SALAINEN", "https://here.test", fn).fetchAlongLine([[24, 60], [25, 60]], 0),
      UpstreamError,
    );
    assert(!`${error.message}${error.stack}`.includes("SALAINEN"));
  }
});

Deno.test("Litrahinta: yksiköt, rajaus reitille ja yksi haku", async () => {
  let calls = 0;
  const fetchFn = (() => {
    calls++;
    return Promise.resolve(Response.json({
      fields: ["id", "name", "slug", "city", "lat", "lon", "p95", "p98", "pdiesel", "country", "t95", "t98", "tdiesel"],
      stations: [
        [3, "Lähellä", "l", "Turku", 60.71, 24.5, 2099, null, 2299, "FI", 1795780140, null, 1795780140],
        [4, "Hinnaton", "h", "Turku", 60.7, 24.9, null, null, null, "FI", null, null, null],
        [5, "Kaukana", "k", "Oulu", 65, 25.5, 1999, null, null, "FI", 1795780140, null, null],
      ],
    }));
  }) as typeof fetch;
  const provider = new LitrahintaPriceProvider("https://l.test", fetchFn);
  const found = await provider.fetchAlongLine([[24, 60.7], [25, 60.7]], 2000);
  assertEquals(found.map((s) => s.name), ["Lähellä", "Hinnaton"]);
  assertEquals(found[0].prices, [
    { fuel_type: "95E10", price_eur: 2.099, reported_at: "2026-11-27T11:49:00.000Z" },
    { fuel_type: "Diesel", price_eur: 2.299, reported_at: "2026-11-27T11:49:00.000Z" },
  ]);
  assertEquals(found[1].prices, []);
  await provider.fetchAlongLine([[25, 64.9], [26, 65.1]], 5000);
  assertEquals(calls, 1);
});

Deno.test("OpenRouteService: viiva ilman korkeutta ja virheet", async () => {
  const ok = mockFetch(() =>
    Response.json({ features: [{
      geometry: { coordinates: [[24, 60, 5], [25, 60, 6]] },
      properties: { summary: { distance: 1234.6, duration: 99.5 } },
    }] })
  );
  assertEquals(await new OpenRouteService("k", "https://ors.test", ok.fn).route([24, 60], [25, 60]), {
    line: [[24, 60], [25, 60]], distance_m: 1235, duration_s: 100,
  });
  assertEquals(ok.calls[0].url.href, "https://ors.test/v2/directions/driving-car/geojson");
  const none = mockFetch(() => Response.json({ error: { code: 2010 } }, { status: 404 }));
  await assertRejects(() => new OpenRouteService("k", "https://ors.test", none.fn).route([0, 0], [1, 1]), RouteNotFoundError);
  const down = mockFetch(() => new Response("x", { status: 503 }));
  await assertRejects(() => new OpenRouteService("k", "https://ors.test", down.fn).route([0, 0], [1, 1]), UpstreamError);
});

Deno.test("pyynnön tarkistus", () => {
  const base = { origin: { lat: 60, lon: 24 }, destination: { lat: 61, lon: 25, name: "Työ" } };
  const parsed = parseRouteSearch(base);
  assertEquals([parsed.fuelType, parsed.maxDetourKm, parsed.save], ["95E10", 2, null]);
  assertEquals(parsed.destination, { name: "Työ", position: [25, 61] });
  assertEquals(parseRouteSearch({ ...base, save: { name: " Työ ", is_default: true } }).save, { name: "Työ", isDefault: true });
  for (const bad of [null, [], {}, { ...base, origin: { lat: 91, lon: 0 } }, { ...base, origin: { lat: NaN, lon: 0 } },
    { ...base, fuel_type: "E85" }, { ...base, max_detour_km: 10 }, { ...base, max_detour_km: "2" }, { ...base, save: { name: " " } }]) {
    assertThrows(() => parseRouteSearch(bad), InputError);
  }
});

Deno.test("salaisuuden vertailu", async () => {
  assert(await secretsMatch("a", "a"));
  assert(!await secretsMatch("b", "a"));
  assert(!await secretsMatch(null, "a"));
});
