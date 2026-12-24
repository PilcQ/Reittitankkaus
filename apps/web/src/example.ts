import type { Formatter } from "@reittitankkaus/ui-card";
import { html, type TemplateResult } from "lit";
import type { AppStrings } from "./i18n.ts";

/** Keksitty reitti, joka näyttää sovelluksen hyödyn ennen kirjautumista. Paikkakunnat ovat oikeita. */
const EXAMPLE = {
  origin: "Tampere",
  destination: "Hämeenlinna",
  distance_m: 78_400,
  duration_s: 3_240,
  fuel: "95E10",
  best: { name: "Marjamäen Kylmäasema", price: 1.824, off_m: 380, fraction: 0.2 },
  others: [
    { name: "Parolan Kylmäasema", city: "Hattula", price: 1.834, off_m: 1480 },
    { name: "Tolppa Toijala", city: "Akaa", price: 1.839, off_m: 1750 },
  ],
  /** Muut reitin asemat. Mukana vain keskihinnassa. */
  rest: [1.849, 1.869, 1.879, 1.899],
};
export const EXAMPLE_LITRES = 50;

/** Säästö esimerkkireitin asemien keskihintaan verrattuna. */
export function exampleSaving(): number {
  const prices = [EXAMPLE.best.price, ...EXAMPLE.others.map((s) => s.price), ...EXAMPLE.rest];
  const average = prices.reduce((sum, p) => sum + p, 0) / prices.length;
  return (average - EXAMPLE.best.price) * EXAMPLE_LITRES;
}

export function renderExample(t: AppStrings, format: Formatter, onStart: () => void): TemplateResult {
  const { best } = EXAMPLE;
  const price = format.price(best.price);
  const trip = [format.distance(EXAMPLE.distance_m), format.duration(EXAMPLE.duration_s), EXAMPLE.fuel].join(", ");
  return html`
    <div class="pt-2">
      <h2 class="text-2xl leading-tight font-semibold text-balance">${t.tagline}</h2>
      <p class="mt-1 text-muted">${t.exampleIntro(EXAMPLE.origin, EXAMPLE.destination)}</p>
    </div>
    <section class="rounded-xl border border-line bg-surface p-4" aria-label=${t.example}>
      <div class="flex items-center justify-between gap-3">
        <p class="text-sm font-semibold">${trip}</p>
        <span class="example-tag rounded-md px-2.5 py-1 text-sm font-semibold">${t.example}</span>
      </div>
      <div class="mt-3 rounded-lg bg-sign p-4 text-white">
        <p class="text-sm">${t.exampleCheapest}</p>
        <div class="mt-1 flex items-end justify-between gap-3">
          <p class="min-w-0 text-lg leading-tight font-semibold">${best.name}</p>
          <p class="text-4xl leading-none min-[360px]:text-5xl font-bold whitespace-nowrap tabular-nums" aria-hidden="true">${price.main}<sup
            class="top-[-0.7em] text-[0.5em]">${price.last}</sup></p>
          <span class="sr-only">${price.full} €/l</span>
        </div>
        <p class="mt-3 border-t border-white/40 pt-3 text-sm">
          ${t.exampleSaving(format.euros(exampleSaving()), EXAMPLE_LITRES)}
          ${t.exampleOffRoute(format.distance(best.off_m))}
        </p>
      </div>
      <div class="mt-5 px-1.5" aria-hidden="true">
        <div class="relative h-2 rounded bg-muted">
          <span class="example-stop absolute -top-[7px] size-[22px] rounded-full bg-sign" style="left: ${best.fraction * 100}%"></span>
        </div>
        <div class="mt-3 flex justify-between text-sm text-muted"><span>${EXAMPLE.origin}</span><span>${EXAMPLE.destination}</span></div>
      </div>
      <ul class="mt-2">
        ${EXAMPLE.others.map((s) => html`
          <li class="flex items-center justify-between gap-3 border-t border-line py-2.5">
            <div class="min-w-0">
              <p class="font-semibold">${s.name}</p>
              <p class="text-sm text-muted">${s.city}, ${t.exampleOffRoute(format.distance(s.off_m))}</p>
            </div>
            <span class="text-xl font-semibold tabular-nums">${format.price(s.price).full}</span>
          </li>`)}
      </ul>
    </section>
    <div class="example-start sticky bottom-0 -mx-4 grid gap-2 border-t border-line bg-surface px-4 pt-3">
      <button
        class="min-h-13 cursor-pointer rounded-md bg-accent px-5 text-lg font-semibold text-on-accent"
        type="button"
        @click=${onStart}
      >${t.exampleStart}</button>
      <p class="text-center text-sm text-muted">${t.exampleNote}</p>
    </div>
  `;
}
