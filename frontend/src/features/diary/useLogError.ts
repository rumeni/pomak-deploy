import { useTranslation } from 'react-i18next'

import { errorMessage } from '../../lib/api'
import { LogMealError } from './logMealError'

/** Why a saved meal was not written in the diary, for the person. */
export function useLogError() {
  const { t } = useTranslation()
  return (error: unknown): string => (error instanceof LogMealError ? t(error.reason === 'gone' ? 'diary.weekPlanChanged' : 'nutritionHub.foodGone') : errorMessage(error))
}
