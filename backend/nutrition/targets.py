"""Metod `msj-v2`: početna procena dnevnog kalorijskog cilja i makroa, po cilju.

PREDLOG KOJI ČEKA STRUČNU PROVERU (docs/KALORIJSKI_METOD.md). Sve konstante su ovde, na jednom
mestu, sa izvorom; menja se samo uz novu verziju metoda, jer se uz svaki cilj čuva verzija
kojom je izračunat (AC-06, AC-07). Ciljevi izračunati ranijom verzijom (`msj-v1`) ostaju kakvi
su bili.

Tok: podaci iz profila → bazalna potrošnja (BMR) → × faktor aktivnosti (potrošnja) →
± promena za izabrani tempo (samo gubitak i dobijanje) → zaokružen cilj → makroi po cilju.
Kalorije sa treninga se NE dodaju posebno: faktor aktivnosti već uključuje planirane treninge.

Vrednosti su početne preporuke za zdrave odrasle osobe koje treniraju, ne univerzalno optimalne
vrednosti; korisnik uvek može da postavi svoj cilj, a trener cilj svog klijenta.
"""

import datetime
import math
from dataclasses import dataclass

METHOD = 'msj-v2'
KAL_METHOD = 'msj-v3'
REVISED_KAL_METHOD = 'msj-v4'
BMI_FAT_METHOD = 'msj-v5'
# Requested explicitly by the apps that know them: current weight, fixed deficit, rates per kg.
FIXED_DEFICIT_METHODS = (REVISED_KAL_METHOD, BMI_FAT_METHOD)
KAL_PROTEIN = {
    'male': {'beginner': 1.5, 'intermediate': 1.8, 'advanced': 2.0},
    'female': {'beginner': 1.2, 'intermediate': 1.5, 'advanced': 1.8},
}
KAL_FAT = {
    'male': {'beginner': 0.8, 'intermediate': 0.9, 'advanced': 1.0},
    'female': {'beginner': 1.0, 'intermediate': 1.1, 'advanced': 1.2},
}
# msj-v5: where the split starts (g per kg): protein by experience, not by activity ...
V5_PROTEIN = {
    'male': {'beginner': 1.8, 'intermediate': 2.0, 'advanced': 2.0},
    'female': {'beginner': 1.5, 'intermediate': 1.8, 'advanced': 1.8},
}
# ... and fat by BMI.
BMI_FAT = {
    'male': {'high': 1.0, 'middle': 0.9, 'low': 0.8},
    'female': {'high': 1.2, 'middle': 1.1, 'low': 1.0},
}
# msj-v5: the ranges the split is then fitted into (docs/KALORIJSKI_METOD.md). The shares of
# energy (%) always hold; the g per kg ranges hold whenever they fit together with the shares.
V5_PROTEIN_RANGE = {'male': (1.5, 2.2), 'female': (1.2, 1.8)}
V5_FAT_RANGE = (0.8, 1.2)
V5_PROTEIN_SHARE = (20, 30)
V5_FAT_SHARE = (25, 35)
V5_CARBS_SHARE = (40, 55)
EXPERIENCE_PROTEIN = {'beginner': 1.5, 'intermediate': 1.8, 'advanced': 2.0}
EXPERIENCE_FAT_SHARE = {'male': 0.25, 'female': 0.30}
MIN_FAT_G_PER_KG = 0.7
MAX_FAT_G_PER_KG = 1.1
# Older apps send lose / maintain / gain and show what the server estimated for them: those
# requests keep the earlier method, so what such an app shows is exactly what it saves.
LEGACY_METHOD = 'msj-v1'
LEGACY_PROTEIN_G_PER_KG = 1.6

# Mifflin MD, St Jeor ST i sar. (1990), Am J Clin Nutr 51(2):241-7.
# BMR = 10·kg + 6,25·cm − 5·godine + s;  s = +5 (muškarci), −161 (žene)
MSJ_SEX_CONSTANT = {'male': 5, 'female': -161}

# Faktori aktivnosti (PAL) uobičajeni uz BMR formule (McArdle, Katch & Katch, Exercise Physiology).
ACTIVITY_FACTORS = {
    'sedentary': 1.2,
    'light': 1.375,
    'moderate': 1.55,
    'active': 1.725,
    'very_active': 1.9,
}

# Ciljevi: dozvoljen tempo (% telesne mase nedeljno), smer promene i proteini (g po kg).
#  - gubitak masnog tkiva: sporiji gubitak 0,5–1 %/ned. čuva mišićnu masu (Helms i sar. 2014,
#    JISSN 11:20); u deficitu više proteina (ISSN, Jäger i sar. 2017, JISSN 14:20) → 2,0 g/kg;
#  - povećanje mišićne mase: mali suficit ~0,25–0,5 %/ned. (Iraki i sar. 2019, Sports 7:154),
#    proteini 1,6–2,2 g/kg → 1,8 g/kg;
#  - rekompozicija: kalorije za održavanje, bez tempa promene težine, visoki proteini i trening
#    snage (Barakat i sar. 2020, Strength Cond J 42(5):7-21) → 2,0 g/kg;
#  - održavanje: korist od proteina raste do ~1,6 g/kg (Morton i sar. 2018, Br J Sports Med
#    52:376-384) → 1,6 g/kg.
GOALS = {
    'fat_loss': {'paces': (0.25, 0.5, 0.75, 1.0), 'sign': -1, 'protein_g_per_kg': 2.0},
    'muscle_gain': {'paces': (0.1, 0.25, 0.5), 'sign': 1, 'protein_g_per_kg': 1.8},
    'recomposition': {'paces': (0.0,), 'sign': 0, 'protein_g_per_kg': 2.0},
    'maintenance': {'paces': (0.0,), 'sign': 0, 'protein_g_per_kg': 1.6},
}
# Vrednosti ranijih verzija aplikacije (stari APK-ovi ih i dalje šalju).
LEGACY_GOALS = {'lose': 'fat_loss', 'gain': 'muscle_gain', 'maintain': 'maintenance'}
PACES = {goal: rule['paces'] for goal, rule in GOALS.items()}

# Približna energija 1 kg promene telesne mase (Wishnofsky 1958; poznato pojednostavljenje).
KCAL_PER_KG = 7700

# Ispod ovoga nema automatske preporuke (NIH/NHLBI smernice za niskokalorijske dijete bez nadzora).
KCAL_FLOOR = {'male': 1500, 'female': 1200}

# Proteini kod veće telesne mase: računaju se prema prilagođenoj težini (adjusted body weight),
# kako se radi u kliničkoj nutriciji (Krenitsky 2005, Nutr Clin Pract 20(4):468-73), da preporuka
# ne raste nerealno sa masnim tkivom. Do referentne težine (BMI 25 za tu visinu) uzima se stvarna
# težina; iznad nje referentna + 40 % razlike. Prelaz je neprekidan: nema skoka ni na jednoj težini.
# BMI nije pokazatelj sastava tela: ovo je samo gornja zaštita, ne procena masnog tkiva.
REFERENCE_BMI = 25
ADJUSTED_WEIGHT_FACTOR = 0.4

# Masti: 25 % energije (u opsegu AMDR 20–35 %, Institute of Medicine 2005). UH: ostatak.
FAT_SHARE = 0.25

MIN_AGE = 18
MAX_AGE = 80  # Mifflin-St Jeor je razvijen na odraslima 19–78 god.


def normalize_goal(goal: str) -> str:
    return LEGACY_GOALS.get(goal, goal)


def protein_weight(weight_kg: float, height_cm: float) -> float:
    """The weight protein is computed from: actual up to the reference, then adjusted."""
    reference = REFERENCE_BMI * (height_cm / 100) ** 2
    if weight_kg <= reference:
        return weight_kg
    return reference + ADJUSTED_WEIGHT_FACTOR * (weight_kg - reference)


@dataclass
class Inputs:
    sex: str
    birth_date: datetime.date
    height_cm: float
    weight_kg: float
    weight_date: datetime.date
    activity: str
    goal: str
    pace: float
    valid_from: datetime.date
    training_experience: str = ''
    method_version: str = ''
    target_weight_kg: float | None = None

    @property
    def age(self) -> int:
        d, b = self.valid_from, self.birth_date
        return d.year - b.year - ((d.month, d.day) < (b.month, b.day))


def round_half_up(value: float, step: int = 1) -> int:
    # int() truncates toward zero: -1 would incorrectly become 0.
    return math.floor((value / step) + 0.5) * step


def kal_bmi_deficit_cap(bmi: float, age: int) -> int:
    """BMI is only a ceiling, never a reason to increase the planned deficit.

    Use conservative adult limits; do not use adult BMI categories for ages 18–19.
    """
    if age < 20 or bmi < 25:
        return 300
    if bmi < 30:
        return 500
    return 750


def fat_tier(bmi: float) -> str:
    """msj-v5: below 25 (underweight included) the highest fat rate, 25 to 28.5 the middle, above the lowest."""
    if bmi < 25:
        return 'high'
    return 'middle' if bmi <= 28.5 else 'low'


def _gram_range(kcal: int, share: tuple, kcal_per_g: int, weight_kg: float, per_kg: tuple) -> tuple[int, int]:
    """Whole grams inside the share of energy and, when both can hold, inside the g per kg range."""
    low, high = -(-kcal * share[0] // (100 * kcal_per_g)), kcal * share[1] // (100 * kcal_per_g)
    # round() first: 0.8 * 65 must not become 53 because of a binary remainder.
    kg_low, kg_high = math.ceil(round(per_kg[0] * weight_kg, 6)), math.floor(round(per_kg[1] * weight_kg, 6))
    if low > kg_high:
        return low, low
    if high < kg_low:
        return high, high
    return max(low, kg_low), min(high, kg_high)


def fit_macros(kcal: int, weight_kg: float, sex: str, protein_rate: float, fat_rate: float) -> tuple[int, int, int]:
    """msj-v5: protein, fat and carbohydrate grams that keep every share of energy in its range.

    Starts from the given rates. When too little is left for carbohydrates, fat is lowered first,
    then protein, both inside their g per kg ranges; only then fat below its g per kg range.
    Carbohydrates are at least 40 % and protein at most 30 %, so there are always more of them.
    """
    protein_low, protein_high = _gram_range(kcal, V5_PROTEIN_SHARE, 4, weight_kg, V5_PROTEIN_RANGE[sex])
    fat_low, fat_high = _gram_range(kcal, V5_FAT_SHARE, 9, weight_kg, V5_FAT_RANGE)
    protein = min(protein_high, max(protein_low, round_half_up(weight_kg * protein_rate)))
    fat = min(fat_high, max(fat_low, round_half_up(weight_kg * fat_rate)))
    budget = kcal * (100 - V5_CARBS_SHARE[0]) // 100  # the most protein and fat can take together
    fat = min(fat, max(fat_low, (budget - 4 * protein) // 9))
    protein = min(protein, max(protein_low, (budget - 9 * fat) // 4))
    fat = min(fat, (budget - 4 * protein) // 9)
    return protein, fat, round_half_up((kcal - 4 * protein - 9 * fat) / 4)


def estimate(i: Inputs) -> dict:
    """Cilj i objašnjenje svakog koraka, ili razlog zašto nema automatske preporuke."""
    if not MIN_AGE <= i.age <= MAX_AGE:
        return {'supported': False, 'reason': 'age'}
    legacy = i.goal in LEGACY_GOALS
    goal = normalize_goal(i.goal)
    rule = GOALS[goal]
    bmr = 10 * i.weight_kg + 6.25 * i.height_cm - 5 * i.age + MSJ_SEX_CONSTANT[i.sex]
    factor = ACTIVITY_FACTORS[i.activity]
    tdee = bmr * factor
    weekly_kg = i.weight_kg * i.pace / 100 if rule['sign'] else 0.0
    daily_adjustment = rule['sign'] * weekly_kg * KCAL_PER_KG / 7
    revised = not legacy and i.method_version in FIXED_DEFICIT_METHODS
    large_loss = False
    bmi_cap = None
    # Same precision as the existing BMI screening helper; not the displayed rounded BMI.
    bmi = round(i.weight_kg / (i.height_cm / 100) ** 2, 6)
    if revised and goal == 'fat_loss':
        if (i.target_weight_kg is None or not 20 <= i.target_weight_kg < i.weight_kg
                or i.target_weight_kg / (i.height_cm / 100) ** 2 < 18.5):
            return {'supported': False, 'reason': 'target_weight'}
        large_loss = round(i.weight_kg - i.target_weight_kg, 2) > 10
        bmi_cap = kal_bmi_deficit_cap(bmi, i.age)
        daily_adjustment = -min(500 if large_loss else 300, bmi_cap)
        weekly_kg = abs(daily_adjustment) * 7 / KCAL_PER_KG
    kcal = round_half_up(tdee + daily_adjustment, 10)

    floor = KCAL_FLOOR[i.sex]
    if kcal < floor:
        return {'supported': False, 'reason': 'below_floor', 'floor': floor}

    if revised:
        if i.training_experience not in KAL_PROTEIN[i.sex]:
            return {'supported': False, 'reason': 'experience'}
        # From v4 on use actual weight, not the v2/v3 adjusted reference.
        by_bmi = i.method_version == BMI_FAT_METHOD
        protein_rate = (V5_PROTEIN if by_bmi else KAL_PROTEIN)[i.sex][i.training_experience]
        if by_bmi:
            # The starting rate: BMI alone decides, neither the experience nor the planned loss.
            fat_rate = BMI_FAT[i.sex][fat_tier(bmi)]
        else:
            # v4: an intended loss over 10 kg takes precedence over the experience fat tier.
            fat_rate = KAL_FAT[i.sex]['beginner' if large_loss else i.training_experience]
        if by_bmi:
            protein, fat, carbs = fit_macros(kcal, i.weight_kg, i.sex, protein_rate, fat_rate)
            raw_carbs = carbs
            # Shown as they came out, not as they started.
            protein_rate, fat_rate = round(protein / i.weight_kg, 2), round(fat / i.weight_kg, 2)
        else:
            protein = round_half_up(i.weight_kg * protein_rate)
            fat = round_half_up(i.weight_kg * fat_rate)
            raw_carbs = (kcal - 4 * protein - 9 * fat) / 4
            carbs = round_half_up(raw_carbs)
        if raw_carbs < 0 or carbs <= protein or kcal > 8000 or protein > 600 or fat > 500 or carbs > 1500:
            return {'supported': False, 'reason': 'macros'}
        return {
            'supported': True, 'kcal': kcal, 'protein_g': protein, 'fat_g': fat, 'carbs_g': carbs,
            'method': i.method_version,
            'inputs': {
                'sex': i.sex, 'age': i.age, 'height_cm': i.height_cm, 'weight_kg': i.weight_kg,
                'weight_date': i.weight_date.isoformat(), 'activity': i.activity, 'goal': goal,
                'pace': round(weekly_kg / i.weight_kg * 100, 4) if goal == 'fat_loss' else i.pace if rule['sign'] else 0.0,
                'training_experience': i.training_experience,
                **({'target_weight_kg': i.target_weight_kg} if goal == 'fat_loss' else {}),
            },
            'explanation': {
                'bmr': round_half_up(bmr), 'activity_factor': factor, 'tdee': round_half_up(tdee),
                'daily_adjustment': round_half_up(daily_adjustment) if daily_adjustment >= 0 else -round_half_up(-daily_adjustment),
                'weekly_change_kg': round(rule['sign'] * weekly_kg, 2), 'floor': floor,
                'protein_g_per_kg': protein_rate, 'protein_weight_kg': i.weight_kg,
                'protein_weight_adjusted': False, 'fat_g_per_kg': fat_rate,
                'fat_weight_kg': i.weight_kg, 'fat_share': fat * 9 / kcal,
                **({'bmi': math.floor(bmi * 100) / 100,
                    'protein_share': protein * 4 / kcal, 'carbs_share': carbs * 4 / kcal} if by_bmi
                   else {'fat_large_loss': large_loss}),
                **({'bmi_deficit_cap': bmi_cap} if bmi_cap is not None else {}),
            },
        }

    # msj-v1 (older apps): 1.6 g per kg of actual weight for every goal.
    weight_for_protein = i.weight_kg if legacy else protein_weight(i.weight_kg, i.height_cm)
    individualized = not legacy and i.training_experience in EXPERIENCE_PROTEIN
    protein_per_kg = LEGACY_PROTEIN_G_PER_KG if legacy else (
        EXPERIENCE_PROTEIN[i.training_experience] if individualized else rule['protein_g_per_kg']
    )
    protein = round_half_up(protein_per_kg * weight_for_protein)
    fat_share_target = EXPERIENCE_FAT_SHARE[i.sex] if individualized else FAT_SHARE
    fat = round_half_up(kcal * fat_share_target / 9)
    if individualized:
        # Draft interpretation of Kal's percentage and gram/kg guidance: prefer the
        # sex-specific percentage within his range, using the same adjusted reference
        # weight as protein. This precedence requires explicit expert sign-off.
        lower = math.ceil(MIN_FAT_G_PER_KG * weight_for_protein)
        # Rounded carbs must be at least protein + 1: raw carbs >= protein + 0.5.
        upper = min(math.floor(MAX_FAT_G_PER_KG * weight_for_protein), (kcal - 8 * protein - 2) // 9)
        if lower > upper:
            return {'supported': False, 'reason': 'macros'}
        fat = min(upper, max(lower, fat))
    raw_carbs = (kcal - protein * 4 - fat * 9) / 4
    # A rounded zero must not conceal a negative macro balance.
    if raw_carbs < 0:
        return {'supported': False, 'reason': 'macros'}
    carbs = round_half_up(raw_carbs)
    if individualized and carbs <= protein:
        # Do not silently violate the requested carbohydrate/protein rule or alter kcal.
        return {'supported': False, 'reason': 'macros'}

    return {
        'supported': True,
        'kcal': kcal,
        'protein_g': protein,
        'carbs_g': carbs,
        'fat_g': fat,
        'method': LEGACY_METHOD if legacy else KAL_METHOD if individualized else METHOD,
        'inputs': {
            'sex': i.sex,
            'age': i.age,
            'height_cm': i.height_cm,
            'weight_kg': i.weight_kg,
            'weight_date': i.weight_date.isoformat(),
            'activity': i.activity,
            'goal': i.goal if legacy else goal,
            'pace': i.pace if rule['sign'] else 0.0,
            **({'training_experience': i.training_experience} if individualized else {}),
        },
        'explanation': {
            'bmr': round_half_up(bmr),
            'activity_factor': factor,
            'tdee': round_half_up(tdee),
            'daily_adjustment': round_half_up(daily_adjustment) if daily_adjustment >= 0 else -round_half_up(-daily_adjustment),
            'weekly_change_kg': round(rule['sign'] * weekly_kg, 2),
            'floor': floor,
            'protein_g_per_kg': protein_per_kg,
            # The weight the protein is based on, and whether it was adjusted (high body mass).
            'protein_weight_kg': round(weight_for_protein, 1),
            'protein_weight_adjusted': weight_for_protein < i.weight_kg,
            'fat_share': fat * 9 / kcal if individualized else FAT_SHARE,
            **({'fat_share_target': fat_share_target, 'fat_weight_kg': round(weight_for_protein, 1)} if individualized else {}),
        },
    }
