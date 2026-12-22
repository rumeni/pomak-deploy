# Ishrana: raspored ekrana

Glavni ekran `/ishrana` (raspored je odredio vlasnik aplikacije, 14.12.2026):

1. **Ukupno za dan**: dan, kalorije i makroi prema cilju i obroci jedan pored drugog. Naziv otvara obrok, „+“ odmah dodaje.
   Kalorije po obroku se zaokružuju tako da uvek daju zbir dana (`roundParts`).
2. **Nedeljni plan ishrane** (`/ishrana/plan`): tabela od sedam kolona (Pon–Ned, bez datuma), red za svaki obrok i red
   **Ukupno** koji se sam računa. Najmanje tri obroka, najviše šest (koliko ih ima dan u dnevniku). „Proširi plan“ dodaje red
   za sve dane. U polju se bira svoj obrok ili se na licu mesta pravi novi. Plan se ponavlja svake nedelje.
3. **Moji obroci** (`/ishrana/obroci`): Obrok 1, Obrok 2 …; naziv je opcion.
4. **Lista za kupovinu** (`/ishrana/kupovina`): iste namirnice iz plana sabrane u jednu listu sa gramažama.

Na ekranu jednog obroka (`/ishrana/obrok`) su upis iz plana (svog i trenerovog), kopiranje od juče i status dana, od kog
zavisi nedeljni prosek. Baza namirnica i recepti otvaraju se iz „Dodaj“.

## Plan koji šalje trener

- Trener otvara klijenta → Ishrana → **Nedeljni plan ishrane** (`/trener/klijenti/:id/ishrana`): ista tabela. U polja stavlja
  svoje obroke ili pravi nove, menja ih samo za tog klijenta i pritiska **Pošalji klijentu**. Nacrt se čuva tek slanjem.
- Klijent isti plan vidi u svom „Nedeljni plan ishrane“, umesto svog, i ne može da ga menja. Iz njega se pune i upis obroka i
  lista za kupovinu. Na ekranu „Danas“ stoji „Trener je dodao plan ishrane!“ dok ga ne otvori ili ne zatvori poruku; stiže i
  push obaveštenje.
- Postoji samo jedan plan: slanje novog briše stari (i stare planove po datumu ili „za svaki dan“). Prazan plan ga uklanja.
- Za slanje je potrebna dozvola klijenta (`coach_sets_nutrition`). Dok ona važi, klijent ne može da menja ni svoj plan (server
  vraća 403), i pre nego što trener pošalje prvi. Njegov plan ostaje sačuvan i ponovo je dostupan kad ukine dozvolu ili se
  saradnja završi. Trener bez te dozvole (samo za trening) ne utiče na klijentov plan ishrane.
- Dan označen kao kompletan bez ijednog unosa ne ulazi u nedeljni prosek. Trenerove sopstvene namirnice i recepti šalju se sa svojim
  vrednostima, jer ih klijent nema u bazi.

## Pravila

- Planiranje nikad ne upisuje hranu u dnevnik.
- Zbir u planu računa se istom funkcijom kao dnevnik, pa su brojevi isti pre i posle upisa.
- Obrok sa namirnicom koja više ne postoji ne upisuje se delimično, nego javlja šta treba ispraviti.
- Oznake na listi za kupovinu čuvaju se na uređaju do ponedeljka; ako zatreba više nego što je kupljeno, namirnica se vraća.

## Server

- `WeekPlanSlot` (dan u nedelji, obrok, sačuvani obrok). Redovi tabele su redom `breakfast, lunch, dinner, snack, meal5, meal6`.
  `GET /api/nutrition/meal-plan/`, `PUT/DELETE …/days/<0-6>/<obrok>/`. Ranije adrese po datumu rade nad istim planom, zbog
  starijih aplikacija.
- Migracija `0016` prenosi plan iz tekuće nedelje (ili prve sledeće, odnosno poslednje). Stari `PlannedMeal` redovi ostaju.
- Brisanje sačuvanog obroka ga arhivira, pa „Vrati“ vraća i njegova mesta u planu. Izmenu štiti `revision`.
- Plan trenera: `WeeklyNutritionAssignment`, najviše jedan po saradnji. `GET/PUT /api/coach/clients/<id>/nutrition-plan/` (trener),
  `GET /api/coach/nutrition-plan/` i `POST …/seen/` (klijent). Adrese sa datumom (`nutrition-weeks/<ponedeljak>/`) i dnevni
  `meal-plan/` rade nad istim planom, zbog starijih aplikacija.
