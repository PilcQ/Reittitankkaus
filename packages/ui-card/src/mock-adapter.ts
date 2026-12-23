import type { FuelRouteAdapter, PriceSource } from "./adapter.ts";
import {
  FUEL_TYPES,
  type FuelType,
  type Place,
  type Position,
  type RouteLine,
  type SavedRoute,
  type SearchOptions,
  type SearchTarget,
  type StationResult,
  type TripRequest,
  type TripResult,
} from "./types.ts";

// Paikkakunnat ovat oikeita, mutta asemat ja hinnat ovat keksittyjä.
const PLACES: Place[] = [
  { name: "Helsinki", detail: "Uusimaa", position: [24.941, 60.17] },
  { name: "Hämeenlinna", detail: "Kanta-Häme", position: [24.459, 60.996] },
  { name: "Joensuu", detail: "Pohjois-Karjala", position: [29.763, 62.601] },
  { name: "Jyväskylä", detail: "Keski-Suomi", position: [25.747, 62.242] },
  { name: "Kuopio", detail: "Pohjois-Savo", position: [27.678, 62.892] },
  { name: "Lahti", detail: "Päijät-Häme", position: [25.661, 60.983] },
  { name: "Oulu", detail: "Pohjois-Pohjanmaa", position: [25.468, 65.012] },
  { name: "Pori", detail: "Satakunta", position: [21.797, 61.485] },
  { name: "Rovaniemi", detail: "Lappi", position: [25.72, 66.503] },
  { name: "Tampere", detail: "Pirkanmaa", position: [23.761, 61.498] },
  { name: "Turku", detail: "Varsinais-Suomi", position: [22.267, 60.452] },
  { name: "Vaasa", detail: "Pohjanmaa", position: [21.616, 63.096] },
];

const place = (name: string) => PLACES.find((p) => p.name === name)!;

interface MockStation {
  id: number;
  name: string;
  city: string;
  fraction: number;
  offRouteM: number;
  /** 95E10, 98E5, Diesel. null = asema ei myy tai hinta puuttuu. */
  prices: [number | null, number | null, number | null];
  /** Hinnan ikä tunteina. */
  ageH: number;
}

const WORK: MockStation[] = [
  { id: 1, name: "Tolppa Hatanpää", city: "Tampere", fraction: 0.03, offRouteM: 640, prices: [1.879, 1.979, 1.769], ageH: 1.2 },
  { id: 2, name: "Marjamäen Kylmäasema", city: "Lempäälä", fraction: 0.2, offRouteM: 380, prices: [1.824, 1.929, 1.712], ageH: 0.6 },
  { id: 3, name: "Moottoritien Tankki", city: "Lempäälä", fraction: 0.24, offRouteM: 90, prices: [1.899, 1.999, 1.789], ageH: 53 },
  { id: 4, name: "Viialan Bensa", city: "Akaa", fraction: 0.42, offRouteM: 3900, prices: [1.796, 1.899, 1.689], ageH: 120 },
  { id: 5, name: "Tolppa Toijala", city: "Akaa", fraction: 0.49, offRouteM: 1750, prices: [1.839, null, 1.729], ageH: 2.4 },
  { id: 6, name: "Iittalan Huolto", city: "Hämeenlinna", fraction: 0.71, offRouteM: 820, prices: [1.869, 1.969, 1.759], ageH: 290 },
  { id: 7, name: "Parolan Kylmäasema", city: "Hattula", fraction: 0.87, offRouteM: 1480, prices: [1.834, 1.939, 1.704], ageH: 3.5 },
  { id: 8, name: "Linnan Tankki", city: "Hämeenlinna", fraction: 0.97, offRouteM: 560, prices: [1.849, 1.949, 1.739], ageH: 0.3 },
];

const COTTAGE: MockStation[] = [
  { id: 21, name: "Tolppa Seppälä", city: "Jyväskylä", fraction: 0.02, offRouteM: 450, prices: [1.859, 1.959, 1.749], ageH: 1 },
  { id: 22, name: "Laukaan Portti", city: "Laukaa", fraction: 0.18, offRouteM: 240, prices: [1.844, 1.949, 1.734], ageH: 4 },
  { id: 23, name: "Suolahden Bensa", city: "Äänekoski", fraction: 0.27, offRouteM: 6400, prices: [1.809, 1.909, 1.699], ageH: 6 },
  { id: 24, name: "Rautalammin Tankki", city: "Rautalampi", fraction: 0.55, offRouteM: 1900, prices: [1.919, null, 1.809], ageH: 400 },
  { id: 25, name: "Suonenjoen Kylmäasema", city: "Suonenjoki", fraction: 0.68, offRouteM: 1200, prices: [1.829, 1.934, 1.719], ageH: 2 },
  { id: 26, name: "Tolppa Matkus", city: "Kuopio", fraction: 0.93, offRouteM: 310, prices: [1.814, 1.919, 1.709], ageH: 0.8 },
];

/** Harva reitti: 95E10 puuttuu läheltä ja dieselillä on yksi hinta. */
const NORTH: MockStation[] = [
  { id: 41, name: "Simon Tankki", city: "Simo", fraction: 0.38, offRouteM: 300, prices: [null, null, 1.779], ageH: 170 },
  { id: 43, name: "Haukiputaan Bensa", city: "Oulu", fraction: 0.1, offRouteM: 900, prices: [null, null, null], ageH: 0 },
  { id: 44, name: "Kemin Kylmäasema", city: "Kemi", fraction: 0.48, offRouteM: 1300, prices: [null, null, null], ageH: 0 },
  { id: 45, name: "Tolppa Muurola", city: "Rovaniemi", fraction: 0.89, offRouteM: 150, prices: [null, null, null], ageH: 0 },
  { id: 42, name: "Tervolan Huolto", city: "Tervola", fraction: 0.67, offRouteM: 6200, prices: [1.909, null, 1.799], ageH: 240 },
];

function toResults(
  stations: MockStation[],
  line: Position[],
  { fuel_type, max_detour_km }: SearchOptions,
): StationResult[] {
  const fuel = FUEL_TYPES.indexOf(fuel_type);
  const [start, end] = [line[0], line[line.length - 1]];
  return stations
    .filter((s) => s.offRouteM <= max_detour_km * 1000)
    .map((s) => ({
      station_id: s.id,
      provider_station_id: String(s.id),
      name: s.name,
      brand: null,
      address: null,
      city: s.city,
      lat: start[1] + (end[1] - start[1]) * s.fraction,
      lon: start[0] + (end[0] - start[0]) * s.fraction,
      price_eur: s.prices[fuel],
      reported_at: s.prices[fuel] === null
        ? null
        : new Date(Date.now() - s.ageH * 3_600_000).toISOString(),
      distance_from_route_m: s.offRouteM,
      route_fraction: s.fraction,
    }))
    .sort((a, b) =>
      (a.price_eur ?? Infinity) - (b.price_eur ?? Infinity) || a.distance_from_route_m - b.distance_from_route_m
    );
}

function straightRoute(from: Position, to: Position): RouteLine {
  const rad = Math.PI / 180;
  const dy = (to[1] - from[1]) * 111_320;
  const dx = (to[0] - from[0]) * 111_320 * Math.cos(((from[1] + to[1]) / 2) * rad);
  const distance_m = Math.round(Math.hypot(dx, dy) * 1.2);
  return { line: [from, to], distance_m, duration_s: Math.round(distance_m / 23) };
}

/** Testidata kehitykseen, testeihin ja esittelyyn. Muutokset säilyvät vain muistissa. */
export class MockAdapter implements FuelRouteAdapter {
  readonly maxDetourKm = 10;
  // Hinnat ovat keksittyjä, joten nimi ei saa väittää niitä palvelun omiksi.
  readonly priceSource: PriceSource = {
    label: "Litrahinta.net (esimerkki)",
    url: "https://litrahinta.net",
    // Keksityn aseman tunnus veisi oikean aseman lomakkeelle, joten linkki on yleinen.
    reportUrl: () => "https://litrahinta.net/ilmoita",
  };
  readonly attributions = [
    { label: "© openrouteservice.org by HeiGIT", url: "https://openrouteservice.org" },
    { label: "Asemat ja kartta © OpenStreetMapin tekijät (ODbL)", url: "https://www.openstreetmap.org/copyright" },
  ];
  readonly isDemo = true;

  private routes: (SavedRoute & { line: Position[]; stations: MockStation[] })[];

  constructor(private readonly delayMs = 400) {
    const route = (
      id: string,
      name: string,
      from: string,
      to: string,
      distance_m: number,
      duration_s: number,
      fuel_type: FuelType,
      is_default: boolean,
      stations: MockStation[],
    ) => ({
      id, name, origin_name: from, destination_name: to, distance_m, duration_s, fuel_type,
      max_detour_km: 2, is_default, stations,
      line: [place(from).position, place(to).position],
    });
    this.routes = [
      route("tyo", "Työmatka", "Tampere", "Hämeenlinna", 78_400, 3_240, "95E10", true, WORK),
      route("mokki", "Mökki", "Jyväskylä", "Kuopio", 146_000, 6_480, "Diesel", false, COTTAGE),
      route("lappi", "Lapin reissu", "Oulu", "Rovaniemi", 218_000, 9_900, "95E10", false, NORTH),
    ];
  }

  private wait(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, this.delayMs));
  }

  async getSavedRoutes(): Promise<SavedRoute[]> {
    await this.wait();
    return this.routes.map(({ line: _line, stations: _stations, ...route }) => route);
  }

  async setDefaultRoute(routeId: string | null): Promise<void> {
    await this.wait();
    this.routes = this.routes.map((r) => ({ ...r, is_default: r.id === routeId }));
  }

  async deleteRoute(routeId: string): Promise<void> {
    await this.wait();
    this.routes = this.routes.filter((r) => r.id !== routeId);
  }

  async findStations(target: SearchTarget, options: SearchOptions): Promise<StationResult[]> {
    await this.wait();
    if (target.kind === "line") return toResults(COTTAGE, target.line, options);
    const route = this.routes.find((r) => r.id === target.route_id);
    return route ? toResults(route.stations, route.line, options) : [];
  }

  async planTrip(request: TripRequest): Promise<TripResult> {
    await this.wait();
    const route = straightRoute(request.origin.position, request.destination.position);
    let saved_route_id: string | null = null;
    if (request.save) {
      saved_route_id = `mock-${this.routes.length + 1}`;
      if (request.save.is_default) {
        this.routes = this.routes.map((r) => ({ ...r, is_default: false }));
      }
      this.routes.push({
        id: saved_route_id,
        name: request.save.name,
        origin_name: request.origin.name,
        destination_name: request.destination.name,
        distance_m: route.distance_m,
        duration_s: route.duration_s,
        fuel_type: request.fuel_type,
        max_detour_km: request.max_detour_km,
        is_default: request.save.is_default,
        line: route.line,
        stations: COTTAGE,
      });
    }
    return {
      route,
      saved_route_id,
      stations: toResults(COTTAGE, route.line, request),
    };
  }

  async getSavedPlaces(): Promise<Place[]> {
    return [
      { ...place("Hämeenlinna"), name: "Työ", detail: "Hämeenlinna" },
      { ...place("Kuopio"), name: "Mökki", detail: "Kuopio" },
    ];
  }

  async searchPlaces(query: string): Promise<Place[]> {
    await this.wait();
    const q = query.toLocaleLowerCase("fi");
    return PLACES.filter((p) => p.name.toLocaleLowerCase("fi").startsWith(q)).slice(0, 5);
  }

  async getCurrentPosition(): Promise<Place> {
    await this.wait();
    return { ...place("Tampere"), is_current: true };
  }
}
