# Pirati i pusto ostrvo (Triviador za 2 ili 3 kapetana)

Multiplayer kviz-strategija po pravilima Triviadora. Server je autoritativan (Node + Express + Socket.IO), klijent je čist HTML/CSS/JS prilagođen mobitelu.

## Pokretanje lokalno
```bash
npm install
npm start          # http://localhost:3000
```
Otvori u više kartica: u jednoj napravi sobu, u drugim se pridruži kodom (ili linkom `?room=KOD`).

## GitHub + Render
1. Push na GitHub (`git init`, `git add .`, `git commit`, `git push`).
2. Render - New + - Web Service - poveži repozitorij.
3. Build Command: `npm install` • Start Command: `npm start` • Runtime: Node.
4. Server sluša na `process.env.PORT`. Zdravlje: `/health`.

Napomena: stanje soba je u memoriji, pa se partije gube pri restartu Rendera (besplatni plan uspava servis nakon neaktivnosti). Igrač koji ponovo učita stranicu automatski se vraća u partiju (token u localStorage).

## Tok partije
1. **Tvrđave**: redom, svaka 1000 bodova, ne smiju se dodirivati.
2. **Širenje (bez pitanja)**: zmijskim redom (1-2-3-3-2-1...) svako uzima polje (+200). Obavezno susjedno polju koje već imaš (npr. s A1 - A2 ili B1); ako takvih nema, bilo koje slobodno.
3. **Bitka** (4 ili 6 krugova): svaki igrač napada jednom po krugu. Napadač i branilac dobiju isto pitanje s 4 odgovora; oboje tačno - pitanje procjene (broj).
   - Krug 1: samo susjedna polja, tvrđave sigurne. Srednji krugovi: susjedna polja + tvrđave. Zadnji krug: bilo koje polje; prvi napada vodeći.
   - Osvojeno polje: napadač +400, branilac gubi vrijednost polja; polje poslije vrijedi 400. Uspješna odbrana tačnim odgovorom: +100.
   - Tvrđava: 3 uzastopna duela (po kula). Pad zadnje kule = napadač preuzima sve bodove i polja, branilac ispada. Ruševina vrijedi 1000.
   - Top dometa: jednom po igri napadneš bilo koje tuđe polje u srednjim krugovima.
4. Pobjednik: najviše bodova; neriješeno - pitanje procjene.

## Cutscene
Slike su u `public/cutscenes/`. Napad: `napadac-branilac.jpeg` (npr. `crveni-plavi.jpeg`), trajanje 1,5 s. Pobjeda: `pobjeda-boja.jpeg`, trajanje 4 s. Boje po redoslijedu ulaska: Crveni, Plavi, Zeleni. Ako slika za neki par ne postoji (npr. za zlatnog igrača), cutscena se tiho preskače. Trajanje se mijenja u `server.js` (`ATTACK_CUT_MS`, `WIN_CUT_MS`).

## Dodavanje pitanja
Osnovna pitanja su u `questions.js`, a dodatna u `questions-extra.js` (spajaju se automatski, duplikati po tekstu pitanja se preskaču). Ukupno ima 192 pitanja s ponuđenim odgovorima i 63 pitanja procjene. Format: `MC` = `[pitanje, TAČAN, pogrešan, pogrešan, pogrešan]` (server miješa redoslijed), `GUESS` = `[pitanje, broj, objašnjenje]`.

## Test s botovima
```bash
FAST=1 PORT=3111 node server.js &
PLAYERS=3 PORT=3111 npm test
```

## Šta je novo u ovoj verziji
- **Mobilni raspored preko cijelog ekrana**: cijela mapa je uvijek vidljiva, igrači su u kompaktnom redu, a akcija je u donjoj traci koja više ne prekriva mapu. Dnevnik i poruke su u fioci (dugme pored zvuka).
- **Ljepša mapa**: teksture terena (pijesak, džungla, stijene, močvara), osvjetljenje reljefa, šrafura u boji vlasnika (čitljivo i kad se boje teško razlikuju), piratske zastave s lobanjom, svjetlucanje mora i hobotnica u uglu.
- **Strelica napada**: pri biranju mete i tokom duela vidi se odakle se napada.
- **Fluidnost**: brojke bodova plutaju iznad igrača (+400, -200), traka "Tvoj potez!", odbrojavanje s brojem sekundi i kucanjem zadnjih 5 sekundi, vibracija na mobitelu, pamćenje postavke zvuka.
- **Računar**: tipke A do D (ili 1 do 4) za odgovor, Enter za napad, Esc za zatvaranje prozora.
- **Lobi**: tri mjesta za kapetane, dugme "Podijeli link" koristi dijeljenje na mobitelu.
- **Aplikacija na početnom ekranu**: dodan je `manifest.webmanifest` i ikona, pa se igra može instalirati na mobitel i otvarati preko cijelog ekrana.
- **Nova pitanja**: dodano 87 pitanja s ponuđenim odgovorima i 17 pitanja procjene (gusari, geografija BiH i svijeta, nauka, historija, sport).

Pravila igre i serverska logika nisu mijenjani.
