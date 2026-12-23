# ha-card

Home Assistantin kojelautakortti `custom:reittitankkaus-card`: yhteinen `<fuel-route-card>`, kartta ja `HomeAssistantAdapter`, joka kutsuu integraation WebSocket-komentoja. Käyttöohje on [päätason README:ssä](../../README.md#kortti).

```bash
npm run ha-card:check
npm run ha-card:test
npm run ha-card:build   # custom_components/reittitankkaus/frontend/reittitankkaus-card.js
```

Koottu tiedosto ei ole versionhallinnassa. Julkaisu kokoaa sen mukaan zip-pakettiin.

`src/app-ready.ts` on tarkoituksella ensimmäinen import: Home Assistant vaihtaa selaimen komponenttirekisterin käynnistyessään, ja sitä ennen määritelty kortti katoaisi.
