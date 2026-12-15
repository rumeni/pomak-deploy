# Unos treninga i ishrane iz fajla ili slike

Word (`.docx`), Excel (`.xlsx`), slika, screenshot, fotografija kamerom, CSV, TXT i nalepljen tekst ili tabela. Dva odvojena unosa:

| Gde | Adresa | Šta nastaje |
|---|---|---|
| Trening | `/trening/unos` | treninzi u „Moj trening“ i, po želji, „Moj program“ |
| Trener → Programi | `/trener/programi/unos` | trenerovi treninzi i, po želji, program za klijente |
| Ishrana | `/ishrana/unos` | obroci i nedeljni plan (nema ga klijent kome plan određuje trener) |
| Trener → klijent → Nedeljni plan ishrane | dugme iznad tabele | popunjena tabela, koju trener pregleda i šalje |

## Pravila

- **Ništa se ne čuva i ne šalje pre nego što osoba potvrdi.** Prvo se vidi šta je prepoznato.
- Sve je po pravilima, bez AI servisa: isti fajl uvek daje isti rezultat. Fajl se čita na uređaju i ne šalje se na server.
- Svaki naziv je **siguran**, **za proveru** (ponuđen je najbliži, uz ostale) ili **nije nađen**. Siguran je samo kad je jedan
  jasno ispred ostalih. Isti naziv se pita jednom, a odgovor važi svuda u fajlu i pamti se na tom uređaju za sledeći put.
- Vežba bez izbora se ne unosi. Namirnica bez izbora ili bez grama ostaje u planu svojim rečima, bez kalorija („Salata po želji“).
- „2 jaja“ i „4 parčeta hleba“ se računaju po porciji iz baze; ako je nema, pita se koliko grama ima jedan komad. 1 ml = 1 g.
- Mesto u danu: redovi tabele su redom obroci dana; preko šest sve ide u poslednji. Plan bez dana važi za svih sedam.
- Fajl sa više programa: bira se koji se unosi. Program se pravi od najviše sedam treninga, po danima iz fajla ili ravnomerno.

## Šta se čita

- Trening: `4x6-10`, `3x12(80)`, `3x8+8`, `4x otkaz`, `4x30sek`, `3 serije po 10`, `80kg`, `RPE 8`, `RIR 2`, `pauza 90s`; tabele sa
  treningom u svakoj koloni ili redu i tabele sa kolonama vežba/rep/kg/set/rpe, i kad su otkucane razmacima.
- Ishrana: dani gore ili sa strane, red po namirnici, ili tekst („Doručak: 3 jaja, 50g ovsenih“). Redovi „Ukupno“ se preskaču.
- Ćirilica i latinica, sa kvačicama i bez njih, padeži („bučicama“, „bučicom“), jedna slovna greška.
- Excel od „8-10“ napravi datum; takva ćelija se čita kao raspon.

Ne čita: PDF, stare `.doc` i `.xls`, progresiju po nedeljama.

## Slike

- Slova čita Tesseract, koji je već deo aplikacije (isti kao za deklaracije namirnica), na samom uređaju i besplatno.
- Tabela se nalazi po svojim linijama, pa se svako polje čita posebno i dani se ne mešaju. Linije programa oko tabele (ceo ekran
  sa Wordom) se preskaču. Tekst iznad, između i ispod tabela se čita kad su u njemu vežbe sa serijama ili namirnice. Bez linija se kolone nalaze po praznom prostoru između njih, a inače je to običan tekst.
- Svetla i tamna pozadina, i više tabela jedna ispod druge. Fotografija treba da bude uspravna, oštra i bez jake senke; rukopis se ne čita.
- Česte greške se ispravljaju samo gde je smisao siguran („200m!“ → „200ml“, „PEIAK“ → „PETAK“). Redovi sa brojevima koje je bilo
  teško pročitati se izdvajaju, a slika stoji pored rezultata da se uporedi.
- Android raspakuje `.gz` fajlove pri pravljenju aplikacije, pa se jezik tamo učitava bez `gzip` (`lib/ocr.ts`).

Provera 14.12.2026: screenshot celog ekrana sa Word planom (7 dana, tamna tema) ceo tačan, oko 10 s na emulatoru; spisak iz
poruke, Excel i tabele sa linijama i bez njih tačni. Veštački nagnuta i zamućena „fotografija“: jedan broj za proveru.

## Kod

`frontend/src/features/import/`: `readFile.ts` i `document.ts` (fajl → redovi i tabele), `parseTraining.ts`, `parseNutrition.ts`
(šta piše), `readPicture.ts`, `pictureBlocks.ts`, `imageGrid.ts`, `imageLayout.ts`, `imageText.ts` (slika → redovi i tabele), `words.ts` (poređenje naziva), `shorthand.ts` (kako treneri skraćeno pišu vežbe), `resolve*.ts` (šta se čuva).
Na serveru: `GET /api/nutrition/foods/?all=1` i `POST /api/nutrition/meal-plan/import/` (cela nedelja odjednom, ponovljen zahtev
ne pravi duplikate).

Provera 14.12.2026 na programima našeg trenera (154 vežbe, ranije ručno povezane sa bazom): sve serije i ponavljanja tačni, 149
vežbi sigurno i tačno, 5 ponuđeno za proveru, nijedna sigurna a pogrešna. Skraćenice su dopunjene po istom fajlu, pa na fajlovima
drugih trenera treba očekivati više pitanja.
