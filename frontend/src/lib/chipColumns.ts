/**
 * How many equal columns a row of chips gets: as many as fit side by side with the widest label on
 * one line, then evened out so no row is left with a single chip (4 become 2 + 2, 5 become 3 + 2).
 */
export function chipColumns(count: number, widest: number, room: number, gap = 8): number {
  if (count <= 1 || widest <= 0 || room <= 0) return Math.max(count, 1)
  const fit = Math.max(1, Math.min(count, Math.floor((room + gap) / (widest + gap))))
  const rows = Math.ceil(count / fit)
  return Math.ceil(count / rows)
}
