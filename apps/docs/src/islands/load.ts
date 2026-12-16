/**
 * An island that hydrates on first use, so a page's first load carries none of its code or its state: the page loads
 * this loader alone, and the island's module and its server state (a JSON file the build writes, named in the
 * place's `data-state`) load when the reader first focuses or presses one of its controls, or at once when `now`
 * holds (a URL that asks for what the island shows). Until then the page is the server's HTML: its links work.
 *
 * Hydration keeps what the reader typed and picked before the island was live, but not a click (Effect UI's
 * HtmlHydrate), so a button pressed while the island loaded is pressed again once it has adopted the page.
 */

/** What an island module gives the loader: hydrate the place from its state, calling `live` once it has adopted. */
export interface Island {
  readonly start: (place: HTMLElement, state: unknown, live: () => void) => void
}

const CONTROLS = "input,select,textarea,button"

/** Whether the page's URL gives any of these search parameters a value. */
export const asked = (keys: ReadonlyArray<string>): boolean => {
  // pattern-exception: PAT-06 — the loader runs before Effect loads, so a page's first load carries none of it; a query string never makes URLSearchParams throw
  // oxlint-disable-next-line effect-diagram/no-throwing-url-globals
  const s = new URLSearchParams(location.search)
  // pattern-exception: PAT-04 — the gallery's and the playground's loaders ask it (bench: gallery.js 1451 B minified, 2453 B with Effect's; play.js's first load 7078 B, 31950 B)
  // oxlint-disable-next-line effecttsgo/prefer-effect-array
  return keys.some((k) => (s.get(k) ?? "") !== "")
}

export const onFirstUse = (name: string, now: boolean, load: () => Promise<Island>): void => {
  for (const place of document.querySelectorAll<HTMLElement>(`[data-island="${name}"]`)) {
    let started = false
    let live = false
    let pressed: HTMLElement | undefined
    const start = (): void => {
      if (started) return
      started = true
      // @effect-diagnostics-next-line globalFetch:off -- the loader runs before Effect loads: a first load carries none
      const state = fetch(place.dataset["state"] ?? "").then((r) => {
        if (!r.ok) throw new Error(`${r.status}`)
        return r.json()
      })
      void Promise.all([load(), state]).then(([island, s]) =>
        island.start(place, s, () => {
          live = true
          if (pressed?.isConnected === true) pressed.click()
        }), () => {
        started = false
        pressed = undefined
      })
    }
    const use = (e: Event): void => {
      if (e.target instanceof Element && e.target.closest(CONTROLS) !== null) start()
    }
    place.addEventListener("focusin", use)
    place.addEventListener("pointerdown", use)
    place.addEventListener("click", (e) => {
      if (!live && e.target instanceof Element) pressed = e.target.closest("button") ?? undefined
    }, true)
    if (now) start()
  }
}
