"""Exact variants needed by the revised Kal program tables (December 2026)."""

VARIANTS = [
    {
        'slug': "seated-dumbbell-shoulder-press", 'name': "Potisak bučicama za ramena sedeći", 'name_en': "Seated Dumbbell Shoulder Press", 'aliases': "potisak bučicama sedeći, seated shoulder press",
        'equipment': "dumbbell", 'measurement': 'weight_reps', 'muscle': "shoulders", 'load_mode': "per_side", 'unilateral': False,
        'sr': ["Sedi na klupu sa osloncem za leđa i drži bučice uz ramena.","Potisni bučice iznad glave bez zamaha.","Kontrolisano ih spusti do ramena.","Savet: ne izvijaj donji deo leđa."],
        'en': ["Sit on a supported bench with dumbbells at shoulder height.","Press overhead without momentum.","Lower under control to shoulder height.","Tip: avoid arching your lower back."],
    },
    {
        'slug': "high-cable-fly", 'name': "Razvlačenje na sajli odozgo nadole", 'name_en': "High-to-Low Cable Fly", 'aliases': "kros odozgo, high to low cable fly",
        'equipment': "cable", 'measurement': 'weight_reps', 'muscle': "chest", 'load_mode': "total", 'unilateral': False,
        'sr': ["Postavi obe sajle iznad ramena i stani između njih.","Sa blago savijenim laktovima spoji ručke ispred donjeg dela grudi.","Polako vrati ruke u početni položaj.","Savet: zadrži isti ugao u laktovima."],
        'en': ["Set both pulleys above shoulder height and stand between them.","With softly bent elbows, bring the handles together in front of the lower chest.","Return slowly to the start.","Tip: keep the elbow angle consistent."],
    },
    {
        'slug': "smith-calf-raise", 'name': "Podizanje na prste na Smit mašini", 'name_en': "Smith Machine Calf Raise", 'aliases': "listovi smit, smith calf raise",
        'equipment': "machine", 'measurement': 'weight_reps', 'muscle': "legs", 'load_mode': "total", 'unilateral': False,
        'sr': ["Postavi šipku na gornji deo leđa i stopala stabilno na podlogu.","Podigni pete što više bez savijanja kolena.","Polako spusti pete do udobnog opsega.","Savet: koristi sigurnosne graničnike i ne odskakuj."],
        'en': ["Position the bar across the upper back and stand on a stable surface.","Raise your heels without bending your knees.","Lower the heels slowly through a comfortable range.","Tip: use safety stops and avoid bouncing."],
    },
    {
        'slug': "weighted-roman-chair-crunch", 'name': "Trbušnjaci na rimskoj klupi sa opterećenjem", 'name_en': "Weighted Roman Chair Crunch", 'aliases': "rimska klupa trbušnjaci, weighted roman chair sit up",
        'equipment': "other", 'measurement': 'weight_reps', 'muscle': "core", 'load_mode': "total", 'unilateral': False,
        'sr': ["Namesti klupu i osiguraj stopala; teg drži uz grudi.","Kontrolisano savij trup napred aktivirajući trbušne mišiće.","Vrati se do udobnog početnog položaja.","Savet: koristi mali teret i ne zabacuj leđa."],
        'en': ["Set up the bench and secure your feet; hold a weight against your chest.","Curl your torso forward with control.","Return to a comfortable starting position.","Tip: use a light load and avoid hyperextending your back."],
    },
    {
        'slug': "sumo-goblet-squat", 'name': "Sumo goblet čučanj sa bučicom", 'name_en': "Sumo Goblet Squat (Dumbbell)", 'aliases': "sumo goblet, široki goblet čučanj",
        'equipment': "dumbbell", 'measurement': 'weight_reps', 'muscle': "legs", 'load_mode': "total", 'unilateral': False,
        'sr': ["Drži jednu bučicu uz grudi, stopala postavi šire od ramena.","Spusti kukove između stopala dok kolena prate smer prstiju.","Odigni se osloncem kroz celo stopalo.","Savet: zadrži stabilan trup i udoban opseg."],
        'en': ["Hold a single dumbbell at your chest with a wide stance.","Lower your hips between your feet, knees tracking your toes.","Stand up through the whole foot.","Tip: keep the torso stable and use a comfortable range."],
    },
    {
        'slug': "cable-hip-abduction", 'name': "Odvođenje noge u stranu na sajli", 'name_en': "Cable Hip Abduction", 'aliases': "abdukcija na sajli, cable hip abduction",
        'equipment': "cable", 'measurement': 'weight_reps', 'muscle': "glutes", 'load_mode': "total", 'unilateral': True,
        'sr': ["Zakači manžetnu za članak i stani bočno uz donju sajlu.","Držeći karlicu stabilno, odvedi nogu u stranu.","Polako vrati nogu i ponovi drugom stranom.","Savet: ne naginji trup da bi podigao veći teret."],
        'en': ["Attach an ankle cuff and stand sideways to a low pulley.","Keep your pelvis steady and move the leg out to the side.","Return slowly and repeat on the other side.","Tip: do not lean the torso to move more weight."],
    },
    {
        'slug': "underhand-close-pulldown", 'name': "Vuča sajle uskim podhvatom", 'name_en': "Close-Grip Underhand Lat Pulldown", 'aliases': "lat uski podhvat, reverse grip pulldown",
        'equipment': "cable", 'measurement': 'weight_reps', 'muscle': "back", 'load_mode': "total", 'unilateral': False,
        'sr': ["Sedi na lat mašinu i uhvati šipku podhvatom u širini ramena ili uže.","Povuci šipku ka gornjem delu grudi, laktove usmeri nadole.","Kontrolisano ispruži ruke.","Savet: ne koristi zamah trupa."],
        'en': ["Sit at the pulldown machine with an underhand grip at shoulder width or narrower.","Pull toward the upper chest, driving elbows down.","Extend the arms under control.","Tip: avoid using torso momentum."],
    },
]
