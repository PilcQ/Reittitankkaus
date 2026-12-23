const fi = {
  map: "Kartta reitistä ja asemista",
  fullscreen: "Koko näyttö",
  closeFullscreen: "Sulje koko näyttö",
  zoomIn: "Lähennä",
  zoomOut: "Loitonna",
  noPrice: "Ei hintaa",
  perLitre: "€/l",
  navigate: "Avaa ajo-ohje",
  report: "Ilmoita hinta",
};

export type MapStrings = typeof fi;

const en: MapStrings = {
  map: "Map of the route and stations",
  fullscreen: "Full screen",
  closeFullscreen: "Close full screen",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  noPrice: "No price",
  perLitre: "€/l",
  navigate: "Get directions",
  report: "Report price",
};

export const mapStrings = (language: string): MapStrings =>
  language.toLowerCase().startsWith("fi") ? fi : en;
