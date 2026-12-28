/**
 * Railroad, the drawing: each rule is its name over its track, from a start to an end. A terminal is a pill in mono, a
 * nonterminal a box, a special a dashed box in italics; a sequence runs side by side, a choice stacks its alternatives
 * under the first, an optional has a bypass over it, a repetition a loop back under it (and a bypass when it may be
 * skipped), a count other than one or more written under the loop. A sequence wider than its room breaks into rows
 * joined by a line back, and words wrap in their boxes, never in a word. `Nudge` moves a whole rule.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/render.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import type { Node, Railroad } from "./model.ts"

/**
 * A piece of track: its width, height over and under its entry line, how far down it leaves, and what draws it. Rows
 * under one another end at `tail`, and run on to the width when `whole`.
 */
interface Box {
  readonly w: number
  readonly up: number
  readonly down: number
  readonly out?: number
  readonly tail?: number
  readonly draw: (x: number, y: number, whole?: boolean) => void
}

const H = 28
const GAP = 12
const R = 8
const SEP = 8
const LEAD = 24
const LEAVES = {
  terminal: { font: "mono", italic: false, paint: { fill: "accentTint", stroke: "accentLine" } },
  nonterminal: { font: undefined, italic: false, paint: { fill: "surface", stroke: "border" } },
  special: { font: undefined, italic: true, paint: { fill: "subtle", stroke: "border", dash: [4, 3] } }
} as const
const collections = [{ key: "rules" }]
const most = (ns: ReadonlyArray<number>) => Math.max(0, Number.ReducerMax.combineAll(ns))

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
    case "repetition": {
      const least = n.min === 0 ? "" : ` at least ${n.min}`
      const top = n.max === undefined ? "" : ` at most ${n.max}`
      return `{${said(n.element)}}${least}${top}`
    }
  }
}

export const describe = (model: Railroad): string =>
  D.says({
    title: model.title,
    kind: "railroad diagram",
    counts: [[model.rules.length, "rule", "rules"]],
    lines: Array.map(model.rules, (r) => `- ${r.name} = ${said(r.definition)}`)
  })

/** Nested non-empty sequences flattened into one list of steps. */
const flat = (ns: ReadonlyArray<Node>): Array<Node> =>
  Array.flatMap(ns, (n) => (n.type === "sequence" && n.elements.length > 0 ? flat(n.elements) : [n]))

/** As many pieces a row as fit `avail`, at least one. */
const pack = (kids: ReadonlyArray<Box>, avail: number): Array<Array<Box>> => {
  const rows: Array<Array<Box>> = [[]]
  for (const k of kids) {
    const last = rows.at(-1) ?? []
    const width = Number.sumAll(Array.map(last, (b) => b.w + GAP)) + k.w
    if (last.length > 0 && width > avail) rows.push([k])
    else last.push(k)
  }
  return rows
}

/** One rule's pieces, drawn as `part`: how to lay a definition out, and its tracks so far. */
const pieces = (s: S.Sheet, part: string) => {
  const tracks: Array<Array<number>> = []
  /** A line along the axes through points, a quarter turn of `R` at each corner: legs of `R` are all bend. */
  const track = (...points: ReadonlyArray<S.At>) => {
    const out: Array<number> = []
    Array.forEach(points, (at, i) => {
      const [x, y] = at
      const [fx, fy] = points[i - 1] ?? at
      const [tx, ty] = points[i + 1] ?? at
      if (i === 0) out.push(x, y)
      else if (fy === ty || i === points.length - 1) D.lines(out, x, y)
      else {
        D.lines(out, x + R * Math.sign(fx - x), y + R * Math.sign(fy - y))
        D.quarter(out, x + R * Math.sign(tx - x), y + R * Math.sign(ty - y), fy === y)
      }
    })
    tracks.push(out)
  }
  let n = 0

  const leaf = (text: string, kind: keyof typeof LEAVES, avail: number): Box => {
    const { font, italic, paint } = LEAVES[kind]
    const words = s.words(text, "body", {
      keep: "words",
      font,
      italic,
      width: /\s/.test(text) ? avail - 20 : undefined
    })
    const w = Math.max(H, words.width + 20)
    const h = Math.max(H, words.height + 8)
    const radius = kind === "terminal" ? h / 2 : s.m.radius.node
    const draw = (x: number, y: number) => {
      s.rect(part, `${++n}`, [x, y - h / 2, w, h], { ...paint, strokeWidth: s.m.stroke.border }, { radius })
      s.text(part, `${n}.label`, words, [x + w / 2, y - words.height / 2], { anchor: "middle" })
    }
    return { w, up: h / 2, down: h / 2, draw }
  }
  /** Pieces side by side. */
  const row = (kids: ReadonlyArray<Box>): Box => ({
    w: Math.max(GAP, Number.sumAll(Array.map(kids, (k) => k.w)) + GAP * (kids.length - 1)),
    up: most(Array.map(kids, (k) => k.up)),
    down: most(Array.map(kids, (k) => k.down)),
    draw: (x, y) => {
      if (kids.length === 0) track([x, y], [x + GAP, y])
      Array.forEach(kids, (k, i) => {
        k.draw(x, y)
        x += k.w + GAP
        if (i < kids.length - 1) track([x - GAP, y], [x, y])
      })
    }
  })
  /** Rows one under another, a line back from the end of each to the start of the next. */
  const stacked = (rows: ReadonlyArray<Box>): Box => {
    const at = [0]
    const back = Array.map(rows, (b, i) => {
      const mid = (at[i] ?? 0) + Math.max(2 * R, b.down + SEP)
      at.push(mid + Math.max(2 * R, (rows[i + 1]?.up ?? 0) + SEP))
      return mid
    })
    const w = most(Array.map(rows, (b) => b.w)) + 2 * R
    const out = at[rows.length - 1] ?? 0
    const tail = R + (rows.at(-1)?.w ?? 0)
    const draw = (x: number, y: number, whole = true) => {
      track([x, y], [x + R, y])
      Array.forEach(rows, (b, i) => {
        const here = y + (at[i] ?? 0)
        const mid = y + (back[i] ?? 0)
        const next = y + (at[i + 1] ?? 0)
        const end = x + R + b.w
        b.draw(x + R, here)
        if (i < rows.length - 1) track([end, here], [end + R, here], [end + R, mid], [x, mid], [x, next], [x + R, next])
        else if (whole) track([end, here], [x + w, here])
      })
    }
    return { w, up: rows[0]?.up ?? 0, down: out + (rows.at(-1)?.down ?? 0), out, tail, draw }
  }
  /** Alternatives stacked under the first, branching out on the left and collecting back into the entry line. */
  const choice = (alts: ReadonlyArray<Box>): Box => {
    const W = most(Array.map(alts, (a) => a.w))
    const at: Array<number> = []
    Array.forEach(alts, ({ up }, i) => {
      const above = alts[i - 1]
      at.push(above === undefined ? 0 : (at[i - 1] ?? 0) + Math.max(2 * R, above.down + SEP + up))
    })
    const draw = (x: number, y: number) =>
      Array.forEach(alts, (a, i) => {
        const ay = y + (at[i] ?? 0)
        const left = x + 2 * R
        const right = x + 3 * R + W
        const ey = ay + (a.out ?? 0)
        track([x, y], [x + R, y], [x + R, ay], [left, ay])
        a.draw(left, ay)
        track([left + a.w, ey], [right, ey], [right, y], [right + R, y])
      })
    return { w: W + 4 * R, up: alts[0]?.up ?? 0, down: (at.at(-1) ?? 0) + (alts.at(-1)?.down ?? 0), draw }
  }
  /** A line in and out, a bypass over it (`over`), a loop back under it (`under`) with its count. */
  const around = (el: Box, over: boolean, under: boolean, count?: string): Box => {
    const words = s.words(count, "caption", { fill: "text2" })
    const w = el.w + 4 * R
    const out = el.out ?? 0
    const top = Math.max(el.up + SEP, 2 * R)
    const deep = Math.max(el.down + SEP, out + 2 * R)
    const draw = (x: number, y: number) => {
      const a = x + 2 * R
      const b = x + 2 * R + el.w
      const end = x + w
      track([x, y], [a, y])
      el.draw(a, y)
      track([b, y + out], [b + R, y + out], [b + R, y], [end, y])
      if (over) track([x, y], [x + R, y], [x + R, y - top], [end - R, y - top], [end - R, y], [end, y])
      if (!under) return
      track([b, y + out], [b + R, y + out], [b + R, y + deep], [x + R, y + deep], [x + R, y], [a, y])
      s.text(part, `${++n}.label`, words, [x + w / 2, y + deep + 2], { anchor: "middle" })
    }
    const foot = deep + (words.height === 0 ? 0 : words.height + 2)
    return { w, up: over ? top : el.up, down: under ? foot : el.down, draw }
  }
  const layout = (node: Node, avail: number): Box => {
    switch (node.type) {
      case "terminal": {
        const blank = /^ +$/.test(node.value)
        const text = blank ? String.repeat("·", node.value.length) : String.replaceAll("\n", "\\n")(node.value)
        return leaf(text, "terminal", avail)
      }
      case "nonterminal":
        return leaf(node.name, "nonterminal", avail)
      case "special":
        return leaf(node.text, "special", avail)
      case "sequence": {
        const steps = flat(node.elements)
        const inner = avail - 2 * R
        const kids = Array.map(steps, (e) => layout(e, avail))
        const one = row(kids)
        if (kids.length < 2 || one.w <= avail) return one
        const fitted = Array.map(kids, (k, i) => (k.w > inner ? layout(steps[i] ?? node, inner) : k))
        const rows = Array.map(pack(fitted, inner), row)
        return rows.length === 1 ? rows[0] ?? one : stacked(rows)
      }
      case "choice":
        return choice(Array.map(node.alternatives, (a) => layout(a, avail - 4 * R)))
      case "optional":
        return around(layout(node.element, avail - 4 * R), true, false)
      case "repetition": {
        const { max, min } = node
        if (min === 1 && max === 1) return layout(node.element, avail)
        const few = min <= 1 ? undefined : `${min} or more`
        const count = max === undefined ? few : min === max ? `${min} times` : `${min} to ${max} times`
        const loop = around(layout(node.element, avail - (min === 0 ? 8 : 4) * R), false, max !== 1, count)
        return min === 0 ? around(loop, true, false) : loop
      }
    }
  }
  return { layout, track, tracks }
}

export const drawing: Diagram.Drawing<Railroad> = (model, attempt) => {
  const s = S.sheet("railroad", model, attempt, { collections, compact: true, honors: "its track is the grammar" })
  let top = 0
  for (const [part, rule] of s.keyed("rules", model.rules)) {
    const { layout, track, tracks } = pieces(s, part)
    const name = s.words(rule.name, "label", { weight: 600 })
    const b = layout(rule.definition, s.room - LEAD - 2 * R)
    const [x0, y0] = s.put(part, [0, top])
    // Rows start where one would: the line back lies in the lead.
    const x = x0 + LEAD - (b.out === undefined ? 0 : R)
    const y = y0 + name.height + 6 + b.up
    const end = x + (b.tail ?? b.w) + 12
    const foot = y + (b.out ?? 0)
    track([x0 + 4, y], [x, y])
    b.draw(x, y, false)
    track([end - 12, foot], [end, foot])
    s.text(part, "name", name, [x0, y0])
    s.under.paths(part, "track", tracks, { stroke: "edge", strokeWidth: s.m.stroke.edge })
    s.circle(part, "start", [x0 + 4, y, 4], { fill: "edge" }, { role: "edge" })
    s.circle(part, "end", [end, foot, 4], { fill: "edge" }, { role: "edge" })
    s.press(part, [x0, y0, x + b.w + 16 - x0, y + b.down - y0], "group", { fill: "none" })
    top += name.height + 6 + b.up + b.down + 20
  }
  return s.done(describe(model), { gap: 16 })
}

export const drawable: Diagram.Drawable<Railroad> = {
  name: "railroad",
  describe,
  drawing,
  forms: [{ name: "tracks", settings: () => ({}), tight: false }],
  engines: [],
  collections
}
