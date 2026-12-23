# Reittitankkaus

[![Tests](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml/badge.svg)](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml)
[![License](https://img.shields.io/github/license/PilcQ/Reittitankkaus)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/commits/main)
[![Issues](https://img.shields.io/github/issues/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/issues)
[![Stars](https://img.shields.io/github/stars/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/stargazers)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-pilcq-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/pilcq)

Etsii matkan varrelta halvimman polttoaineen (95E10, 98E5 tai diesel) sallitun poikkeaman rajoissa. Web-sovellus toimii puhelimella ja tietokoneella. Home Assistant -integraatio on tulossa.

> **Kehitysvaiheessa.** Valmiina ovat tietokanta, hintojen haku, reititys, käyttöliittymäkortti ja web-sovellus. Home Assistant -integraatiota ei vielä ole.

## Rakenne

| Kansio | Sisältö | Vaihe |
| --- | --- | --- |
| `supabase/` | Tietokanta (PostGIS), käyttöoikeudet, reittihaku ja testit | 1 ✅ |
| `.github/workflows/` | Testit, hereilläpito ja hintojen haun ajastus | 1 ✅ |
| `supabase/functions/` | Hintojen haku ja reititys | 2 ✅ |
| `packages/ui-card/` | Yhteinen `<fuel-route-card>` (Lit + TypeScript) | 3 ✅ |
| `apps/web/` | PWA-sovellus (Vite + Tailwind + Leaflet) | 4 ✅ |
| `custom_components/reittitankkaus/` | Paikallinen Home Assistant -integraatio | 5 |

## Web-sovellus

Osoite: <https://pilcq.github.io/Reittitankkaus/>

- Kirjaudu sähköpostilla ja salasanalla. Tallennetut reitit näkyvät vain sinulle.
- Näet halvimman aseman ja muut asemat listalla ja kartalla. Voit vaihtaa polttoainetta ja etäisyyttä ilman uutta reitityskutsua.
- **Kartta:** yksi sormi siirtää ja kaksi zoomaa. Hiirellä raahaus siirtää, ja painikkeet, kaksoisnapautus tai Ctrl + rulla zoomaa. Kartan voi avata koko näytölle.
- **Asennus puhelimeen:** paina Androidissa sovelluksen Asenna-painiketta. Valitse iPhonessa Safarin Jaa-valikosta *Lisää Koti-valikkoon*.
- **Käyttäjämäärä:** sovellus luo laitteelle satunnaisen tunnisteen ja lähettää sen enintään kerran päivässä. Tunniste poistuu palvelimelta reilun viikon kuluttua, eikä sitä yhdistetä käyttäjätiliin.

## Näin haku toimii

Reitin tieviiva haetaan reitityspalvelusta kerran, kun reitti tallennetaan. Sen jälkeen asemat haetaan suoraan tallennetun viivan varrelta ilman reitityskutsuja.

| Funktio | Käyttö |
| --- | --- |
| `get_cheapest_along_route` | Halvimmat asemat tallennetun reitin varrelta, lopussa asemat ilman tuoretta hintaa |
| `get_cheapest_along_line` | Sama kertaluonteiselle matkalle, viiva annetaan GeoJSON-muodossa |
| `get_route_line` | Tallennetun reitin viiva kartalle |
| `get_saved_places` | Omien reittien paikat valmiiksi vaihtoehdoiksi |
| `record_visit` | Kirjaa laitteen käynnin ja palauttaa viikon käyttäjämäärän |
| `keepalive` | Kevyt kysely, joka pitää ilmaisprojektin hereillä |

- Poikkeama mitataan linnuntietä reitiltä asemalle yhteen suuntaan. Todellinen lisämatka on yleensä pidempi.
- Yli 30 päivää vanhat hinnat jätetään oletuksena pois. Asema näkyy silloin ilman hintaa.
- Asemat, hinnat ja haku vaativat kirjautumisen. Jokainen näkee vain omat reittinsä.

## Edge Functions

| Funktio | Käyttö | Kuka voi kutsua |
| --- | --- | --- |
| `route-search` | Uusi matka: yksi reitityskutsu ja halvimmat asemat reitin varrelta. Voi samalla tallentaa reitin. | Kirjautunut käyttäjä, oletuksena 20 hakua päivässä |
| `place-search` | Paikkahaku uuden matkan lomakkeelle | Kirjautunut käyttäjä, oletuksena 200 hakua päivässä |
| `sync-prices` | Hakee kaikki asemat ja hinnat kerran tunnissa | Tietokannan ajastus (pg_cron) tai GitHubin varatyö, kummallakin oma salaisuus |

Reitit tulevat [OpenRouteServicestä](https://openrouteservice.org) (© openrouteservice.org by HeiGIT) ja paikat HeiGITin Photon-hausta samalla avaimella. Karttatiedot © OpenStreetMapin tekijät.

### Hintalähde

Hinnat: [Litrahinta.net](https://litrahinta.net). Asematiedot © [OpenStreetMapin tekijät](https://www.openstreetmap.org/copyright) (ODbL).

Hinnat ovat käyttäjien ilmoittamia, eikä niiden oikeellisuutta taata. Kaikilla asemilla ei ole hintaa.

Lähteen voi vaihtaa toteuttamalla `PriceProvider`-rajapinnan (`supabase/functions/_shared/types.ts`) ja valitsemalla sen muuttujalla `PRICE_PROVIDER`.

## Kehitys

Tarvitset Node.js 22:n ja Dockerin.

```bash
npm install
cp supabase/functions/.env.example supabase/functions/.env   # lisää oma ORS-avain
npx supabase start         # käynnistää Supabasen ja ajaa migraatiot
npm run db:lint
npm run db:test
npm run functions:check
npm run functions:test
npm run card:check
npm run web:check
npx playwright install chromium   # kerran ennen selaintestejä
npm run card:test
npm run web:test
npm run dev -w @reittitankkaus/web   # web-sovellus osoitteessa http://localhost:5173
```

## Käyttöönotto Supabasessa

```bash
npx supabase login
npx supabase link --project-ref <projektin tunnus>
npx supabase db push --remote
npx supabase secrets set --remote ORS_API_KEY=... SYNC_PRICES_SECRET=...
npx supabase functions deploy --remote
```

Vaihda sitten oman projektisi osoite, julkaistava avain ja repon nimi tiedostoon `.github/workflows/supabase-cron.yml`, ja lisää repon asetuksiin (Settings > Secrets and variables > Actions) sama `SYNC_PRICES_SECRET`. Käynnistä lopuksi tunnittainen haku tallentamalla projektin osoite tietokannan Vaultiin (SQL Editor):

```sql
select vault.create_secret('https://<projektin tunnus>.supabase.co', 'project_url');
```

GitHubin ajastettu työ on varalla: se pitää projektin hereillä ja hakee hinnat kuuden tunnin välein.

Web-sovellus tarvitsee lisäksi nämä:

1. Vaihda projektisi osoite ja julkaistava avain tiedostoon `apps/web/vite.config.ts`, tai anna ne ympäristömuuttujina `VITE_SUPABASE_URL` ja `VITE_SUPABASE_KEY`.
2. Valitse GitHubissa Settings > Pages > Source: **GitHub Actions**.
3. Aseta Supabasessa Authentication > URL Configuration > **Site URL** sovelluksen osoitteeksi. Ilman sitä vahvistus- ja salasanalinkit vievät väärään paikkaan.
4. Ota Supabasessa käyttöön oma sähköpostipalvelin (SMTP), jos muutkin luovat tunnuksia. Supabasen oma lähetys toimii vain projektin jäsenille.

## Tuki

Virheet ja ideat: [GitHub Issues](https://github.com/PilcQ/Reittitankkaus/issues)

Jos projektista on sinulle iloa, voit tarjota kahvin:

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-pilcq-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/pilcq)

## Lisenssi

[MIT](LICENSE)
