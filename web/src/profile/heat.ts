/** 0 = no contribution, 1-4 = quarters of the busiest day's count. */
export function heatLevel(count: number, max: number): number {
  return count > 0 && max > 0 ? Math.min(4, Math.ceil((count * 4) / max)) : 0
}
