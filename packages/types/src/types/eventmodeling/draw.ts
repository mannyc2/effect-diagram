/**
 * Event modeling on the sheet: frames in time order on tracks, each a card in its lane, by its kind and namespace: its
 * number, kind and namespace over its name, the data it shows, a stripe in its kind's colour, its notes under it.
 * Wide, time runs across and the lanes down, named at the left; narrow, a card per row stepped in by its lane, the
 * lanes named over the cards. An arrow runs into each frame from the frames it names, or from the last frame before it
 * in another lane unless it resets; narrow, one past a neighbour runs on a rail at the left.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as D from "@effect-diagram/core/kit/Draw"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Part from "@effect-diagram/doc/Part"
import type * as Track from "@effect-diagram/layout/Track"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import * as Across from "../across.ts"
import type { EventModeling, Frame, Kind, Specification } from "./model.ts"

/** A kind's group of lanes, what it is called, and its stripe's colour. */
const KINDS: Record<Kind, readonly [group: number, name: string, tint: number]> = {
  ui: [0, "UI", 7],
  processor: [0, "automation", 6],
  command: [1, "command", 4],
  readmodel: [1, "read model", 2],
  event: [2, "event", 0]
}
const LANES = [["UI/Automation", "UI/A: "], ["Command/Read Model", "C/RM: "], ["Events", "Stream: "]] as const
const collections = [
  { key: "frames", id: "id" },
  { key: "data", id: "id" },
  { key: "notes", id: "id" },
  { key: "specifications", id: "id" }
] as const

const split = (entity: string) => {
  const [ns, name, more] = String.split(entity, ".")
  return name === undefined || more !== undefined ? { ns: undefined, name: entity } : { ns, name }
}

const spec = (s: Specification) =>
  Array.join(
    Array.flatMap([["Given", s.given], ["When", s.when ?? []], ["Then", s.then]] as const, ([w, l]) =>
      l.length === 0 ? [] : [`${w} ${Array.join(Array.map(l, (x) => x.name), ", ")}`]),
    "\n"
  )

const lane = (f: Frame) => {
  const { ns } = split(f.entity)
  const [group] = KINDS[f.kind]
  const [own = "", prefix = ""] = LANES[group] ?? []
  return ns === undefined || ns === "" ? { order: 2 * group, name: own } : { order: 2 * group + 1, name: prefix + ns }
}

/** The lanes top down: a group's own, then one a namespace. */
const lanesOf = (model: EventModeling): ReadonlyArray<string> => {
  const all = Array.map(model.frames, lane)
  return Array.dedupe(Array.map(Array.sortWith(all, (l) => l.order, Order.Number), (l) => l.name))
}

export const describe = (model: EventModeling): string => {
  const lanes = lanesOf(model)
  return D.says({
    title: model.title,
    kind: "event model",
    counts: [[model.frames.length, "frame", "frames"]],
    within: [lanes.length, "lane", "lanes"],
    items: lanes
  })
}

const indexOf = <A>(all: ReadonlyArray<A>, is: (a: A, i: number) => boolean) =>
  Option.getOrElse(Array.findFirstIndex(all, is), () => -1)

/** What the frames are drawn from: the sheet, the lanes top down, and each frame's key and lane. */
const boardOf = (model: EventModeling, attempt: Diagram.DrawAttempt) => {
  const s = S.sheet("eventmodeling", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const narrow = attempt.settings.direction === "TB"
  const lanes = lanesOf(model)
  const keys = Part.keysOf(model.frames, collections[0])
  const laneOf = Array.map(model.frames, (f) => lanes.indexOf(lane(f).name))
  const omit = (path: ReadonlyArray<string | number>, why: string) => s.say("omitted", Part.pointer(path), why)
  return { s, model, narrow, lanes, keys, laneOf, omit }
}
type Board = ReturnType<typeof boardOf>
type Arrow = readonly [from: number, to: number]
const NONE: D.Box = [0, 0, 0, 0]

/** The arrows into each frame: from the sources it names, else from the last frame before it in another lane. */
const arrowsOf = ({ keys, laneOf, model: { frames }, omit }: Board) =>
  Array.flatMap(frames, (f, i) => {
    const from = Array.map(f.sources ?? [], (id) => indexOf(frames, (q) => q.id === id))
    const last = Option.getOrElse(Array.findLastIndex(Array.take(laneOf, i), (l) => l !== laneOf[i]), () => -1)
    Array.forEach(from, (j, k) => {
      if (j >= i) omit(["frames", keys[i] ?? "", "sources", k], `frame ${f.id} is fed by one not before it: no arrow`)
    })
    const all = from.length > 0 ? Array.dedupe(from) : f.reset === true ? [] : [last]
    return Array.flatMap(all, (j): ReadonlyArray<Arrow> => (j >= 0 && j < i ? [[j, i]] : []))
  })

/** How far a lane steps its cards in, and how wide their words may be, right of `left` px for the rails. */
const widthOf = ({ lanes, narrow, s }: Board, left: number) => {
  const { g, m } = s
  const em = m.type.label.size
  // Narrow, a lane steps its cards in by three grid steps, or by what a third of the room holds, none under a grid step.
  const room = (s.room < Infinity ? s.room : 22 * em) - left - 6 * g
  const third = room / 3 / Math.max(1, lanes.length - 1)
  const step = !narrow || third < g ? 0 : Math.min(3 * g, third)
  const most = Math.max(6 * em, narrow ? 2 * m.label.wrap * em : 12 * em)
  return { step, width: narrow ? D.clamp(room - step * (lanes.length - 1), 6 * em, most) : most }
}

/** Each frame's card, the cards of its notes, and how much these take under it. */
const cardsOf = ({ keys, model, narrow, omit, s }: Board, width: number) => {
  const { data = [], frames, notes = [], specifications = [] } = model
  const { g, m } = s
  const small = (text: string | undefined) => s.words(text, "caption", { width, fill: "text2" })
  Array.forEach(data, (d) => {
    const shown = Array.some(frames, (f) => f.ref === d.id)
    if (!shown || d.value === "") omit(["data", d.id], `data ${d.id} ${shown ? "is empty" : "is shown by no frame"}`)
  })
  const plain = Array.map(frames, (f, i) => {
    const part = `frames/${keys[i]}`
    const { name, ns } = split(f.entity)
    const block = Option.getOrUndefined(Array.findFirst(data, (d) => d.id === f.ref))
    const card = s.card([
      ["caption", small(Array.join([f.id, KINDS[f.kind][1], ...(ns === undefined ? [] : [ns])], " · "))],
      ["", s.words(name, "label", { weight: 600, width })],
      ["data", small(block?.value ?? f.data), block && { part: `data/${block.id}`, id: part }]
    ])
    const w = narrow ? width + 6 * g : Math.max(6 * m.type.label.size + 6 * g, card.width)
    return { part, tint: KINDS[f.kind][2], card, w, h: card.height }
  })
  const under = Array.map([
    ...Array.map(notes, (n) => ({ on: n.frame, text: n.text, fill: "muted" })),
    ...Array.map(specifications, (n) => ({ on: n.frame, text: spec(n), fill: "subtle" }))
  ], (n, i) => {
    const part = i < notes.length ? `notes/#${i}` : `specifications/#${i - notes.length}`
    const at = indexOf(frames, (f) => f.id === n.on)
    if (at < 0) omit(String.split(part, "/"), `${part} is on ${n.on}, no frame`)
    return { ...n, at, part, card: s.card([["", s.words(n.text, "caption", { width: (plain[at]?.w ?? 0) - 6 * g })]]) }
  })
  return Array.map(plain, (c, i) => {
    const notes = Array.filter(under, (n) => n.at === i)
    return { ...c, notes, deep: Number.sumAll(Array.map(notes, (n) => n.card.height + g)) }
  })
}
type Cards = ReturnType<typeof cardsOf>

/** The lanes' names, and how wide the box they are in is. */
const namesOf = ({ lanes, s }: Board, width: number) => {
  const names = Array.map(lanes, (l) => s.words(l, "caption", { weight: 600, width, fill: "text2" }))
  return [names, Array.reduce(names, 0, (most, n) => Math.max(most, n.width)) + 6 * s.g] as const
}

const after = (on: string) => ({ on, side: "after" as const })

/** Narrow: the lanes' names in a box of a size, then a card to a row, its notes with it. */
const placeList = ({ s: { g, solve } }: Board, cards: Cards, [width, height]: S.At) =>
  solve({ x: ["list"], y: ["lanes", ...Array.map(cards, (c) => c.part)], gap: { x: 0, y: 6 * g } }, [
    { id: "lanes", x: after("list"), y: after("lanes"), width, height },
    ...Array.map(cards, (c) => ({ id: c.part, x: after("list"), y: after(c.part), width: c.w, height: c.h + c.deep }))
  ])

/** Wide: the lanes' names in a column, then a card to a column in its lane, its notes under the lanes. */
const placeLanes = ({ laneOf, lanes, s: { g, solve } }: Board, cards: Cards, names: Array<S.Words>, width: number) =>
  solve({ x: ["lanes", ...Array.map(cards, (c) => c.part)], y: [...lanes, "notes"], gap: { x: 4 * g, y: 6 * g } }, [
    ...Array.zipWith(
      names,
      lanes,
      (n, id) => ({ id, x: { on: "lanes" }, y: after(id), width, height: n.height + 4 * g })
    ),
    ...Array.flatMap(cards, (c, i): Array<Track.Item> => [
      { id: c.part, x: { on: c.part }, y: after(lanes[laneOf[i] ?? 0] ?? ""), width: c.w, height: c.h },
      ...(c.notes.length === 0
        ? []
        : [{ id: `${c.part}/notes`, x: { on: c.part }, y: after("notes"), width: c.w, height: c.deep }])
    ])
  ])

/** A lane wide: its band as far as the last card, as tall as its tallest, and its name in it. */
const drawLane = ({ laneOf, s }: Board, cards: Cards, name: S.Words, k: number, [x, y, w, h]: D.Box) => {
  const { g, m } = s
  const tall = Array.reduce(cards, h, (most, c, i) => (laneOf[i] === k ? Math.max(most, c.h) : most))
  const band: D.Box = [x - g, y - g, w + 2 * g, tall + 2 * g]
  s.under.rect(undefined, `lanes/${k}`, band, { fill: "subtle" }, { role: "lane", radius: m.radius.group })
  s.text(undefined, `lanes/${k}/name`, name, [x + 3 * g, y + 2 * g])
}

/** A frame's card, the stripe of its kind, and its notes from `below` down, or right under it. */
const drawCard = (s: S.Sheet, { card, notes, part, tint }: Cards[number], [x, y, w, h] = NONE, below = y + h + s.g) => {
  const { g, m } = s
  const paper = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  card.draw(part, [x, y, w, h], paper)
  s.rect(part, "kind", [x, y, g, h], { fill: `categorical.${tint}` }, { role: "decoration" })
  let ny = below
  for (const n of notes) {
    n.card.draw(n.part, [x, ny, w, n.card.height], { ...paper, fill: n.fill }, { role: "note" })
    ny += n.card.height + g
  }
}

/** An arrow's way between two frames' cards; narrow, by the `rail` of one that passes a neighbour. */
const wayOf = ({ laneOf, narrow, s }: Board, [a, b]: Arrow, A = NONE, B = NONE, rail?: number): ReadonlyArray<S.At> => {
  const ax = A[0] + A[2] / 2
  const ay = A[1] + A[3] / 2
  const bx = B[0] + B[2] / 2
  const by = B[1] + B[3] / 2
  // The side each card turns to the other.
  const [outX, inX] = bx > ax ? [A[0] + A[2], B[0]] : [A[0], B[0] + B[2]]
  const [outY, inY] = by > ay ? [A[1] + A[3], B[1]] : [A[1], B[1] + B[3]]
  if (rail !== undefined) return [[A[0], ay], [rail, ay], [rail, by], [B[0], by]]
  const x = Math.max(A[0], B[0]) + 3 * s.g
  if (narrow) return [[x, outY], [x, inY]]
  if (laneOf[a] === laneOf[b]) return [[outX, ay], [inX, ay]]
  const crowded = Array.some(laneOf, (l, j) => l === laneOf[a] && j > a && j < b)
  return crowded ? [[ax, outY], [ax, by], [inX, by]] : [[outX, ay], [bx, ay], [bx, inY]]
}

export const drawing: Diagram.Drawing<EventModeling> = (model, attempt) => {
  const board = boardOf(model, attempt)
  const { keys, laneOf, lanes, narrow, s } = board
  const { g } = s
  const arrows = arrowsOf(board)
  const far = Array.filter(arrows, ([a, b]) => b - a > 1)
  const rails = D.packLanes1D(far, 1)
  const left = narrow && rails.count > 0 ? (rails.count + 1) * 2 * g : 0
  const { step, width } = widthOf(board, left)
  const cards = cardsOf(board, width)
  const [names, lw] = namesOf(board, width)
  // Narrow, where each name starts under the ones before it, and last where they all end.
  const tops = Array.scan(names, 0, (y, n) => y + n.height)
  const at = narrow ? placeList(board, cards, [lw, Array.lastNonEmpty(tops)]) : placeLanes(board, cards, names, lw)
  const boxes = Array.map(cards, ({ h, part }, i): D.Box => {
    const [x, y, w] = at(part)
    return [x + left + (laneOf[i] ?? 0) * step, y, w, h]
  })
  const end = Array.reduce(boxes, 0, (most, [x, , w]) => Math.max(most, x + w))
  Array.forEach(names, (n, k) => {
    const [x, y, , h] = at(narrow ? "lanes" : lanes[k] ?? "")
    if (!narrow) return drawLane(board, cards, n, k, [x, y, end, h])
    s.text(undefined, `lanes/${k}/name`, n, [left + k * step + 3 * g, y + (tops[k] ?? 0)])
  })
  Array.forEach(cards, (c, i) => drawCard(s, c, boxes[i], narrow ? undefined : at(`${c.part}/notes`)[1]))
  Array.forEach(arrows, ([a, b]) => {
    const k = narrow ? indexOf(far, ([p, q]) => p === a && q === b) : -1
    const rail = k < 0 ? undefined : left - ((rails.of[k] ?? 0) + 1) * 2 * g
    s.under.arrow(cards[b]?.part, `from/${keys[a]}`, wayOf(board, [a, b], boxes[a], boxes[b], rail))
  })
  return s.done()
}

/** The lanes' names and the cards side by side, measured and not placed, or the title over them. */
const across = (model: EventModeling, attempt: Diagram.DrawAttempt): Across.Across => {
  const board = boardOf(model, attempt)
  const { keys, s } = board
  // Frames of one id share a column, as wide as only placing them tells.
  if (Array.dedupe(keys).length < keys.length) return { width: 0, sizes: [] }
  const { width } = widthOf(board, 0)
  const cards = cardsOf(board, width)
  const [, names] = namesOf(board, width)
  const lanes = cards.length === 0 ? 0 : names + Number.sumAll(Array.map(cards, (c) => c.w + 4 * s.g)) + 2 * s.g
  return {
    width: Math.max(lanes, s.titled) + s.frame[0],
    sizes: [
      ...Across.sizeOf([model.title], (t) => s.words(t || undefined, "title", { width: s.room })),
      ...Across.sizeOf(model.frames, (f) => s.words(split(f.entity).name, "label", { width })),
      ...(cards.length === 0 ? [] : [s.m.type.caption.size])
    ]
  }
}

export const drawable: Diagram.Drawable<EventModeling> = {
  name: "eventmodeling",
  describe,
  drawing,
  forms: /*#__PURE__*/ Across.wideNarrow(across),
  engines: [],
  collections
}
