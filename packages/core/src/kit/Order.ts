/**
 * What a drawing on tracks is written with, as sequence, gantt, gitGraph, timeline, journey, event modeling and kanban
 * are (`Track.solve` places their items), on top of kit/Draw's marks:
 *
 * - Forms: `wideNarrow`, the left-to-right and top-to-bottom pair.
 * - Labels measured once (`measurer`, `Measured`, `lineHeight`), set as text marks (`text`) and as the title
 *   (`heading`).
 * - Placing: the author's rules handed to `Track.solve` with the unhonoured and unmet ones reported (`solve`,
 *   `namer`), solved boxes as tuples (`boxOf`), arrows along runs with rounded corners (`arrow`), and a run cut
 *   around what crosses it (`pieces`).
 * - Sections: runs of neighbouring items in one section (`runs`), and sections nothing is in (`unused`).
 * - The scene a drawing returns (`scene`, and `finish` for the `tracks` engine), its marks compiled through the public
 *   `Visual` (`compose`): each part a node at its box, the solver's where it placed the part (`boxesOf`).
 *
 * @since 1.0.0
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Track from "@effect-diagram/layout/Track"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Solver from "@effect-diagram/scene/Solver"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Diagram from "../Diagram.ts"
import type * as Fit from "../Fit.ts"
import * as Compose from "../internal/kits/compose.ts"
import type { Box } from "../internal/kits/dodge.ts"
import { fontOf, lines, quarter, text as markText } from "../internal/kits/draw.ts"
import { type Named, targetsOf } from "../internal/kits/rules.ts"
import { isText } from "../internal/kits/tags.ts"

/** Standard LR/TB responsive pair (`wide` then `narrow`, neither tightening). */
export const wideNarrow = <M>(needs?: Fit.Form<M>["needs"]): ReadonlyArray<Fit.Form<M>> => [
  { name: "wide", settings: () => ({ direction: "LR" }), tight: false, ...(needs ? { needs } : {}) },
  { name: "narrow", settings: () => ({ direction: "TB" }), tight: false }
]

/** A label measured once: its box and the font it was measured in. */
export interface Measured {
  /** Its box, as the measure gave it. */
  readonly box: Text.Box
  /** The font it was measured in. */
  readonly font: Text.Font
}

/** The height of `lines` lines of `font`. */
export const lineHeight = (font: Text.Font, lines = 1): number => font.size * (font.lineHeight ?? 1.4) * lines

/** Measures `text` in `font`, wrapped at `maxWidth` when given. */
export const measurer = (measure: Text.Measure) => (text: string, font: Text.Font, maxWidth?: number): Measured => ({
  box: measure(maxWidth === undefined ? { text, font } : { text, font, maxWidth }),
  font
})

/** The title at the top left, wrapped to the room and pushed to `marks`, and the y under it (the margin if none). */
export const heading = (
  measure: ReturnType<typeof measurer>,
  m: Look.Metrics,
  title: string | undefined,
  [margin, room]: readonly [number, number | undefined],
  marks: Array<Scene.Mark>
): readonly [Measured | undefined, number] => {
  if (title === undefined || title === "") return [undefined, margin]
  const t = measure(title, fontOf(m, "title"), room === undefined ? undefined : Math.max(1, room - 2 * margin))
  marks.push(text("title", undefined, "title", t, [margin, margin]))
  return [t, margin + t.box.height + 4 * m.space.grid]
}

/** A text mark from a measured label, its first line's top at `top`. */
export const text = (
  id: string,
  part: string | undefined,
  role: Scene.Role,
  m: Measured,
  at: readonly [number, number],
  fill = "text",
  anchor: Scene.Text["anchor"] = "start"
): Scene.Text => markText(id, part, role, m.box, m.font, at, fill, anchor)

/** Lookup returning a solved Track box shifted by `(ox, oy)` as a `Box` tuple. */
export const boxOf = (solved: Track.Solved, ox: number, oy: number) => (id: string): Box => {
  const b = solved.boxes.get(id) ?? { x: 0, y: 0, width: 0, height: 0 }
  return [ox + b.x, oy + b.y, b.width, b.height]
}

/**
 * An arrow along the flat points of a run of straight lines, each corner turned by a quarter of up to `r`, its head at
 * the last point: the line as outline points, stopping at the head, and the head's corners.
 */
export const arrow = (m: Look.Metrics, pts: ReadonlyArray<number>, r: number): readonly [number[], number[]] => {
  const at = (i: number) => pts[i] ?? 0
  const n = pts.length
  const s = m.stroke.edge
  const x = at(n - 2)
  const y = at(n - 1)
  const d = Math.hypot(at(n - 2) - at(n - 4), at(n - 1) - at(n - 3)) || 1
  const dx = (x - at(n - 4)) / d
  const dy = (y - at(n - 3)) / d
  const L = m.arrowhead.lengthPerStroke * s
  const H = m.arrowhead.halfWidthPerStroke * s
  const bx = x - dx * L
  const by = y - dy * L
  const out = pts.slice(0, 2)
  for (let i = 2; i < n - 2; i += 2) {
    const x0 = at(i - 2)
    const y0 = at(i - 1)
    const x1 = at(i)
    const y1 = at(i + 1)
    const x2 = at(i + 2)
    const y2 = at(i + 3)
    const a = Math.hypot(x1 - x0, y1 - y0)
    const b = Math.hypot(x2 - x1, y2 - y1)
    const k = Math.min(r, a / 2, b / 2)
    if (k < 0.5) lines(out, x1, y1)
    else {
      quarter(
        lines(out, x1 - ((x1 - x0) / a) * k, y1 - ((y1 - y0) / a) * k),
        x1 + ((x2 - x1) / b) * k,
        y1 + ((y2 - y1) / b) * k,
        y0 === y1
      )
    }
  }
  return [lines(out, bx, by), [x, y, bx + dy * H, by + dx * H, bx - dy * H, by - dx * H, x, y]]
}

/** Pieces of the run `a` to `b` left after cutting out `cuts` (each `[from, to]`), the tiny ones dropped. */
export const pieces = (
  a: number,
  b: number,
  cuts: ReadonlyArray<readonly [number, number]>
): Array<readonly [number, number]> => {
  const out: Array<readonly [number, number]> = []
  let at = a
  for (const [u, v] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (v <= at) continue
    if (u > at) out.push([at, Math.min(u, b)])
    at = Math.max(at, v)
    if (at >= b) break
  }
  if (at < b) out.push([at, b])
  return Array.filter(out, ([u, v]) => v - u > 0.5)
}

/**
 * A rule's targets as track names (kit/Draw's `targetsOf`), by each part the drawing names: its collection, its key,
 * its element, and its name in the scene (`tasks/a`).
 */
export const namer = (type: string, parts: ReadonlyArray<Named>) => (t: Layout.Targets): ReadonlyArray<string> =>
  targetsOf(t, parts, type)

/**
 * `Track.solve` with the author's rules: targets named by `names`, `Nudge` in em; each rule tracks cannot honour
 * (what `honours` does not list) or could not meet comes back as a problem with a fix that removes it.
 */
export const solve = (
  tracks: Track.Tracks,
  items: ReadonlyArray<Track.Item>,
  rules: ReadonlyArray<Layout.Rule>,
  options: Track.Options & { readonly type: string; readonly at?: (index: number) => number }
): { readonly solved: Track.Solved; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const solved = Track.solve(tracks, items, rules, options)
  const at = options.at ?? ((i: number) => i)
  const say = (code: "unhonored" | "unmet", why: string) => ({ rule, index }: { rule: Layout.Rule; index: number }) =>
    Problem.removable(code, Layout.ruleAt(at(index)), `the ${rule._tag} rule is not ${why}`)
  return {
    solved,
    problems: [
      ...Array.map(
        solved.unhonored,
        say("unhonored", `honoured: a ${options.type} honours Order, Size, Gap and Nudge`)
      ),
      ...Array.map(solved.unmet, say("unmet", "met: it names no part it can use"))
    ]
  }
}

/**
 * A `tracks`-engine scene record, its marks compiled through `Visual` with the solver's boxes (`boxes`, from
 * `boxesOf`); the draw paints it in the look's rules.
 */
export const finish = (
  type: string,
  ctx: Pick<Diagram.DrawAttempt, "width" | "look" | "measure">,
  size: readonly [number, number],
  marks: ReadonlyArray<Scene.Mark>,
  model: { readonly title?: string | undefined },
  description: string,
  problems: ReadonlyArray<Problem.Problem>,
  boxes?: Compose.Boxes
): Effect.Effect<Scene.Scene, Solver.LayoutError> =>
  scene(type, size, marks, {
    title: model.title,
    description,
    given: ctx.width,
    engine: "tracks",
    problems,
    env: ctx,
    boxes
  })

/**
 * A part's box as the solver placed it, from `boxOf`'s placement: the item named by the part (`lineOf` maps a part to
 * its item where the names differ), none for a part no item stands for.
 */
export const boxesOf = (
  solved: Track.Solved,
  ox: number,
  oy: number,
  itemOf: (part: string) => string = (part) => part
): Compose.Boxes =>
(part) => {
  const b = solved.boxes.get(itemOf(part))
  return b === undefined ? undefined : { x: ox + b.x, y: oy + b.y, width: b.width, height: b.height }
}

/** A drawing's marks compiled through the public `Visual`: each part a node at its box (kit `compose`). */
export const compose = Compose.compose

/** Boxes by part, for `finish` and `compose`. */
export type Boxes = Compose.Boxes

/** Runs of neighbouring items in one section, each with its line (`sections/<id>`, numbered after the first run). */
export const runs = (
  of: ReadonlyArray<string | undefined>
): Array<{ section: string; line: string; at: Array<number> }> => {
  const out: Array<{ section: string; line: string; at: Array<number> }> = []
  for (const [i, section] of of.entries()) {
    const last = out.at(-1)
    const again = Array.some(out, (r) => r.section === section)
    if (section === undefined) continue
    if (last?.section === section && last.at.at(-1) === i - 1) last.at.push(i)
    else out.push({ section, line: `sections/${section}${again ? `/${i}` : ""}`, at: [i] })
  }
  return out
}

/** Each section no item is in: `omitted`, since nothing of it is drawn. */
export const unused = (
  sections: ReadonlyArray<{ readonly id: string; readonly name: string }> | undefined,
  items: ReadonlyArray<{ readonly section?: string | undefined }>
): Array<Problem.Problem> =>
  Array.flatMap(sections ?? [], (s) =>
    Array.some(items, (i) => i.section === s.id)
      ? []
      : [Problem.make("omitted", `/sections/${s.id}`, `section ${s.name} holds nothing, so it is not drawn`)])

/** The scene a drawing returns: the pipeline fits, repaints and lints it. */
export const scene = (
  type: string,
  [width, height]: readonly [number, number],
  drawn: ReadonlyArray<Scene.Mark>,
  more: {
    readonly title?: string | undefined
    readonly description: string
    readonly given: number | undefined
    readonly engine: string
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly palette?: Readonly<Record<string, Scene.Swatch>>
    readonly points?: Readonly<Record<string, Scene.Point>>
    /** The look and measure the marks compile through `Visual` with. */
    readonly env: Pick<Diagram.DrawAttempt, "look" | "measure">
    /** The boxes a layout placed parts in (`boxesOf`); a part without one sits at its own marks' bounds. */
    readonly boxes?: Compose.Boxes | undefined
  }
): Effect.Effect<Scene.Scene, Solver.LayoutError> =>
  Effect.map(Compose.compose(type, drawn, more.env, more.boxes), (marks) => {
    let small = 0
    for (const m of marks) {
      if (isText(m) && Array.some(m.lines, (l) => l !== "")) {
        small = small === 0
          ? m.font.size
          : Math.min(small, m.font.size)
      }
    }
    const needed = Math.ceil(width)
    return {
      [Scene.TypeId]: Scene.TypeId,
      type,
      width: needed,
      height: Math.ceil(height),
      marks,
      title: more.title ?? "",
      description: more.description,
      provisional: false,
      fit: {
        form: "as-is",
        tried: [],
        given: more.given,
        needed,
        scale: 1,
        smallestText: small,
        changes: [],
        problems: []
      },
      look: "",
      palette: more.palette ?? {},
      engine: more.engine,
      layout: more.problems,
      points: more.points ?? {}
    }
  })
