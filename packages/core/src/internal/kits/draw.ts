/**
 * Fonts, margins, outlines and an author's colours, for the graph kit and the sheet, and the words every type's
 * `describe` says (`says`). Plain: no Schema, no Track.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Color from "@effect-diagram/scene/Color"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Box } from "./dodge.ts"

export type { Box }
/**
 * A step of the look's type scale (`caption`, `body`, `label`, `heading`, `title`): the size, line and weight a font is
 * set at.
 */
export type Step = keyof Look.Metrics["type"]
/** Clamps `v` into `[lo, max(lo, hi)]`. */
// pattern-exception: PAT-04 — the kits' clamp, per element in the drawers that call it (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
// oxlint-disable-next-line effecttsgo/prefer-effect-number
export const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi))

/** Responsive margin: compact (`<480` -> narrow, else `wide / 2`) or full (`<600` -> narrow, else `wide`). */
export const marginOf = (m: Look.Metrics, room: number | undefined, full = false): number =>
  full
    ? room !== undefined && room < 600 ? m.space.margin.narrow : m.space.margin.wide
    : room !== undefined && room < 480
    ? m.space.margin.narrow
    : m.space.margin.wide / 2

/** What a font takes from a style: a look rule's size step, weight and face, or a drawing's own (italic). */
export interface FontStyle {
  /** The step to set the text at instead of the drawing's own. */
  readonly size?: Step | undefined
  /** The weight, over the step's. */
  readonly weight?: number | undefined
  /** The face: the look's body font, or its monospace one. */
  readonly font?: "body" | "mono" | undefined
  /** Italic, which only a drawing asks for (a look rule sets no slant). */
  readonly italic?: boolean | undefined
}

/** The font at a step of the look's type scale, as a style sets it: its step, weight and face; every kit's. */
export const fontOf = (m: Look.Metrics, step: Step, s: FontStyle = {}): Text.Font => {
  const t = m.type[s.size ?? step]
  const font: Text.Font = { ...(s.font === "mono" ? m.mono : m.font), size: t.size, lineHeight: t.line / t.size }
  return { ...font, weight: s.weight ?? t.weight, ...(s.italic === true ? { style: "italic" as const } : {}) }
}

/** Resolves a look rule's `strokeWidth` token or literal number against `m.stroke`, falling back to `fallback`. */
export const strokeWidth = (m: Look.Metrics, w: Look.Style["strokeWidth"], fallback: number): number =>
  Option.getOrElse(Look.widthOf(m, w), () => fallback)

/** Measures `text` wrapped at `maxWidth` without breaking any individual whitespace-delimited word. */
export const wrapWhole = (measure: Text.Measure, text: string, font: Text.Font, maxWidth?: number): Text.Box => {
  const max = maxWidth !== undefined && globalThis.Number.isFinite(maxWidth) ? maxWidth : undefined
  const t = measure({ text, font, maxWidth: max, whole: true })
  if (max === undefined || t.lines.length < 2) return t
  const widest = Number.ReducerMax.combineAll(
    Array.map(String.split(text, /\s+/), (w) => measure({ text: w, font }).width)
  )
  return widest <= max ? t : measure({ text, font, maxWidth: widest, whole: true })
}

const lineTo = Geometry.lineTo

/** Straight runs through flat points, as flat cubics. */
export const poly = (pts: ReadonlyArray<number>): Array<number> => {
  const out = pts.slice(0, 2)
  for (let i = 2; i + 1 < pts.length; i += 2) lineTo(out, pts[i] ?? 0, pts[i + 1] ?? 0)
  return out
}

/** Appends straight runs to flat cubic points. */
export const lines = (out: Array<number>, ...pts: ReadonlyArray<number>): Array<number> => {
  for (let i = 0; i + 1 < pts.length; i += 2) lineTo(out, pts[i] ?? 0, pts[i + 1] ?? 0)
  return out
}

const K = Geometry.KAPPA

/** Appends a quarter ellipse from the end of `out` to `(x, y)`, leaving along x first or along y first. */
export const quarter = (out: Array<number>, x: number, y: number, alongX: boolean): Array<number> => {
  const x0 = out[out.length - 2] ?? x
  const y0 = out[out.length - 1] ?? y
  if (alongX) out.push(x0 + (x - x0) * K, y0, x, y - (y - y0) * K, x, y)
  else out.push(x0, y0 + (y - y0) * K, x - (x - x0) * K, y, x, y)
  return out
}

/** Text halo bounds around a measured box positioned at `(x, top)` with `anchor`. */
export const textBox = (b: Text.Box, x: number, top: number, anchor: Scene.Text["anchor"], px = 3, py = 1): Box => {
  const left = anchor === "middle" ? x - b.width / 2 : anchor === "end" ? x - b.width : x
  return [left - px, top - py, b.width + 2 * px, b.height + 2 * py]
}

/** Author CSS colours turned into look tints (4.5:1 text / 3:1 line contrast), cached by short hash in `palette`. */
export const tinter = (look: Look.Look) => {
  const palette: Record<string, Scene.Swatch> = {}
  const problems: Array<Problem.Problem> = []
  const named = new Map<string, string>()
  const of = (css: string | undefined, none: string, at: string): string => {
    const known = named.get(css ?? "")
    if (known !== undefined) return known
    if (css === undefined || !String.hasNonWhitespace(css)) return none
    const t = Look.tint(look, css)
    if (t.problems.length > 0) {
      problems.push(
        ...Array.map(t.problems, (p) => ({ ...p, at, message: `${css} is no CSS colour; ${none} stands in` }))
      )
      return none
    }
    if (Option.exists(Color.rgba(css), (c) => c[3] === 0)) return "none"
    let h = 0
    for (const c of css) h = (h * 31 + Option.getOrElse(String.codePointAt(c, 0), () => 0)) >>> 0
    const name = `tint-${h.toString(36)}`
    palette[name] = t.swatch
    named.set(css, name)
    return name
  }
  return { palette, problems, of }
}

// The words a type's `describe` says with, as the catalog's own do: every built-in type says its alt text with `says`.

/**
 * A count and the word for what it counts, the one for 1 and the other for any other number, both given as ICU plural
 * messages give them, so no plural is made from its singular: `counted(1, "section", "sections")` is "1 section",
 * `counted(0, "category", "categories")` "0 categories".
 */
export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** A count as `counted` takes it: how many, the word for one, the word for any other number. */
export type Count = readonly [n: number, one: string, many: string]

/** What a drawing's description says, in the order `says` says it. */
export interface Says {
  /** The title the drawing shows; absent or empty, the description starts with the kind. */
  readonly title?: string | undefined
  /** What the drawing is, with no article: "flowchart", "Gantt chart", "entity-relationship diagram". */
  readonly kind: string
  /** Its counts, said after "of" as a list: "3 steps, 2 lines and 1 group". None: no "of". */
  readonly counts?: ReadonlyArray<Count> | undefined
  /** What its parts sit in, said after "in": "in 2 sections". */
  readonly within?: Count | undefined
  /** What else the head says, as given after the counts (", from 2024-01-02 to 2024-02-01"). */
  readonly detail?: string | undefined
  /**
   * Its parts by name, after a colon: the first `most` of them, the rest counted ("A; B; C; D and 2 more"). One whose
   * name is empty is left out of both.
   */
  readonly items?: ReadonlyArray<string> | undefined
  /** How many `items` it names, 4 unless given (`Infinity`: all, as a chart says each of its values). */
  readonly most?: number | undefined
  /** Lines said under the head, each on its own line as given ("- A: bits 0-7"). */
  readonly lines?: ReadonlyArray<string> | undefined
}

/** A list said as English says one: "a", "a and b", "a, b and c". */
export const listed = (words: ReadonlyArray<string>): string =>
  words.length < 2 ? Array.join(words, "") : `${Array.join(words.slice(0, -1), ", ")} and ${words.at(-1)}`

/** Parts by the name a reader hears: each one's label, else its id. */
export const namesOf = (
  parts: ReadonlyArray<{ readonly id: string; readonly label?: string | undefined }>
): Array<string> => Array.map(parts, (p) => p.label ?? p.id)

/**
 * A drawing's description, as every built-in type says it: `<title>: a <kind> of <counts> in <within><detail>:
 * <items>.`, then its `lines`. Untitled, it starts "A <kind>". `says({ title: "Plan", kind: "flowchart", counts:
 * [[3, "step", "steps"], [2, "line", "lines"]], items: ["A", "B", "C"] })` is "Plan: a flowchart of 3 steps and 2
 * lines: A; B; C."
 */
export const says = (s: Says): string => {
  const an = /^[aeio]/i.test(s.kind)
  const head = s.title === undefined || s.title === ""
    ? `${an ? "An" : "A"} ${s.kind}`
    : `${s.title}: ${an ? "an" : "a"} ${s.kind}`
  const counts = s.counts === undefined || s.counts.length === 0
    ? ""
    : ` of ${listed(Array.map(s.counts, ([n, one, many]) => counted(n, one, many)))}`
  const within = s.within === undefined ? "" : ` in ${counted(...s.within)}`
  const items = Array.filter(s.items ?? [], String.isNonEmpty)
  const most = s.most ?? 4
  const more = items.length > most ? ` and ${items.length - most} more` : ""
  const named = items.length === 0 ? "" : `: ${Array.join(items.slice(0, most), "; ")}${more}`
  return Array.join([`${head}${counts}${within}${s.detail ?? ""}${named}.`, ...(s.lines ?? [])], "\n")
}
