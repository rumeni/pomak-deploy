# Pomak Studio

Urednik sadržaja menja zajedničke namirnice i vežbe za sve korisnike, bez PR-a, migracije i novog APK-a.
Ekrani su u aplikaciji na `/studio` (ulaz je u Profilu), API je `/api/studio/`.

## Ko ima pristup

- Uloga je `Profile.is_content_editor`. Nije trener i nije Django superuser: ne otvara tuđe naloge, dnevnike, privatne
  namirnice ni vežbe, ni Django admin. Korisnik ne može sam sebi da je dodeli; server je proverava na svakom zahtevu.
- Dodela: Django admin → korisnik → profil, ili `python manage.py content_editor <email>` (`--remove` je oduzima).

## Pravila

- **Nacrt i objava.** Nova stavka može da bude nacrt (`is_draft`) i tada je vide samo urednici. Posle objave nema
  povratka u nacrt, samo sakrivanje.
- **Izmena objavljene stavke važi odmah** za sve. Dnevnik čuva svoje vrednosti iz trenutka upisa. Recepti u kojima je
  namirnica se preračunavaju; recept koji bi posle toga bio nemoguć zadržava stare vrednosti i ne zaustavlja ispravku.
- **Ništa se ne briše.** „Sakrij“ arhivira: stavka nestaje iz pretrage, a stari upisi i treninzi ostaju čitljivi.
- **Način merenja vežbe** (`measurement`, `load_mode`, `unilateral`) se zaključava čim je vežba u nečijem treningu ili u
  predloženom programu, jer bi promena pogrešno protumačila stare rezultate.
- **Vežba iz predloženog programa ne može da se sakrije:** program bez nje ne bi bio ponuđen.
- **Dva urednika:** izmena šalje `revision`; ako je neko u međuvremenu sačuvao stavku, odgovor je 409.
- Kad se promene vrednosti namirnice iz USDA ili Kalove tabele, izvor postaje `expert` / `studio`.

## Istorija

`studio.ContentChange` pamti ko je, kada i šta promenio, sa svim vrednostima pre i posle. „Vrati na stanje pre ove izmene“
vraća celu stavku i upisuje se kao nova izmena. Brisanje naloga urednika iz istorije uklanja samo ime. Izmene kroz
Django admin se ovde ne beleže.

## Za programere

- Kategorije vežbi su sada u `Exercise.categories` (prenete iz `kal_exercises.json` migracijom `training.0024`); taj JSON
  više nije izvor istine.
- Nova migracija koja menja zajedničke namirnice ili vežbe mora da preskoči stavke koje je urednik već menjao
  (`ContentChange` za taj `object_id`), inače bi pregazila njegov rad.
- Predloženi programi i treninzi su još u kodu (`training/programs.py`).
