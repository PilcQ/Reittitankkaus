# Reittitankkaus

[![Tests](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml/badge.svg)](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml)
[![License](https://img.shields.io/github/license/PilcQ/Reittitankkaus)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/commits/main)
[![Issues](https://img.shields.io/github/issues/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/issues)
[![Stars](https://img.shields.io/github/stars/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/stargazers)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-pilcq-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/pilcq)

Etsii matkan varrelta halvimman polttoaineen (95E10, 98E5 tai diesel) sallitun poikkeaman rajoissa. Tulossa Home Assistant -integraationa ja web-sovelluksena.

> **Kehitysvaiheessa.** Valmiina ovat tietokanta, hintojen haku, reititys ja käyttöliittymäkortti testidatalla. Asennettavaa integraatiota tai sovellusta ei vielä ole.

## Rakenne

| Kansio | Sisältö | Vaihe |
| --- | --- | --- |
| `supabase/` | Tietokanta (PostGIS), käyttöoikeudet, reittihaku ja testit | 1 ✅ |
| `.github/workflows/` | Testit, hereilläpito ja hintojen haun ajastus | 1 ✅ |
| `supabase/functions/` | Hintojen haku ja reititys | 2 ✅ |
| `packages/ui-card/` | Yhteinen `<fuel-route-card>` (Lit + TypeScript), nyt testidatalla | 3 ✅ |
| `apps/web/` | PWA-sovellus (Vite + Tailwind + Leaflet) | 4 |
| `custom_components/reittitankkaus/` | Paikallinen Home Assistant -integraatio | 5 |

## Näin haku toimii

Reitin tieviiva haetaan reitityspalvelusta kerran, kun reitti tallennetaan. Sen jälkeen asemat haetaan suoraan tallennetun viivan varrelta ilman reitityskutsuja.

| Funktio | Käyttö |
| --- | --- |
| `get_cheapest_along_route` | Halvimmat asemat tallennetun reitin varrelta |
| `get_cheapest_along_line` | Sama kertaluonteiselle matkalle, viiva annetaan GeoJSON-muodossa |
| `keepalive` | Kevyt kysely, joka pitää ilmaisprojektin hereillä |

- Poikkeama mitataan linnuntietä reitiltä asemalle yhteen suuntaan. Todellinen lisämatka on yleensä pidempi.
- Yli 72 tuntia vanhat hinnat jätetään oletuksena pois.
- Asemat, hinnat ja haku vaativat kirjautumisen. Jokainen näkee vain omat reittinsä.

## Edge Functions

| Funktio | Käyttö | Kuka voi kutsua |
| --- | --- | --- |
| `route-search` | Uusi matka: yksi reitityskutsu, hinnat reitin varrelta ja halvimmat asemat. Voi samalla tallentaa reitin. | Kirjautunut käyttäjä, oletuksena 20 hakua päivässä |
| `sync-prices` | Päivittää hinnat tallennettujen reittien varrelta ja poistaa yli 30 päivää vanhat tiedot | Ajastettu työ omalla salaisuudella |

Reitit tulevat [OpenRouteServicestä](https://openrouteservice.org) (© openrouteservice.org by HeiGIT, karttatiedot © OpenStreetMap-tekijät).

### Hintalähteet

Hintalähde toteuttaa `PriceProvider`-rajapinnan (`supabase/functions/_shared/types.ts`) ja valitaan muuttujalla `PRICE_PROVIDER`. Nyt mukana on `here` (HERE Fuel Prices API v3). Arviohinnat jätetään pois.

HEREn Suomen kattavuutta ei ole vielä varmistettu. Sen voi tarkistaa [HERE-tarkistus-työllä](https://github.com/PilcQ/Reittitankkaus/actions/workflows/check-here.yml), kun repossa on salaisuus `HERE_API_KEY`.

## Kehitys

Tarvitset Node.js 22:n ja Dockerin.

```bash
npm install
cp supabase/functions/.env.example supabase/functions/.env   # lisää omat avaimet
npx supabase start         # käynnistää Supabasen ja ajaa migraatiot
npm run db:lint
npm run db:test
npm run functions:check
npm run functions:test
npm run card:check
npx playwright install chromium   # kerran ennen kortin testejä
npm run card:test
```

## Käyttöönotto Supabasessa

```bash
npx supabase login
npx supabase link --project-ref <projektin tunnus>
npx supabase db push --remote
npx supabase secrets set --remote HERE_API_KEY=... ORS_API_KEY=... SYNC_PRICES_SECRET=...
npx supabase functions deploy --remote
```

Lisää sitten repon asetuksiin (Settings > Secrets and variables > Actions) muuttujat `SUPABASE_URL` ja `SUPABASE_PUBLISHABLE_KEY`. Ajastettu työ ohitetaan, kunnes ne on asetettu. Hintojen haku alkaa, kun lisäät myös salaisuuden `SYNC_PRICES_SECRET` ja muuttujan `PRICE_SYNC_ENABLED` arvolla `true`. Jokainen haku voi maksaa hintalähteessä.

## Tuki

Virheet ja ideat: [GitHub Issues](https://github.com/PilcQ/Reittitankkaus/issues)

Jos projektista on sinulle iloa, voit tarjota kahvin:

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-pilcq-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/pilcq)

## Lisenssi

[MIT](LICENSE)
