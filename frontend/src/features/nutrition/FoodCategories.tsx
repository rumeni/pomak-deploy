import { useTranslation } from 'react-i18next'

const categories = [["meat","Meso","Meat"],["fish","Riba i morski plodovi","Fish and seafood"],["deli","Suhomesnati proizvodi","Deli meats"],["dairy","Mlečni proizvodi","Dairy"],["grains","Žitarice","Grains"],["vegetables","Povrće","Vegetables"],["fruit","Voće","Fruit"],["legumes","Mahunarke","Legumes"],["nuts","Orašasti plodovi i semenke","Nuts and seeds"],["fats","Ulja i masti","Oils and fats"],["other","Ostale namirnice i dodaci","Other foods and additions"]] as const

export function FoodCategories({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { i18n } = useTranslation()
  const en = i18n?.language?.startsWith('en') ?? false
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-ink">
      {en ? 'Food categories' : 'Kategorije namirnica'}
      <select value={value} onChange={(event) => onChange(event.target.value)} className="min-h-12 w-full rounded-xl border border-line bg-card px-3 text-base">
        <option value="">{en ? 'All categories' : 'Sve kategorije'}</option>
        {categories.map(([key, sr, english]) => <option key={key} value={key}>{en ? english : sr}</option>)}
      </select>
    </label>
  )
}
