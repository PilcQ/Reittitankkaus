# ui-card

Yhteinen `<fuel-route-card>` Web Component (Lit + TypeScript) web-sovellukselle ja Home Assistantille.

<img src="kortti.png" width="420" alt="Kortti näyttää työmatkan halvimman aseman kylttinä, asemat reitin varrella ja listan hinnoista. Testidataa.">

Kuvan asemat ja hinnat ovat testidataa.

## Käyttö

```ts
import "@reittitankkaus/ui-card";
import { MockAdapter } from "@reittitankkaus/ui-card/mock";

const card = document.createElement("fuel-route-card");
card.locale = { language: "fi" };
card.adapter = new MockAdapter();
document.body.append(card);
```

| Ominaisuus | Käyttö |
| --- | --- |
| `adapter` | Datan lähde, toteuttaa `FuelRouteAdapter`-rajapinnan (`src/adapter.ts`) |
| `locale` | `language` (suomi, muilla kielillä englanti) ja valinnainen `numberLocale` lukujen muotoiluun |
| `litres` | Tankkauksen koko, jolla hintaero näytetään. Oletus 50. |
| `theme` | `light` tai `dark`. Ilman tätä noudatetaan sivun `color-scheme`-asetusta. |

`refresh()` hakee nykyisen reitin hinnat uudelleen.

Oman kartan voi antaa kortille paikkaan `slot="map"`. Tapahtuma `results-change` kertoo reitin, asemat ja valitun aseman (`CardResults`), ja `select(stationId)` korostaa kartalta valitun aseman. Valmis kartta on `RouteMap` (`@reittitankkaus/ui-card/map` ja tyylit `@reittitankkaus/ui-card/map.css`). Esimerkki on tiedostossa `apps/web/src/app.ts`.

## Toiminta

- Aluksi näytetään oletusreitti. Jos sitä ei ole, näytetään viimeisin haku, ja muuten uuden matkan lomake.
- Viimeisin haku tallennetaan vain laitteelle (`localStorage`).
- Vain uusi matka (`planTrip`) kutsuu reitityspalvelua. Polttoaineen tai etäisyyden vaihto käyttää jo haettua tieviivaa.
- Kortti näyttää aina hintojen lähteen (`priceSource`) ja jokaisen hinnan iän. Iän edessä on väri: vihreä alle 3 päivää, oranssi 3–7 päivää ja punainen yli 7 päivää.
- Asemat ilman hintaa näkyvät omana listanaan. Kun lähteellä on `reportUrl`, asemilla on linkki hinnan ilmoittamiseen. `LITRAHINTA` on valmis lähde oikeille adaptereille.
- Jos hintoja on alle kolme, kortti kertoo siitä ja tarjoaa hakua suurimmalta etäisyydeltä.
- Adapteri ilmoittaa odotetut virheet `AdapterError`-luokalla, ja kortti näyttää niille oman tekstin.
- Reitin voi poistaa kortilta, jos adapterilla on `deleteRoute`.
- Kun adapterin `canManageRoutes` on `false`, tallennus, oletuksen vaihto ja poisto ovat piilossa.
- Kortti käyttää Home Assistantin teeman muuttujia, kun ne ovat olemassa.

## Kehitys

```bash
npm run dev -w @reittitankkaus/ui-card     # kortti testidatalla, ?lang=en näyttää englannin
npm run card:check
npx playwright install chromium            # kerran ennen testejä
npm run card:test
npm run card:build                         # yksi tiedosto: dist/fuel-route-card.js
```
