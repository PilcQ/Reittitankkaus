import { LitrahintaPriceProvider } from "./litrahinta.ts";
import type { PriceProvider } from "./types.ts";

export function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Ympäristömuuttuja ${name} puuttuu`);
  return value;
}

/** Hintalähde valitaan muuttujalla PRICE_PROVIDER. */
export function createPriceProvider(): PriceProvider {
  const name = Deno.env.get("PRICE_PROVIDER") ?? "litrahinta";
  switch (name) {
    case "litrahinta":
      return new LitrahintaPriceProvider(Deno.env.get("LITRAHINTA_BASE_URL"));
    default:
      throw new Error(`Tuntematon hintalähde: ${name}`);
  }
}
