# Pirati i pusto ostrvo

Multiplayer kviz-osvajanje teritorija za 2 ili 3 igrača. Interfejs je na bosanskom jeziku.

## Struktura

```text
pirati-i-pusto-ostrvo/
├── server.js
├── package.json
├── questions-data.json
├── README.md
└── public/
    ├── index.html
    ├── style.css
    ├── game.js
    └── questions.js
```

## Lokalno pokretanje

Potrebni su Node.js 18 ili noviji i npm.

```bash
npm install
npm start
```

Otvori http://localhost:3000. Za testiranje više igrača otvori adresu u više kartica ili različitih preglednika. Kreiraj sobu u jednoj kartici, a u drugoj se pridruži pomoću koda.

## GitHub

```bash
git init
git add .
git commit -m "Prva verzija igre Pirati i pusto ostrvo"
git branch -M main
git remote add origin https://github.com/TV korisnicko-ime/ime-repozitorija.git
git push -u origin main
```

Zamijeni URL svojim GitHub repozitorijem.

## Render

1. Na Renderu izaberi **New + → Web Service**.
2. Poveži GitHub repozitorij.
3. Runtime: **Node**.
4. Build Command: `npm install`
5. Start Command: `npm start`
6. Kreiraj servis. Server sluša na `process.env.PORT`, a Socket.IO koristi isti HTTP server.
7. Otvori dodijeljeni `https://...onrender.com` URL. WebSocket veza se uspostavlja automatski.

## Pravila implementirana u ovoj verziji

- Mapa je okvir 5 × 8: vanjski prsten je more, a unutrašnjih 3 × 6 ćelija čini 18 teritorija.
- Svaki igrač postavlja jedan zamak s tri kule i početnih 1.000 bodova.
- Nakon postavljanja zamkova svaki igrač zauzima po jednu besplatnu susjednu teritoriju.
- Neutralna teritorija vrijedi +200 bodova. Napad na protivničku običnu teritoriju donosi napadaču +400 bodova, a braniocu se oduzima vrijednost teritorije. Uspješna odbrana donosi +100 bodova.
- Napad na zamak ruši jednu kulu i donosi +250 bodova. Rušenjem treće kule napadač preuzima sve teritorije poraženog igrača.
- Svi odgovori su cijeli brojevi. Pobjednik izazova je najbliži tačnom odgovoru; pri jednakom odstupanju prednost ima raniji odgovor.
- Partija se završava eliminacijom svih osim jednog igrača ili nakon odabranog broja izazova/krugova.

## Važne tehničke napomene

Server je autoritativan: čuva sobe, teritorije, bodove, rokove i rezultate izazova. Preglednici šalju samo namjeru (izbor polja ili broj), a server provjerava potez i emituje novo stanje preko Socket.IO. Stanje soba se čuva u memoriji procesa, pa se gubi pri ponovnom pokretanju Render servisa; za trajne partije bila bi potrebna baza podataka. Za javno takmičarsko okruženje preporučuje se dodatna zaštita od ponovnog povezivanja, validacija nadimaka i ograničavanje pokušaja.

## Baza pitanja

Uključeno je 68 brojčanih pitanja na bosanskom jeziku. Odgovori su brojevi, uz kratko objašnjenje nakon izazova.

## Cutscene napada

Kad jedan igrac napadne drugog, prikaze se slika preko cijelog ekrana oko 1 sekundu, pa tek onda krene pitanje (vrijeme za odgovor se ne skracuje). Slike idu u folder `public/cutscenes/`, format 16:9 (npr. 1344 x 756), a ime je `napadac-branilac`:

```text
crveni-plavi    crveni-zeleni
plavi-crveni    plavi-zeleni
zeleni-crveni   zeleni-plavi
```

Dozvoljene ekstenzije: jpg, jpeg, png, webp. Ako neka slika ne postoji, prikazuje se automatska zamjenska cutscena u bojama igraca. Redoslijed boja: prvi igrac u sobi je crveni, drugi plavi, treci zeleni.
