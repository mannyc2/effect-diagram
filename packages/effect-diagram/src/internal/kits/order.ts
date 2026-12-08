/**
 * The order family's kit (sequence, gantt, gitGraph, timeline, journey, event modeling, kanban): fonts from the
 * look's type scale, mark builders, outlines of straight runs and quarter ellipses, problems, author colours as
 * tints, rules handed to `Track.solve` with their unhonoured and unmet ones reported, and the scene a drawing
 * returns. Plain.
 *
 * @since 1.0.0
 */
import type * as Fit from "../../Fit.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import * as Track from "../../Track.ts"
import * as Keys from "../model/keys.ts"
import * as P from "../model/problem.ts"
import * as D from "./draw.ts"

/** Standard LR/TB responsive pair (`wide` then `narrow`, neither tightening). */
export const wideNarrow = <M>(needs?: Fit.Form<M>["needs"]): ReadonlyArray<Fit.Form<M>> => [
  { name: "wide", settings: () => ({ direction: "LR" }), tight: false, ...(needs ? { needs } : {}) },
  { name: "narrow", settings: () => ({ direction: "TB" }), tight: false }
]

/** A box as x, y, width and height. */
export type Box = D.Box

/** A label measured once: its box and the font it was measured in. */
export interface Measured {
  readonly box: Text.Box
  readonly font: Text.Font
}

/** A font at a step of the look's type scale, as a style sets it (`D.fontOf`). */
export const fontOf = D.fontOf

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
): Scene.Text => D.text(id, part, role, m.box, m.font, at, fill, anchor)

/** A rectangle; `radius` 0 is square. */
export const rect = D.rect
/** A path through flat outline points (cubics; `poly` makes them from straight runs). */
export const path = D.path
/** A circle. */
export const circle = D.circle
/** Straight runs through flat points, as flat cubics. */
export const poly = D.poly
/** Appends straight runs to flat points. */
export const lines = D.lines
/** Appends a quarter ellipse from the end of `out` to (x, y), leaving along x first or along y first. */
export const quarter = D.quarter
/** Author colours as the look's tints (`D.tinter`). */
export const tinter = D.tinter
/** Responsive full-wide margin (`<600` narrow, else wide). */
export const marginOf = (m: Look.Metrics, room: number | undefined): number => D.marginOf(m, room, true)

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
  const [n, s] = [pts.length, m.stroke.edge]
  const [x, y, d] = [at(n - 2), at(n - 1), Math.hypot(at(n - 2) - at(n - 4), at(n - 1) - at(n - 3)) || 1]
  const [dx, dy, L, H] = [
    (x - at(n - 4)) / d,
    (y - at(n - 3)) / d,
    m.arrowhead.lengthPerStroke * s,
    m.arrowhead.halfWidthPerStroke * s
  ]
  const [bx, by, out] = [x - dx * L, y - dy * L, pts.slice(0, 2)]
  for (let i = 2; i < n - 2; i += 2) {
    const [x0, y0, x1, y1, x2, y2] = [at(i - 2), at(i - 1), at(i), at(i + 1), at(i + 2), at(i + 3)]
    const [a, b] = [Math.hypot(x1 - x0, y1 - y0), Math.hypot(x2 - x1, y2 - y1)]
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

/** A problem at its code's severity (`internal/model/problem.ts`). */
export const problem = P.problem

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
  return out.filter(([u, v]) => v - u > 0.5)
}

/** Each part a drawing names: its collection, its key, its element, and its name in the scene (`tasks/a`). */
export type Keyed = ReadonlyArray<Keys.Named>

/** A rule's targets as track names, by the parts as `keyed` names them (`Keys.targetsOf`). */
export const namer = (type: string, keyed: Keyed) => (t: Layout.Targets): ReadonlyArray<string> =>
  Keys.targetsOf(t, keyed, type)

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
    P.removable(code, P.ruleAt(at(index)), `the ${rule._tag} rule is not ${why}`)
  return {
    solved,
    problems: [
      ...solved.unhonored.map(say("unhonored", `honoured: a ${options.type} honours Order, Size, Gap and Nudge`)),
      ...solved.unmet.map(say("unmet", "met: it names no part it can use"))
    ]
  }
}

type TrackMeta = { readonly title?: string | undefined; readonly description?: string | undefined }

/** A `tracks`-engine scene record; the draw paints it in the look's rules. */
export const finish = (
  type: string,
  ctx: { readonly width?: number | undefined },
  size: readonly [number, number],
  marks: ReadonlyArray<Scene.Mark>,
  model: TrackMeta,
  description: string,
  problems: ReadonlyArray<Problem.Problem>
): Scene.Scene =>
  scene(type, size, marks, { title: model.title, description, given: ctx.width, engine: "tracks", problems })

type Named = { readonly id: string; readonly name: string }

/** Runs of neighbouring items in one section, each with its line (`sections/<id>`, numbered after the first run). */
export const runs = (
  of: ReadonlyArray<string | undefined>
): Array<{ section: string; line: string; at: Array<number> }> => {
  const out: Array<{ section: string; line: string; at: Array<number> }> = []
  for (const [i, section] of of.entries()) {
    const [last, again] = [out.at(-1), out.some((r) => r.section === section)]
    if (section === undefined) continue
    if (last?.section === section && last.at.at(-1) === i - 1) last.at.push(i)
    else out.push({ section, line: `sections/${section}${again ? `/${i}` : ""}`, at: [i] })
  }
  return out
}

/** Each section no item is in: `omitted`, since nothing of it is drawn. */
export const unused = (
  sections: ReadonlyArray<Named> | undefined,
  items: ReadonlyArray<{ readonly section?: string | undefined }>
): Array<Problem.Problem> =>
  (sections ?? []).flatMap((s) =>
    items.some((i) => i.section === s.id)
      ? []
      : [problem("omitted", `/sections/${s.id}`, `section ${s.name} holds nothing, so it is not drawn`)]
  )

/** The scene a drawing returns: the pipeline fits, repaints and lints it. */
export const scene = (
  type: string,
  [width, height]: readonly [number, number],
  marks: ReadonlyArray<Scene.Mark>,
  more: {
    readonly title?: string | undefined
    readonly description: string
    readonly given: number | undefined
    readonly engine: string
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly palette?: Readonly<Record<string, Scene.Swatch>>
    readonly points?: Readonly<Record<string, Scene.Point>>
  }
): Scene.Scene => {
  let small = 0
  for (const m of marks) {
    if (m._tag === "Text" && m.lines.some((l) => l !== "")) {
      small = small === 0
        ? m.font.size
        : Math.min(small, m.font.size)
    }
  }
  const needed = Math.ceil(width)
  return {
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
}
