/**
 * Railroad, part 2 of 4: the drawing, Schema-free. Each rule is its name over its track, from a start to an end: a
 * terminal is a pill in mono, a nonterminal a box, a special a dashed box in italics; a sequence runs side by side, a
 * choice stacks its alternatives under the first, an optional has a bypass over it, a repetition a loop back under it
 * (and a bypass when it may be skipped), a count other than one or more written under the loop. One form, `tracks`:
 * in a room, a sequence wider than it — at a rule's top level or inside a choice, optional or repetition — breaks into
 * rows joined by a line back, and words wrap in their boxes, never in a word. The track is the grammar, so a railroad
 * honours no layout rule, `Nudge` included, and says each is `unhonored`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted } from "../../internal/keys.ts"
import { styled } from "../../internal/order.ts"
import * as Run from "../../internal/run.ts"
import * as Scenes from "../../internal/scene.ts"
import { honorsNone } from "../../internal/unhonored.ts"
import type * as Look from "../../Look.ts"
import type * as Scene from "../../Scene.ts"
import type * as Text from "../../Text.ts"
import type { Node, Railroad } from "./model.ts"

/** A piece of track: its width, height over and under its entry line, exit drop (`out`), and how to draw it. */
interface Box {
  readonly w: number
  readonly up: number
  readonly down: number
  readonly out?: number
  readonly draw: (x: number, y: number) => void
}
type Rule = Railroad["rules"][number]

const [H, PAD, GAP, R, SEP, LEAD, K] = [28, 10, 12, 8, 8, 24, 0.5523]

/** A rule as text, for the alt text: EBNF's operators. */
const said = (n: Node): string => {
  switch (n.type) {
    case "terminal":
      return `"${n.value}"`
    case "nonterminal":
      return n.name
    case "special":
      return `? ${n.text} ?`
    case "sequence":
      return n.elements.map(said).join(" ")
    case "choice":
      return `(${n.alternatives.map(said).join(" | ")})`
    case "optional":
      return `[${said(n.element)}]`
    case "repetition":
      return `{${said(n.element)}}${n.min === 0 ? "" : ` at least ${n.min}`}${
        n.max === undefined ? "" : ` at most ${n.max}`
      }`
  }
}

/** Alt text: the title, the count, then each rule as text. */
export const describe = (model: Railroad): string =>
  [
    `${model.title ?? "A railroad diagram"}: ${counted(model.rules.length, "rule", "rules")}.`,
    ...model.rules.map((r) => `- ${r.name} = ${said(r.definition)}`)
  ].join("\n")

/** A path's points: a start, straight lines and quarter turns (horizontal first, or vertical first). */
const pen = (x: number, y: number) => {
  const out = [x, y]
  const self = {
    out,
    to: (x1: number, y1: number) => {
      Scenes.line(out, x1, y1)
      return self
    },
    turn: (x1: number, y1: number, across: boolean) => {
      const [x0, y0] = [out[out.length - 2] ?? 0, out[out.length - 1] ?? 0]
      const [dx, dy] = [K * (x1 - x0), K * (y1 - y0)]
      if (across) out.push(x0 + dx, y0, x1, y1 - dy, x1, y1)
      else out.push(x0, y0 + dy, x1 - dx, y1, x1, y1)
      return self
    }
  }
  return self
}

/** A track that starts where another ends goes on in that one's path: fewer marks, the same lines. */
const tracker = (marks: Array<Scene.Mark>, mark: (points: Array<number>) => Scene.Mark) => {
  // Each open track by its end, x then y (numbers as keys: the same ends as their text, 0 and -0 alike).
  const ends = new Map<number, Map<number, Array<number>>>()
  return ({ out }: ReturnType<typeof pen>) => {
    const at = ends.get(out[0] ?? 0)
    const open = at?.get(out[1] ?? 0)
    at?.delete(out[1] ?? 0)
    if (open === undefined) marks.push(mark(out))
    else for (let i = 2; i < out.length; i++) open.push(out[i] ?? 0)
    const points = open ?? out
    const [x1, y1] = [points[points.length - 2] ?? 0, points[points.length - 1] ?? 0]
    ;(ends.get(x1) ?? ends.set(x1, new Map()).get(x1))?.set(y1, points)
  }
}

/** Nested non-empty sequences flattened into one list of steps. */
const flat = (ns: ReadonlyArray<Node>): Array<Node> =>
  ns.flatMap((n) => (n.type === "sequence" && n.elements.length > 0 ? flat(n.elements) : [n]))

/** Rows: as many pieces as fit `avail` when `stack`, at least one a row. */
const pack = (kids: ReadonlyArray<Box>, avail: number, stack: boolean): Array<Array<Box>> => {
  const rows: Array<Array<Box>> = [[]]
  for (const k of kids) {
    const last = rows.at(-1) ?? []
    const width = last.reduce((s, b) => s + b.w + GAP, 0) + k.w
    if (stack && last.length > 0 && width > avail) rows.push([k])
    else last.push(k)
  }
  return rows
}

type Line = (x0: number, y0: number, x1: number, y1: number) => void
type Track = (p: ReturnType<typeof pen>) => void

/** Pieces side by side, joined by horizontal gaps. */
const rowOf = (kids: ReadonlyArray<Box>, line: Line): Box => ({
  w: Math.max(GAP, kids.reduce((s, k) => s + k.w, 0) + GAP * (kids.length - 1)),
  up: Math.max(0, ...kids.map((k) => k.up)),
  down: Math.max(0, ...kids.map((k) => k.down)),
  draw: (x, y) => {
    if (kids.length === 0) line(x, y, x + GAP, y)
    kids.forEach((k, i) => {
      k.draw(x, y)
      if (i < kids.length - 1) line(x + k.w, y, x + k.w + GAP, y)
      x += k.w + GAP
    })
  }
})

/** Alternatives stacked under the first, branching out on the left and collecting back into the entry line. */
const choiceOf = (alts: ReadonlyArray<Box>, line: Line, track: Track): Box => {
  const W = Math.max(0, ...alts.map((a) => a.w))
  const at = [0]
  for (let i = 1; i < alts.length; i++) {
    const [a, b] = [alts[i - 1], alts[i]]
    at.push((at[i - 1] ?? 0) + Math.max(2 * R, (a?.down ?? 0) + SEP + (b?.up ?? 0)))
  }
  return {
    w: W + 4 * R,
    up: alts[0]?.up ?? 0,
    down: (at.at(-1) ?? 0) + (alts.at(-1)?.down ?? 0),
    draw: (x, y) => {
      alts.forEach((a, i) => {
        const ay = y + (at[i] ?? 0)
        const ey = ay + (a.out ?? 0)
        if (i > 0) track(pen(x, y).turn(x + R, y + R, true).to(x + R, ay - R).turn(x + 2 * R, ay, false))
        else line(x, y, x + 2 * R, y)
        a.draw(x + 2 * R, ay)
        line(x + 2 * R + a.w, ey, x + 2 * R + W, ey)
        if (ey > y) {
          track(
            pen(x + 2 * R + W, ey).turn(x + 3 * R + W, ey - R, true).to(x + 3 * R + W, y + R).turn(
              x + 4 * R + W,
              y,
              false
            )
          )
        } else line(x + 2 * R + W, y, x + 4 * R + W, y)
      })
    }
  }
}

/** Two or more rows of a sequence stacked into one box, joined by return tracks from each row to the next. */
const stacked = (boxes: ReadonlyArray<Box>, line: Line, track: Track): Box => {
  const [ys, mids] = [[0], new Array<number>()]
  for (let i = 0; i < boxes.length - 1; i++) {
    const [b, next] = [boxes[i], boxes[i + 1]]
    const mid = (ys[i] ?? 0) + Math.max(2 * R, (b?.down ?? 0) + SEP)
    mids.push(mid)
    ys.push(mid + Math.max(2 * R, (next?.up ?? 0) + SEP))
  }
  const out = ys.at(-1) ?? 0
  const w = Math.max(...boxes.map((b, i) => R + b.w + (i < boxes.length - 1 ? R : 0)))
  return {
    w,
    up: boxes[0]?.up ?? 0,
    down: out + (boxes.at(-1)?.down ?? 0),
    out,
    draw: (x, y) => {
      const rx = x + R
      line(x, y, rx, y)
      boxes.forEach((b, i) => {
        const ry = y + (ys[i] ?? 0)
        b.draw(rx, ry)
        const end = rx + b.w
        if (i === boxes.length - 1) return void line(end, ry, x + w, ry)
        const [mid, ny] = [y + (mids[i] ?? 0), y + (ys[i + 1] ?? 0)]
        track(
          pen(end, ry).turn(end + R, ry + R, true).to(end + R, mid - R).turn(end, mid, false).to(rx, mid)
            .turn(x, mid + R, true).to(x, ny - R).turn(rx, ny, false)
        )
      })
    }
  }
}

/** One rule's drawing: its marks, numbered within the rule, and the boxes of its pieces. */
const ruleOf = (rule: Rule, context: Diagram.Context, marks: Array<Scene.Mark>, stack: boolean) => {
  const m = context.look.metrics
  const part = `rules/${rule.id}`
  let n = 0
  const id = () => `${part}#${++n}`
  const track = tracker(marks, (points) => ({
    _tag: "Path",
    id: id(),
    role: "edge",
    part,
    outline: { points, closed: false },
    paint: { stroke: "edge", strokeWidth: m.stroke.edge, fill: "none" }
  }))
  const line = (x0: number, y0: number, x1: number, y1: number) => x1 - x0 > 0.01 && track(pen(x0, y0).to(x1, y1))
  const font = (step: keyof Look.Metrics["type"], base = m.font): Text.Font => {
    const t = m.type[step]
    return { ...base, size: t.size, lineHeight: t.line / t.size, weight: t.weight }
  }
  const [body, mono, cap] = [font("body"), font("body", m.mono), font("caption")]
  const text = (b: Text.Box, f: Text.Font, x: number, top: number) => {
    const { lines, widths } = b
    marks.push({
      _tag: "Text",
      id: id(),
      role: "label",
      part,
      x,
      y: top + b.ascent,
      lines,
      widths,
      font: f,
      anchor: "middle",
      paint: { fill: "text" }
    })
  }
  /** Words wrapped at `most` but never in a word: the widest word sets the least width. One word never wraps. */
  const measure = (s: string, f: Text.Font, most: number) => {
    const wraps = stack && /\s/.test(s)
    const words = wraps ? Math.max(...s.split(/\s+/).map((w) => context.measure({ text: w, font: f }).width)) : 0
    return context.measure({ text: s, font: f, maxWidth: wraps ? Math.max(most, words) : undefined })
  }
  const leaf = (s: string, kind: "terminal" | "nonterminal" | "special", avail: number): Box => {
    const f = kind === "terminal" ? mono : kind === "special" ? { ...body, style: "italic" as const } : body
    const b = measure(s, f, avail - 2 * PAD)
    const [w, h] = [Math.max(H, b.width + 2 * PAD), Math.max(H, b.height + 8)]
    const paint = kind === "terminal"
      ? { fill: "accentTint", stroke: "accentLine" }
      : {
        fill: kind === "special" ? "subtle" : "surface",
        stroke: "border",
        ...(kind === "special" ? { dash: [4, 3] } : {})
      }
    return {
      w,
      up: h / 2,
      down: h / 2,
      draw: (x, y) => {
        const radius = kind === "terminal" ? h / 2 : m.radius.node
        marks.push({
          _tag: "Rect",
          id: id(),
          role: "node",
          part,
          x,
          y: y - h / 2,
          width: w,
          height: h,
          radius,
          paint: { ...paint, strokeWidth: m.stroke.border }
        })
        text(b, f, x + w / 2, y - b.height / 2)
      }
    }
  }
  const row = (kids: ReadonlyArray<Box>): Box => rowOf(kids, line)
  /** Around a box: a line in and out, a bypass over it (`over`), a loop back under it (`under`, with a count). */
  const around = (el: Box, over: boolean, under: boolean, count = ""): Box => {
    const out = el.out ?? 0
    const [top, deep] = [Math.max(el.up + SEP, 2 * R), Math.max(el.down + SEP, out + 2 * R)]
    const t = count === "" ? undefined : context.measure({ text: count, font: cap })
    const w = el.w + 4 * R
    return {
      w,
      up: over ? top : el.up,
      down: under ? deep + (t === undefined ? 0 : t.height + 2) : el.down,
      draw: (x, y) => {
        const ey = y + out
        line(x, y, x + 2 * R, y)
        el.draw(x + 2 * R, y)
        if (out > 0) {
          track(
            pen(x + 2 * R + el.w, ey).turn(x + 3 * R + el.w, ey - R, true).to(x + 3 * R + el.w, y + R).turn(
              x + w,
              y,
              false
            )
          )
        } else line(x + 2 * R + el.w, y, x + w, y)
        if (over) {
          const [l, r, ty] = [x + R, x + w - R, y - top]
          track(
            pen(x, y).turn(l, y - R, true).to(l, ty + R).turn(l + R, ty, false).to(r - R, ty).turn(r, ty + R, true)
              .to(r, y - R).turn(x + w, y, false)
          )
        }
        if (under) {
          const [l, r, by] = [x + R, x + 3 * R + el.w, y + deep]
          track(
            pen(r - R, ey).turn(r, ey + R, true).to(r, by - R).turn(r - R, by, false).to(l + R, by).turn(
              l,
              by - R,
              true
            ).to(l, y + R).turn(l + R, y, false)
          )
          if (t !== undefined) {
            marks.push({
              _tag: "Text",
              id: id(),
              role: "label",
              part,
              x: x + w / 2,
              y: by + 2 + t.ascent,
              lines: t.lines,
              widths: t.widths,
              font: cap,
              anchor: "middle",
              paint: { fill: "text2" }
            })
          }
        }
      }
    }
  }
  /** A sequence inside a choice, optional or repetition: one row when it fits, else rows joined by lines back. */
  const seq = (elements: ReadonlyArray<Node>, avail: number): Box => {
    const nodes = flat(elements)
    const first = nodes.map((e) => layout(e, avail))
    const one = row(first)
    if (!stack || first.length <= 1 || one.w <= avail) return one
    const inner = avail - 2 * R
    const kids = nodes.map((e, i) => {
      const b = first[i]
      return b === undefined || b.w > inner ? layout(e, inner) : b
    })
    const rows = pack(kids, inner, stack)
    return rows.length === 1 ? row(kids) : stacked(rows.map(row), line, track)
  }
  const layout = (node: Node, avail: number): Box => {
    switch (node.type) {
      case "terminal":
        return leaf(
          // A terminal of spaces shows each as a middle dot, as editors show spaces: Geist has no visible-space glyph.
          /^ +$/.test(node.value) ? "·".repeat(node.value.length) : node.value.replace(/\n/g, "\\n"),
          "terminal",
          avail
        )
      case "nonterminal":
        return leaf(node.name, "nonterminal", avail)
      case "special":
        return leaf(node.text, "special", avail)
      case "sequence":
        return seq(node.elements, avail)
      case "choice":
        return choiceOf(node.alternatives.map((a) => layout(a, avail - 4 * R)), line, track)
      case "optional":
        return around(layout(node.element, avail - 4 * R), true, false)
      case "repetition": {
        const [min, max] = [node.min, node.max]
        if (min === 1 && max === 1) return layout(node.element, avail)
        const count = max === undefined
          ? min <= 1 ? "" : `${min} or more`
          : min === max
          ? `${min} times`
          : `${min} to ${max} times`
        const loop = around(layout(node.element, avail - (min === 0 ? 8 * R : 4 * R)), false, max !== 1, count)
        return min === 0 ? around(loop, true, false) : loop
      }
    }
  }
  return { part, id, track, line, layout, row }
}

/** A rule's name over its track; a sequence wider than the room (in `stack`) breaks into rows joined by a line back. */
const drawRule = (rule: Rule, context: Diagram.Context, top: number, stack: boolean, room: number) => {
  const marks: Array<Scene.Mark> = []
  const r = ruleOf(rule, context, marks, stack)
  const m = context.look.metrics
  const t = m.type.label
  const head: Text.Font = { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: 600 }
  const name = context.measure({ text: rule.name, font: head })
  marks.push({
    _tag: "Text",
    id: `${r.part}#name`,
    role: "label",
    part: r.part,
    x: 0,
    y: top + name.ascent,
    lines: name.lines,
    widths: name.widths,
    font: head,
    anchor: "start",
    paint: { fill: "text" }
  })
  const d = rule.definition
  const avail = room - LEAD - 3 * R - 8
  const kids = d.type === "sequence" ? flat(d.elements).map((e) => r.layout(e, avail)) : [r.layout(d, avail)]
  const rows = pack(kids, avail, stack)
  const boxes = rows.map(r.row)
  let y = top + name.height + 6 + (boxes[0]?.up ?? 0)
  let right = 0
  const dot = (x: number, at: number) =>
    marks.push({
      _tag: "Ellipse",
      id: r.id(),
      role: "decoration",
      part: r.part,
      cx: x,
      cy: at,
      rx: 4,
      ry: 4,
      paint: { fill: "edge" }
    })
  dot(4, y)
  r.line(4, y, LEAD, y)
  boxes.forEach((b, i) => {
    const x = LEAD
    b.draw(x, y)
    const end = x + b.w
    const next = boxes[i + 1]
    if (next === undefined) {
      r.line(end, y, end + 12, y)
      dot(end + 12, y)
      right = Math.max(right, end + 16)
      return
    }
    // Down from the row's end, back along under it, and down into the next row.
    const [mid, s] = [y + Math.max(2 * R, b.down + SEP), LEAD - 2 * R]
    const ny = mid + Math.max(2 * R, next.up + SEP)
    r.track(
      pen(end, y).turn(end + R, y + R, true).to(end + R, mid - R).turn(end, mid, false).to(s + R, mid)
        .turn(s, mid + R, true).to(s, ny - R).turn(s + R, ny, false).to(x, ny)
    )
    right = Math.max(right, end + R + 2)
    y = ny
  })
  const bottom = y + (boxes.at(-1)?.down ?? 0)
  marks.unshift({
    _tag: "Rect",
    id: r.part,
    role: "group",
    part: r.part,
    x: 0,
    y: top,
    width: right,
    height: bottom - top,
    paint: { fill: "none" }
  })
  return { marks, bottom, right }
}

export const drawing: Diagram.Drawing<Railroad> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = room !== undefined && room < 480 ? m.space.margin.narrow : m.space.margin.wide / 2
  const stack = room !== undefined
  const inner = room === undefined ? Infinity : room - 2 * margin
  const t = m.type.title
  const head: Text.Font = { ...m.font, size: t.size, lineHeight: t.line / t.size, weight: t.weight }
  const title = model.title
    ? context.measure({ text: model.title, font: head, maxWidth: Number.isFinite(inner) ? inner : undefined })
    : undefined
  const marks: Array<Scene.Mark> = []
  if (title !== undefined) {
    marks.push({
      _tag: "Text",
      id: "title",
      role: "title",
      x: 0,
      y: title.ascent,
      lines: title.lines,
      widths: title.widths,
      font: head,
      anchor: "start",
      paint: { fill: "text" }
    })
  }
  let [y, width] = [title === undefined ? 0 : title.height + 16, title?.width ?? 0]
  for (const rule of model.rules) {
    const r = drawRule(rule, context, y, stack, inner)
    marks.push(...r.marks)
    y = r.bottom + 20
    width = Math.max(width, r.right)
  }
  const empty = Scenes.empty(width + 2 * margin, Math.max(0, y - 20) + 2 * margin)
  // The look's rules on each rule's marks: its pieces' boxes and its start and end take fill, stroke, strokeWidth,
  // dash and opacity, its track all but fill, its words `color`; `hidden` leaves the rule out but keeps its place.
  const keyed = model.rules.map((r) => ["rules", r.id, r, `rules/${r.id}`] as const)
  const look = styled(context.look, "railroad", () => keyed, model.look?.rules, /^#\d+$/)
  const base = Scenes.translate({ ...empty, marks: look.paint(marks) }, { x: margin, y: margin })
  return Run.done({
    ...base,
    fit: { ...base.fit, problems: look.problems },
    type: "railroad",
    title: model.title ?? "",
    description: model.description ?? describe(model),
    layout: honorsNone("railroad", context.settings.rules, "its track is the grammar")
  })
}

/** One form: a rule's sequence wider than the room breaks into rows, so the ladder lays it out once. */
export const forms: ReadonlyArray<Fit.Form<Railroad>> = [{ name: "tracks", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Railroad> = { name: "railroad", drawing, forms, engines: [] }
