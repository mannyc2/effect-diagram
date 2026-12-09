/**
 * The catalog's moves: only what the engine that drew the scene meets. On a layered drawing, the places it keeps in
 * place (U-recommended: another place in the part's rank, or a later rank before any of its lines' far ends); a free
 * engine's pin; a sequence engine's places in reading order; a grid's cells. Each writes layout rules into the model,
 * never touching a bystander's. Plain.
 */
import * as Predicate from "effect/Predicate"
import type * as Layout from "../../../Layout.ts"
import * as Part from "../../../Part.ts"
import * as Patch from "../../../Patch.ts"
import type * as Scene from "../../../Scene.ts"
import type { Choice, Draggable } from "../dragTypes.ts"
import type { Node, VaryNode } from "../nodes.ts"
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

const isStrings = (u: unknown): u is ReadonlyArray<string> => Array.isArray(u) && u.every(Predicate.isString)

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
  const values = rules.map(Patch.toJson)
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
      (targets.includes(part) || (band !== undefined && targets.length > 0 && targets.every((t) => band.has(t))))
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
  const change = scene.fit.changes.find((c) => c.path === "/layout/direction")
  return change !== undefined && "value" in change && typeof change.value === "string" ? change.value : "TB"
}

/** Drawn boxes at the far end of the part's outgoing lines, resolving cross-collection edge target refs. */
const successorBoxes = (cx: Context): Array<Box | undefined> => {
  const out: Array<Box | undefined> = []
  for (const c of Part.keyings(cx.catalog)) {
    const [from, to] = c.ends ?? []
    if (from === undefined || to === undefined) continue
    const fromRef = cx.catalog.refs.find((r) => r.from === c.key && r.end === "from")
    if (fromRef !== undefined && !fromRef.to.includes(cx.part.collection)) continue
    const toColls = cx.catalog.refs.find((r) => r.from === c.key && r.end === "to")?.to ?? [cx.part.collection]
    for (const e of Part.elementsOf(cx.rec, c.key)) {
      const r = Predicate.isObject(e) ? e : {}
      const targetId = r[to]
      if (r[from] !== cx.part.id || typeof targetId !== "string") continue
      let box: Box | undefined
      for (const collKey of toColls) {
        box = cx.boxes.get(`${collKey}/${targetId}`)
        if (box !== undefined) break
      }
      out.push(box ?? cx.boxes.get(`${cx.part.collection}/${targetId}`))
    }
  }
  return out
}

const bandsOf = (placed: ReadonlyArray<Placed>, flow: "x" | "y") => {
  const bands: Array<{ readonly at: number; readonly members: Array<Placed> }> = []
  for (const s of [...placed].sort((a, b) => boxMid(a.box, flow) - boxMid(b.box, flow))) {
    const [pos, last] = [boxMid(s.box, flow), bands[bands.length - 1]]
    if (last !== undefined && Math.abs(pos - last.at) <= 2) last.members.push(s)
    else bands.push({ at: pos, members: [s] })
  }
  return bands
}

/**
 * A layered drawing's moves that the layout meets in place: another place in the part's rank (`Order` across), or a
 * place in a later rank that still comes before every part its lines lead to (`Rank` same, then `Order`). A rank the
 * longest path would not put the part in reflows the drawing, so it is not offered (U-recommended).
 */
const layeredNodes = <M>(cx: Context, home: Box): Array<Node<M>> => {
  const dir = directionOf(cx.rec, cx.scene)
  const flow: "x" | "y" = dir === "TB" || dir === "BT" ? "y" : "x"
  const across: "x" | "y" = flow === "y" ? "x" : "y"
  const sign = dir === "BT" || dir === "RL" ? -1 : 1
  const ownAt = boxMid(home, flow)
  const ends = successorBoxes(cx)
  const later = (b: number) =>
    sign * (b - ownAt) > 2 && ends.every((e) => e !== undefined && sign * (boxMid(e, flow) - b) > 2)
  const out: Array<Node<M>> = []
  const byAcross = (xs: ReadonlyArray<Placed>) => [...xs].sort((a, b) => boxMid(a.box, across) - boxMid(b.box, across))
  const addBand = (band: { readonly at: number; readonly members: Array<Placed> }, mine: boolean) => {
    const members = byAcross(band.members.filter((s) => s.j !== cx.i))
    const ids = members.map((s) => s.id)
    const current = mine ? byAcross(band.members).map((s) => s.id).join("\u0000") : ""
    const first = members[0]
    if (!mine && first === undefined) return
    for (let s = 0; s <= members.length; s++) {
      const ord = [...ids.slice(0, s), cx.part.id, ...ids.slice(s)]
      if (mine && ord.join("\u0000") === current) continue
      const [prev, nxt] = [members[s - 1], members[s]]
      const pos = slotPos(prev, nxt, across, 12 + boxSize(home, across) / 2, boxMid(home, across))
      const rules: Array<Layout.Rule> = []
      if (!mine && first !== undefined) rules.push({ _tag: "Rank", targets: [cx.part.id, first.id], rank: "same" })
      if (ord.length > 1) rules.push({ _tag: "Order", targets: ord, axis: "across" })
      const where = slotWhere(cx, prev, nxt)
      const label = mine
        ? `Move ${cx.label} ${where}`
        : `Move ${cx.label} to the rank of ${nameOf(cx.own, first?.j ?? 0)}, ${where}`
      const c = flow === "y" ? { x: pos, y: band.at } : { x: band.at, y: pos }
      out.push(
        fixed(
          moveChoice(cx, `move:${band.at.toFixed(1)}:${s}`, label, rules, new Set(ord), "across"),
          grabAt(cx, home, c)
        )
      )
    }
  }
  for (const band of bandsOf(cx.placed, flow)) {
    const mine = band.members.some((s) => s.j === cx.i)
    if (mine || later(band.at)) addBand(band, mine)
  }
  return out
}

/**
 * A sequence engine's moves (the rail, a tree's siblings): another place in reading order, an `Order` rule. On a
 * grid each place is a cell, and the part lands in the cell that place holds now.
 */
const sequenceNodes = <M>(cx: Context, home: Box, cells: boolean): Array<Node<M>> => {
  const seq = [...cx.placed].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const others = seq.filter((s) => s.j !== cx.i)
  const ids = others.map((s) => s.id)
  const holds = seq.findIndex((s) => s.j === cx.i)
  const out: Array<Node<M>> = []
  for (let s = 0; s <= others.length && others.length > 0; s++) {
    const [prev, nxt, cell] = [others[s - 1], others[s], seq[s]]
    const ref = nxt ?? prev
    if (s === holds || ref === undefined) continue
    const ord = [...ids.slice(0, s), cx.part.id, ...ids.slice(s)]
    const y = slotPos(prev, nxt, "y", 12 + home.height / 2, 0)
    const c = cells && cell !== undefined ? center(cell.box) : { x: ref.box.x + home.width / 2, y }
    const rules: Array<Layout.Rule> = [{ _tag: "Order", targets: ord, axis: "flow" }]
    out.push(
      fixed(
        moveChoice(cx, `move:seq:${s}`, `Move ${cx.label} ${slotWhere(cx, prev, nxt)}`, rules, new Set(ord), "flow"),
        grabAt(cx, home, c)
      )
    )
  }
  return out
}

/** A free engine moves the part anywhere: a pin it meets exactly, so the guess is exact up to the drawing's offset. */
const pinNode = (cx: Context, home: Box): VaryNode => {
  const c0 = center(home)
  return {
    _tag: "Vary",
    params: [c0.x, c0.y],
    state: ([x = 0, y = 0]) => {
      const rule: Layout.Rule = {
        _tag: "Pin",
        part: cx.part.id,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10
      }
      return moveChoice(cx, `move:pin:${rule.x}:${rule.y}`, `Move ${cx.label} to ${rule.x}, ${rule.y}`, [rule])
    },
    constraint: ([x = 0, y = 0]) => [home.width / 2 - x, home.height / 2 - y],
    guess: ([x = 0, y = 0]) => grabAt(cx, home, { x, y })
  }
}

export const moveNodes = <M>(cx: Context, diagram: Draggable<M>): VaryNode | Array<Node<M>> => {
  const home = cx.home
  if (cx.own.info.role !== "node" || home === undefined || cx.grab._tag === "End") return []
  const eng = cx.scene.engine
  if (eng === "manual") return pinNode(cx, home)
  if (eng === "layered") return layeredNodes<M>(cx, home)
  const honors = diagram.engines.find((e) => e.name === eng)?.honors ?? []
  return eng === "grid" || (!honors.includes("Pin") && honors.includes("Order"))
    ? sequenceNodes<M>(cx, home, eng === "grid")
    : []
}
