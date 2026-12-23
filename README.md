# Reittitankkaus

[![Tests](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml/badge.svg)](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml)
[![License](https://img.shields.io/github/license/PilcQ/Reittitankkaus)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/commits/main)
[![Issues](https://img.shields.io/github/issues/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/issues)
[![Stars](https://img.shields.io/github/stars/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/stargazers)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-pilcq-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/pilcq)

Etsii matkan varrelta halvimman polttoaineen (95E10, 98E5 tai diesel) sallitun poikkeaman rajoissa. Tulossa Home Assistant -integraationa ja web-sovelluksena.

> **Kehitysvaiheessa.** Valmiina on tietokanta. Asennettavaa integraatiota tai sovellusta ei vielä ole.

## Rakenne

| Kansio | Sisältö | Vaihe |
| --- | --- | --- |
| `supabase/` | Tietokanta (PostGIS), käyttöoikeudet, reittihaku ja testit | 1 ✅ |
| `.github/workflows/` | Testit, hereilläpito ja hintojen haun ajastus | 1 ✅ |
| `supabase/functions/` | Hintojen haku ja reititys | 2 |
| `packages/ui-card/` | Yhteinen `<fuel-route-card>` (Lit + TypeScript) | 3 |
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

## Kehitys

Tarvitset Node.js 22:n ja Dockerin.

```bash
npm install
npm run db:start   # käynnistää tietokannan ja ajaa migraatiot
npm run db:lint
npm run db:test
```

## Käyttöönotto Supabasessa

```bash
npx supabase login
npx supabase link --project-ref <projektin tunnus>
npx supabase db push --remote
```

Lisää sitten repon asetuksiin (Settings > Secrets and variables > Actions) muuttujat `SUPABASE_URL` ja `SUPABASE_PUBLISHABLE_KEY`. Ajastettu työ ohitetaan, kunnes ne on asetettu.

## Tuki

Virheet ja ideat: [GitHub Issues](https://github.com/PilcQ/Reittitankkaus/issues)

Jos projektista on sinulle iloa, voit tarjota kahvin:

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-pilcq-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/pilcq)

## Lisenssi

[MIT](LICENSE)
