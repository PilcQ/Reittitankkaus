import { FuelRouteCard } from "./fuel-route-card.ts";
import { PlaceField } from "./place-field.ts";
import { TripForm } from "./trip-form.ts";

export { AdapterError, type AdapterErrorCode, type FuelRouteAdapter, type PriceSource } from "./adapter.ts";
export { type CardLocale, Formatter, type Freshness, freshness } from "./format.ts";
export { clearLastSearch } from "./last-search.ts";
export { LITRAHINTA } from "./litrahinta.ts";
export { theme as themeStyles } from "./styles.ts";
export * from "./types.ts";
export { FuelRouteCard };

// Home Assistant voi ladata saman tiedoston kahdesti.
const define = (name: string, element: CustomElementConstructor) => {
  if (!customElements.get(name)) customElements.define(name, element);
};
define("fuel-route-place-field", PlaceField);
define("fuel-route-trip-form", TripForm);
define("fuel-route-card", FuelRouteCard);

declare global {
  interface HTMLElementTagNameMap {
    "fuel-route-card": FuelRouteCard;
    "fuel-route-place-field": PlaceField;
    "fuel-route-trip-form": TripForm;
  }
}
