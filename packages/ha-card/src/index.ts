import "./app-ready.ts";
import { cardStrings } from "./i18n.ts";
import { ReittitankkausCard } from "./reittitankkaus-card.ts";

declare global {
  interface Window {
    customCards?: object[];
  }
}

// Home Assistant voi ladata saman tiedoston kahdesti.
if (!customElements.get("reittitankkaus-card")) {
  customElements.define("reittitankkaus-card", ReittitankkausCard);
  (window.customCards ??= []).push({
    type: "reittitankkaus-card",
    name: "Reittitankkaus",
    description: cardStrings(document.documentElement.lang || navigator.language).description,
    preview: true,
    documentationURL: "https://github.com/PilcQ/Reittitankkaus",
  });
}
