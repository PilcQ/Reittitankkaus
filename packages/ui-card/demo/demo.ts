import "../src/index.ts";
import { MockAdapter } from "../src/mock-adapter.ts";

// ?lang=en näyttää englannin, muuten suomi.
const card = document.querySelector("fuel-route-card")!;
card.locale = { language: new URLSearchParams(location.search).get("lang") ?? "fi" };
card.adapter = new MockAdapter();
