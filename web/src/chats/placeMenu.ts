/** Where a menu of `size` goes when opened at a point: at the point, pulled back inside the window by `margin`. */
export function placeMenu(at: { x: number; y: number }, size: { w: number; h: number }, view: { w: number; h: number }, margin = 8) {
  const fit = (p: number, s: number, v: number) => Math.max(margin, Math.min(p, v - s - margin))
  return { x: fit(at.x, size.w, view.w), y: fit(at.y, size.h, view.h) }
}
