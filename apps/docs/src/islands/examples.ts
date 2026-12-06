/**
 * The examples page's search and type picker, in plain DOM: no island, no Effect. They filter the cards in place.
 * A card shows when its type is the one picked, or every type is, and when its title, its type's name, its
 * drawing's description and the words of its id (`sequence-oauth-pkce`) hold every word asked for. The words and the type live in the address
 * (`/examples?q=oauth&type=sequence`), so a link or a reload shows the same cards; `/` focuses the search.
 *
 * Before this runs, the search is a form and each type a link to the page with its `?type=`, and the page shows
 * every card: what the address asks for is applied once it runs. A link to a card (`/examples#<id>`) is scrolled to
 * again once the cards are placed (islands/masonry.ts runs first), since placing them moves it.
 */

/** The words of a search, in lower case. */
export const words = (q: string): ReadonlyArray<string> => q.toLowerCase().split(/\s+/).filter((w) => w !== "")

/** Whether a card shows: its type is the one picked, or none is (every type), and its text holds every word. */
export const shows = (
  card: { readonly type: string; readonly text: string },
  type: string,
  asked: ReadonlyArray<string>
): boolean => (type === "" || card.type === type) && asked.every((w) => card.text.includes(w))

const said = (n: number): string => (n === 0 ? "No examples" : n === 1 ? "1 example" : `${n} examples`)

/** Starts the search and the picker on the page; what it returns stops the one listener outside them (`/`). */
export const start = (): () => void => {
  const grid = document.querySelector<HTMLElement>(".masonry")
  const field = document.querySelector<HTMLInputElement>(".search-field-input")
  const picker = document.querySelector<HTMLElement>(".type-picker")
  if (grid === null || field === null || picker === null) return () => undefined
  const button = picker.querySelector<HTMLButtonElement>(".type-picker-button")
  const menu = picker.querySelector<HTMLElement>(".type-picker-menu")
  const icon = picker.querySelector<HTMLElement>(".type-picker-icon")
  const name = picker.querySelector<HTMLElement>(".type-picker-name")
  const choices = [...picker.querySelectorAll<HTMLAnchorElement>(".type-picker-choice")]
  const status = document.querySelector<HTMLElement>(".filters-status")
  const empty = document.getElementById("examples-empty")
  const cards = [...grid.children].filter((c): c is HTMLElement => c instanceof HTMLElement).map((item) => ({
    item,
    type: item.firstElementChild?.getAttribute("data-type") ?? "",
    text: [
      item.textContent ?? "",
      item.querySelector("img")?.alt ?? "",
      item.firstElementChild?.id.replace(/-/g, " ") ?? ""
    ].join(" ").toLowerCase()
  }))
  const typeOf = (choice: HTMLAnchorElement): string => choice.dataset["type"] ?? ""

  let type = ""
  let open = false
  menu?.addEventListener("toggle", (e) => {
    open = "newState" in e && e.newState === "open"
  })

  /** The address for what is asked: the words, then the type, each when there is one. */
  const address = (): string => {
    const search = new URLSearchParams()
    const q = field.value.trim()
    if (q !== "") search.set("q", q)
    if (type !== "") search.set("type", type)
    const s = search.toString()
    return `${location.pathname}${s === "" ? "" : `?${s}`}`
  }

  const apply = (write: boolean): void => {
    const asked = words(field.value)
    let n = 0
    for (const c of cards) {
      const show = shows(c, type, asked)
      c.item.hidden = !show
      if (show) n++
    }
    if (empty !== null) empty.hidden = n > 0
    if (status !== null) status.textContent = said(n)
    for (const choice of choices) {
      if (typeOf(choice) === type) choice.setAttribute("aria-current", "true")
      else choice.removeAttribute("aria-current")
    }
    const picked = choices.find((choice) => typeOf(choice) === type)
    if (name !== null) name.textContent = picked?.querySelector(".type-picker-choice-name")?.textContent ?? ""
    const glyph = type === "" ? null : picked?.querySelector("svg")
    icon?.replaceChildren(...(glyph === null || glyph === undefined ? [] : [glyph.cloneNode(true)]))
    if (write) history.replaceState(history.state, "", address())
  }

  const pick = (to: string): void => {
    type = to
    if (open) menu?.hidePopover()
    button?.focus()
    apply(true)
  }

  field.addEventListener("input", () => apply(true))
  field.form?.addEventListener("submit", (e) => {
    e.preventDefault()
    apply(true)
  })
  for (const choice of choices) {
    choice.addEventListener("click", (e) => {
      // A click that asks for a new tab or a window goes where the link goes.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      pick(typeOf(choice))
    })
  }
  empty?.querySelector("a")?.addEventListener("click", (e) => {
    e.preventDefault()
    field.value = ""
    pick("")
    field.focus()
  })
  const stop = new AbortController()
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
    const at = e.target
    if (at instanceof HTMLElement && (at.isContentEditable || at.closest("input, textarea, select") !== null)) return
    e.preventDefault()
    field.focus()
    field.select()
  }, { signal: stop.signal })

  const asked = new URLSearchParams(location.search)
  const q = asked.get("q") ?? ""
  const t = asked.get("type") ?? ""
  if (q !== "") field.value = q
  if (choices.some((choice) => typeOf(choice) === t)) type = t
  if (field.value !== "" || type !== "") apply(false)
  const target = location.hash === "" ? null : document.getElementById(decodeURIComponent(location.hash.slice(1)))
  target?.scrollIntoView()
  return () => stop.abort()
}
