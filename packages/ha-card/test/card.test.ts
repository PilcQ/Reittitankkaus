import type { FuelRouteCard, StationResult } from "@reittitankkaus/ui-card";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/index.ts";
import { type Hass, numberLocale } from "../src/hass.ts";
import { HomeAssistantAdapter } from "../src/home-assistant-adapter.ts";
import { type CardConfig, ReittitankkausCard } from "../src/reittitankkaus-card.ts";

const station = (id: string, price: number | null): StationResult => ({
  station_id: id, provider_station_id: id, name: `Asema ${id}`, brand: null, address: null, city: "Lahti",
  lat: 60.7, lon: 25.2, price_eur: price, reported_at: price ? new Date().toISOString() : null,
  distance_from_route_m: 100, route_fraction: 0.5,
});
const ROUTE = {
  id: "r1", name: "Kotiin", origin_name: "Työ", destination_name: "Koti", distance_m: 60_000, duration_s: 2700,
  fuel_type: "95E10", max_detour_km: 2, is_default: true,
};
const entity = (entity_id: string, state: string, attributes = {}) => ({ entity_id, state, attributes });
const at = (latitude: number, longitude: number) => ({ latitude, longitude });

let sent: Record<string, unknown>[];
let answers: Record<string, unknown>;
let notify: (event: unknown) => void;
const stop = vi.fn();

function makeHass(changes: Partial<Hass> = {}): Hass {
  return {
    states: {
      "zone.home": entity("zone.home", "0", { ...at(60.2, 24.9), friendly_name: "Koti" }),
      "person.a": entity("person.a", "not_home", { ...at(60.5, 25), user_id: "u1" }),
      "person.b": entity("person.b", "home", { user_id: "u2" }),
      "device_tracker.auto": entity("device_tracker.auto", "not_home", at(61, 26)),
    },
    user: { id: "u1", is_admin: true },
    locale: { language: "fi", number_format: "language" },
    themes: { darkMode: false },
    connection: {
      subscribeMessage: vi.fn((callback) => {
        notify = callback;
        return Promise.resolve(stop);
      }),
    },
    callWS: vi.fn(async (message) => {
      sent.push(message);
      const answer = answers[message.type.split("/")[1]];
      if (answer instanceof Error || (answer as { code?: unknown })?.code) throw answer;
      return answer;
    }) as Hass["callWS"],
    ...changes,
  };
}

beforeEach(() => {
  localStorage.clear();
  stop.mockClear();
  sent = [];
  answers = {
    routes: [ROUTE],
    stations: [station("1", 1.8), station("2", 1.9), station("3", null)],
    route_line: [[24.9, 60.2], [25.6, 60.9]],
  };
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("HomeAssistantAdapter", () => {
  const adapter = (hass: Hass, chosen?: string) => new HomeAssistantAdapter(() => hass, () => chosen);

  it("lähettää integraation komennot", async () => {
    const a = adapter(makeHass());
    const options = { fuel_type: "Diesel", max_detour_km: 3 } as const;
    await a.findStations({ kind: "saved", route_id: "r1" }, options);
    await a.findStations({ kind: "line", line: [[1, 2], [3, 4]] }, options);
    await a.planTrip({
      origin: { name: "Nykyinen sijainti", position: [25, 60], is_current: true },
      destination: { name: "Lahti", detail: "Lahti", position: [25.6, 60.9] },
      save: null,
      ...options,
    });
    expect(sent).toEqual([
      { type: "reittitankkaus/stations", route_id: "r1", ...options },
      { type: "reittitankkaus/stations", line: [[1, 2], [3, 4]], ...options },
      {
        type: "reittitankkaus/plan",
        origin: { name: null, position: [25, 60] },
        destination: { name: "Lahti", position: [25.6, 60.9] },
        save: null,
        ...options,
      },
    ]);
  });

  it.each([
    [{ code: "quota" }, "quota"],
    [{ code: "api_key" }, "api_key"],
    [{ code: "route_not_found" }, "route_not_found"],
    [{ code: "unknown_command" }, "unavailable"],
    [{ code: 3 }, "network"],
  ])("muuttaa virheen %o kortin virheeksi", async (error, code) => {
    answers.places = error;
    await expect(adapter(makeHass()).searchPlaces("x")).rejects.toMatchObject({ code });
  });

  it("tarjoaa alueet valmiina paikkoina", async () => {
    expect(await adapter(makeHass()).getSavedPlaces()).toEqual([{ name: "Koti", position: [24.9, 60.2] }]);
  });

  it("etsii myös alueiden nimistä", async () => {
    const lahti = { name: "Lahti", detail: "Päijät-Häme", position: [25.6, 60.9] };
    answers.places = [lahti];
    expect(await adapter(makeHass()).searchPlaces("kot")).toEqual([
      { name: "Koti", position: [24.9, 60.2] }, lahti,
    ]);
    expect(await adapter(makeHass()).searchPlaces("lah")).toEqual([lahti]);
  });

  it("käyttää ensin valittua entiteettiä ja sitten käyttäjän henkilöä", async () => {
    const position = async (hass: Hass, chosen?: string) =>
      (await adapter(hass, chosen).getCurrentPosition()).position;
    expect(await position(makeHass(), "device_tracker.auto")).toEqual([26, 61]);
    expect(await position(makeHass())).toEqual([25, 60.5]);
    // Verkosta tunnistettu laite on kotona ilman koordinaatteja.
    expect(await position(makeHass({ user: { id: "u2", is_admin: true } }))).toEqual([24.9, 60.2]);
    await expect(position(makeHass(), "person.puuttuu")).rejects.toMatchObject({ code: "location" });
  });

  it("kysyy selaimelta, kun käyttäjällä ei ole henkilöä", async () => {
    vi.spyOn(navigator.geolocation, "getCurrentPosition").mockImplementation((ok) =>
      ok({ coords: { latitude: 62, longitude: 27 } } as GeolocationPosition)
    );
    const place = await adapter(makeHass({ user: { id: "u3", is_admin: true } })).getCurrentPosition();
    expect(place).toEqual({ name: "Nykyinen sijainti", position: [27, 62], is_current: true });
  });
});

describe("numberLocale", () => {
  it.each([
    ["language", "1,5"], ["comma_decimal", "1.5"], ["decimal_comma", "1,5"], ["space_comma", "1,5"],
    ["none", "1.5"], ["quote_decimal", "1.5"],
  ])("%s", (number_format, expected) => {
    expect(new Intl.NumberFormat(numberLocale({ language: "fi", number_format })).format(1.5)).toBe(expected);
  });
});

describe("lataus", () => {
  it("odottaa Home Assistantin sovellusta, joka vaihtaa komponenttirekisterin", async () => {
    document.body.append(document.createElement("home-assistant"));
    let ready = false;
    const loading = import("../src/app-ready.ts?odotus" as string).then(() => (ready = true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ready).toBe(false);
    customElements.define("home-assistant", class extends HTMLElement {});
    await loading;
  });
});

describe("reittitankkaus-card", () => {
  async function mount(hass = makeHass(), config: Partial<CardConfig> = {}) {
    const card = document.createElement("reittitankkaus-card") as ReittitankkausCard;
    card.setConfig({ type: "custom:reittitankkaus-card", ...config });
    card.hass = hass;
    document.body.append(card);
    const inner = await vi.waitFor(() => {
      const el = card.shadowRoot!.querySelector<FuelRouteCard>("fuel-route-card")!;
      expect(el.shadowRoot!.querySelector(".sign h3")?.textContent).toBe("Asema 1");
      return el;
    });
    return { card, inner };
  }
  const stationCalls = () => sent.filter((m) => m.type === "reittitankkaus/stations").length;

  it("on kortinvalitsimessa", () => {
    expect(window.customCards).toMatchObject([{ type: "reittitankkaus-card" }]);
    expect(ReittitankkausCard.getConfigForm().schema.map((s) => s.name)).toContain("position_entity");
  });

  it("näyttää reitin, hinnat ja kartan", async () => {
    const { card } = await mount();
    await vi.waitFor(() => expect(card.shadowRoot!.querySelector(".route-line")).not.toBeNull());
    const pins = [...card.shadowRoot!.querySelectorAll(".station-pin")];
    expect(pins.map((p) => p.textContent)).toEqual(["1,800", "1,900", ""]);
    // Leafletin tyylit ovat voimassa myös varjopuussa.
    expect(getComputedStyle(pins[0]).position).toBe("absolute");
    expect(card.shadowRoot!.querySelector<HTMLElement>(".route-map")!.offsetHeight).toBe(320);
  });

  it("ei hae mitään uudelleen, kun Home Assistantin tilat muuttuvat", async () => {
    const { card, inner } = await mount();
    const before = sent.length;
    const adapter = inner.adapter;
    card.hass = { ...card.hass!, states: {} };
    await card.updateComplete;
    expect(inner.adapter).toBe(adapter);
    expect(sent.length).toBe(before);
  });

  it("vaihtaa teeman ja kielen", async () => {
    const { card, inner } = await mount();
    card.hass = { ...card.hass!, themes: { darkMode: true }, locale: { language: "en", number_format: "language" } };
    await card.updateComplete;
    await inner.updateComplete;
    expect(inner.theme).toBe("dark");
    const map = card.shadowRoot!.querySelector<HTMLElement>(".route-map")!;
    expect(map.dataset.theme).toBe("dark");
    expect(map.getAttribute("aria-label")).toBe("Map of the route and stations");
    expect(card.shadowRoot!.querySelector(".station-pin")!.textContent).toBe("1.800");
  });

  it("päivittää hinnat, kun integraatio kertoo uusista, ja lopettaa tilauksen", async () => {
    const { card } = await mount();
    const before = stationCalls();
    notify({ type: "prices" });
    await vi.waitFor(() => expect(stationCalls()).toBe(before + 1));
    card.remove();
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
  });

  it("noudattaa asetuksia", async () => {
    const { card } = await mount(makeHass(), { show_map: false });
    expect(card.shadowRoot!.querySelector(".route-map")).toBeNull();
    card.setConfig({ type: "custom:reittitankkaus-card", touch_pan: "two_fingers" });
    await vi.waitFor(() => expect(card.shadowRoot!.querySelector(".route-map.two-fingers")).not.toBeNull());
    expect(card.shadowRoot!.querySelectorAll(".station-pin").length).toBe(3);
    expect(() => card.setConfig({ type: "x", litres: -1 })).toThrow();
  });
});
