/**
 * How trainers write exercises for short, by the exercise's slug. Taken from the programs of our trainer
 * and the exercises he confirmed for them; a name that says less than one exercise means this one.
 */
const SHORT: Record<string, string[]> = {
  'bench-press': ['potisak sa ravne klupe', 'benč', 'benč pres', 'ravni benč', 'ravna klupa'],
  'incline-bench-press': ['kosi benč', 'kosa klupa', 'potisak sa kose klupe'],
  'dumbbell-bench-press': ['potisak bučicama', 'potisak bučicama sa ravne klupe', 'ravni potisak bučicama'],
  'incline-dumbbell-press': ['potisak bučicama kosa klupa', 'potisak bučicama na kosoj klupi', 'kosi potisak bučicama'],
  'dumbbell-shoulder-press': ['potisak bučicama sedeći za ramena', 'potisak bučicama iznad glave sedeći', 'potisak bučicama za rame', 'potisak za ramena bučicama'],
  'dumbbell-fly': ['razvlačenje bučicama', 'razvlačenje'],
  'high-cable-fly': ['razvlačenje sajle odozgo', 'razvlačenje sajlama odozgo', 'razvlačenje kros odozgo'],
  'low-cable-fly': ['razvlačenje sajle odozdo', 'razvlačenje sajlama odozdo', 'razvlačenje kros odozdo'],
  'cable-crossover': ['razvlačenje sajlama za grudi', 'razvlačenje kros'],
  'chest-press-machine': ['chest press', 'potisak za grudi na mašini'],
  'lateral-raise': ['letenje', 'letenje sa strane', 'letenje sa strane bučicama'],
  'front-raise': ['letenje ispred tela', 'letenje ispred tela bučicama'],
  'rear-delt-fly': ['letenje za zadnje rame', 'letenje bučicama za zadnje rame', 'letenje bučicama za zadnje rame bučicama', 'zadnje rame'],
  'hammer-curl': ['biceps čekić', 'čekić', 'čekić pregib', 'biceps čekić pregib bučicama'],
  'dumbbell-curl': ['biceps bučicama', 'biceps pregib bučice', 'biceps pregib'],
  'cable-curl': ['biceps šipka kros', 'biceps pregib na sajli'],
  'rope-pushdown': ['triceps kanap', 'triceps ekstenzija kanapom na sajlama', 'triceps ekstenzija kanapom'],
  'triceps-pushdown': ['triceps šipka', 'triceps potisak sajlom', 'triceps ekstenzija šipkom na sajlama', 'triceps na sajli'],
  'overhead-triceps-extension': ['triceps ekstenzija bučicom'],
  'skull-crusher': ['potisak sa čela'],
  'weighted-pull-up': ['zgibovi sa opterećenjem', 'zgibovi sa tegom'],
  'lat-pulldown': ['lat', 'lat mašina', 'lat široki hvat'],
  'close-grip-pulldown': ['lat uski hvat'],
  'back-squat': ['čučanj', 'zadnji čučanj', 'zadnji čučanj sa šipkom'],
  'smith-squat': ['zadnji čučanj na smit mašini', 'čučanj smit', 'čučanj na smit mašini'],
  'glute-bridge': ['glute bridge'],
  'hip-abduction': ['abdukcija', 'abduktor'],
  'hip-adduction': ['adukcija', 'aduktor'],
  'deadlift': ['mrtvo', 'mrtvo dizanje'],
  'romanian-deadlift': ['rumunsko', 'rumunsko mrtvo'],
}

export const shorthandOf = ({ slug }: { slug?: string | null }): string[] => (slug && SHORT[slug]) || []
