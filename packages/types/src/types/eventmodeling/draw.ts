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

export const drawing: Diagram.Drawing<EventModeling> = (model, attempt) => {
  const s = S.sheet("eventmodeling", model, attempt, { honors: ["Order", "Size", "Gap"], collections })
  const { g, m } = s
  const em = m.type.label.size
  const narrow = attempt.settings.direction === "TB"
  const { data = [], frames, notes = [], specifications = [] } = model
  const lanes = lanesOf(model)
  const keys = Part.keysOf(frames, collections[0])
  const laneOf = Array.map(frames, (f) => lanes.indexOf(lane(f).name))
  const omit = (path: ReadonlyArray<string | number>, why: string) => s.say("omitted", Part.pointer(path), why)
  // The arrows into each frame: from the sources it names, else from the last frame before it in another lane.
  const arrows = Array.flatMap(frames, (f, i) => {
    const from = Array.map(f.sources ?? [], (id) => indexOf(frames, (q) => q.id === id))
    const last = Option.getOrElse(Array.findLastIndex(Array.take(laneOf, i), (l) => l !== laneOf[i]), () => -1)
    Array.forEach(from, (j, k) => {
      if (j >= i) omit(["frames", keys[i] ?? "", "sources", k], `frame ${f.id} is fed by one not before it: no arrow`)
    })
    const all = from.length > 0 ? Array.dedupe(from) : f.reset === true ? [] : [last]
    return Array.flatMap(all, (j) => (j >= 0 && j < i ? [[j, i] as const] : []))
  })
  const far = Array.filter(arrows, ([a, b]) => b - a > 1)
  const rails = D.packLanes1D(far, 1)
  const left = narrow && rails.count > 0 ? (rails.count + 1) * 2 * g : 0
  // Narrow, a lane steps its cards in by three grid steps, or by what a third of the room holds, none under a grid step.
  const room = (s.room < Infinity ? s.room : 22 * em) - left - 6 * g
  const third = room / 3 / Math.max(1, lanes.length - 1)
  const step = !narrow || third < g ? 0 : Math.min(3 * g, third)
  const most = Math.max(6 * em, narrow ? 2 * m.label.wrap * em : 12 * em)
  const width = narrow ? D.clamp(room - step * (lanes.length - 1), 6 * em, most) : most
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
    const w = narrow ? width + 6 * g : Math.max(6 * em + 6 * g, card.width)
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
  const cards = Array.map(plain, (c, i) => ({ ...c, notes: Array.filter(under, (n) => n.at === i) }))
  const deep = (c: (typeof cards)[number]) => Number.sumAll(Array.map(c.notes, (n) => n.card.height + g))
  const names = Array.map(lanes, (l) => s.words(l, "caption", { weight: 600, width, fill: "text2" }))
  const lw = Array.reduce(names, 0, (most, n) => Math.max(most, n.width)) + 6 * g
  const after = (on: string) => ({ on, side: "after" as const })
  const ids = Array.map(cards, (c) => c.part)
  // Narrow, where each name starts under the ones before it, and last where they all end.
  const tops = Array.scan(names, 0, (y, n) => y + n.height)
  const at = narrow
    ? s.solve({ x: ["list"], y: ["lanes", ...ids], gap: { x: 0, y: 6 * g } }, [
      { id: "lanes", x: after("list"), y: after("lanes"), width: lw, height: Array.lastNonEmpty(tops) },
      ...Array.map(cards, (c) => ({
        id: c.part,
        x: after("list"),
        y: after(c.part),
        width: c.w,
        height: c.h + deep(c)
      }))
    ])
    : s.solve({ x: ["lanes", ...ids], y: [...lanes, "notes"], gap: { x: 4 * g, y: 6 * g } }, [
      ...Array.map(names, (n, k): Track.Item => {
        const name = lanes[k] ?? ""
        return { id: name, x: { on: "lanes" }, y: after(name), width: lw, height: n.height + 4 * g }
      }),
      ...Array.flatMap(cards, (c, i): Array<Track.Item> => [
        { id: c.part, x: { on: c.part }, y: after(lanes[laneOf[i] ?? 0] ?? ""), width: c.w, height: c.h },
        ...(c.notes.length === 0
          ? []
          : [{ id: `${c.part}/notes`, x: { on: c.part }, y: after("notes"), width: c.w, height: deep(c) }])
      ])
    ])
  const paper = { fill: "surface", stroke: "border", strokeWidth: m.stroke.border }
  const boxes = Array.map(cards, (c, i): D.Box => {
    const [x, y, w] = at(c.part)
    return [narrow ? x + left + (laneOf[i] ?? 0) * step : x, y, w, c.h]
  })
  const end = Array.reduce(boxes, 0, (most, [x, , w]) => Math.max(most, x + w))
  Array.forEach(names, (n, k) => {
    const [x, y, , h] = at(narrow ? "lanes" : lanes[k] ?? "")
    if (narrow) return s.text(undefined, `lanes/${k}/name`, n, [left + k * step + 3 * g, y + (tops[k] ?? 0)])
    const tall = Array.reduce(cards, h, (most, c, i) => (laneOf[i] === k ? Math.max(most, c.h) : most))
    const band: D.Box = [x - g, y - g, end + 2 * g, tall + 2 * g]
    s.under.rect(undefined, `lanes/${k}`, band, { fill: "subtle" }, { role: "lane", radius: m.radius.group })
    s.text(undefined, `lanes/${k}/name`, n, [x + 3 * g, y + 2 * g])
  })
  Array.forEach(cards, (c, i) => {
    const [x, y, w, h] = boxes[i] ?? [0, 0, 0, 0]
    c.card.draw(c.part, [x, y, w, h], paper)
    s.rect(c.part, "kind", [x, y, g, h], { fill: `categorical.${c.tint}` }, { role: "decoration" })
    let ny = narrow ? y + h + g : at(`${c.part}/notes`)[1]
    for (const n of c.notes) {
      n.card.draw(n.part, [x, ny, w, n.card.height], { ...paper, fill: n.fill }, { role: "note" })
      ny += n.card.height + g
    }
  })
  Array.forEach(arrows, ([a, b]) => {
    const A = boxes[a] ?? [0, 0, 0, 0]
    const B = boxes[b] ?? [0, 0, 0, 0]
    const ax = A[0] + A[2] / 2
    const ay = A[1] + A[3] / 2
    const bx = B[0] + B[2] / 2
    const by = B[1] + B[3] / 2
    // The side each card turns to the other, and the rail of one that passes a neighbour.
    const [outX, inX] = bx > ax ? [A[0] + A[2], B[0]] : [A[0], B[0] + B[2]]
    const [outY, inY] = by > ay ? [A[1] + A[3], B[1]] : [A[1], B[1] + B[3]]
    const k = indexOf(far, ([p, q]) => p === a && q === b)
    const rail = left - ((rails.of[k] ?? 0) + 1) * 2 * g
    const x = Math.max(A[0], B[0]) + 3 * g
    const crowded = Array.some(laneOf, (l, j) => l === laneOf[a] && j > a && j < b)
    const points: ReadonlyArray<S.At> = narrow
      ? (k < 0 ? [[x, outY], [x, inY]] : [[A[0], ay], [rail, ay], [rail, by], [B[0], by]])
      : laneOf[a] === laneOf[b]
      ? [[outX, ay], [inX, ay]]
      : crowded
      ? [[ax, outY], [ax, by], [inX, by]]
      : [[outX, ay], [bx, ay], [bx, inY]]
    s.under.arrow(cards[b]?.part, `from/${keys[a]}`, points)
  })
  return s.done(describe(model))
}

export const drawable: Diagram.Drawable<EventModeling> = {
  name: "eventmodeling",
  describe,
  drawing,
  forms: /*#__PURE__*/ S.wideNarrow(),
  engines: [],
  collections
}
