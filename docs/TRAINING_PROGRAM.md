# Moj program (višenedeljni program vežbača)

## Trening

Kartica **Trening** ima pet ulaza, ovim redom: **Moj program**, **Moj trening**, **Predlog programa**, **Predlog treninga**,
**Istorija treninga** (svi odrađeni treninzi). Ko u Profilu sakrije predloge, ne vidi ta dva ulaza. Slobodan trening se
započinje sa kartice Danas.

## Kako program radi

- Program ima naziv, ponedeljak kad počinje i 1–52 nedelje. Svaka nedelja ima trening ili odmor za svaki dan.
- **Nedelja 1 je početni plan.** Serije, ponavljanja i težine upisuju se u samom treningu.
- Od nedelje 2 upisuje se samo **šta se menja**: vežba (ili sve vežbe), ponavljanja, kilogrami, serije, sekunde, RPE.
  - „Dodaj izmenu“ otvara treninge te nedelje. Dodir na trening otvara njegove vežbe sa poljima rep, kg, set i RPE, u kojima su
    trenutne vrednosti. Dugmad + i − menjaju za 1, a kilograme za 0,5; broj može i da se ukuca. Čuva se samo razlika.
  - Izmena pripada vežbi: ako je ista vežba u dva treninga te nedelje, menja se u oba, i ekran to piše.
  - *Od ove nedelje nadalje*: promena ostaje.
  - *Svake nedelje iznova*: dodaje se ponovo svake nedelje.
  - *Samo ove nedelje*: sledeće nedelje se vraća kako je bilo.
- Izmene se sabiraju. Primer: 3 × 10 sa 50 kg; nedelja 2: +2 ponavljanja → 3 × 12 sa 50 kg; nedelja 3: −4 ponavljanja i
  +2,5 kg → 3 × 8 sa 52,5 kg.
- Menjaju se samo radne serije. Granice: bar 1 serija, 1 ponavljanje, 0 kg i RPE 1, najviše 20 serija po vežbi i RPE 10.
- Vrednost koja u planu nije upisana (kilaža, RPE) popunjava se izmenom te vežbe; izmena za „sve vežbe“ je ne dira.
- **Posle poslednje nedelje ona se ponavlja** dok se ne doda nova. Program od jedne nedelje je zato isto što i raniji „Moj
  raspored“. Nedelja dodata dok se poslednja ponavlja počinje narednog ponedeljka.

- **Treninzi jedne nedelje mogu da se rade bilo kojim redom**, svaki se računa jednom. Naredna nedelja počinje kad su svi
  urađeni (ili se nedelja preskoči). Isto važi za program koji dodeli trener.
- Trening započet iz **Moji treninzi**, ako je deo programa koji važi, dobija brojeve tekuće nedelje i svoje mesto u njoj, isto
  kao sa kartice Danas (`frontend/src/features/training/programStart.ts`).

## Podaci

- `TrainingProgram` (jedan po korisniku), `ProgramDay` (nedelja, dan, trening), `ProgramChange` (nedelja, vežba, koliko, dokle važi).
- Ništa se ne kopira po nedeljama: trening nedelje se računa u aplikaciji (`frontend/src/features/training/myProgram.ts`) iz
  treninga i izmena, pa uređivanje vežbi treninga važi za ceo program. Odrađeni treninzi čuvaju svoj snimak plana.
- `GET/PUT/DELETE /api/training/program/`. PUT čuva ceo program i šalje `revision`; izmena starije kopije se odbija (409).
- Raniji raspored (`ScheduleDay`) ostaje zbog starijih verzija aplikacije: od njega se pravi nedelja 1 i on važi za Danas dok
  program ne počne. Brisanje programa briše i njega.

## Danas

Redosled: plan trenera → Moj program (sa brojevima te nedelje) → raniji raspored → sledeći trening. U treningu započetom iz
programa prvo se nude brojevi iz plana nedelje, a ne rezultat od prošlog puta.

Migracije: `training/0021_my_program` (samo nove tabele), `training/0023_program_change_rpe` (nova kolona).

## Brisanje bez otvaranja treninga

- U **Moj trening** i na danu u nedelji programa dugme **⋯** otvara opcije: izmena i brisanje (u programu: uklanjanje iz tog
  dana). Isto otvara i zadržavanje prsta ili miša na treningu, kao i desni klik. Dugme je glavni put, zadržavanje je prečica.
- Posle brisanja se 8 sekundi nudi **Vrati**. `POST /api/training/routines/<id>/restore/` vraća trening i sve dane za koje je
  bio planiran (dani ostaju u bazi dok se program ponovo ne sačuva).
- „Nazad“ (`frontend/src/lib/backNavigation.ts`): na telefonu prvo zatvara otvoren meni; ista stranica se ne pojavljuje dvaput.

## Biranje vežbi

- „Dodaj vežbe“ se otvara na mapi mišića: celo telo → deo mišića → spisak vežbi. „Nazad“ (strelica, telefon, pregledač) ide
  jedan korak, a mapa i izabrane vežbe ostaju kakve su bile. Vežbe mogu da se skupe iz više grupa.
- Celo telo i kardio nemaju mesto na mapi, pa njihova dugmad vode pravo na spisak. Pretraga po nazivu je na spisku i može da
  se proširi na sve vežbe.
- „Nazad“ (strelica, telefon i pregledač) pita pre izlaska iz nesačuvanog treninga (`useAskBeforeBack`).
