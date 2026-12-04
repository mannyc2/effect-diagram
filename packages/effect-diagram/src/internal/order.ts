/**
 * The order family's kit (sequence, gantt, gitGraph, timeline, journey, event modeling, kanban): fonts from the
 * look's type scale, mark builders, outlines of straight runs and quarter ellipses, problems, author colours as
 * tints, rules handed to `Track.solve` with their unhonoured and unmet ones reported, the look's rules on the marks a
 * type drew (`styled`), and the scene a drawing returns. Plain.
 *
 * @since 1.0.0
 */
import type * as Grammar from "../Grammar.ts"
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import type * as Text from "../Text.ts"
import * as Track from "../Track.ts"
import * as Color from "./color.ts"
import { picks } from "./keys.ts"
import * as Looks from "./look.ts"
import { line } from "./scene.ts"

const K = 0.5523

/** A box as x, y, width and height. */
export type Box = readonly [x: number, y: number, width: number, height: number]

/** A label measured once: its box and the font it was measured in. */
export interface Measured {
  readonly box: Text.Box
  readonly font: Text.Font
}

/** A font at a step of the look's type scale, at `weight` (the step's own when left out). */
export const fontOf = (m: Look.Metrics, step: keyof Look.Metrics["type"], weight?: number): Text.Font => {
  const s = m.type[step]
  return { ...m.font, size: s.size, weight: weight ?? s.weight, lineHeight: s.line / s.size }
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
  [x, top]: readonly [number, number],
  fill = "text",
  anchor: Scene.Text["anchor"] = "start"
): Scene.Text => ({
  _tag: "Text",
  id,
  role,
  ...(part === undefined ? {} : { part }),
  x,
  y: top + m.box.ascent,
  lines: m.box.lines,
  widths: m.box.widths,
  font: m.font,
  anchor,
  paint: { fill }
})

/** A rectangle; `radius` 0 is square. */
export const rect = (
  id: string,
  role: Scene.Role,
  part: string | undefined,
  [x, y, width, height]: Box,
  paint?: Scene.Paint,
  radius = 0
): Scene.Rect => ({
  _tag: "Rect",
  id,
  role,
  ...(part === undefined ? {} : { part }),
  x,
  y,
  width,
  height,
  ...(paint === undefined ? {} : { paint }),
  ...(radius > 0 ? { radius } : {})
})

/** A path through flat outline points (cubics; `poly` makes them from straight runs). */
export const path = (
  id: string,
  role: Scene.Role,
  part: string | undefined,
  points: ReadonlyArray<number>,
  paint: Scene.Paint,
  closed = false
): Scene.Path => ({
  _tag: "Path",
  id,
  role,
  ...(part === undefined ? {} : { part }),
  outline: { points, closed },
  paint
})

/** A circle. */
export const circle = (
  id: string,
  role: Scene.Role,
  part: string,
  cx: number,
  cy: number,
  r: number,
  paint: Scene.Paint
) => ({ _tag: "Ellipse", id, role, part, cx, cy, rx: r, ry: r, paint }) satisfies Scene.Ellipse

/** Straight runs through flat points, as flat cubics. */
export const poly = (pts: ReadonlyArray<number>): Array<number> => {
  const out = pts.slice(0, 2)
  for (let i = 2; i + 1 < pts.length; i += 2) line(out, pts[i] ?? 0, pts[i + 1] ?? 0)
  return out
}

/** Appends straight runs to flat points. */
export const lines = (out: Array<number>, ...pts: ReadonlyArray<number>): Array<number> => {
  for (let i = 0; i + 1 < pts.length; i += 2) line(out, pts[i] ?? 0, pts[i + 1] ?? 0)
  return out
}

/** Appends a quarter ellipse from the end of `out` to (x, y), leaving along x first or along y first. */
export const quarter = (out: Array<number>, x: number, y: number, alongX: boolean): Array<number> => {
  const [x0, y0] = [out[out.length - 2] ?? x, out[out.length - 1] ?? y]
  if (alongX) out.push(x0 + (x - x0) * K, y0, x, y - (y - y0) * K, x, y)
  else out.push(x0, y0 + (y - y0) * K, x - (x - x0) * K, y, x, y)
  return out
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
    else {quarter(
        lines(out, x1 - ((x1 - x0) / a) * k, y1 - ((y1 - y0) / a) * k),
        x1 + ((x2 - x1) / b) * k,
        y1 + ((y2 - y1) / b) * k,
        y0 === y1
      )}
  }
  return [lines(out, bx, by), [x, y, bx + dy * H, by + dx * H, bx - dy * H, by - dx * H, x, y]]
}

/** A problem; `more` adds a fix, an expected value or related places. */
export const problem = (
  code: Problem.Problem["code"],
  severity: Problem.Severity,
  at: string,
  message: string,
  more?: Pick<Problem.Problem, "fix" | "expected" | "related">
): Problem.Problem => ({ code, severity, at, message, ...more })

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

/**
 * Authors' colours (a box, a rect, a section) as the look's tints: per scheme, the strongest wash the look's lines
 * keep 3:1 and its words 4.5:1 on (`Look.tint`). Each becomes a palette swatch named by a short hash of the colour;
 * a colour that does not read keeps `none` (the token in its place) and is reported at `at`.
 */
export const tinter = (look: Look.Look) => {
  const palette: Record<string, Scene.Swatch> = {}
  const problems: Array<Problem.Problem> = []
  const of = (css: string | undefined, none: string, at: string): string => {
    if (css === undefined || css.trim() === "") return none
    const t = Looks.tint(look, css)
    if (t.problems.length > 0) {
      problems.push(...t.problems.map((p) => ({ ...p, at, message: `${css} is no CSS colour; ${none} stands in` })))
      return none
    }
    if (Color.rgba(css)?.[3] === 0) return "none"
    let h = 0
    for (const c of css) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0
    const name = `tint-${h.toString(36)}`
    palette[name] = t.swatch
    return name
  }
  return { palette, problems, of }
}

/** Each part a drawing names: its collection, its key, its element, and its name in the scene (`tasks/a`). */
export type Keyed = ReadonlyArray<readonly [collection: string, key: string, element: unknown, name: string]>

/** What a look rule sets that the family does not draw: words are measured before, and no part takes a shape. */
const UNDRAWN = ["size", "weight", "font", "shape", "head", "tail", "icon"] as const
const SHAPES = /^\/(box|bar|dot|lane)$/

/**
 * The look's rules on the marks of the parts `keyed` names, by each mark's role (`Look.styler`): a part's shape (a
 * mark whose name after the part's matches `shapes`: its `box`, `bar`, `dot` or `lane`) takes fill, stroke,
 * strokeWidth, dash and opacity, its lines all but fill, an arrowhead (`head`) the stroke as its fill, its words
 * `color`; `hidden` leaves out every mark of the part. What a rule that picks a part sets and no mark takes comes back
 * `unhonored`, at the rule in the model's `look` (`own`) where it is one, with a fix that removes it. With no rule for
 * the type, `keyed` is not called and `paint` gives the marks back as they are.
 */
export const styled = (
  look: Look.Look,
  type: string,
  keyed: () => Keyed,
  own?: ReadonlyArray<Look.Rule>,
  shapes = SHAPES
) => {
  const rules = Looks.rulesOf(look, type).filter((r) => r.when.state === undefined)
  const named = rules.length === 0 ? [] : keyed()
  const [style, parts] = [Looks.styler(look, type), new Map(named.map(([c, k, e, n]) => [n, [c, k, e] as const]))]
  const problems = rules.flatMap((r) => {
    if (!named.some(([c, k, e]) => picks(r.when, type, c, k, e))) return []
    const j = own?.indexOf(r) ?? -1
    return UNDRAWN.filter((f) => r.set[f] !== undefined).map((f) => {
      const [at, message] = [j < 0 ? "" : `/look/rules/${j}/set/${f}`, `${type} does not draw a look rule's ${f}`]
      return problem("unhonored", "warning", at, message, j < 0 ? {} : { fix: [{ op: "remove", path: at }] })
    })
  })
  const one = (mk: Scene.Mark): ReadonlyArray<Scene.Mark> => {
    const at = mk.part === undefined ? undefined : parts.get(mk.part)
    if (at === undefined) return [mk]
    const s = style(...at, mk.role)
    if (s.hidden === true) return []
    if (mk._tag === "Text") return s.color === undefined ? [mk] : [{ ...mk, paint: { ...mk.paint, fill: s.color } }]
    const [w, end, fills] = [s.strokeWidth, mk.id.slice(mk.part?.length), (mk.paint?.fill ?? "none") !== "none"]
    const closed = mk._tag !== "Path" || mk.outline.closed || fills
    const [shape, head] = [closed && shapes.test(end), closed && /[/.]head$/.test(end)]
    if (mk._tag === "Icon" || mk.paint === undefined || (closed && !shape && !head)) return [mk]
    const fill = shape ? s.fill : head ? s.stroke : undefined
    const paint: Scene.Paint = {
      ...mk.paint,
      ...(fill !== undefined && { fill }),
      ...(!head && s.stroke !== undefined && { stroke: s.stroke }),
      ...(!head && w !== undefined && { strokeWidth: typeof w === "number" ? w : look.metrics.stroke[w] }),
      ...(!head && s.dash !== undefined && { dash: s.dash }),
      ...(s.opacity !== undefined && { opacity: s.opacity })
    }
    return [{ ...mk, paint }]
  }
  return { paint: (marks: ReadonlyArray<Scene.Mark>) => (rules.length === 0 ? marks : marks.flatMap(one)), problems }
}

/**
 * A rule's targets as track names: ids looked up in `ids` (an id to its line or item name, or none), and a selector
 * run over each collection's elements as `keyed` gives them.
 */
export const namer =
  (type: string, ids: (id: string) => ReadonlyArray<string>, keyed: Keyed) =>
  (t: Layout.Targets): ReadonlyArray<string> =>
    "length" in t ? t.flatMap(ids) : keyed.flatMap(([c, k, e, n]) => (picks(t, type, c, k, e) ? [n] : []))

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
  const say = (code: "unhonored" | "unmet", why: string) => ({ rule, index }: { rule: Layout.Rule; index: number }) => {
    const path = `/layout/rules/${at(index)}`
    return problem(code, "warning", path, `the ${rule._tag} rule is not ${why}`, { fix: [{ op: "remove", path }] })
  }
  return {
    solved,
    problems: [
      ...solved.unhonored.map(say("unhonored", `honoured: a ${options.type} honours Order, Size, Gap and Nudge`)),
      ...solved.unmet.map(say("unmet", "met: it names no part it can use"))
    ]
  }
}

/**
 * Mermaid's `title`, `accTitle` and `accDescr` lines, read only: writers put both in front matter. `accTitle` stands
 * in for a missing title; `accDescr` takes the rest of its line or a `{ ... }` block.
 */
export const titles = <
  M extends { readonly title?: string | undefined; readonly description?: string | undefined }
>(): ReadonlyArray<Grammar.Pattern<M>> => [{
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: ["title", "accTitle"] } },
  read: (m, v, cx) => {
    if (v["kw"] === "title" || m.title === undefined) {
      return { ...m, title: String(v["text"] ?? "").trim().replace(/^:\s*/, "") }
    }
    cx.report(problem("lossy", "info", "", "accTitle is kept only when there is no title"))
    return m
  }
}, {
  pattern: "accDescr{text:Rest}",
  slots: {},
  read: (m, v) => {
    const t = String(v["text"] ?? "").trim()
    const block = /^\{([\s\S]*)\}$/.exec(t)?.[1]?.split("\n").map((l) => l.trim()).filter((l) => l !== "")
    return { ...m, description: block?.join("\n") ?? t.replace(/^:\s*/, "") }
  }
}]

/** A writer's front matter: the title, the description, `config` if any, the layout less a direction its header holds. */
export const front = (
  m: { readonly title?: string; readonly description?: string; readonly layout?: Layout.Settings },
  header: ReadonlyArray<string>,
  config?: Readonly<Record<string, unknown>>
): Record<string, unknown> => {
  const { direction, ...rest } = m.layout ?? {}
  const layout = direction !== undefined && header.includes(direction) ? rest : (m.layout ?? {})
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description }),
    ...(config === undefined ? {} : { config }),
    layout: Object.keys(layout).length === 0 ? undefined : layout
  }
}

type Named = { readonly id: string; readonly name: string }

/** Text as read: each `<br>` a line break, the spaces around it dropped. */
export const brs = (t: string): string => t.replace(/\s*<br\s*\/?>\s*/gi, "\n").trim()

/** Text as written: what Mermaid cannot hold there (`bad`) a space, reported lossy, and each line break a `<br>`. */
export const cleaner = (report: Grammar.Report) => (t: string, bad: RegExp, what: string): string => {
  if (bad.test(t)) report(problem("lossy", "info", "", `Mermaid holds no ${what} in ${t}`))
  return t.replace(bad, " ").replace(/\s*\n\s*/g, "<br>").trim()
}

/** Mermaid's `section` line: a section named by the rest of the line, its id a slug (numbered when taken), holding
 * the items after it (`state.section`). */
export const section = <M extends { readonly sections?: ReadonlyArray<Named> | undefined }>(): Grammar.Pattern<M> => ({
  pattern: "section {name:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const name = brs(String(v["name"] ?? ""))
    const base = name.replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "") || "section"
    let id = base
    for (let n = 2; (m.sections ?? []).some((s) => s.id === id); n++) id = `${base}-${n}`
    cx.state["section"] = id
    return { ...m, sections: [...(m.sections ?? []), { id, name }] }
  }
})

/** The section `state.section` names, as an item's field. */
export const inSection = <M>(cx: Grammar.Context<M>): { readonly section?: string } => {
  const s = cx.state["section"]
  return typeof s === "string" ? { section: s } : {}
}

/**
 * Items under sections as Mermaid holds them: a `section` line where an item's section starts (an item with none
 * after one is read back in it: lossy), then each section with no items.
 */
export const sectioned = <M, I extends { readonly section?: string | undefined; readonly name: string }>(
  items: ReadonlyArray<I>,
  sections: ReadonlyArray<Named>,
  [section, row]: readonly [Grammar.Pattern<M>, (item: I) => Grammar.Row<M>],
  report: Grammar.Report
): Array<Grammar.Row<M>> => {
  const [out, said, clean]: [Array<Grammar.Row<M>>, Set<string>, ReturnType<typeof cleaner>] = [
    [],
    new Set(),
    cleaner(report)
  ]
  const head = (id: string) => ({
    pattern: section,
    values: { name: clean(sections.find((s) => s.id === id)?.name ?? id, /:/g, "colon") }
  })
  let at: string | undefined
  for (const it of items) {
    if (it.section !== at && it.section !== undefined) out.push(head(it.section))
    else if (it.section !== at) report(problem("lossy", "info", "", `${it.name} is read back in section ${at}`))
    if (it.section !== undefined) said.add(it.section)
    at = it.section ?? at
    out.push(row(it))
  }
  for (const s of sections) if (!said.has(s.id)) out.push(head(s.id))
  return out
}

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
      : [problem("omitted", "warning", `/sections/${s.id}`, `section ${s.name} holds nothing, so it is not drawn`)]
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
