const fi = {
  description: "Halvin polttoaine matkan varrelta, reitit ja kartta.",
  lineFailed: "Reitin viivaa ei saatu kartalle.",
  labels: {
    show_map: "Näytä kartta",
    touch_pan: "Kartan siirto puhelimella",
    litres: "Tankkauksen koko",
    position_entity: "Nykyinen sijainti",
  } as Record<string, string>,
  helpers: {
    touch_pan: "Kahdella sormella siirrettäessä yksi sormi vierittää sivua.",
    litres: "Hintaero näytetään tällä määrällä.",
    position_entity: "Tyhjänä käytetään kirjautuneen käyttäjän henkilöä ja sen jälkeen selaimen sijaintia.",
  } as Record<string, string>,
  oneFinger: "Yksi sormi",
  twoFingers: "Kaksi sormea",
};

const en: typeof fi = {
  description: "The cheapest fuel along your route, with saved routes and a map.",
  lineFailed: "The route line could not be loaded.",
  labels: {
    show_map: "Show the map",
    touch_pan: "Moving the map on a phone",
    litres: "Refill size",
    position_entity: "Current location",
  },
  helpers: {
    touch_pan: "With two fingers, one finger scrolls the page.",
    litres: "Price differences are shown for this amount.",
    position_entity: "When empty, the signed-in user's person is used, then the browser's location.",
  },
  oneFinger: "One finger",
  twoFingers: "Two fingers",
};

export const cardStrings = (language: string): typeof fi =>
  language.toLowerCase().startsWith("fi") ? fi : en;
