# Kalorijski metod `msj-v2` — za stručnu proveru

**Status: predlog, NIJE stručno proveren.** Specifikacija (poglavlje 07) traži da se formula,
faktori aktivnosti, raspodela makroa, tempo i zaštitne granice stručno provere pre objavljivanja.
Aplikacija cilj prikazuje kao *početnu procenu* i uz njega čuva ulaze, verziju metoda i datum.

Kod: `backend/nutrition/targets.py` (sve konstante su na jednom mestu).

Aktuelna verzija je `msj-v2`, sa četiri cilja. Ciljevi izračunati verzijom `msj-v1` (gubitak /
održavanje / dobijanje) ostaju sačuvani sa svojim brojevima, ulazima i objašnjenjem. Aplikacija
ih prikazuje pod novim nazivima (`lose` → gubitak masnog tkiva, `maintain` → održavanje forme,
`gain` → povećanje mišićne mase). Stariji APK-ovi i dalje šalju stare vrednosti, a server ih
prihvata kao nove ciljeve.

Vrednosti su **početne preporuke za zdrave odrasle osobe koje treniraju**, ne univerzalno
optimalne vrednosti. Korisnik uvek može da unese svoj cilj, a trener cilj svog klijenta.
Testovi sa primerima proračuna: `backend/nutrition/tests/test_targets.py`.

## Tok proračuna

1. **Ulazi:** pol, starost (na dan početka cilja), visina, poslednje merenje težine, nivo aktivnosti,
   cilj i tempo (samo za gubitak i povećanje mase).
2. **BMR (Mifflin-St Jeor):** `10·kg + 6,25·cm − 5·godine + 5` (M) ili `− 161` (Ž).
3. **Potrošnja:** BMR × faktor aktivnosti. Faktor **uključuje** treninge; kalorije sa treninga se
   nikad ne dodaju na cilj (sprečava dvostruko računanje).
4. **Promena za tempo:** `± težina × tempo% × 7700 / 7` kcal dnevno. Rekompozicija i održavanje
   nemaju tempo ni cilj promene kilograma.
5. **Cilj:** zaokružen na 10 kcal.
6. **Makroi:** proteini po cilju (tabela ispod), računati prema prilagođenoj težini kod veće
   telesne mase; masti 25 % energije; ugljeni hidrati: ostatak.

## Ciljevi (`msj-v2`)

| Cilj | Kalorije | Proteini | Izvor |
|---|---|---|---|
| Gubitak masnog tkiva | TDEE − tempo 0,25 / 0,5 / 0,75 / 1 % mase nedeljno | 2,0 g/kg | Helms i sar. *JISSN* 2014;11:20 (sporiji gubitak, više proteina u deficitu); ISSN, Jäger i sar. *JISSN* 2017;14:20 |
| Povećanje mišićne mase | TDEE + tempo 0,1 / 0,25 / 0,5 % mase nedeljno | 1,8 g/kg | Iraki i sar. *Sports* 2019;7:154 (mali suficit, 1,6–2,2 g/kg) |
| Rekompozicija tela | TDEE (održavanje), bez tempa | 2,0 g/kg | Barakat i sar. *Strength Cond J* 2020;42(5):7-21 |
| Održavanje forme | TDEE | 1,6 g/kg | Morton i sar. *Br J Sports Med* 2018;52:376-384 |

- **Rekompozicija** je za one koji žele manje masnog tkiva i više mišića uz približno istu
  težinu. Uz nju aplikacija naglašava:
  - redovan trening snage i dovoljno proteina;
  - praćenje obima struka (jednom nedeljno), proseka težine i napretka u snazi (procenjeni 1RM);
  - da su to indirektni pokazatelji: aplikacija ne procenjuje procenat masnog tkiva i ne
    obećava rezultate.

## Proteini kod veće telesne mase (prilagođena težina)

Preporuka u g/kg stvarne težine raste nerealno sa masnim tkivom: osoba od 120 kg bi pri 2,0 g/kg
dobila 240 g dnevno. Zato se proteini računaju prema **prilagođenoj težini** (*adjusted body
weight*), kako se radi u kliničkoj nutriciji (Krenitsky J. *Nutr Clin Pract* 2005;20(4):468-73):

- **Referentna težina** = BMI 25 × visina² (m).
- **Do referentne težine** računa se stvarna težina.
- **Iznad nje**: referentna težina + **0,4** × (stvarna − referentna).

Obrazloženje:
- **Nema naglog prelaza.** Formula je neprekidna: na referentnoj težini obe grane daju isto, a
  male promene težine daju male promene preporuke na svakoj težini, i oko BMI 30.
- **Primer.** 120 kg i 180 cm: referentna težina je 81 kg, prilagođena 81 + 0,4 × 39 = 96,6 kg,
  pa je pri 2,0 g/kg preporuka oko 193 g umesto 240 g.
- **Faktor.** 0,4 je sredina uobičajenog opsega 0,25–0,5 za ovu namenu.
- **Šta BMI nije.** BMI nije pokazatelj sastava tela: ovde služi samo kao gornja zaštita od
  prevelike preporuke, a ne kao procena masnog tkiva. Mišićava osoba sa visokim BMI može dobiti
  nešto nižu preporuku od optimalne; zato aplikacija to kaže uz proračun, a cilj se uvek može
  ručno podesiti.
- **Primena.** Važi za sva četiri cilja; kalorije se i dalje računaju prema stvarnoj težini
  (Mifflin–St Jeor).

## Konstante i izvori

| Konstanta | Vrednost | Izvor |
|---|---|---|
| BMR formula | Mifflin-St Jeor | Mifflin MD, St Jeor ST i sar. *Am J Clin Nutr* 1990;51(2):241-7 |
| Faktori aktivnosti | 1,2 / 1,375 / 1,55 / 1,725 / 1,9 | McArdle, Katch & Katch, *Exercise Physiology* (uobičajena primena) |
| Tempo gubitka | 0,25 / 0,5 / 0,75 / 1 % mase nedeljno | uobičajena praksa; **treba potvrditi** |
| Tempo dobijanja | 0,1 / 0,25 / 0,5 % mase nedeljno | uobičajena praksa; **treba potvrditi** |
| Energija 1 kg mase | 7.700 kcal | Wishnofsky 1958 (poznato pojednostavljenje) |
| Donja granica | 1.200 kcal (Ž) / 1.500 kcal (M) | NHLBI Clinical Guidelines 1998 |
| Proteini | po cilju: 2,0 / 1,8 / 2,0 / 1,6 g/kg | vidi „Ciljevi“ |
| Prilagođena težina | referentna (BMI 25) + 0,4 × višak | Krenitsky 2005 |
| Masti | 25 % energije | AMDR 20–35 %, Institute of Medicine 2005 |
| Starost | 18–80 god. | MSJ razvijen na odraslima 19–78 god.; **treba potvrditi** |

## Kada nema automatske preporuke (AC-06)

- mlađi od 18 ili stariji od 80 godina;
- trudnoća, dojenje, poremećaj ishrane ili bolest zbog koje ishranu vodi lekar (korisnik to označava pre proračuna);
- nedostaje pol, datum rođenja, visina ili težina;
- rezultat je ispod donje granice (piše da toliki unos nije preporučljiv i da se korisnik posavetuje sa stručnjakom);
- proteini i masti zajedno premašuju cilj.

Takav korisnik može da unese **svoj cilj** ili (kasnije) da ga vodi trener.

## Pravila cilja (AC-07)

- Jedan cilj po datumu; za dan važi poslednji cilj koji je počeo tog dana ili ranije.
- Novi cilj važi od danas ili kasnije; raniji dani zadržavaju tadašnji cilj.
- Cilj se ne menja sam od sebe (ni posle jednog merenja težine); novi proračun pokreće korisnik
  i vidi ga pre prihvatanja.

## Pitanja za stručnjaka

1. Da li su faktori aktivnosti i opisi nivoa (ekran „Nivo aktivnosti“) primereni?
2. Da li za osobe sa visokim BMI proteine računati prema referentnoj/ciljnoj težini umesto trenutne?
3. Da li su dozvoljeni tempi i donje granice prihvatljivi?
4. Da li gornju starosnu granicu (80) i listu stanja bez automatske preporuke treba menjati?
5. Da li umesto poslednjeg merenja uzimati prosek merenja iz poslednjih 7 dana?


## msj-v4 — expert clarification, 10 December 2026

The original MSJ maintenance energy calculation, PALs, muscle-gain pace choices, age/special-condition gates and calorie floors are unchanged. The later 10 December chat clarification replaces percentage-based fat-loss pace for v4 with a fixed recommended deficit: 300 kcal/day up to and including 10 kg intended loss and 500 kcal/day above 10 kg. The expert allows up to 600 for the latter; automatic recommendations use 500. V4 fat-loss requests use pace=0 and report the derived approximate weekly change; older methods retain their existing pace choices. New web/native clients explicitly request msj-v4; omitted method version retains v1/v2/v3 behavior for older clients. Persisted targets are not recalculated or migrated.

| Experience | Male protein / fat (g/kg) | Female protein / fat (g/kg) |
|---|---|---|
| Beginner | 1.5 / 0.8 | 1.2 / 1.0 |
| Intermediate | 1.8 / 0.9 | 1.5 / 1.1 |
| Advanced | 2.0 / 1.0 | 1.8 / 1.2 |

Current measured body weight is the basis for both. For fat loss, request desired weight; a planned loss strictly over 10 kg selects the lower sex-specific fat coefficient, overriding the experience tier. Compare the difference to hundredths of a kilogram (measurement precision). At exactly 10 kg use the normal tier. Other goals use the experience tier. Protein and fat are rounded to integer grams (existing target model), carbohydrates are the rounded remainder of the calorie budget after these values. The expert's examples are approximate; the 63 kg male example is calculated at 63 kg (126 g protein, 63 g fat), not 65 kg. Do not silently lower prescribed macros or raise the energy target: if carbohydrate grams cannot exceed protein grams, reject the automatic estimate and provide an editable/manual alternative. Reject a loss target that is at/above current weight or below adult BMI 18.5; this last guard is a product safety decision, not a claim of individual ideal weight.

The expert gave approximate beginner ranges of 3–6 months, middle through 12, advanced over 12. For non-overlapping labels, Pomak uses up to 6 / over 6 through 12 / over 12 months. Estimates are individualized starting suggestions, not obligatory intake. The request/save flow still requires the exact current accepted proposal. Tests reproduce the approximate calorie budgets with illustrative ages because the source omitted ages; the original MSJ assumptions are not inferred from those examples.


### Later 10 December clarification — BMI and training continuity

Use the lower of the planned-loss deficit (300 or 500 kcal) and the BMI ceiling: below 25: 300; 25 to below 30: 500 (conservative end of the 500–600 range); 30 and above: maximum 750. Thus the combined automatic rule still never exceeds 500 kcal/day. BMI alone never increases a deficit. For ages 18–19, retain a conservative 300 ceiling without assigning adult BMI categories; the existing age and target-weight checks, calorie floors and infeasible-macro guard remain. An underweight target is not recommended automatically. This precedence and the specific boundaries are implementation decisions reconciling the two expert messages, not a new clinical rule.

BMI does not distinguish muscle from fat; categories remain optional. Experience is based on consistent training and nutrition, not merely elapsed time since starting. Advanced users with low current activity receive a reminder to verify their selections, not an automatically inflated activity factor. Existing manual target and diary-only workflows remain available.

## msj-v5 — raspodela makroa u opsezima (odluka od 13. 12. 2026.)

Predlog uvek drži udeo u kalorijama, bez obzira na aktivnost i iskustvo:

| | Udeo u kalorijama | Granice u g po kg trenutne težine |
|---|---|---|
| Proteini | 20–30 % | muškarci 1,5–2,2; žene 1,2–1,8 |
| Masti | 25–35 % | 0,8–1,2 (oba pola) |
| Ugljeni hidrati | 40–55 % | ostatak; uvek više nego proteina |

**Polazna tačka** (g/kg):
- proteini po iskustvu, ne po aktivnosti: početnik 1,8 (žene 1,5), srednje napredni i napredni 2,0 (žene 1,8);
- masti po BMI-ju: ispod 25 (i neuhranjenost) 1,0 (žene 1,2); od 25 do 28,5 uključujući obe granice 0,9 (žene 1,1);
  preko 28,5 0,8 (žene 1,0). Planirani gubitak preko 10 kg ne menja masti.

**Uklapanje** (`fit_macros`):
1. Proteini i masti se pomeraju na najbližu vrednost u svojim granicama.
2. Ako za ugljene hidrate ostane manje od 40 %, prvo se smanjuju masti, pa proteini, do donjih granica u g/kg.
3. Kada procenti i g/kg ne mogu zajedno, **prednost imaju procenti**, a g/kg ide na najbližu moguću vrednost:
   - kod velike potrošnje u odnosu na težinu 20 % proteina ili 25 % masti može biti iznad gornje granice u g/kg;
   - kod velike telesne mase i malo kretanja 30 % proteina ili 35 % masti može biti ispod donje granice u g/kg.

Grami su celi brojevi, pa udeo ugljenih hidrata može da odstupi za pola grama.

Kalorije, deficit (300/500 kcal i ograničenje po BMI-ju) i donja granica kalorija su kao u `msj-v4`. Predlog se više ne
odbija zbog raspodele makroa. Aplikacija traži `msj-v5`; starije verzije traže `msj-v4` i dobijaju `msj-v4`. Sačuvani
ciljevi se ne menjaju.

Aplikacija prikazuje samo predlog (kalorije i makroe) i napomenu, bez koeficijenata i koraka proračuna. Server uz
sačuvan cilj i dalje beleži ulaze, metod i objašnjenje.
