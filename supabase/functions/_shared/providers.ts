import { HerePriceProvider } from "./here.ts";
import { LitrahintaPriceProvider } from "./litrahinta.ts";
import type { PriceProvider } from "./types.ts";

export function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Ympäristömuuttuja ${name} puuttuu`);
  return value;
}

/** Hintalähde valitaan muuttujalla PRICE_PROVIDER. */
export function createPriceProvider(): PriceProvider {
  const name = Deno.env.get("PRICE_PROVIDER") ?? "here";
  switch (name) {
    case "here":
      return new HerePriceProvider(requireEnv("HERE_API_KEY"), Deno.env.get("HERE_BASE_URL"));
    case "litrahinta":
      return new LitrahintaPriceProvider(Deno.env.get("LITRAHINTA_BASE_URL"));
    default:
      throw new Error(`Tuntematon hintalähde: ${name}`);
  }
}
