/**
 * What a board and a stage say aloud (`A11y.Announcer`, spec 04 §3.3): a part's name, and the words for a part
 * selected, pinned or let go, picked up (a line by an end, D7), the place its drag shows (its move's own label), its
 * drop landed or put back, and a zoom. The board's view made these from the state it read till M2
 * (`ui/board/words.ts`), so a page with no view heard none of them.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"

const idOf = (key: string) =>
  Option.match(String.indexOf(key, "/"), { onNone: () => key, onSome: (i) => String.slice(key, i + 1) })
const baseId = (key: string) => String.replace(idOf(key), /#\d+$/, "")

/** How Space takes a part the keys reached. */
export const PICKED = "Space picks it up."

/** The keys a part held by its body answers. */
const HELD = "Arrow keys choose a place, Space drops, Escape cancels."

/** A line's ends, as the words for a line held by one name them. */
const ENDS = { from: ["start", "starts"], to: ["end", "ends"] } as const

/** The part's words: its label; else a line's, from one end's words to the other's; else its id. */
export const labelOf = (scene: Scene.Scene, part: string): string => {
  const labels = new Map(Array.map(Scene.parts(scene), (p) => [p.part, p.label] as const))
  const name = (key: string) => {
    const l = labels.get(key) ?? key
    return l === key ? idOf(key) : l
  }
  const end = (id: string) =>
    name(Option.getOrElse(Array.findFirst(labels.keys(), (k) => idOf(k) === id && !String.includes(k, "->")), () => id))
  const [from, to] = String.split(baseId(part), "->")
  return name(part) !== idOf(part) || to === undefined ? name(part) : `the line from ${end(from)} to ${end(to)}`
}

/** Words that open with a line's name, as a sentence opens. */
const cap = (words: string) => String.replace(words, /^the line /, "The line ")

/**
 * A part the keys or a press reached: pinned where presses pin, else selected, and how Space takes it where it moves.
 */
export const selected = (label: string, pin: boolean, moves: boolean): string =>
  cap(`${label}${pin ? ", pinned." : moves ? ` selected. ${PICKED}` : " selected."}`)

/** A pinned part let go. */
export const unpinned = (label: string): string => cap(`${label}, unpinned.`)

/**
 * A part held: by its body, how the keys carry it; by a line's end, which end, where the keys carry it, and how
 * Shift+Space takes the other end in its place (D7).
 */
export const holding = (label: string, end?: "from" | "to"): string => {
  if (end === undefined) return `Holding ${label}. ${HELD}`
  const [[name, verb], [other]] = [ENDS[end], ENDS[end === "from" ? "to" : "from"]]
  return `Holding ${label} by its ${name}. Arrow keys choose where it ${verb}, Shift+Space takes its ${other}, ` +
    "Space drops, Escape cancels."
}

/** A drag's end: dropped where it landed, put back where it landed nothing. */
export const ended = (label: string, landed: boolean): string => `${label} ${landed ? "dropped" : "put back"}.`

/** A zoom, in percent. */
export const zoomed = (percent: number): string => `Zoomed to ${percent}%.`

/** A camera's zoom in whole percent, as a zoom is said. */
export const percentOf = (zoom: number): number => Math.round(zoom * 100)
