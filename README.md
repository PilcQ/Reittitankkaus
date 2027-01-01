# Reittitankkaus

<p align="center"><img src="https://raw.githubusercontent.com/PilcQ/Reittitankkaus/main/custom_components/reittitankkaus/brand/logo%402x.png" alt="Reittitankkaus" width="432"></p>

[![Validate](https://github.com/PilcQ/Reittitankkaus/actions/workflows/validate.yml/badge.svg)](https://github.com/PilcQ/Reittitankkaus/actions/workflows/validate.yml)
[![Tests](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml/badge.svg)](https://github.com/PilcQ/Reittitankkaus/actions/workflows/tests.yml)
[![Marketplace](https://img.shields.io/badge/Home%20Assistant-Marketplace-41BDF5.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=PilcQ&repository=Reittitankkaus&category=integration)
[![Release](https://img.shields.io/github/v/release/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/releases)
[![License](https://img.shields.io/github/license/PilcQ/Reittitankkaus)](LICENSE)
[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2026.2%2B-41BDF5?logo=homeassistant&logoColor=white)](https://www.home-assistant.io/)
[![Installations](https://img.shields.io/badge/dynamic/json?color=41BDF5&logo=home-assistant&label=installations&query=%24.reittitankkaus.total&url=https%3A%2F%2Fanalytics.home-assistant.io%2Fcustom_integrations.json)](https://analytics.home-assistant.io/)
[![Last commit](https://img.shields.io/github/last-commit/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/commits/main)
[![Issues](https://img.shields.io/github/issues/PilcQ/Reittitankkaus)](https://github.com/PilcQ/Reittitankkaus/issues)
[![Stars](https://img.shields.io/github/stars/PilcQ/Reittitankkaus?style=flat)](https://github.com/PilcQ/Reittitankkaus/stargazers)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-pilcq-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/pilcq)

Mistä kannattaa tankata tänään? Reittitankkaus etsii matkasi varrelta halvimman polttoaineen (95E10, 98E5 tai diesel). Tallenna vakioreitti, esimerkiksi töistä kotiin, ja näet halvimman aseman yhdellä vilkaisulla. Voit käyttää sitä kahdella tavalla:

- **Home Assistant -integraatio**, jossa on kortti, sensorit ja automaatiot
- **[Web-sovellus](#web-sovellus)** puhelimelle ja tietokoneelle

<p align="center"><img src="https://raw.githubusercontent.com/PilcQ/Reittitankkaus/main/images/kortti.webp" alt="Kortti näyttää kotimatkan halvimman aseman, muut asemat reitin varrella ja kartan. Testidataa." width="420"></p>

Kuvan asemat ja hinnat ovat keksittyjä.

> 🇬🇧 **In English:** Finds the cheapest fuel along your route in Finland. The integration stores the road line of your saved routes once and then compares stations locally in your own Home Assistant. It comes with a dashboard card, sensors, actions and blueprints, in Finnish and English. You need a free HeiGIT (OpenRouteService) key. Prices are reported by the users of Litrahinta.net, and many stations have no price yet.

> **Hintoja on vielä vähän.** Litrahinta.net on uusi palvelu, ja vain harvalla asemalla on hinta. Kortilta pääset ilmoittamaan hinnan suoraan aseman sivulle.

## Home Assistant -integraatio

### Asennus Marketplacesta

1. Paina [tästä](https://my.home-assistant.io/redirect/marketplace_repository/?owner=PilcQ&repository=Reittitankkaus&category=integration), tai avaa **Asetukset > Marketplace** ja lisää omaksi lähteeksi `https://github.com/PilcQ/Reittitankkaus`, tyyppi *Integration*.
2. Asenna **Reittitankkaus** ja käynnistä Home Assistant uudelleen.

Vaatii Home Assistantin 2026.2 tai uudemman.

### Asennus käsin

1. Lataa `reittitankkaus.zip` [uusimmasta julkaisusta](https://github.com/PilcQ/Reittitankkaus/releases/latest).
2. Pura se kansioon `config/custom_components/reittitankkaus`.
3. Käynnistä Home Assistant uudelleen.

### Käyttöönotto

1. Luo maksuton tunnus osoitteessa [account.heigit.org](https://account.heigit.org) ja kopioi avaimesi (API key). Avain tallentuu vain omaan Home Assistantiisi.
2. Avaa **Asetukset > Laitteet ja palvelut > Lisää integraatio**, valitse **Reittitankkaus** ja liitä avain.
3. Paina **Lisää reitti**. Valitse lähtöpaikaksi ja määränpääksi alue, kuten Koti, tai kirjoita paikka tai osoite.
4. Lisää kojelaudalle kortti **Reittitankkaus**. Se löytyy korttivalikosta heti asennuksen jälkeen.

Reittejä voi olla useita. Ensimmäinen näkyy kortilla oletuksena, ja oletuksen voi vaihtaa kortin tähdestä.

### Kortti

```yaml
type: custom:reittitankkaus-card
```

| Asetus | Oletus | Merkitys |
| --- | --- | --- |
| `show_map` | `true` | Näytä kartta |
| `touch_pan` | `one_finger` | Kartan siirto puhelimella yhdellä sormella. Arvolla `two_fingers` yksi sormi vierittää sivua. |
| `litres` | `50` | Tankkauksen koko, jolla hintaero näytetään |
| `position_entity` | | Nykyinen sijainti, `person` tai `device_tracker`. Tyhjänä käytetään kirjautuneen käyttäjän henkilöä ja sen jälkeen selaimen sijaintia. |

Kaikki asetukset löytyvät myös kortin muokkausikkunasta. Kohdassa **Uusi matka** voit hakea halvimman aseman mihin tahansa. Reittejä voi tallentaa ja poistaa vain ylläpitäjä.

### Entiteetit

Jokainen reitti on oma laitteensa. Reitin nimi on tunnuksen alussa, esimerkiksi `sensor.kotiin_halvin_hinta`.

| Sensori | Arvo |
| --- | --- |
| Halvin hinta | €/l. Attribuutteina asema, paikkakunta, etäisyys reitistä, ilmoitusaika sekä linkit ajo-ohjeeseen ja hinnan ilmoittamiseen. |
| Halvin asema | Aseman nimi |
| Hinta ilmoitettu | Milloin halvin hinta on ilmoitettu |
| Asemia, joilla on hinta | Montako hintaa reitin varrella on |

Kun reitin varrella ei ole yhtään enintään 30 päivää vanhaa hintaa, arvo on tuntematon.

### Toiminnot

| Toiminto | Käyttö |
| --- | --- |
| `reittitankkaus.search` | Halvimmat asemat uudelle matkalle. Tekee yhden reitityskutsun. |
| `reittitankkaus.get_stations` | Tallennetun reitin asemat halvimmasta alkaen, ilman verkkokutsuja |

```yaml
action: reittitankkaus.search
data:
  origin: person.matkaaja
  destination: Hämeenlinna
  fuel_type: 95E10
  max_detour_km: 2
response_variable: matka
```

### Automaatiot

Paina tuontipainiketta, tallenna blueprint ja luo siitä automaatio kohdassa **Asetukset > Automaatiot ja skenaariot > Blueprintit**.

**Hinta laski rajan alle.** Ilmoitus puhelimeen, kun reitin halvin hinta laskee valitsemasi rajan alle.

[![Tuo blueprint](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FPilcQ%2FReittitankkaus%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Freittitankkaus%2Fprice_alert.yaml) · [price_alert.yaml](blueprints/automation/reittitankkaus/price_alert.yaml)

**Halvin asema lähtiessä.** Kun lähdet esimerkiksi töistä, puhelimeen tulee kotimatkan halvin asema. Ilmoitus avaa ajo-ohjeen.

[![Tuo blueprint](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FPilcQ%2FReittitankkaus%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Freittitankkaus%2Fdeparture.yaml) · [departure.yaml](blueprints/automation/reittitankkaus/departure.yaml)

Sama yksinkertaisena YAML-koodina:

```yaml
triggers:
  - trigger: zone
    entity_id: person.matkaaja
    zone: zone.tyo
    event: leave
conditions:
  - condition: template
    value_template: "{{ is_number(states('sensor.kotiin_halvin_hinta')) }}"
actions:
  - action: notify.notify
    data:
      title: Halvin tankkaus matkan varrella
      message: >-
        {{ states('sensor.kotiin_halvin_asema') }}:
        {{ states('sensor.kotiin_halvin_hinta') | replace('.', ',') }} €/l
```

### Tietolähteet ja yksityisyys

| Lähde | Tieto | Haku |
| --- | --- | --- |
| [Litrahinta.net](https://litrahinta.net) | Asemat ja käyttäjien ilmoittamat hinnat. Asematiedot © [OpenStreetMapin tekijät](https://www.openstreetmap.org/copyright) (ODbL). | Kerran tunnissa taustalla, koko maa kerralla. Viimeksi haetut hinnat säilyvät levyllä ja näkyvät myös katkon aikana. |
| [OpenRouteService](https://openrouteservice.org) (© openrouteservice.org by HeiGIT) | Tieviiva ja paikkahaku omalla avaimellasi | Kun tallennat reitin, haet uutta matkaa tai etsit paikkaa |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Karttapohja | Selaimesi hakee, kun kartta näkyy |

Integraatio ei käytä kehittäjän palvelimia. Reittisi pysyvät Home Assistantissa, ja asemat reitin varrelta lasketaan paikallisesti. HeiGIT saa haettavan matkan päätepisteet ja paikkahaun tekstin. Hintojen oikeellisuutta ei taata.

### Vianetsintä

- **Hinta puuttuu.** Reitin varrella ei ole tuoretta hintaa. Suurenna etäisyyttä tai ilmoita hinta kortin linkistä.
- **Sensorit eivät ole käytettävissä heti asennuksen jälkeen.** Hintoja ei ole vielä saatu Litrahinnasta. Haku toistuu itsestään viiden minuutin kuluttua ja sen jälkeen harvemmin.
- **Avain ei kelpaa.** Home Assistant pyytää uuden avaimen. Voit vaihtaa sen myös integraation valikosta kohdasta **Määritä uudelleen**.
- **Päiväraja täynnä.** Tallennetut reitit toimivat silti. Uusia matkoja voi hakea taas seuraavana päivänä.
- **Kortti ei näy.** Päivitä sivu niin, että selaimen välimuisti tyhjenee (Ctrl + F5). Sulje puhelimen sovellus ja avaa se uudelleen.
- **Kuvakkeen tilalla on harmaa ruutu.** Selain muistaa vanhan kuvan asennusta edeltävältä ajalta. Käynnistä Home Assistant uudelleen ja päivitä sivu (Ctrl + F5).
- **Nykyistä sijaintia ei saada.** Valitse kortin asetuksista henkilö tai laite. Selain antaa sijainnin vain https-osoitteessa.

Liitä [virheilmoitukseen](https://github.com/PilcQ/Reittitankkaus/issues) vianmääritystiedosto: **Asetukset > Laitteet ja palvelut > Reittitankkaus > ⋮ > Lataa vianmääritystiedot**. Siinä ei ole avainta, paikkoja eikä reittien nimiä.

### Poistaminen

1. Poista kortit kojelaudoilta ja blueprinteistä luodut automaatiot.
2. Avaa **Asetukset > Laitteet ja palvelut > Reittitankkaus** ja valitse valikosta (⋮) **Poista**.
3. Poista integraatio Marketplacesta tai poista kansio `config/custom_components/reittitankkaus`.
4. Käynnistä Home Assistant uudelleen.

## Web-sovellus

Osoite: <https://pilcq.github.io/Reittitankkaus/>

- Kirjaudu sähköpostilla ja salasanalla. Tallennetut reitit näkyvät vain sinulle.
- Näet halvimman aseman ja muut asemat listalla ja kartalla. Voit vaihtaa polttoainetta ja etäisyyttä ilman uutta reitityskutsua.
- **Kartta:** yksi sormi siirtää ja kaksi zoomaa. Hiirellä raahaus siirtää, ja painikkeet, kaksoisnapautus tai Ctrl + rulla zoomaa. Kartan voi avata koko näytölle.
- **Asennus puhelimeen:** paina Androidissa sovelluksen Asenna-painiketta. Valitse iPhonessa Safarin Jaa-valikosta *Lisää Koti-valikkoon*.
- **Käyttäjämäärä:** sovellus luo laitteelle satunnaisen tunnisteen ja lähettää sen enintään kerran päivässä. Tunniste poistuu palvelimelta reilun viikon kuluttua, eikä sitä yhdistetä käyttäjätiliin.

## Rakenne

| Kansio | Sisältö | Vaihe |
| --- | --- | --- |
| `supabase/` | Tietokanta (PostGIS), käyttöoikeudet, reittihaku ja testit | 1 ✅ |
| `.github/workflows/` | Testit, hereilläpito ja hintojen haun ajastus | 1 ✅ |
| `supabase/functions/` | Hintojen haku ja reititys | 2 ✅ |
| `packages/ui-card/` | Yhteinen `<fuel-route-card>` (Lit + TypeScript) | 3 ✅ |
| `apps/web/` | PWA-sovellus (Vite + Tailwind + Leaflet) | 4 ✅ |
| `custom_components/reittitankkaus/` | Paikallinen Home Assistant -integraatio (Python) | 5 ✅ |
| `packages/ha-card/` | Kortti Home Assistantin kojelaudalle | 5 ✅ |
| `blueprints/` | Valmiit automaatiot | 5 ✅ |

## Näin web-sovelluksen haku toimii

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
npm run ha-card:check
npm run ha-card:test
npm run ha-card:build      # kortti integraation kansioon
npm run dev -w @reittitankkaus/web   # web-sovellus osoitteessa http://localhost:5173
```

Integraation testit tarvitsevat Pythonin 3.13 tai 3.14:

```bash
pip install -r requirements_test.txt
ruff check . && ruff format --check .
pytest
```

Uusi versio julkaistaan nostamalla `version` tiedostossa `custom_components/reittitankkaus/manifest.json` ja lisäämällä `.github/release-notes/vX.Y.Z.md`. Julkaisu syntyy, kun muutos on mainissa.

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
