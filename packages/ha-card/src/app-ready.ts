// Home Assistant korvaa selaimen customElements-rekisterin omallaan sovelluksen käynnistyessä.
// Sitä ennen määritelty kortti katoaisi, ja kojelaudalla näkyisi "Määritysvirhe". Siksi tämä
// moduuli odottaa sovellusta ennen kuin yksikään kortin luokka luodaan: sen on oltava
// index.ts:n ensimmäinen import.
if (document.querySelector("home-assistant")) {
  await customElements.whenDefined("home-assistant");
}

export {};
