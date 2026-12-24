# Web-sovellus

Reittitankkauksen PWA: kirjautuminen, yhteinen `<fuel-route-card>` ja Leaflet-kartta.

<img src="../../images/web-sovellus.webp" width="300" alt="Etusivu ennen kirjautumista: esimerkkireitti Tampere – Hämeenlinna, halvin asema ja Hae oma reitti -painike">

Uusi kävijä näkee ensin esimerkkireitin, jonka asemat ja hinnat ovat keksittyjä. Tunnus kysytään vasta omaan reittiin.

| Tiedosto | Tehtävä |
| --- | --- |
| `src/app.ts` | Näkymät ja kortin kytkentä karttaan |
| `src/supabase-adapter.ts` | Kortin `FuelRouteAdapter` Supabasea vasten |
| `src/route-map.ts` | Reitti ja asemat kartalla |
| `src/example.ts` | Keksitty esimerkkireitti ennen kirjautumista |
| `src/sign-in.ts` | Kirjautuminen, tunnuksen luonti ja salasanan vaihto |
| `src/users.ts` | Suuntaa-antava käyttäjämäärä |

Käyttö ja käyttöönotto: [pääsivun README](../../README.md).
