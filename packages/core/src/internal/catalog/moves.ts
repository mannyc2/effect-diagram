/**
 * The catalog's moves: only what the engine that drew the scene meets. On a layered drawing, the places it keeps in
 * place (U-recommended: another place in the part's rank, or a later rank before any of its lines' far ends); a free
 * engine's pin; a sequence engine's places in reading order; a grid's cells. Each writes layout rules into the model,
 * never touching a bystander's. Moved from v1's drag (B7). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Choice } from "./catalogTypes.ts"
import {
  boxMid,
  boxSize,
  center,
  type Context,
  fixed,
  grabAt,
  nameOf,
  type Placed,
  type Rec,
  slotPos,
  slotWhere
} from "./context.ts"

type Box = Scene.Box
type Spec<M> = Drag.Spec<M, Choice>

const isStrings = (u: unknown): u is ReadonlyArray<string> => Array.isArray(u) && Array.every(u, Predicate.isString)

/**
 * Layout rules written into the model: strips earlier `Pin` / `Rank` rules ONLY for the moved `part` (never wiping
 * bystanders' pins or ranks), and replaces `Order` rules for `part` or subsets of the reordered `band` on the same axis.
 */
const ruleOps = (
  rec: Rec,
  rules: ReadonlyArray<Layout.Rule>,
  part: string,
  band?: ReadonlySet<string>,
  orderAxis?: string
): Patch.Patch => {
  const values = Array.map(rules, Patch.toJson)
  const layout = rec["layout"]
  if (!Predicate.isObject(layout)) return [{ op: "add", path: "/layout", value: { rules: values } }]
  const existing = layout["rules"]
  if (!Array.isArray(existing)) return [{ op: "add", path: "/layout/rules", value: values }]
  const ops: Array<Patch.Operation> = []
  for (let i = existing.length - 1; i >= 0; i--) {
    const r: unknown = existing[i]
    if (!Predicate.isObject(r)) continue
    const targets = r["targets"]
    const pinned = r["_tag"] === "Pin" && r["part"] === part
    const ranked = r["_tag"] === "Rank" && isStrings(targets) && targets.includes(part)
    const ordered = r["_tag"] === "Order" && isStrings(targets) &&
      (orderAxis === undefined || r["axis"] === orderAxis) &&
      (targets.includes(part) || (band !== undefined && targets.length > 0 && Array.every(targets, (t) => band.has(t))))
    if (pinned || ranked || ordered) ops.push({ op: "remove", path: `/layout/rules/${i}` })
  }
  for (const value of values) ops.push({ op: "add", path: "/layout/rules/-", value })
  return ops
}

const moveChoice = (
  cx: Context,
  key: string,
  label: string,
  rules: ReadonlyArray<Layout.Rule>,
  band?: ReadonlySet<string>,
  orderAxis?: string
): Choice => ({
  key,
  gesture: "move",
  label,
  patch: ruleOps(cx.rec, rules, cx.part.id, band, orderAxis),
  layout: rules
})

/** The direction the scene was drawn in: the author's, else the form's, else top to bottom. */
const directionOf = (rec: Rec, scene: Scene.Scene): string => {
  const layout = rec["layout"]
  const own = Predicate.isObject(layout) ? layout["direction"] : undefined
  if (typeof own === "string") return own
  return Option.match(Array.findFirst(scene.fit.changes, (c) => c.path === "/layout/direction"), {
    onNone: () => "TB",
    onSome: (c) => ("value" in c && typeof c.value === "string" ? c.value : "TB")
  })
}

/** Drawn boxes at the far end of the part's outgoing lines, resolving cross-collection edge target refs. */
const successorBoxes = (cx: Context): Array<Box | undefined> => {
  const out: Array<Box | undefined> = []
  for (const c of Part.keyings(cx.catalog)) {
    const [from, to] = c.ends ?? []
    if (from === undefined || to === undefined) continue
    const refs = Part.refsFrom(cx.catalog, c.key)
    const fromRef = Array.findFirst(refs, (r) => r.end === "from")
    if (Option.exists(fromRef, (r) => !r.to.includes(cx.part.collection))) continue
    const toColls = Option.match(Array.findFirst(refs, (r) => r.end === "to"), {
      onNone: (): ReadonlyArray<string> => [cx.part.collection],
      onSome: (r) => r.to
    })
    for (const e of Part.elementsOf(cx.rec, c.key)) {
      const r = Predicate.isObject(e) ? e : {}
      const targetId = r[to]
      if (r[from] !== cx.part.id || typeof targetId !== "string") continue
      const box = Option.firstSomeOf(
        Array.map(toColls, (k) => Option.fromUndefinedOr(cx.boxes.get(Part.key({ collection: k, id: targetId }))))
      )
      out.push(Option.getOrUndefined(box) ?? cx.boxes.get(Part.key({ collection: cx.part.collection, id: targetId })))
    }
  }
  return out
}

interface Band {
  readonly at: number
  readonly members: Array<Placed>
}

/** The placed parts in bands along the flow: each within 2 px of its band's first. */
const bandsOf = (placed: ReadonlyArray<Placed>, flow: "x" | "y"): ReadonlyArray<Band> => {
  const bands: Array<Band> = []
  for (const s of [...placed].sort((a, b) => boxMid(a.box, flow) - boxMid(b.box, flow))) {
    const pos = boxMid(s.box, flow)
    const last = bands[bands.length - 1]
    if (last !== undefined && Math.abs(pos - last.at) <= 2) last.members.push(s)
    else bands.push({ at: pos, members: [s] })
  }
  return bands
}

/** Where a layered drawing puts its ranks and its places in one: the flow axis, the axis across it, and the sign. */
const axesOf = (dir: string) => {
  const flow: "x" | "y" = dir === "TB" || dir === "BT" ? "y" : "x"
  return { flow, across: flow === "y" ? "x" as const : "y" as const, sign: dir === "BT" || dir === "RL" ? -1 : 1 }
}

/**
 * A layered drawing's moves that the layout meets in place: another place in the part's rank (`Order` across), or a
 * place in a later rank that still comes before every part its lines lead to (`Rank` same, then `Order`). A rank the
 * longest path would not put the part in reflows the drawing, so it is not offered (U-recommended).
 */
const layeredSpecs = <M>(cx: Context, home: Box): Array<Spec<M>> => {
  const { across, flow, sign } = axesOf(directionOf(cx.rec, cx.scene))
  const ownAt = boxMid(home, flow)
  const ends = successorBoxes(cx)
  const later = (b: number) =>
    sign * (b - ownAt) > 2 && Array.every(ends, (e) => e !== undefined && sign * (boxMid(e, flow) - b) > 2)
  const out: Array<Spec<M>> = []
  const byAcross = (xs: ReadonlyArray<Placed>) => [...xs].sort((a, b) => boxMid(a.box, across) - boxMid(b.box, across))
  const addBand = (band: Band, mine: boolean) => {
    const members = byAcross(Array.filter(band.members, (s) => s.j !== cx.i))
    const ids = Array.map(members, (s) => s.id)
    const current = mine ? Array.join(Array.map(byAcross(band.members), (s) => s.id), "\u0000") : ""
    const first = members[0]
    if (!mine && first === undefined) return
    for (let s = 0; s <= members.length; s++) {
      const ord = [...ids.slice(0, s), cx.part.id, ...ids.slice(s)]
      if (mine && Array.join(ord, "\u0000") === current) continue
      const prev = members[s - 1]
      const nxt = members[s]
      const pos = slotPos(prev, nxt, across, 12 + boxSize(home, across) / 2, boxMid(home, across))
      const rules: Array<Layout.Rule> = []
      if (!mine && first !== undefined) rules.push({ _tag: "Rank", targets: [cx.part.id, first.id], rank: "same" })
      if (ord.length > 1) rules.push({ _tag: "Order", targets: ord, axis: "across" })
      const where = slotWhere(cx, prev, nxt)
      const label = mine
        ? `Move ${cx.label} ${where}`
        : `Move ${cx.label} to the rank of ${nameOf(cx.own, first?.j ?? 0)}, ${where}`
      const c = flow === "y" ? { x: pos, y: band.at } : { x: band.at, y: pos }
      const key = `move:${band.at.toFixed(1)}:${s}`
      out.push(fixed(moveChoice(cx, key, label, rules, new Set(ord), "across"), grabAt(cx, home, c)))
    }
  }
  for (const band of bandsOf(cx.placed, flow)) {
    const mine = Array.some(band.members, (s) => s.j === cx.i)
    if (mine || later(band.at)) addBand(band, mine)
  }
  return out
}

/**
 * A sequence engine's moves (the rail, a tree's siblings): another place in reading order, an `Order` rule. On a
 * grid each place is a cell, and the part lands in the cell that place holds now.
 */
const sequenceSpecs = <M>(cx: Context, home: Box, cells: boolean): Array<Spec<M>> => {
  const seq = [...cx.placed].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const others = Array.filter(seq, (s) => s.j !== cx.i)
  const ids = Array.map(others, (s) => s.id)
  const holds = Array.findFirstIndex(seq, (s) => s.j === cx.i)
  const out: Array<Spec<M>> = []
  for (let s = 0; s <= others.length && others.length > 0; s++) {
    const prev = others[s - 1]
    const nxt = others[s]
    const cell = seq[s]
    const ref = nxt ?? prev
    if (Option.contains(holds, s) || ref === undefined) continue
    const ord = [...ids.slice(0, s), cx.part.id, ...ids.slice(s)]
    const y = slotPos(prev, nxt, "y", 12 + home.height / 2, 0)
    const c = cells && cell !== undefined ? center(cell.box) : { x: ref.box.x + home.width / 2, y }
    const rules: Array<Layout.Rule> = [{ _tag: "Order", targets: ord, axis: "flow" }]
    const label = `Move ${cx.label} ${slotWhere(cx, prev, nxt)}`
    out.push(fixed(moveChoice(cx, `move:seq:${s}`, label, rules, new Set(ord), "flow"), grabAt(cx, home, c)))
  }
  return out
}

/**
 * A free engine moves the part anywhere: a pin, which it meets exactly. The pin is in the frame the `Pin` rule reads,
 * the engine's, whose 0, 0 the scene names `origin` (a drawing that names none is read in its own frame), so the
 * guess is exact while a candidate's drawing keeps the scene's frame (no mark of it past the margin shifts it).
 */
const pinSpec = <M>(cx: Context, home: Box): Spec<M> => {
  const c0 = center(home)
  const o = cx.scene.points["origin"] ?? { x: 0, y: 0 }
  return Drag.vary<M, Choice>({
    params: [c0.x - o.x, c0.y - o.y],
    action: ([x = 0, y = 0]) => {
      const rule: Layout.Rule = { _tag: "Pin", part: cx.part.id, x: Number.round(x, 1), y: Number.round(y, 1) }
      return moveChoice(cx, `move:pin:${rule.x}:${rule.y}`, `Move ${cx.label} to ${rule.x}, ${rule.y}`, [rule])
    },
    constraints: [([x = 0]) => home.width / 2 - x, ([, y = 0]) => home.height / 2 - y],
    guess: ([x = 0, y = 0]) => grabAt(cx, home, { x: x + o.x, y: y + o.y })
  })
}

/** A part's moves: a free engine's pin, or the places the engine that drew the scene keeps; none for a line's end. */
export interface Moves<M> {
  readonly free: Spec<M> | undefined
  readonly places: ReadonlyArray<Spec<M>>
}

export const moveSpecs = <M>(cx: Context, engines: ReadonlyArray<Layout.Engine>): Moves<M> => {
  const home = cx.home
  if (cx.own.info.role !== "node" || home === undefined || cx.grab._tag === "End") {
    return { free: undefined, places: [] }
  }
  const eng = cx.scene.engine
  if (eng === "manual") return { free: pinSpec<M>(cx, home), places: [] }
  if (eng === "layered") return { free: undefined, places: layeredSpecs<M>(cx, home) }
  const honors = Option.match(Array.findFirst(engines, (e) => e.name === eng), {
    onNone: (): ReadonlyArray<string> => [],
    onSome: (e) => e.honors
  })
  const sequence = eng === "grid" || (!honors.includes("Pin") && honors.includes("Order"))
  return { free: undefined, places: sequence ? sequenceSpecs<M>(cx, home, eng === "grid") : [] }
}
