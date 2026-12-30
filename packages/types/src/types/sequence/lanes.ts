/**
 * Sequence in lanes: a head over each participant's lifeline, and a row down to each step. Columns and rows are tracks;
 * what a step draws waits until they are solved.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Track from "@effect-diagram/layout/Track"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import type { Sequence } from "./model.ts"
import {
  type Block,
  collections,
  headed,
  isBlock,
  type Kinded,
  type Message,
  type Node,
  type Participant,
  pen,
  peopleOf,
  refs,
  type Span,
  stepsOf
} from "./steps.ts"

// Sizes in px: before a message's words, a head's reach on the near side of its line when it is set to one side, a
// bar's width and how far a bar on a bar steps out, a self-message's loop, and the room round a participant box.
const START = 16
const INSET = 22
const BAR = 10
const BAR_STEP = 4
const LOOP = [32, 20] as const
const BOX_PAD = 12

/**
 * Wrap widths for heads that share `room`, each `[its longest word, its whole line]`: a word at least, the whole line
 * to those that want least more, and what is left shared by the rest.
 */
const shares = (heads: ReadonlyArray<Span>, room: number): ReadonlyArray<number> => {
  const more = Array.map(heads, ([word, line], i) => ({ i, by: line - word }))
  let left = room - Number.sumAll(Array.map(heads, ([word]) => word))
  const whole = new Set<number>()
  for (const { by, i } of Array.sortWith(more, (h) => h.by, Number.Order)) {
    if (by > left) continue
    whole.add(i)
    left -= by
  }
  const each = Math.max(0, left) / Math.max(1, heads.length - whole.size)
  return Array.map(heads, ([word, line], i) => (whole.has(i) ? line : Math.min(line, word + each)) + 0.5)
}

/** A participant's column: its head over its line, the bars open on it, and its place once the tracks are solved. */
interface Column {
  readonly i: number
  readonly key: string
  readonly q: Participant
  readonly head: ReturnType<typeof headed>
  /** The message that creates it, and to which side of its line its head is set. */
  readonly made: string | undefined
  readonly side: "before" | "after" | undefined
  /** Its activations, and those of them still open. */
  readonly bars: Array<Bar>
  readonly open: Array<Bar>
  dies?: () => number
  x: number
  box: S.Box
}
/** An activation: how deep on its participant's line, the step that opens it, its ends, and the step that ended it. */
interface Bar {
  readonly level: number
  readonly by: string
  readonly from: () => number
  readonly parts: Array<string>
  to?: () => number
}
/** What a step takes: the columns it names, how far its bands reach past them, and its ends across once placed. */
interface Taken {
  readonly on: ReadonlyArray<Column>
  readonly pad: number
  readonly ends: () => Span
}

const NONE: Span = [Infinity, -Infinity]
const plain = (...on: ReadonlyArray<Column>): Taken => ({ on, pad: 0, ends: () => NONE })
const leftFirst = /*#__PURE__*/ Order.mapInput(Order.Number, (c: Column) => c.i)
/** How far a head reaches past its line to one side. */
const reach = ({ head: { size: [w] }, side }: Column, way: "before" | "after") =>
  side === undefined ? w / 2 : side === way ? w - INSET : INSET

/** Says what the settings ask that lanes have no way to do. */
const unasked = (s: S.Sheet, { edgeLabels, engine }: Layout.Settings) => {
  if (engine !== undefined && engine !== "lanes") {
    const fix = [{ op: "remove" as const, path: "/layout/engine" }]
    const message = `sequence has no arrangement ${engine}; drawn as lanes`
    s.say("unknown-engine", "/layout/engine", message, { expected: ["lanes", "list"], fix })
  }
  if (edgeLabels === "notes") {
    const fix = [{ op: "remove" as const, path: "/layout/edgeLabels" }]
    s.say("unhonored", "/layout/edgeLabels", "sequence sets each message's words over its arrow, never as notes", {
      fix
    })
  }
}

/** The room there is: whether the lifelines share it (narrow), how far heads stand apart, and how wide words may be. */
const roomOf = (s: S.Sheet, { settings: { edgeLabels, routes, spacing }, width }: Diagram.DrawAttempt) => {
  const { m, room } = s
  const narrow = edgeLabels === "beside" && room < Infinity
  const tight = !narrow && spacing !== undefined
  return {
    s,
    narrow,
    /** A message's room before its words and after them, and how its line turns a corner. */
    start: tight ? 12 : START,
    end: tight ? 16 : 28,
    bend: routes === "orthogonal" || routes === "straight" ? 0 : 6,
    gap: D.clamp(narrow || tight ? Math.min(8, spacing?.node ?? 8) : spacing?.node ?? 24, 0, 240),
    full: narrow ? Math.max(120, room - 2 * START) : Infinity,
    wrapEm: m.label.wrap * m.type.body.size,
    /** Says that words wrap where nobody asked them to. */
    wrapped: (words: S.Words, text: string | undefined, at: string, what: string) => {
      const lines = words.box.lines.length
      if (!narrow || lines <= String.split(text ?? "", "\n").length) return
      s.say("wrapped", at, `${what} wraps to ${lines} lines to fit ${width} px`)
    }
  }
}

/** Each participant's head over its line. Narrow, the outer heads are set to one side of theirs. */
const columnsOf = (
  { gap, narrow, s, wrapEm, wrapped }: ReturnType<typeof roomOf>,
  people: ReadonlyArray<Participant>,
  creates: ReadonlyMap<string, string>
) => {
  const pad = narrow ? 10 : START
  const width = (text: string) => s.words(text, "label", { weight: 600 }).width
  const names = Array.map(people, (q) => q.label ?? q.id)
  const own = shares(
    Array.map(names, (t) => [Math.max(0, ...Array.map(String.split(t, /\s+/), width)), width(t)]),
    s.room - (people.length - 1) * gap - 2 * pad * people.length
  )
  return Array.map(people, (q, i): Column => {
    const key = `participants/${q.id}`
    const name = names[i]
    const made = creates.get(q.id)
    const width = Math.min(narrow ? own[i] ?? 0 : Infinity, q.wrap === true ? wrapEm : Infinity)
    const words = s.words(name, "label", { weight: 600, width })
    if (q.wrap !== true) wrapped(words, name, `/${key}/label`, `the head of ${q.id}`)
    const head = headed(s, key, q.kind, words, pad)
    const outer = narrow && made === undefined && people.length > 1 && head.size[0] > 2 * INSET
    const side = outer && i === 0 ? "after" : outer && i === people.length - 1 ? "before" : undefined
    return { i, key, q, head, made, side, bars: [], open: [], x: 0, box: [0, 0, 0, 0] }
  })
}

/** What the lanes are drawn on: the sheet and its pen, a column to each participant, and the tracks so far. */
const stage = (model: Sequence, attempt: Diagram.DrawAttempt, wraps: ReadonlyMap<string, number>) => {
  const s = S.sheet("sequence", model, attempt, {
    honors: ["Order", "Size", "Gap"],
    engines: ["lanes", "list"],
    collections
  })
  unasked(s, attempt.settings)
  const own = roomOf(s, attempt)
  const { gap, narrow } = own
  const people = peopleOf(s, model)
  const { creates, numbers, roots } = stepsOf(s, model, people)
  const cols = columnsOf(own, people, creates)

  // The tracks: what stands on them, and the rows so far. A head stands over its line but one a message creates.
  const items: Array<Track.Item> = []
  const rows: Array<string> = []
  const first = { on: cols[0]?.key ?? "" }
  let box = (_id: string): S.Box => [0, 0, 0, 0]
  const top = (key: string) => box(`${key}/row`)[1]
  /** Where the last step ends, once all is placed: what an activation starts or ends at. */
  const last = { foot: () => top("heads") + 22 }
  const put = (id: string, x: Track.Span, y: Track.Span, width = 0, height = 0) => {
    items.push({ id, x, y, width, height })
  }
  Array.forEach(cols, ({ head: { size: [w, h] }, key, made, side }) => {
    put(`${key}/line`, { on: key }, { on: "heads" })
    if (made !== undefined) return
    put(key, { on: key, side, gap: side && -INSET }, { on: "heads", side: "before" }, w, h)
    if (side) put(`${key}/inset`, { on: key, side: side === "after" ? "before" : "after" }, { on: "heads" }, INSET)
  })
  put("heads/row", first, { on: "heads", side: "after" }, 0, 22)

  const bottom = () => box("end")[1] - 6
  const mirrored = (c: Column) => model.options?.mirror === true && c.dies === undefined
  return {
    ...own,
    p: pen(s, attempt.look, numbers),
    model,
    wraps,
    numbers,
    roots,
    cols,
    /** What draws the steps once the tracks are solved, blocks after what they hold. */
    later: Array.empty<() => void>(),
    bands: Array.empty<() => void>(),
    /** The boxes of words that lifelines and bars are cut round, and the words that run out of a narrow room. */
    cuts: Array.empty<S.Box>(),
    again: new Map<string, number>(),
    known: new Map(Array.map(cols, (c) => [c.q.id, c] as const)),
    last,
    put,
    top,
    /** The next row down, `height` tall, with something `width` wide on it. */
    row: (key: string, height: number, x: Track.Span = first, width = 0) => {
      rows.push(key)
      put(`${key}/row`, x, { on: key, side: "after" }, width, height)
      last.foot = () => top(key) + height
    },
    bottom,
    mirrored,
    /** Where the drawing ends: at its lines' feet, or at the heads repeated under them. */
    foot: () => bottom() + Math.max(0, ...Array.map(cols, (c) => (mirrored(c) ? c.box[3] : 0))),
    /** Solves the tracks and places the heads: how wide they are. Narrow, the room left is spread between the lines. */
    solve: () => {
      put("end", first, { on: "end" })
      const y = ["boxes", "heads", ...rows, "end"]
      box = s.solve({ x: Array.map(cols, (c) => c.key), y, gap: { x: gap, y: 0 } }, items, false)
      const taken = Math.max(0, ...Array.map(items, ({ id }) => box(id)[0] + box(id)[2]))
      const spare = narrow && cols.length > 1 ? Math.max(0, s.room - taken) / (cols.length - 1) : 0
      for (const c of cols) {
        const [left, y, w, h] = box(c.key)
        const line = box(`${c.key}/line`)[0]
        const [x, cy] = s.put(c.key, [line + spare * c.i, y + h / 2])
        c.x = x
        c.box = [left + x - line, cy - h / 2, w, h]
      }
      return taken
    }
  }
}
type Stage = ReturnType<typeof stage>

/** A step's words, wrapped as it asks, or to the room when narrow. */
const wordsOf = (t: Stage, { id, key, q }: Node<Message | Kinded<"note">>, weight: number) => {
  const width = t.wraps.get(key) ?? Math.min(q.wrap === true ? t.wrapEm : Infinity, t.full)
  const words = t.s.words(q.text, "body", { weight, width })
  if (q.wrap !== true) t.wrapped(words, q.text, `/${key}/text`, `the ${q.type} ${id}`)
  return words
}

/** The boxes round participants who stand side by side: room for each on the tracks, and its frame. */
const boxes = ({ cols, foot, later, model, narrow, put, s, top, wrapEm }: Stage) =>
  Array.forEach(S.runs(Array.map(cols, (c) => c.q.box)), ({ at, line, section }) => {
    const found = Array.findFirst(model.boxes ?? [], (b) => b.id === section)
    const lo = cols[at[0] ?? 0]
    const hi = cols[at.at(-1) ?? 0]
    if (Option.isNone(found) || lo === undefined || hi === undefined) return
    const { color, label, wrap } = found.value
    const width = wrap === true ? wrapEm : narrow ? s.room - 24 : Infinity
    const words = s.words(label, "label", { weight: 600, width })
    const l = reach(lo, "before") + BOX_PAD
    const r = reach(hi, "after") + BOX_PAD
    const span = { from: lo.key, to: hi.key, align: "center" as const }
    put(`${line}/left`, { on: lo.key, side: "before" }, { on: "boxes" }, l)
    put(`${line}/right`, { on: hi.key, side: "after" }, { on: "boxes" }, r)
    const over = Math.max(0, words.width + 4 * BOX_PAD - l - r)
    put(`${line}/row`, span, { on: "boxes", side: "after" }, over, words.height + 12)
    later.push(() => {
      const left = lo.box[0]
      const right = hi.box[0] + hi.box[2]
      const wide = Math.max(right - left, words.width) + 2 * BOX_PAD
      const x = (left + right - wide) / 2
      const y = top(line)
      const fill = s.tint(color, "subtle", `/boxes/${section}/color`)
      const paint = { fill, stroke: "border", strokeWidth: s.m.stroke.border }
      // In the author's colour or not, a box is set apart.
      const look = { role: "group", radius: s.m.radius.group, made: { of: "subtle" } } as const
      const run = line === `sections/${section}` ? "" : `run${at[0]}`
      s.under.rect(`boxes/${section}`, run, [x, y, wide, foot() + BOX_PAD - y], paint, look)
      s.under.text(`boxes/${section}`, run === "" ? "label" : `${run}#label`, words, [x + wide / 2, y + 8], {
        anchor: "middle"
      })
    })
  })

const begin = (on: Column, by: string, from: () => number) => {
  const bar: Bar = { level: on.open.length, by, from, parts: [] }
  on.open.push(bar)
  on.bars.push(bar)
}

/** What a message ends and starts at its arrow, `at` px under it: the bars it closes and opens, the lines it ends. */
const turns = (t: Stage, { key, q }: Node<Message>, a: Column, b: Column, at: (dy: number) => () => number) => {
  const { activate, deactivate, destroy } = q
  const ended = deactivate === true ? a.open.pop() : undefined
  if (ended !== undefined) ended.to = at(0)
  if (activate === true) begin(b, key, t.last.foot)
  const gone = destroy === "both" ? [a, b] : destroy === undefined ? [] : [destroy === "sender" ? a : b]
  for (const c of gone) c.dies ??= at(12)
}

/** A message as it is measured before its row is there: its words, its number, and the bars open at its ends. */
const measured = (t: Stage, node: Node<Message>, a: Column, b: Column) => {
  const { i, key, q } = node
  const self = a === b
  const words = wordsOf(t, node, q.line === "dotted" ? 400 : 500)
  const [, h] = b.head.size
  const made = !self && b.made === key
  const over = words.height === 0 ? 8 : words.height + 7
  // The receiver's activations right after it start at its arrival, so its line stops at their bars.
  const after = Array.takeWhile(Array.drop(t.model.steps, i + 1), (n) => "participant" in n || n.type === "autonumber")
  const starting = Array.countBy(after, (n) => n.type === "activate" && n.participant === q.to)
  const own = { node, a, b, self, made, words }
  return {
    ...own,
    badge: t.numbers.get(key)?.width ?? 0,
    out: a.open.length,
    into: b.open.length + starting + (q.activate === true ? 1 : 0),
    /** What its row takes over its line, and under it. */
    down: made ? Math.max(over, h / 2 + 4) : over,
    under: self ? LOOP[1] + 20 : made ? Math.max(20, h / 2 + 12) : 20
  }
}
type Sent = ReturnType<typeof measured>

/** A message's row on the tracks, and on it the head of a participant it creates. */
const putMessage = (t: Stage, { a, b, badge, down, into, made, node: { key }, self, under, words }: Sent) => {
  const { narrow, put, row } = t
  const [w, h] = b.head.size
  const wide = t.start + (narrow ? 0 : words.width)
  if (self) {
    const loop = BAR / 2 + into * BAR_STEP + LOOP[0] + 8 + badge / 2
    row(key, down + under, { on: a.key, side: "after" }, narrow ? loop : Math.max(wide + 8, loop))
  } else {
    const span = { from: a.key, to: b.key, align: "start" as const }
    row(key, down + under, span, wide + badge + (made ? w / 2 + 12 : t.end))
  }
  if (made) put(b.key, { on: b.key }, { on: key, side: "after", gap: down - h / 2 }, w, h)
}

/** Where a message's words sit: from the left lifeline, or as `options.align` asks; narrow, within the room. */
const wordsAt = ({ model, narrow, s, start, top }: Stage, { a, b, down, node: { key }, self, words }: Sent): S.At => {
  const align = self ? "left" : model.options?.align ?? "left"
  const l = Math.min(a.x, b.x) + start
  const r = Math.max(a.x, b.x) - start - words.width
  const x = align === "left" ? l : align === "center" ? (l + r) / 2 : r
  const [dx, dy] = s.nudge(key)
  return [(narrow ? D.clamp(x, 0, s.room - words.width) : x) + dx, top(key) + down + (-7 - words.height + dy)]
}

/** Where a line meets a lifeline: at it, or at the side of its bar that faces `side`. */
const atBar = (x: number, depth: number, side: number) =>
  depth <= 0 ? x : side < 0 ? x - BAR / 2 : x + BAR / 2 + (depth - 1) * BAR_STEP

/** Which way a message's line runs, whether an end of it has a ring, and where it starts and ends. */
const endsOf = ({ a, b, into, made, node: { q: { connect } }, out, self }: Sent) => {
  const dir = self || b.x >= a.x ? 1 : -1
  const back = self ? 1 : -dir
  const from = connect === "sender" || connect === "both"
  const to = connect === "receiver" || connect === "both"
  const x0 = from ? a.x + 4 * dir : atBar(a.x, out, dir)
  const x1 = to ? b.x + 4 * back : made ? b.x + back * (b.box[2] / 2 + 1) : atBar(b.x, into, back)
  return { dir, from, to, x0, x1 }
}

/** A message's line and what stands on it: the rings of its ends, its number, its words. */
const drawMessage = (t: Stage, sent: Sent) => {
  const { again, cuts, narrow, p, s } = t
  const { a, b, badge, down, node, self, words } = sent
  const { key } = node
  const { dir, from, to, x0, x1 } = endsOf(sent)
  const y = t.top(key) + down
  const ring = { fill: "canvas", stroke: "edge", strokeWidth: s.m.stroke.edge }
  if (from) s.over.circle(key, "from", [a.x, y, 4], ring, { role: "edge" })
  if (to) s.over.circle(key, "to", [b.x, self ? y + LOOP[1] : y, 4], ring, { role: "edge" })
  p.number(key, [dir > 0 ? x0 : x0 - badge, y])
  const right = Math.max(x0, x1) + LOOP[0] + badge / 2
  const start: S.At = [x0 + dir * badge, y]
  p.line(node, self ? [start, [right, y], [right, y + LOOP[1]], [x1, y + LOOP[1]]] : [start, [x1, y]], t.bend)
  const [x, ty] = wordsAt(t, sent)
  s.over.text(key, "label", words, [x, ty])
  cuts.push([x, ty, words.width, words.height])
  const left = s.room - Math.min(a.x, b.x) - START
  const runsOut = narrow && t.wraps.size === 0 && words.width > left + 0.5
  if (runsOut && left >= 4 * s.m.type.body.size) again.set(key, left)
}

const message = (t: Stage, node: Node<Message>, a: Column, b: Column): Taken => {
  const sent = measured(t, node, a, b)
  const { down, self, words } = sent
  putMessage(t, sent)
  const at = (dy: number) => () => t.top(node.key) + down + dy
  t.last.foot = at(self ? LOOP[1] : 0)
  turns(t, node, a, b, at)
  t.later.push(() => drawMessage(t, sent))
  return { ...plain(a, b), ends: () => (words.width === 0 ? NONE : [Infinity, wordsAt(t, sent)[0] + words.width + 8]) }
}

const note = (t: Stage, node: Node<Kinded<"note">>, a: Column, b: Column): Taken => {
  const { later, narrow, row, s, top } = t
  const { key, q } = node
  const words = wordsOf(t, node, 400)
  const w = words.width + 24
  const h = words.height + 16
  const [lo, hi] = a.i < b.i ? [a, b] : [b, a]
  const two = lo !== hi
  const side = ({ left: "before", right: "after", over: "center" } as const)[q.side]
  const x: Track.Span = two
    ? { from: lo.key, to: hi.key, align: "stretch" }
    : { on: lo.key, side, gap: q.side === "over" ? 0 : 12 }
  row(key, h + 20, x, narrow ? 0 : two ? Math.max(0, w - 32) : w)
  later.push(() => {
    const l = lo.x - 16
    const r = hi.x + 16
    const wide = two ? Math.max(w, r - l) : w
    const x = two || q.side === "over" ? (l + r - wide) / 2 : q.side === "left" ? l + 4 - w : r - 4
    const [dx, dy] = s.nudge(key)
    const nx = (narrow ? D.clamp(x, 0, s.room - wide) : x) + dx
    const ny = top(key) + 4 + dy
    const card = { fill: "subtle", stroke: "border", strokeWidth: s.m.stroke.border }
    // A slip of paper of its own, that may lie on a box.
    s.over.rect(key, "", [nx, ny, wide, h], card, { role: "note", radius: 4, made: { of: "surface" } })
    s.over.text(key, "label", words, [nx + wide / 2, ny + 8], { anchor: "middle" })
  })
  return plain(a, b)
}

const block = (t: Stage, node: Node<Block>, depth: number): Taken => {
  const { bands, cols, cuts, narrow, p, put, row, s, top } = t
  const { id, key, q } = node
  const tags: Array<readonly [key: string, tag: ReturnType<typeof p.tag>]> = []
  /** A block's first row, or a branch's: its tag, 10 px into the band, which starts 6 px up. */
  const opened = (n: Node) => {
    const tag = p.tag(n, t.full - 48)
    tags.push([n.key, tag])
    row(n.key, 18 + tag.height)
    return tag
  }
  if (q.type === "rect") row(key, 8)
  else t.wrapped(opened(node).words, q.label, `/${key}/label`, `the label of ${id}`)
  const within = Array.map(node.inside, (n) => {
    if (n.q.type !== "else" && n.q.type !== "and" && n.q.type !== "option") return visit(t, n, depth + 1)
    opened(n)
    return plain()
  })
  row(`${key}/end`, 14)
  const inside = Array.flatMap(within, (n) => n.on)
  const on = inside.length === 0 ? cols : inside
  if (!Array.isReadonlyArrayNonEmpty(on)) {
    s.say("omitted", `/${key}`, `${id} frames no participant; it is not drawn`)
    return plain()
  }
  const lo = Array.min(on, leftFirst)
  const hi = Array.max(on, leftFirst)
  const pad = Math.max(24, ...Array.map(within, (n) => (n.pad > 0 ? n.pad + 10 : 0)))
  const need = Math.max(0, ...Array.map(tags, ([, tag]) => tag.width + 2 * START))
  const wide = narrow ? 0 : Math.max(0, need - 2 * pad)
  put(`${key}/across`, { from: lo.key, to: hi.key }, { on: key }, wide)
  put(`${key}/left`, { on: lo.key, side: "before" }, { on: key }, pad)
  put(`${key}/right`, { on: hi.key, side: "after" }, { on: key }, pad)
  // Past its outer lifelines, over its messages' words and the blocks inside; narrow, within the room.
  const ends = (): Span => {
    const from = lo.x - (lo === hi ? wide / 2 : 0)
    const past = Array.map(within, (n) => n.ends())
    const x0 = Math.min(from - pad, ...Array.map(past, ([x]) => x - 10))
    const right = Math.max(hi.x, from + wide) + pad
    const x1 = Math.max(right, narrow ? from - pad + need : 0, ...Array.map(past, ([, x]) => x))
    return narrow ? [Math.max(4 * depth, x0), Math.min(s.room - 4 * depth, x1)] : [x0, x1]
  }
  bands.push(() => {
    const [x0, x1] = ends()
    const y = top(key) - 6
    p.band(node, depth, [x0, y, x1 - x0, top(`${key}/end`) - 6 - y])
    for (const [k, tag] of tags) {
      if (k !== key) p.branch(k, [x0, x1], top(k) - 6)
      cuts.push(tag.draw([x0 + START, top(k) + 4]))
    }
  })
  return { on: inside, pad, ends: () => [ends()[0], ends()[1] + 10] }
}

/** Puts a step on the tracks and says what it takes; one that names nobody there is left out, and said. */
const visit = (t: Stage, node: Node, depth: number): Taken => {
  const { known, last, s } = t
  const { id, key, q } = node
  const omit = (why: string) => s.say("omitted", Part.pointer(["steps", id]), why)
  const lost = Array.findFirst(refs(q), ([, name]) => !known.has(name))
  if (Option.isSome(lost)) {
    const [field, name] = lost.value
    const message = `the ${q.type} ${id} names no participant ${name}; it is not drawn`
    s.say("dangling-ref", Part.pointer(["steps", id, field]), message)
    return plain()
  }
  if (isBlock(q)) return block(t, { ...node, q }, depth)
  const [a, b = a] = Array.map(refs(q), ([, name]) => known.get(name))
  if (a === undefined || b === undefined) {
    if (q.type !== "autonumber") omit(`the ${q.type} ${id} is in no block; it is not drawn`)
    return plain()
  }
  if (q.type === "message") return message(t, { ...node, q }, a, b)
  if (q.type === "note") return note(t, { ...node, q }, a, b)
  if (q.type === "activate") begin(a, key, last.foot)
  else if (q.type === "deactivate") {
    const bar = a.open.pop()
    if (bar === undefined) omit(`the deactivate step ${id} ends no activation of ${q.participant}; it draws nothing`)
    else {
      bar.to = last.foot
      bar.parts.push(key)
    }
  }
  return plain(a)
}

/** The lanes, wide or narrow. `wraps` has the words a first narrow draw found to run out of the room, and theirs. */
export const lanes = (
  model: Sequence,
  attempt: Diagram.DrawAttempt,
  wraps: ReadonlyMap<string, number> = new Map()
): Effect.Effect<Scene.Scene> => {
  const t = stage(model, attempt, wraps)
  const { again, bands, bottom, cols, cuts, later, mirrored, roots, s } = t
  const { stroke } = s.m
  boxes(t)
  Array.forEach(roots, (node) => visit(t, node, 0))
  const taken = t.solve()
  Array.forEach([...later, ...Array.reverse(bands)], (draw) => draw())

  /** Where words cross something from `x0` to `x1`, down. */
  const across = (x0: number, x1: number) =>
    Array.flatMap(cuts, ([x, y, w, h]) => (x - 1 < x1 && x + w + 1 > x0 && h > 0 ? [[y, y + h] as const] : []))
  Array.forEach(cols, (c) => {
    const { box: [left, y, w, h], dies, head, key, x } = c
    const last = Math.min(bottom(), dies?.() ?? Infinity)
    const runs = Array.map(S.pieces(y + h, last, across(x, x)), ([a, b]) => D.poly([x, a, x, b]))
    s.paths(key, "line", runs, { stroke: "border", strokeWidth: stroke.edge }, { role: "lane" })
    const cross = [D.poly([x - 6, last - 6, x + 6, last + 6]), D.poly([x + 6, last - 6, x - 6, last + 6])]
    if (dies) s.over.paths(key, "end", cross, { stroke: "strong", strokeWidth: stroke.emphasis }, { role: "lane" })
    head.draw([left, y, w, h])
    if (mirrored(c)) head.draw([left, bottom(), w, h], "foot#")
    const rects = Array.flatMap(c.bars, ({ by, from, level, parts, to }) => {
      const left = x - BAR / 2 + level * BAR_STEP
      const y = from()
      const cut = S.pieces(y, Math.max(y + 14, to?.() ?? last), across(left, left + BAR))
      return Array.map(cut, ([a, b]) => ({ of: { part: by, id: key, parts }, at: [left, a, BAR, b - a] as const }))
    })
    const paint = { fill: "muted", stroke: "border", strokeWidth: stroke.border }
    Array.forEach(
      rects,
      ({ at, of }, n) => s.rect(of, `bar${n === 0 ? "" : n + 1}`, at, paint, { role: "lane", radius: 2 })
    )
  })
  return again.size > 0
    ? lanes(model, attempt, again)
    : s.done({ gap: 16, least: t.narrow ? Math.max(s.room, taken) : 0 })
}
