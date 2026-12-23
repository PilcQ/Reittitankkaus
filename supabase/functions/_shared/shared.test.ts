import { assert, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { LitrahintaPriceProvider } from "./litrahinta.ts";
import { OpenRouteService, RouteNotFoundError } from "./ors.ts";
import { Photon } from "./photon.ts";
import { parsePlaceQuery, parseRouteSearch, secretsMatch } from "./request.ts";
import { InputError, UpstreamError } from "./types.ts";

type Call = { url: URL; body: unknown };
function mockFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const fn = (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: new URL(String(url)), body: JSON.parse(String(init?.body)) };
    calls.push(call);
    return Promise.resolve(respond(call));
  };
  return { calls, fn: fn as typeof fetch };
}

Deno.test("Litrahinta: yksiköt, puuttuvat hinnat ja virheelliset rivit", async () => {
  const fetchFn = ((url: string) => {
    assertEquals(url, "https://l.test/api/kartta.json");
    return Promise.resolve(Response.json({
      fields: ["id", "name", "slug", "city", "lat", "lon", "p95", "p98", "pdiesel", "country", "t95", "t98", "tdiesel"],
      stations: [
        [3, "Hinnallinen", "l", "Turku", 60.71, 24.5, 2099, null, 2299, "FI", 1795780140, null, 1795780140],
        [4, "Hinnaton", "h", "Turku", 60.7, 24.9, null, null, null, "FI", null, null, null],
        [5, "Ei sijaintia", "e", "Oulu", null, null, 1999, null, null, "FI", 1795780140, null, null],
      ],
    }));
  }) as typeof fetch;
  const stations = await new LitrahintaPriceProvider("https://l.test", fetchFn).fetchStations();
  assertEquals(stations.map((s) => [s.id, s.name, s.city, s.lat, s.lon]), [
    ["3", "Hinnallinen", "Turku", 60.71, 24.5],
    ["4", "Hinnaton", "Turku", 60.7, 24.9],
  ]);
  assertEquals(stations[0].prices, [
    { fuel_type: "95E10", price_eur: 2.099, reported_at: "2026-11-27T11:49:00.000Z" },
    { fuel_type: "Diesel", price_eur: 2.299, reported_at: "2026-11-27T11:49:00.000Z" },
  ]);
  assertEquals(stations[1].prices, []);
});

Deno.test("Litrahinta: virhe tai muuttunut muoto ei tyhjennä tietoja", async () => {
  for (const respond of [
    () => new Response("x", { status: 503 }),
    () => Response.json({ stations: [] }),
    () => Response.json({ fields: ["id", "lat", "lon"], stations: [] }),
    () => new Response("<html>"),
  ]) {
    const provider = new LitrahintaPriceProvider("https://l.test", (() => Promise.resolve(respond())) as typeof fetch);
    await assertRejects(() => provider.fetchStations(), UpstreamError);
  }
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

Deno.test("Photon: nimet, tarkenteet ja kaksoiskappaleet", async () => {
  const feature = (properties: Record<string, string>, coordinates: unknown = [25.66, 60.98]) =>
    ({ geometry: { coordinates }, properties });
  let url = new URL("https://x.test");
  const fetchFn = ((u: string) => {
    url = new URL(u);
    return Promise.resolve(Response.json({ features: [
      feature({ name: "Lahti", city: "Lahti", county: "Päijät-Häme" }),
      feature({ name: "Kahvila", street: "Testitie", housenumber: "1", city: "Lahti" }),
      feature({ street: "Testitie", housenumber: "2", district: "Keskusta", city: "Lahti" }),
      feature({ name: "Testitie", city: "Lahti" }),
      feature({ name: "Testitie", city: "Lahti" }, [25.67, 60.99]),
      feature({ city: "Lahti" }),
      feature({ name: "Rikki" }, null),
    ] }));
  }) as typeof fetch;
  const places = await new Photon("k", "https://p.test/v1", fetchFn).search("lahti & co");
  assertEquals(url.pathname, "/v1/api");
  assertEquals([url.searchParams.get("q"), url.searchParams.get("countrycode")], ["lahti & co", "FI"]);
  assertEquals(places.map((p) => [p.name, p.detail]), [
    ["Lahti", undefined],
    ["Kahvila", "Testitie 1, Lahti"],
    ["Testitie 2", "Keskusta, Lahti"],
    ["Testitie", "Lahti"],
  ]);
  assertEquals(places[0].position, [25.66, 60.98]);
  for (const respond of [() => new Response("x", { status: 503 }), () => Response.json({})]) {
    const photon = new Photon("k", "https://p.test", (() => Promise.resolve(respond())) as typeof fetch);
    await assertRejects(() => photon.search("x"), UpstreamError);
  }
});

Deno.test("paikkahaun pyynnön tarkistus", () => {
  assertEquals(parsePlaceQuery({ query: " Lahti " }), "Lahti");
  for (const bad of [null, {}, { query: "a" }, { query: 12 }, { query: "a".repeat(101) }]) {
    assertThrows(() => parsePlaceQuery(bad), InputError);
  }
});

Deno.test("pyynnön tarkistus", () => {
  const base = { origin: { lat: 60, lon: 24 }, destination: { lat: 61, lon: 25, name: "Työ" } };
  const parsed = parseRouteSearch(base);
  assertEquals([parsed.fuelType, parsed.maxDetourKm, parsed.save], ["95E10", 2, null]);
  assertEquals(parsed.destination, { name: "Työ", position: [25, 61] });
  assertEquals(parseRouteSearch({ ...base, save: { name: " Työ ", is_default: true } }).save, { name: "Työ", isDefault: true });
  for (const bad of [null, [], {}, { ...base, origin: { lat: 91, lon: 0 } }, { ...base, origin: { lat: NaN, lon: 0 } },
    { ...base, fuel_type: "E85" }, { ...base, max_detour_km: 51 }, { ...base, max_detour_km: "2" }, { ...base, save: { name: " " } }]) {
    assertThrows(() => parseRouteSearch(bad), InputError);
  }
});

Deno.test("salaisuuden vertailu", async () => {
  assert(await secretsMatch("a", "a"));
  assert(!await secretsMatch("b", "a"));
  assert(!await secretsMatch(null, "a"));
});
