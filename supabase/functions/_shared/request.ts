import { FUEL_TYPES, type FuelType, InputError, type Position } from "./types.ts";

export interface Place {
  name: string | null;
  position: Position;
}

export interface RouteSearchInput {
  origin: Place;
  destination: Place;
  fuelType: FuelType;
  maxDetourKm: number;
  save: { name: string; isDefault: boolean } | null;
}

/** Sama yläraja kuin tietokannassa. */
const MAX_DETOUR_KM = 50;

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InputError(`${field} puuttuu tai on virheellinen`);
  }
  return value as Record<string, unknown>;
}

function place(value: unknown, field: string): Place {
  const { lat, lon, name } = record(value, field);
  if (
    typeof lat !== "number" || typeof lon !== "number" ||
    !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)
  ) {
    throw new InputError(`${field}: lat ja lon ovat pakollisia`);
  }
  return { name: typeof name === "string" ? name.slice(0, 200) : null, position: [lon, lat] };
}

export function parseRouteSearch(body: unknown): RouteSearchInput {
  const input = record(body, "Pyyntö");
  const fuelType = input.fuel_type ?? "95E10";
  if (!FUEL_TYPES.includes(fuelType as FuelType)) {
    throw new InputError(`fuel_type on jokin näistä: ${FUEL_TYPES.join(", ")}`);
  }
  const maxDetourKm = input.max_detour_km ?? 2;
  if (typeof maxDetourKm !== "number" || !(maxDetourKm >= 0 && maxDetourKm <= MAX_DETOUR_KM)) {
    throw new InputError(`max_detour_km on 0–${MAX_DETOUR_KM}`);
  }
  let save: RouteSearchInput["save"] = null;
  if (input.save !== undefined && input.save !== null) {
    const s = record(input.save, "save");
    const name = typeof s.name === "string" ? s.name.trim() : "";
    if (name.length < 1 || name.length > 100) throw new InputError("save.name on 1–100 merkkiä");
    save = { name, isDefault: s.is_default === true };
  }
  return {
    origin: place(input.origin, "origin"),
    destination: place(input.destination, "destination"),
    fuelType: fuelType as FuelType,
    maxDetourKm,
    save,
  };
}

export function parsePlaceQuery(body: unknown): string {
  const { query } = record(body, "Pyyntö");
  const text = typeof query === "string" ? query.trim() : "";
  if (text.length < 2 || text.length > 100) throw new InputError("query on 2–100 merkkiä");
  return text;
}

/** Vertaa salaisuudet vakioajassa. */
export async function secretsMatch(given: string | null, expected: string): Promise<boolean> {
  if (!given) return false;
  const digest = async (s: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
