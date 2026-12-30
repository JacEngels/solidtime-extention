# Publiceren in de Chrome Web Store

## Eenmalig

1. Maak een ontwikkelaarsaccount aan op https://chrome.google.com/webstore/devconsole (eenmalig $5). Gebruik een Google-account dat blijft bestaan na de overstap naar Microsoft 365.
2. Maak de zip: `STORE_BUILD=1 npm run zip`. Zet eerst een echt versienummer met `npm version 0.1.0 --no-git-tag-version` (commit dat niet).
3. Upload `.output/*-chrome.zip` als nieuw item, nog zonder te publiceren.
4. (Gedaan.) Kopieer onder **Package → View public key** de sleutel en zet die in `chromeKey` in `wxt.config.ts`. Store-versie en lokale builds hebben dan dezelfde ID.
5. Maak in solidtime een OAuth-client met redirect-URL `https://<item-id>.chromiumapp.org/`.
6. Vul de tabbladen in (zie hieronder), kies bij **Distribution** voor **Unlisted** en dien in.

## Teksten voor het dashboard

**Enkel doel:** Tijd registreren in solidtime vanuit de browser.

**Beschrijving:** Start en stop solidtime-timers vanuit de popup, vanuit issues in Linear, Jira en Plane en vanuit de WordPress-adminbalk. Bedoeld voor het team van Loeihard.

**Rechten**

- `storage`: inlogtokens, instellingen en de status van de timer bewaren.
- `identity`: inloggen bij solidtime via OAuth.
- Toegang tot alle websites: WordPress-sites van klanten kunnen op elk domein staan. De extensie doet daar alleen iets als de pagina een WordPress-adminbalk heeft. De solidtime-server kan ook op een eigen domein staan.

**Gegevensgebruik:** persoonlijk identificeerbare informatie, authenticatiegegevens en website-inhoud.

**Privacybeleid:** https://github.com/JacEngels/solidtime-extention/blob/main/PRIVACY.md

Voor de vermelding is ook minstens één screenshot nodig (1280×800 of 640×400).

## Automatisch uitbrengen (daarna)

1. Zet in de GitHub-environment `release`, met verplichte goedkeuring, de variabele `CHROME_EXTENSION_ID` en de secrets `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET` en `CHROME_REFRESH_TOKEN`.
2. Push een versietag die hoger is dan de vorige, bijvoorbeeld `git tag v0.1.1 && git push origin v0.1.1`.
3. Na de review door Google werken de browsers van het team vanzelf bij.
