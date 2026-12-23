import type { PriceSource } from "./adapter.ts";

/** Molempien adapterien oletuslähde. Aseman sivulla on lomake hinnan ilmoittamiseen. */
export const LITRAHINTA: PriceSource = {
  label: "Litrahinta.net",
  url: "https://litrahinta.net",
  reportUrl: (station) =>
    `https://litrahinta.net/asema/${encodeURIComponent(station.provider_station_id)}`,
};
