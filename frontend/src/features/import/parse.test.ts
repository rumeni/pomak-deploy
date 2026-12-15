// @vitest-environment happy-dom
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { csvBlocks, htmlBlocks, textBlocks, type Block } from './document'
import type { Food } from '../nutrition/api'
import { nutritionLines, readFoods, readNutrition } from './parseNutrition'
import { readTraining, trainingLines } from './parseTraining'
import { gramsOfOne } from './resolveNutrition'
import { readPlanFile, ReadError } from './readFile'
import { catalog, confidence, stem, words } from './words'

const training = (blocks: Block[]) => readTraining(blocks).map((w) => [w.name, w.weekday, ...w.exercises.map((e) => [e.name, e.sets, e.reps?.join('-') ?? (e.toFailure ? 'otkaz' : e.seconds && `${e.seconds}s`), e.weight, e.rpe])])
const text = (value: string) => textBlocks(value)
const file = (name: string, parts: Record<string, string>) => new File([zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)]))) as BlobPart], name)

describe('names', () => {
  it('are the same in any case, script and without diacritics', () => {
    expect(['bučicama', 'bucicom', 'БУЧИЦЕ', 'bučica'].map((w) => words(w)[0])).toEqual(Array(4).fill('bucic'))
    expect([stem('sir'), stem('sira'), stem('sirov')]).toEqual(['sir', 'sir', 'sirov'])
  })
  it('are sure only when one is clearly ahead', () => {
    const list = catalog([
      { id: 'raw', name: 'Pirinač, beli (suv)', aliases: 'pirinač' }, { id: 'a', name: 'Grčki jogurt, bez masti', aliases: 'grčki jogurt' },
      { id: 'b', name: 'Grčki jogurt, punomasni', aliases: 'grčki jogurt' }, { id: 'cod', name: 'Bakalar', aliases: '' },
    ])
    const level = (name: string) => { const found = list.find(name); return [confidence(found), found[0]?.item.id] }
    expect(level('pirinča')).toEqual(['check', 'raw']) // a letter less
    expect(level('Пиринач')).toEqual(['sure', 'raw'])
    expect(level('grcki jogurt')).toEqual(['check', 'a'])
    expect(level('bakalr')).toEqual(['check', 'cod']) // a typo is only a suggestion
    expect(level('frikom mix')).toEqual(['none', undefined])
  })
})

describe('reading workouts', () => {
  it('headings and numbered lines, as a trainer types them', () => {
    expect(training(text('PRIMER TRENINGA\nPUSH\n1. POTISAK ŠIPKOM 4x6-10\n2. SKLEKOVI 4Xotkaz\n3. SPLIT SQUAT 3x8+8\nPULL - ČETVRTAK\n1. LEG PRESS 4X10(80)\n2. Plank 4x30sek\n3. Benč 3 x 5 x 100kg @8\n4. Veslanje 3 serije po 10-12 ponavljanja 50 kg'))).toEqual([
      ['PUSH', null, ['POTISAK ŠIPKOM', 4, '6-10', null, null], ['SKLEKOVI', 4, 'otkaz', null, null], ['SPLIT SQUAT', 3, '8-8', null, null]],
      ['PULL - ČETVRTAK', 3, ['LEG PRESS', 4, '10-10', 80, null], ['Plank', 4, '30s', null, null], ['Benč', 3, '5-5', 100, 8], ['Veslanje', 3, '10-12', 50, null]],
    ])
  })
  it('a name and its sets on two lines, and two exercises on one', () => {
    expect(training(text('Upper\nBiceps pregib bučicama\n4x10-12\nKosi benč 3x8-10e Razvlačenje odozgo 2x10-12'))).toEqual([
      ['Upper', null, ['Biceps pregib bučicama', 4, '10-12', null, null], ['Kosi benč', 3, '8-10', null, null], ['Razvlačenje odozgo', 2, '10-12', null, null]],
    ])
  })
  it('a workout in each column; the title tells two "Trening 1" apart', () => {
    const table = (a: string, b: string): Block => ({ kind: 'table', rows: [['TRENING 1', 'TRENING 2'], [a, b]] })
    expect(training([{ kind: 'text', text: 'CELO TELO (MUŠKARCI, 3 TRENINGA)' }, table('Benč 3x8\nPlank 4x30sek', 'Čučanj 3x8'), { kind: 'text', text: 'UPPER/LOWER' }, table('Lat 3x10', 'Iskorak 3x10')]).map((w) => w[0]))
      .toEqual(['TRENING 1 · CELO TELO', 'TRENING 2 · CELO TELO', 'TRENING 1 · UPPER/LOWER', 'TRENING 2 · UPPER/LOWER'])
    expect(readTraining([{ kind: 'text', text: 'A (3 TRENINGA)' }, table('Benč 3x8', 'Lat 3x8'), { kind: 'text', text: 'B' }, table('Benč 3x8', 'Lat 3x8')]).map((w) => w.group)).toEqual(['A (3 TRENINGA)', 'A (3 TRENINGA)', 'B', 'B'])
  })
  it('columns rep, kg, set and rpe, in a table and typed with spaces', () => {
    const rows = [['benč', 5, '5-5', 80, 8], ['mrtvo', 3, '8-10', 100, null]]
    expect(training([{ kind: 'table', rows: [['Vežba', 'Rep', 'Kg', 'Set', 'RPE'], ['benč', '5', '80', '5', '8'], ['mrtvo', '8-10', '100', '3', '']] }])[0].slice(2)).toEqual(rows)
    expect(training(text('trening 1\n       rep   kg    set   rpe\nbenč   5     80    5     8\nmrtvo  8-10  100   3'))).toEqual([['trening 1', null, ...rows]])
  })
  it('a table for each day is one program', () => {
    const day = (title: string, name: string): Block[] => [{ kind: 'text', text: title }, { kind: 'table', rows: [['Vežba', 'Serije', 'Ponavljanja'], [name, '3', '8']] }]
    expect(readTraining([...day('Ponedeljak', 'Benč'), ...day('Sreda', 'Čučanj')]).map((w) => [w.name, w.weekday, w.group])).toEqual([['Ponedeljak', 0, ''], ['Sreda', 2, '']])
    expect(readTraining([...day('Push', 'Benč'), ...day('Pull', 'Zgibovi')]).map((w) => [w.name, w.group])).toEqual([['Push', ''], ['Pull', '']])
  })
  it('a multiplied weight of a food is no exercise', () => {
    const lines = ['Doručak: 2x100g piletine', '3 x 200 ml mleka', 'Benč 4x6-10 80kg']
    expect([trainingLines(lines), nutritionLines(lines)]).toEqual([1, 2])
  })
  it('tells kilograms after @ from RPE', () => {
    expect(training(text('Push\nBenč 3x8 @80kg\nČučanj 3x5 @100 kg @8,5\nLat 3x10 @9\nVeslanje 3x5 @102,5\nIskorak 3x8 @75%'))[0].slice(2).map((e) => (e as unknown[]).slice(3)))
      .toEqual([[80, null], [100, 8.5], [null, 9], [102.5, null], [null, null]])
  })
  it('times in a column of their own, with or without a space', () => {
    const rows = ['30 s', '45sek', '2 min', '30-60 sec', '12'].map((reps, i) => ['Plank', '3', reps, ['10 s', '2', '90', '1,5 min', ''][i]])
    const read = readTraining([{ kind: 'table', rows: [['Vežba', 'Serije', 'Ponavljanja', 'Pauza'], ...rows] }])[0].exercises
    expect(read.map((e) => [e.reps?.[0] ?? null, e.seconds, e.rest])).toEqual([[null, 30, 10], [null, 45, 120], [null, 120, 90], [null, 60, 90], [12, null, null]])
  })
  it('a rest in the unit of its heading', () => {
    const rest = (heading: string, value: string) => readTraining([{ kind: 'table', rows: [['Vežba', 'Serije', 'Ponavljanja', heading], ['Benč', '3', '8', value]] }])[0].exercises[0].rest
    expect([rest('Pauza (s)', '5'), rest('Pauza (min)', '3'), rest('Odmor min', '1,5'), rest('Pauza (min)', '90 s'), rest('Pauza', '90'), rest('Pauza', '2')]).toEqual([5, 180, 90, 90, 90, 120])
  })
  it('a table without headings: the name, then its sets and kilograms', () => {
    expect(training([{ kind: 'table', rows: [['Push', '', ''], ['Benč', '4x8', '80kg'], ['Propadanja', '3x otkaz', '']] }])).toEqual([['Push', null, ['Benč', 4, '8-8', 80, null], ['Propadanja', 3, 'otkaz', null, null]]])
  })
  it('seconds and minutes by their marks, also as Word curls them', () => {
    expect(readTraining(text('Stomak\nPlank 3x30"\nBočni plank 3x45”\nHollow 2x2’')).flatMap((w) => w.exercises).map((e) => [e.name, e.reps, e.seconds])).toEqual([['Plank', null, 30], ['Bočni plank', null, 45], ['Hollow', null, 120]])
  })
  it('finds nothing in prose', () => {
    expect(readTraining(text('Ako piše leg press 4x10 sada mogu da uradim 11-13 ponavljanja i zato povećavam kilažu svake nedelje.\nZdravo 3.5 x 2'))).toEqual([])
  })
})

describe('reading a nutrition plan', () => {
  const short = (blocks: Block[]) => readNutrition(blocks).map((d) => [d.weekday, ...d.meals.map((m) => [m.name, ...m.foods.map((f) => [f.name, f.grams ?? (f.free ? 'po želji' : `${f.count}${f.unit && ` ${f.unit}`}`)])])])
  it('days on top, meals below, the total left out', () => {
    expect(short([{ kind: 'table', rows: [
      ['PLAN ISHRANE', '', ''], ['', 'PONEDELJAK', 'NEDELJA'],
      ['Doručak', '2 velike tortilje\n100g suhomesnato', '1 banana\n200ml mleka + voda'], ['Ručak', 'Nešto čorbasto\n4 parčeta hleba', ''], ['Večera', 'Piletina 150 g', 'Salata po želji'],
      ['', 'UKUPNO:\n2250 KCAL\nP=130g UGH=275g', 'UKUPNO:\n2250 KCAL'],
    ] }])).toEqual([
      [0, ['Doručak', ['tortilje', '2'], ['suhomesnato', 100]], ['Ručak', ['Nešto čorbasto', 'po želji'], ['hleba', '4 kriska']], ['Večera', ['Piletina', 150]]],
      [6, ['Doručak', ['banana', '1'], ['mleka', 200], ['voda', 'po želji']], ['Ručak'], ['Večera', ['Salata po želji', 'po želji']]],
    ])
  })
  it('plain text, in Cyrillic too, without days', () => {
    expect(short(text('Plan za mršavljenje\nDoručak: 3 jaja, 50g ovsenih\nУжина\n- 1/2 авокада\nRučak:\n1,5 kg krompira\n2100 kcal'))).toEqual([
      [null, ['Doručak', ['jaja', '3'], ['ovsenih', 50]], ['Užina', ['avokada', '0.5']], ['Ručak', ['krompira', 1500]]],
    ])
  })
  it('calories next to a food are not a total, and neither is a protein powder', () => {
    expect(short(text('Doručak (430 kcal): 100g jaja (143 kcal), 50g ovsenih\nProtein u prahu 30g\nRučak\n150g piletine 248 kcal P 46g UH 0g M 5g\nUkupno: 2250 kcal\nP=130g UGH=275g M=70g\nProteini 130g\n2250 KCAL')))
      .toEqual([[null, ['Doručak', ['jaja', 100], ['ovsenih', 50], ['Protein u prahu', 30]], ['Ručak', ['piletine', 150]]]])
  })
  it('a long list of foods on one line is not prose', () => {
    const line = '3 jaja, 50g ovsenih pahuljica, 1 banana, 30g whey proteina, 200ml mleka, 10g badema, 100g borovnica, 20g meda'
    expect(readNutrition(text(`Doručak\n${line}\nOvaj plan ishrane važi najmanje mesec dana i posle toga ga menjamo prema rezultatima koje vidimo na vagi`))[0].meals[0].foods).toHaveLength(8)
  })
  it('a table with only one day', () => {
    const table = (...rows: string[][]): Block[] => [{ kind: 'table', rows }]
    expect(short(table(['Obrok', 'Ponedeljak'], ['Doručak', '3 jaja'], ['Ručak', '150g piletine']))).toEqual([[0, ['Doručak', ['jaja', '3']], ['Ručak', ['piletine', 150]]]])
    expect(short(table(['SREDA'], ['3 jaja\n50g sira'], ['150g piletine']))).toEqual([[2, ['', ['jaja', '3'], ['sira', 50]], ['', ['piletine', 150]]]])
    expect(short(table(['Dan', 'Doručak', 'Ručak'], ['Petak', '3 jaja', '150g piletine']))).toEqual([[4, ['Doručak', ['jaja', '3']], ['Ručak', ['piletine', 150]]]])
    expect(short(table(['Utorak', ''], ['Doručak', '3 jaja'], ['Ručak', '150g piletine']))).toEqual([[1, ['Doručak', ['jaja', '3']], ['Ručak', ['piletine', 150]]]])
  })
  it('a row for each food', () => {
    expect(short(csvBlocks('Dan;Obrok;Namirnica;Količina (g)\nPonedeljak;Doručak;Jaje;120\n;;Hleb;60\nUtorak;Ručak;"Piletina, belo meso";150\n'))).toEqual([
      [0, ['Doručak', ['Jaje', 120], ['Hleb', 60]]], [1, ['Ručak', ['Piletina belo meso', 150]]],
    ])
  })
  it('amounts', () => {
    expect(readFoods('2x100g piletine, 50-60 g pirinča, šaka badema').map((f) => [f.name, f.grams, f.count, f.unit])).toEqual([['piletine', 200, null, ''], ['pirinča', 55, null, ''], ['badema', null, 1, 'saka']])
    expect(readFoods('1,5 merice whey, 0,5 banana').map((f) => [f.name, f.count, f.unit])).toEqual([['whey', 1.5, 'merica'], ['banana', 0.5, '']])
    expect(readFoods('Piletina, belo meso 150g').map((f) => f.name)).toHaveLength(1)
  })
})

describe('one piece of a food', () => {
  const food = (name: string, aliases: string, ...portions: [string, string][]) => ({ id: name, name, aliases, portions: portions.map(([n, grams]) => ({ name: n, grams })) }) as unknown as Food
  const none = { names: {}, grams: {} }
  it('comes only from a portion that is the food itself, or of the named measure', () => {
    const almonds = food('Bademi', 'badem', ['1 šaka (23 badema)', '28.35'])
    expect([gramsOfOne(almonds, '', none), gramsOfOne(almonds, 'saka', none)]).toEqual([null, 28.4])
    expect(gramsOfOne(food('Jaje (sirovo)', 'jaja', ['1 jaje (veliko)', '50.00']), '', none)).toBe(50)
    expect(gramsOfOne(food('Crni luk', 'luk', ['1 glavica luka (srednja)', '110.00']), '', none)).toBe(110)
    const whey = food('Protein u prahu', 'whey', ['3 merice', '86.00'])
    expect([gramsOfOne(whey, 'merica', none), gramsOfOne(whey, '', none), gramsOfOne(whey, '', { names: {}, grams: { 'Protein u prahu|': 30 } })]).toEqual([28.7, null, 30])
  })
})

describe('files', () => {
  it('Word: paragraphs, tables and merged cells', async () => {
    const p = (value: string) => `<w:p><w:r><w:t>${value}</w:t></w:r></w:p>`
    const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('Naslov')}<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('Širina')}</w:tc><w:tc>${p('C')}</w:tc></w:tr><w:tr><w:tc>${p('a')}${p('b')}</w:tc><w:tc>${p('&lt;x&gt;')}</w:tc><w:tc>${p('c')}</w:tc></w:tr></w:tbl></w:body></w:document>`
    expect(await readPlanFile(file('plan.docx', { 'word/document.xml': xml }))).toEqual([{ kind: 'text', text: 'Naslov' }, { kind: 'table', rows: [['Širina', '', 'C'], ['a\nb', '<x>', 'c']] }])
  })
  it('Excel: shared texts, gaps, and "8-10" that became a date', async () => {
    const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    const blocks = await readPlanFile(file('plan.xlsx', {
      'xl/workbook.xml': `<workbook ${ns}><sheets><sheet name="Push" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': '<Relationships xmlns="x"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/sharedStrings.xml': `<sst ${ns}><si><t>Vežba</t></si><si><r><t>Be</t></r><r><t>nč</t></r></si></sst>`,
      'xl/styles.xml': `<styleSheet ${ns}><cellXfs><xf numFmtId="0"/><xf numFmtId="16"/></cellXfs></styleSheet>`,
      'xl/worksheets/sheet1.xml': `<worksheet ${ns}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Rep</t></is></c><c r="D1" t="str"><v>Set</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2" s="1"><v>46303</v></c><c r="D2"><v>3</v></c></row></sheetData></worksheet>`,
    }))
    expect(blocks).toEqual([{ kind: 'table', rows: [['Vežba', '', 'Rep', 'Set'], ['Benč', '', '8-10', '3']] }])
    expect(training(blocks)[0][2]).toEqual(['Benč', 3, '8-10', null, null])
  })
  it('says what is wrong with a file', async () => {
    const problem = async (f: File) => readPlanFile(f).catch((e: ReadError) => e.problem)
    expect(await problem(new File([new Uint8Array([0xd0, 0xcf, 0x11])], 'stari.doc'))).toBe('oldOffice')
    expect(await problem(new File(['PK slomljeno'], 'x.docx'))).toBe('broken')
    expect(await problem(new File(['%PDF'], 'x.pdf'))).toBe('unsupported')
    expect(await problem(new File(['  \n'], 'x.txt'))).toBe('empty')
    // Saved by an older Windows program.
    expect(await readPlanFile(new File([new Uint8Array([0x42, 0x65, 0x6e, 0xe8])], 'x.txt'))).toEqual([{ kind: 'text', text: 'Benč' }])
  })
  it('a table copied from Word keeps its cells and runs nothing', () => {
    expect(htmlBlocks('<p>Plan</p><table><tr><td><p>Pon</p></td><td>Uto</td></tr><tr><td><p>2 jaja</p><p>50g sira</p></td><td>a<br>b<script>alert(1)</script></td></tr></table>'))
      .toEqual([{ kind: 'text', text: 'Plan' }, { kind: 'table', rows: [['Pon', 'Uto'], ['2 jaja\n50g sira', 'a\nb']] }])
  })
})


describe('abbreviated exercise table headings', () => {
  it('reads Ponavlj. and preserves RPE ranges and unfamiliar columns', () => {
    for (const heading of ['Ponavlj.', 'Br. ponavlj.', 'Понављ.', 'Ponavlja.', 'Repetitions']) {
      const [workout] = readTraining([{ kind: 'table', rows: [
        ['Vežba', 'Serije', heading, 'Kg', 'RPE', 'Tempo', 'Intenzitet'],
        ['1. LEG PRESS', '4', '10', '50', '4–6', '—', 'lagano'],
        ['2. GOBLET ČUČANJ', '3', '8–12', '52,5', '8,5', '3-1-1-0', ''],
        ['3. CHEST PRESS', '3', '10', '50', '—', '—', ''],
      ] }])
      expect(workout.exercises[0]).toMatchObject({ name: 'LEG PRESS', sets: 4, reps: [10, 10], weight: 50, rpe: null, notes: ['RPE 4–6', 'Intenzitet: lagano'] })
      expect(workout.exercises[1]).toMatchObject({ reps: [8, 12], weight: 52.5, rpe: 8.5, notes: ['Tempo 3-1-1-0'] })
      expect(workout.exercises[2]).toMatchObject({ reps: [10, 10], rpe: null, notes: [] })
    }
  })

  it('keeps inline RPE ranges without collapsing them to one number', () => {
    const [workout] = readTraining(text('Trening A\nBenč 4x10 50kg RPE 4–6'))
    expect(workout.exercises[0]).toMatchObject({ name: 'Benč', reps: [10, 10], rpe: null, notes: ['RPE 4–6'] })
  })
})
