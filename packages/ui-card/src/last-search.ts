import type { Trip } from "./types.ts";

export type LastSearch = { kind: "saved"; route_id: string } | { kind: "trip"; trip: Trip };

const KEY = "reittitankkaus:last-search:v1";

/** Viimeisin haku pysyy vain tällä laitteella. */
export function loadLastSearch(): LastSearch | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as LastSearch | null;
    if (value?.kind === "saved" && typeof value.route_id === "string") return value;
    if (value?.kind === "trip" && Array.isArray(value.trip?.route?.line)) return value;
  } catch {
    // Tallennustila puuttuu käytöstä tai sisältö on rikki: aloitetaan ilman.
  }
  return null;
}

export function storeLastSearch(search: LastSearch): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(search));
  } catch {
    // Tila on täynnä tai estetty: matka näkyy silti nyt, mutta ei seuraavalla kerralla.
  }
}

/** Kutsu, kun käyttäjä kirjautuu ulos: matkan paikat ovat henkilökohtaisia. */
export function clearLastSearch(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Tallennustila puuttuu käytöstä, joten poistettavaakaan ei ole.
  }
}
