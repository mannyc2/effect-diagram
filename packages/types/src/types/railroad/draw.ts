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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as D from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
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

const H = 28
const PAD = 10
const GAP = 12
const R = 8
const SEP = 8
const LEAD = 24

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
      return Array.join(Array.map(n.elements, said), " ")
    case "choice":
      return `(${Array.join(Array.map(n.alternatives, said), " | ")})`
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
  D.says({
    title: model.title,
    kind: "railroad diagram",
    counts: [[model.rules.length, "rule", "rules"]],
    lines: Array.map(model.rules, (r) => `- ${r.name} = ${said(r.definition)}`)
  })

/** A path's points: a start, straight lines and quarter turns (horizontal first, or vertical first). */
const pen = (x: number, y: number) => {
  const out = [x, y]
  const self = {
    out,
    to: (x1: number, y1: number) => (D.lines(out, x1, y1), self),
    turn: (x1: number, y1: number, across: boolean) => (D.quarter(out, x1, y1, across), self)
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
    const x1 = points[points.length - 2] ?? 0
    const y1 = points[points.length - 1] ?? 0
    ;(ends.get(x1) ?? ends.set(x1, new Map()).get(x1))?.set(y1, points)
  }
}

/** Nested non-empty sequences flattened into one list of steps. */
const flat = (ns: ReadonlyArray<Node>): Array<Node> =>
  Array.flatMap(ns, (n) => (n.type === "sequence" && n.elements.length > 0 ? flat(n.elements) : [n]))

/** Rows: as many pieces as fit `avail` when `stack`, at least one a row. */
const pack = (kids: ReadonlyArray<Box>, avail: number, stack: boolean): Array<Array<Box>> => {
  const rows: Array<Array<Box>> = [[]]
  for (const k of kids) {
    const last = rows.at(-1) ?? []
    const width = Array.reduce(last, 0, (s, b) => s + b.w + GAP) + k.w
    if (stack && last.length > 0 && width > avail) rows.push([k])
    else last.push(k)
  }
  return rows
}

type Line = (x0: number, y0: number, x1: number, y1: number) => void
type Track = (p: ReturnType<typeof pen>) => void

/** Pieces side by side, joined by horizontal gaps. */
const rowOf = (kids: ReadonlyArray<Box>, line: Line): Box => ({
  w: Math.max(GAP, Number.sumAll(Array.map(kids, (k) => k.w)) + GAP * (kids.length - 1)),
  up: Math.max(0, Number.ReducerMax.combineAll(Array.map(kids, (k) => k.up))),
  down: Math.max(0, Number.ReducerMax.combineAll(Array.map(kids, (k) => k.down))),
  draw: (x, y) => {
    if (kids.length === 0) line(x, y, x + GAP, y)
    Array.forEach(kids, (k, i) => {
      k.draw(x, y)
      if (i < kids.length - 1) line(x + k.w, y, x + k.w + GAP, y)
      x += k.w + GAP
    })
  }
})

/** Alternatives stacked under the first, branching out on the left and collecting back into the entry line. */
const choiceOf = (alts: ReadonlyArray<Box>, line: Line, track: Track): Box => {
  const W = Math.max(0, Number.ReducerMax.combineAll(Array.map(alts, (a) => a.w)))
  const at = [0]
  for (let i = 1; i < alts.length; i++) {
    const a = alts[i - 1]
    const b = alts[i]
    at.push((at[i - 1] ?? 0) + Math.max(2 * R, (a?.down ?? 0) + SEP + (b?.up ?? 0)))
  }
  return {
    w: W + 4 * R,
    up: alts[0]?.up ?? 0,
    down: (at.at(-1) ?? 0) + (alts.at(-1)?.down ?? 0),
    draw: (x, y) => {
      Array.forEach(alts, (a, i) => {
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
  const ys = [0]
  const mids = new globalThis.Array<number>()
  for (let i = 0; i < boxes.length - 1; i++) {
    const b = boxes[i]
    const next = boxes[i + 1]
    const mid = (ys[i] ?? 0) + Math.max(2 * R, (b?.down ?? 0) + SEP)
    mids.push(mid)
    ys.push(mid + Math.max(2 * R, (next?.up ?? 0) + SEP))
  }
  const out = ys.at(-1) ?? 0
  const w = Number.ReducerMax.combineAll(Array.map(boxes, (b, i) => R + b.w + (i < boxes.length - 1 ? R : 0)))
  return {
    w,
    up: boxes[0]?.up ?? 0,
    down: out + (boxes.at(-1)?.down ?? 0),
    out,
    draw: (x, y) => {
      const rx = x + R
      line(x, y, rx, y)
      Array.forEach(boxes, (b, i) => {
        const ry = y + (ys[i] ?? 0)
        b.draw(rx, ry)
        const end = rx + b.w
        if (i === boxes.length - 1) {
          line(end, ry, x + w, ry)
          return
        }
        const mid = y + (mids[i] ?? 0)
        const ny = y + (ys[i + 1] ?? 0)
        track(
          pen(end, ry).turn(end + R, ry + R, true).to(end + R, mid - R).turn(end, mid, false).to(rx, mid)
            .turn(x, mid + R, true).to(x, ny - R).turn(rx, ny, false)
        )
      })
    }
  }
}

type Emit = {
  readonly part: string
  readonly id: () => string
  readonly marks: Array<Scene.Mark>
  readonly track: Track
  readonly line: Line
  readonly context: Diagram.DrawEnv
  readonly stack: boolean
  readonly fonts: {
    readonly body: Text.Font
    readonly mono: Text.Font
    readonly special: Text.Font
    readonly cap: Text.Font
  }
}

/** A terminal pill, nonterminal box, or dashed italic special box. */
const leafOf = (e: Emit, s: string, kind: "terminal" | "nonterminal" | "special", avail: number): Box => {
  const m = e.context.look.metrics
  const f = kind === "terminal" ? e.fonts.mono : kind === "special" ? e.fonts.special : e.fonts.body
  const b = D.wrapWhole(e.context.measure, s, f, e.stack && /\s/.test(s) ? avail - 2 * PAD : undefined)
  const w = Math.max(H, b.width + 2 * PAD)
  const h = Math.max(H, b.height + 8)
  const paint: Scene.Paint = kind === "terminal"
    ? { fill: "accentTint", stroke: "accentLine", strokeWidth: m.stroke.border }
    : {
      fill: kind === "special" ? "subtle" : "surface",
      stroke: "border",
      strokeWidth: m.stroke.border,
      ...(kind === "special" ? { dash: [4, 3] } : {})
    }
  return {
    w,
    up: h / 2,
    down: h / 2,
    draw: (x, y) => {
      e.marks.push(
        D.rect(e.id(), "node", e.part, [x, y - h / 2, w, h], paint, kind === "terminal" ? h / 2 : m.radius.node),
        D.text(e.id(), e.part, "label", b, f, [x + w / 2, y - b.height / 2], "text", "middle")
      )
    }
  }
}

/** Around a box: a line in and out, a bypass over it (`over`), a loop back under it (`under`, with a count). */
const aroundOf = (e: Emit, el: Box, over: boolean, under: boolean, count = ""): Box => {
  const out = el.out ?? 0
  const top = Math.max(el.up + SEP, 2 * R)
  const deep = Math.max(el.down + SEP, out + 2 * R)
  const t = count === "" ? undefined : e.context.measure({ text: count, font: e.fonts.cap })
  const w = el.w + 4 * R
  return {
    w,
    up: over ? top : el.up,
    down: under ? deep + (t === undefined ? 0 : t.height + 2) : el.down,
    draw: (x, y) => {
      const ey = y + out
      e.line(x, y, x + 2 * R, y)
      el.draw(x + 2 * R, y)
      if (out > 0) {
        e.track(
          pen(x + 2 * R + el.w, ey).turn(x + 3 * R + el.w, ey - R, true).to(x + 3 * R + el.w, y + R).turn(
            x + w,
            y,
            false
          )
        )
      } else e.line(x + 2 * R + el.w, y, x + w, y)
      if (over) {
        const l = x + R
        const r = x + w - R
        const ty = y - top
        e.track(
          pen(x, y).turn(l, y - R, true).to(l, ty + R).turn(l + R, ty, false).to(r - R, ty).turn(r, ty + R, true)
            .to(r, y - R).turn(x + w, y, false)
        )
      }
      if (under) {
        const l = x + R
        const r = x + 3 * R + el.w
        const by = y + deep
        e.track(
          pen(r - R, ey).turn(r, ey + R, true).to(r, by - R).turn(r - R, by, false).to(l + R, by)
            .turn(l, by - R, true).to(l, y + R).turn(l + R, y, false)
        )
        if (t !== undefined) {
          e.marks.push(D.text(e.id(), e.part, "label", t, e.fonts.cap, [x + w / 2, by + 2], "text2", "middle"))
        }
      }
    }
  }
}

/** One rule's drawing: its marks, numbered within the rule, and the boxes of its pieces. */
const ruleOf = (rule: Rule, context: Diagram.DrawEnv, marks: Array<Scene.Mark>, stack: boolean) => {
  const m = context.look.metrics
  const part = `rules/${rule.id}`
  let n = 0
  const id = () => `${part}#${++n}`
  const track = tracker(
    marks,
    (pts) => D.path(id(), "edge", part, pts, { stroke: "edge", strokeWidth: m.stroke.edge, fill: "none" })
  )
  const line: Line = (x0, y0, x1, y1) => {
    if (x1 - x0 > 0.01) track(pen(x0, y0).to(x1, y1))
  }
  const fonts = {
    body: D.fontOf(m, "body"),
    mono: D.fontOf(m, "body", { font: "mono" }),
    special: D.fontOf(m, "body", { italic: true }),
    cap: D.fontOf(m, "caption")
  }
  const e: Emit = { part, id, marks, track, line, context, stack, fonts }
  const row = (kids: ReadonlyArray<Box>): Box => rowOf(kids, line)
  const seq = (elements: ReadonlyArray<Node>, avail: number): Box => {
    const nodes = flat(elements)
    const first = Array.map(nodes, (el) => layout(el, avail))
    const one = row(first)
    if (!stack || first.length <= 1 || one.w <= avail) return one
    const inner = avail - 2 * R
    const kids = Array.map(
      nodes,
      (el, i) => ((b) => (b === undefined || b.w > inner ? layout(el, inner) : b))(first[i])
    )
    const rows = pack(kids, inner, stack)
    return rows.length === 1 ? row(kids) : stacked(Array.map(rows, row), line, track)
  }
  const layout = (node: Node, avail: number): Box => {
    switch (node.type) {
      case "terminal":
        return leafOf(
          e,
          // pattern-exception: PAT-04 — a terminal's newlines written out, for every terminal (bench: railroad draw 1.034 with this regex replace through effect/String, 1.017 native)
          // oxlint-disable-next-line effecttsgo/prefer-effect-string
          /^ +$/.test(node.value) ? String.repeat("·", node.value.length) : node.value.replace(/\n/g, "\\n"),
          "terminal",
          avail
        )
      case "nonterminal":
        return leafOf(e, node.name, "nonterminal", avail)
      case "special":
        return leafOf(e, node.text, "special", avail)
      case "sequence":
        return seq(node.elements, avail)
      case "choice":
        return choiceOf(Array.map(node.alternatives, (a) => layout(a, avail - 4 * R)), line, track)
      case "optional":
        return aroundOf(e, layout(node.element, avail - 4 * R), true, false)
      case "repetition": {
        const min = node.min
        const max = node.max
        if (min === 1 && max === 1) return layout(node.element, avail)
        const count = max === undefined
          ? min <= 1 ? "" : `${min} or more`
          : min === max
          ? `${min} times`
          : `${min} to ${max} times`
        const loop = aroundOf(e, layout(node.element, avail - (min === 0 ? 8 * R : 4 * R)), false, max !== 1, count)
        return min === 0 ? aroundOf(e, loop, true, false) : loop
      }
    }
  }
  return { part, id, track, line, layout, row }
}

/** A rule's name over its track; a sequence wider than the room (in `stack`) breaks into rows joined by a line back. */
const drawRule = (rule: Rule, context: Diagram.DrawEnv, top: number, stack: boolean, room: number) => {
  const marks: Array<Scene.Mark> = []
  const r = ruleOf(rule, context, marks, stack)
  const head = D.fontOf(context.look.metrics, "label", { weight: 600 })
  const name = context.measure({ text: rule.name, font: head })
  marks.push(D.text(`${r.part}#name`, r.part, "label", name, head, [0, top]))
  const d = rule.definition
  const avail = room - LEAD - 3 * R - 8
  const kids = d.type === "sequence" ? Array.map(flat(d.elements), (e) => r.layout(e, avail)) : [r.layout(d, avail)]
  const boxes = Array.map(pack(kids, avail, stack), r.row)
  let y = top + name.height + 6 + (boxes[0]?.up ?? 0)
  let right = 0
  const dot = (x: number, at: number) => marks.push(D.circle(r.id(), "edge", r.part, x, at, 4, { fill: "edge" }))
  dot(4, y)
  r.line(4, y, LEAD, y)
  Array.forEach(boxes, (b, i) => {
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
    const mid = y + Math.max(2 * R, b.down + SEP)
    const s = LEAD - 2 * R
    const ny = mid + Math.max(2 * R, next.up + SEP)
    r.track(
      pen(end, y).turn(end + R, y + R, true).to(end + R, mid - R).turn(end, mid, false).to(s + R, mid)
        .turn(s, mid + R, true).to(s, ny - R).turn(s + R, ny, false).to(x, ny)
    )
    right = Math.max(right, end + R + 2)
    y = ny
  })
  const bottom = y + (boxes.at(-1)?.down ?? 0)
  marks.unshift(D.rect(r.part, "group", r.part, [0, top, right, bottom - top], { fill: "none" }))
  return { marks, bottom, right }
}

export const drawing: Diagram.Drawing<Railroad> = (model, context) => {
  const m = context.look.metrics
  const room = context.width
  const margin = D.marginOf(m, room)
  const stack = room !== undefined
  const inner = room === undefined ? Infinity : room - 2 * margin
  const marks = new globalThis.Array<Scene.Mark>()
  let y = 0
  let width = 0
  for (const rule of model.rules) {
    const r = drawRule(rule, context, y, stack, inner)
    marks.push(...r.marks)
    y = r.bottom + 20
    width = Math.max(width, r.right)
  }
  const box = { x: 0, y: 0, width, height: Math.max(0, y - 20) }
  return Kernel.done(D.frameScene("railroad", m, context.measure, room, margin, box, marks, {
    title: model.title,
    description: model.description ?? describe(model),
    titleGap: 16,
    layout: D.honorsNone("railroad", context.settings.rules, "its track is the grammar")
  }))
}

/** One form: a rule's sequence wider than the room breaks into rows, so the ladder lays it out once. */
export const forms: ReadonlyArray<Fit.Form<Railroad>> = [{ name: "tracks", settings: () => ({}), tight: false }]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Railroad> = { name: "railroad", describe, drawing, forms, engines: [] }
