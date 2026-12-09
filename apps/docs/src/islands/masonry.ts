/**
 * Masonry where the browser lacks `display: grid-lanes` (ui/Masonry.ts): each card spans as many one-pixel rows as
 * it is tall plus the gap under it, and the grid's auto-placement, which moves on through the rows to the first
 * column with room, puts it in the shortest column. A card that changes height (an image loads, the columns
 * narrow) spans anew. A page that has a masonry loads this; with no script the masonry is a grid of rows.
 */

const span = (item: HTMLElement, gap: number): void => {
  item.style.setProperty("--masonry-span", `${Math.ceil(item.getBoundingClientRect().height + gap)}`)
}

const gapOf = (grid: HTMLElement): number => Number.parseFloat(getComputedStyle(grid).columnGap) || 0

const place = (grid: HTMLElement): void => {
  const gap = gapOf(grid)
  // pattern-exception: PAT-04 — the cards, in a script of its own (bench: masonry.js 607 B minified, 1233 B with Effect's)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  const items = [...grid.children].filter((c): c is HTMLElement => c instanceof HTMLElement)
  for (const item of items) span(item, gap)
  grid.dataset["placed"] = ""
  if (typeof ResizeObserver === "undefined") return
  const watch = new ResizeObserver((entries) => {
    if (!grid.isConnected) return watch.disconnect()
    const g = gapOf(grid)
    for (const e of entries) if (e.target instanceof HTMLElement) span(e.target, g)
  })
  for (const item of items) watch.observe(item)
}

if (typeof CSS === "undefined" || !CSS.supports("display", "grid-lanes")) {
  for (const grid of document.querySelectorAll<HTMLElement>(".masonry")) place(grid)
}
