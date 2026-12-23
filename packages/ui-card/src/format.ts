export interface CardLocale {
  /** Tekstien kieli. Suomi tai englanti; muilla kielillä näytetään englanti. */
  language: string;
  /** Lukujen muotoilu, jos se poikkeaa kielestä (Home Assistantin number_format). */
  numberLocale?: string;
}

export type Freshness = "fresh" | "aging" | "old";

const DAY_MS = 24 * 3_600_000;
export const FRESH_DAYS = 3;
export const AGING_DAYS = 7;

/** Hinnan tuoreus: alle 3 päivää, 3–7 päivää tai sitä vanhempi. */
export function freshness(iso: string, now = Date.now()): Freshness {
  const days = (now - Date.parse(iso)) / DAY_MS;
  return days < FRESH_DAYS ? "fresh" : days <= AGING_DAYS ? "aging" : "old";
}

export interface PriceParts {
  /** Hinta ilman viimeistä desimaalia, esim. "1,84". */
  main: string;
  /** Kolmas desimaali, joka hintatolpassa on pienempi. */
  last: string;
  full: string;
}

export class Formatter {
  private readonly numbers: string;
  private readonly language: string;

  constructor(locale: CardLocale) {
    this.language = locale.language;
    this.numbers = locale.numberLocale ?? locale.language;
  }

  private number(value: number, digits: number, min = digits): string {
    return new Intl.NumberFormat(this.numbers, {
      minimumFractionDigits: min,
      maximumFractionDigits: digits,
    }).format(value);
  }

  price(eur: number): PriceParts {
    const full = this.number(eur, 3);
    return { main: full.slice(0, -1), last: full.slice(-1), full };
  }

  euros(eur: number): string {
    return new Intl.NumberFormat(this.numbers, { style: "currency", currency: "EUR" }).format(eur);
  }

  integer(value: number): string {
    return this.number(value, 0);
  }

  km(km: number): string {
    return `${this.number(km, 1, 0)} km`;
  }

  distance(metres: number): string {
    if (metres < 1000) return `${this.number(Math.round(metres / 10) * 10, 0)} m`;
    return metres < 10_000 ? this.km(metres / 1000) : `${this.number(metres / 1000, 0)} km`;
  }

  duration(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    const h = Math.floor(minutes / 60);
    const min = minutes % 60;
    return [h ? `${h} h` : "", min || !h ? `${min} min` : ""].filter(Boolean).join(" ");
  }

  age(iso: string, now = Date.now()): string {
    const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
    const format = new Intl.RelativeTimeFormat(this.language, { numeric: "always", style: "short" });
    if (minutes < 60) return format.format(-minutes, "minute");
    if (minutes < 48 * 60) return format.format(-Math.round(minutes / 60), "hour");
    return format.format(-Math.round(minutes / 1440), "day");
  }
}
