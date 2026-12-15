import { addDays, formatLongDate, fromISODate } from '../../lib/format'

/** "Danas", "Juče", "Sutra" or the date. */
export function dayLabel(date: string, today: string, t: (k: string) => string): string {
  if (date === today) return t('diary.today')
  if (date === addDays(today, -1)) return t('diary.yesterday')
  if (date === addDays(today, 1)) return t('diary.tomorrow')
  return formatLongDate(fromISODate(date))
}
