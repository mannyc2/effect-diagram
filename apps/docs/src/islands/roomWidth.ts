/**
 * A room's slider (ui/Room.ts): it sets the box's width as it moves and says the width beside it. Its top is the
 * room the page gives the box, which a narrow column makes less than the drawing's widest form; until the slider
 * moves, the box is as wide as that room. The slider shows only while the box has room to cross one of the drawing's
 * edges, where it takes another form: on a phone it has none, and the room stays a plate. When the room names its
 * forms' file, the first move loads the morph (islands/RoomMorph.ts, bundled on its own as assets/room-morph.js) and
 * the forms, and from then on each change of form plays; a reader who asks for less motion keeps the cut and loads
 * neither. Plain DOM: a page that has a room loads this, and with no script the slider stays hidden.
 */

/**
 * The morph's bundle: the build (src/build/islands.ts) bundles islands/RoomMorph.ts on its own under the name `Room.morphEntry` names. Named
 * here rather than imported, so this script carries none of the room island's code.
 */
const morphFile = "/assets/room-morph.js"

const reduced = (): boolean => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true

/** Loads the morph and the forms, and starts the morph in the box once both are in. */
const playChanges = (box: HTMLElement, forms: string, onFail: () => void): void => {
  // pattern-exception: PAT-06 — a plain DOM script, which a page with a room loads at first and which carries no Effect; the address is the page's own origin and a fixed path, so it parses
  // oxlint-disable-next-line effect-diagram/no-throwing-url-globals
  const url = new URL(morphFile, location.href).href
  const morph: Promise<typeof import("./RoomMorph.ts")> = import(url)
  // @effect-diagnostics-next-line globalFetch:off -- a static file the build wrote
  const drawn = fetch(forms).then((r): Promise<unknown> => {
    if (!r.ok) throw new Error(`${r.status}`)
    return r.json()
  })
  void Promise.all([morph, drawn]).then(([m, f]) => m.start(box, f), onFail)
}

const start = (room: HTMLElement): void => {
  const box = room.querySelector<HTMLElement>(".room-box")
  const slider = room.querySelector<HTMLInputElement>(".room-slider")
  const said = room.querySelector<HTMLOutputElement>(".room-width")
  const control = room.querySelector<HTMLElement>(".room-control")
  const stage = box?.parentElement
  if (box === null || slider === null || said === null || control === null) return
  if (stage === null || stage === undefined) return
  const widest = Number(slider.max)
  // pattern-exception: PAT-04 — the forms' edges (bench: room-width.js 1259 B minified, 2550 B with Effect's)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-array
  const edges = (room.dataset["edges"] ?? "").split(" ").filter((e) => e !== "").map(Number)
  const forms = room.dataset["forms"]
  let moved = false
  let playing = false
  const say = (width: number): void => {
    said.value = `${width} px`
  }
  /** The slider's top: the box's widest, or the room the stage has for it if that is less. */
  const fit = (): void => {
    if (!stage.isConnected) return observer.disconnect()
    const pad = getComputedStyle(stage)
    const space = stage.clientWidth - Number.parseFloat(pad.paddingLeft) - Number.parseFloat(pad.paddingRight)
    const bottom = Number(slider.min)
    // pattern-exception: PAT-04 — the slider's top and its control (bench: room-width.js 1259 B minified, 2550 B with Effect's)
    /* oxlint-disable effecttsgo/prefer-effect-number, effecttsgo/prefer-effect-array */
    const top = Math.max(bottom, Math.min(widest, Math.floor(space)))
    control.hidden = !edges.some((e) => e > bottom && e <= top)
    /* oxlint-enable effecttsgo/prefer-effect-number, effecttsgo/prefer-effect-array */
    slider.max = `${top}`
    if (!moved || Number(slider.value) > top) slider.value = `${top}`
    if (moved) box.style.width = `${slider.value}px`
    say(Number(slider.value))
  }
  slider.addEventListener("input", () => {
    if (!playing && forms !== undefined && !reduced()) {
      playing = true
      playChanges(box, forms, () => {
        playing = false
      })
    }
    moved = true
    box.style.width = `${slider.value}px`
    say(Number(slider.value))
  })
  const observer = new ResizeObserver(fit)
  observer.observe(stage)
}

for (const room of document.querySelectorAll<HTMLElement>(".room")) start(room)
