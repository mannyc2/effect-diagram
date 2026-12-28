/**
 * The catalog's moves: only what the engine that drew the scene meets. On a layered drawing, the places it keeps in
 * place (another place in the part's rank, or a later rank before any of its lines' far ends); a free engine's pin; a
 * sequence engine's places in reading order; a grid's cells. Each writes layout rules into the model, never touching a
 * bystander's. Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { Choice } from "./catalogTypes.ts"
import {
  type Axis,
  boxMid,
  boxSize,
  type Context,
  fixed,
  grabAt,
  isEnd,
  nameOf,
  type Placed,
  recOf,
  slots
} from "./context.ts"

type Spec<M> = Drag.Spec<M, Choice>

const isStrings = (u: unknown): u is ReadonlyArray<string> => Array.isArray(u) && Array.every(u, Predicate.isString)

/** The parts in an order along an axis, as an `Order` rule holds them. */
interface Ordered {
  readonly targets: ReadonlyArray<string>
  readonly axis: "flow" | "across"
}

/**
 * A move that writes `rules` and the `order` into the model, in place of the part's own `Pin` and `Rank` rules and of
 * the `Order` rules (along the order's axis, where one is written) that name it or only parts of the order. A bystander's
 * rules stay.
 */
const moveChoice = (
  cx: Context,
  key: string,
  where: string,
  { order, rules = [] }: { readonly rules?: ReadonlyArray<Layout.Rule>; readonly order?: Ordered }
): Choice => {
  const { part, rec } = cx
  const written: ReadonlyArray<Layout.Rule> = order === undefined ? rules : [...rules, { _tag: "Order", ...order }]
  const stale = (u: unknown): boolean => {
    const targets = recOf(u)["targets"]
    if (Predicate.isTagged(u, "Pin")) return recOf(u)["part"] === part.id
    if (!isStrings(targets)) return false
    if (Predicate.isTagged(u, "Rank")) return targets.includes(part.id)
    if (!Predicate.isTagged(u, "Order") || (order !== undefined && recOf(u)["axis"] !== order.axis)) return false
    return targets.includes(part.id) ||
      (order !== undefined && targets.length > 0 && Array.every(targets, (t) => order.targets.includes(t)))
  }
  const layout = rec["layout"]
  const was = recOf(layout)["rules"]
  const values = Array.map(written, Patch.toJson)
  const patch: Patch.Patch = !Predicate.isObject(layout)
    ? [{ op: "add", path: "/layout", value: { rules: values } }]
    : !Array.isArray(was)
    ? [{ op: "add", path: "/layout/rules", value: values }]
    : [
      // The last first, so each index still names its rule.
      ...Array.reverse(
        Array.flatMap(
          was,
          (rule, i): ReadonlyArray<Patch.Operation> => stale(rule) ? [{ op: "remove", path: `/layout/rules/${i}` }] : []
        )
      ),
      ...Array.map(values, (value): Patch.Operation => ({ op: "add", path: "/layout/rules/-", value }))
    ]
  return { key: `move:${key}`, gesture: "move", label: `Move ${cx.label} ${where}`, patch, layout: written }
}

/** The direction the scene was drawn in: the author's, else the form's, else top to bottom. */
const directionOf = (rec: Context["rec"], scene: Scene.Scene): string => {
  const own = recOf(rec["layout"])["direction"]
  const form = Option.getOrUndefined(Array.findFirst(scene.fit.changes, (c) => c.path === "/layout/direction"))
  const formed = form !== undefined && "value" in form ? form.value : undefined
  return typeof own === "string" ? own : typeof formed === "string" ? formed : "TB"
}

/** The box at the far end of each of the part's outgoing lines, in every collection of lines; undefined if not drawn. */
const successorBoxes = (cx: Context): ReadonlyArray<Scene.Box | undefined> =>
  Array.flatMap(Part.keyings(cx.catalog), ({ ends, key }) => {
    const refs = Part.refsFrom(cx.catalog, key)
    const mayName = (end: "from" | "to") =>
      Option.getOrUndefined(Array.findFirst(refs, (r) => r.end === end))?.to ?? [cx.part.collection]
    if (ends === undefined || !mayName("from").includes(cx.part.collection)) return []
    return Array.flatMap(Part.elementsOf(cx.rec, key), (e) => {
      const { [ends[0]]: from, [ends[1]]: id } = recOf(e)
      if (from !== cx.part.id || typeof id !== "string") return []
      const boxes = Array.map(
        [...mayName("to"), cx.part.collection],
        (collection) => cx.boxes.get(Part.key({ collection, id }))
      )
      return [Option.getOrUndefined(Array.findFirst(boxes, Predicate.isNotUndefined))]
    })
  })

const alongAxis = (placed: ReadonlyArray<Placed>, axis: Axis): ReadonlyArray<Placed> =>
  Array.sortWith(placed, (s) => boxMid(s.box, axis), Order.Number)

/** The placed parts in bands along the flow: each within 2 px of its band's first. */
const bandsOf = (placed: ReadonlyArray<Placed>, flow: Axis) => {
  const bands: Array<{ readonly at: number; readonly members: Array<Placed> }> = []
  for (const s of alongAxis(placed, flow)) {
    const pos = boxMid(s.box, flow)
    const last = bands[bands.length - 1]
    if (last !== undefined && Math.abs(pos - last.at) <= 2) last.members.push(s)
    else bands.push({ at: pos, members: [s] })
  }
  return bands
}

/**
 * A layered drawing's moves that the layout meets in place: another place in the part's rank (`Order` across), or a
 * place in a later rank that still comes before every part its lines lead to (`Rank` same, then `Order`). A rank the
 * longest path would not put the part in reflows the drawing, so it is not offered.
 */
const layeredSpecs = <M>(cx: Context, home: Scene.Box): ReadonlyArray<Spec<M>> => {
  const dir = directionOf(cx.rec, cx.scene)
  const down = dir === "TB" || dir === "BT"
  const flow = down ? "y" : "x"
  const across = down ? "x" : "y"
  const ends = successorBoxes(cx)
  // How far past the part a place along the flow is, in the direction of the flow.
  const past = (at: number, from: number) => (dir === "BT" || dir === "RL" ? from - at : at - from)
  const later = (at: number) =>
    past(at, boxMid(home, flow)) > 2 && Array.every(ends, (e) => e !== undefined && past(boxMid(e, flow), at) > 2)
  return Array.flatMap(bandsOf(cx.placed, flow), (band) => {
    const members = alongAxis(band.members, across)
    const now = Option.getOrUndefined(Array.findFirstIndex(members, (s) => s.j === cx.i))
    const others = Array.filter(members, (s) => s.j !== cx.i)
    const first = others[0]
    if (first === undefined || (now === undefined && !later(band.at))) return []
    return Array.map(slots(cx, others, now), ({ at, order, s, where }) => {
      const rules: ReadonlyArray<Layout.Rule> = now === undefined
        ? [{ _tag: "Rank", targets: [cx.part.id, first.id], rank: "same" }]
        : []
      const pos = at(across, 12 + boxSize(home, across) / 2)
      const words = now === undefined ? `to the rank of ${nameOf(cx.own, first.j)}, ${where}` : where
      return fixed<M>(
        moveChoice(cx, `${band.at.toFixed(1)}:${s}`, words, { rules, order: { targets: order, axis: "across" } }),
        grabAt(cx, home, down ? { x: pos, y: band.at } : { x: band.at, y: pos })
      )
    })
  })
}

/**
 * A sequence engine's moves (the rail, a tree's siblings): another place in reading order, an `Order` rule. On a
 * grid each place is a cell, and the part lands in the cell that place holds now.
 */
const sequenceSpecs = <M>(cx: Context, home: Scene.Box, cells: boolean): ReadonlyArray<Spec<M>> => {
  const seq = [...cx.placed].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const now = Option.getOrUndefined(Array.findFirstIndex(seq, (s) => s.j === cx.i))
  return Array.map(slots(cx, Array.filter(seq, (s) => s.j !== cx.i), now), ({ at, by, order, s, where }) => {
    const cell = cells ? seq[s] : undefined
    const c = cell ? Geometry.center(cell.box) : { x: by.box.x + home.width / 2, y: at("y", 12 + home.height / 2) }
    return fixed<M>(
      moveChoice(cx, `seq:${s}`, where, { order: { targets: order, axis: "flow" } }),
      grabAt(cx, home, c)
    )
  })
}

/**
 * A free engine moves the part anywhere: a pin, which it meets exactly. The pin is in the frame the `Pin` rule reads,
 * the engine's, whose 0, 0 the scene names `origin` (a drawing that names none is read in its own frame), so the
 * guess is exact while a candidate's drawing keeps the scene's frame (no mark of it past the margin shifts it).
 */
const pinSpec = <M>(cx: Context, home: Scene.Box): Spec<M> => {
  const c0 = Geometry.center(home)
  const o = cx.scene.points["origin"] ?? { x: 0, y: 0 }
  return Drag.vary<M, Choice>({
    params: [c0.x - o.x, c0.y - o.y],
    action: ([x = 0, y = 0]) => {
      const rule: Layout.Rule = { _tag: "Pin", part: cx.part.id, x: Number.round(x, 1), y: Number.round(y, 1) }
      return moveChoice(cx, `pin:${rule.x}:${rule.y}`, `to ${rule.x}, ${rule.y}`, { rules: [rule] })
    },
    constraints: [([x = 0]) => home.width / 2 - x, ([, y = 0]) => home.height / 2 - y],
    guess: ([x = 0, y = 0]) => grabAt(cx, home, { x: x + o.x, y: y + o.y })
  })
}

/** A part's moves: a free engine's pin, or the places the engine that drew the scene keeps; none for a line's end. */
interface Moves<M> {
  readonly free?: Spec<M>
  readonly places: ReadonlyArray<Spec<M>>
}

/**
 * How the built-in engines' parts are moved, by name, as data, so none is loaded: a scene has only the name of the
 * engine that drew it, and one the host offers (`Layout.register`) is not among the type's.
 */
const BUILT_IN: Record.ReadonlyRecord<string, Layout.EngineMeta["moves"]> = {
  layered: "ranks",
  grid: "sequence",
  manual: "free"
}

/** How the parts of a drawing by the engine `name` are moved (`EngineMeta.moves`). */
const movesOf = (name: string, engines: ReadonlyArray<Layout.Engine>): Layout.EngineMeta["moves"] => {
  const { honors = [], meta } = Option.getOrUndefined(Array.findFirst(engines, (e) => e.name === name)) ?? {}
  const kept = honors.includes("Order") && !honors.includes("Pin") ? "sequence" : undefined
  return meta?.moves ?? Option.getOrElse(Record.get(BUILT_IN, name), () => kept)
}

export const moveSpecs = <M>(cx: Context, engines: ReadonlyArray<Layout.Engine>): Moves<M> => {
  const { home, own, scene: { engine } } = cx
  if (own.info.role !== "node" || home === undefined || isEnd(cx.grab)) return { places: [] }
  const moves = movesOf(engine, engines)
  if (moves === "free") return { free: pinSpec<M>(cx, home), places: [] }
  if (moves === "ranks") return { places: layeredSpecs<M>(cx, home) }
  return { places: moves === "sequence" ? sequenceSpecs<M>(cx, home, engine === "grid") : [] }
}
