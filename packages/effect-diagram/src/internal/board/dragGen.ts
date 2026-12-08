/**
 * The catalog's drags as specs (s1's generator, on the algebra): every state is a `fixed` with a guess read from the
 * scene on screen in one pass, or a `vary`. A move offers only what the engine that drew the scene meets: on a
 * layered drawing the places it keeps in place (U-recommended: another place in the part's rank, or a later rank
 * before any of its lines' far ends), a free engine's pin, a sequence engine's places in reading order, a grid's
 * cells. Plain.
 */
import type * as Layout from "../../Layout.ts"
import type * as Part from "../../Part.ts"
import type * as Scene from "../../Scene.ts"
import * as Keys from "../model/keys.ts"
import * as Plain from "../model/patch.ts"
import * as Outlines from "../scene/outline.ts"
import * as Core from "./drag.ts"
import type { Choice, Generated, Spec } from "./dragTypes.ts"

type Box = Scene.Box
type Point = Scene.Point
type Rec = Keys.Rec
type Node<M> = Core.Node<M>

interface Coll {
  readonly info: Part.Collection
  readonly elements: ReadonlyArray<unknown>
  readonly keys: ReadonlyArray<string>
  readonly index: ReadonlyMap<string, number>
}

interface Placed {
  readonly j: number
  readonly id: string
  readonly box: Box
}

/** What every gesture reads: the model, the scene's boxes and the grabbed part, in one pass. */
interface Context {
  readonly catalog: Part.Catalog
  readonly rec: Rec
  readonly scene: Scene.Scene
  readonly part: Part.Ref
  readonly grab: Core.Grab
  readonly boxes: ReadonlyMap<string, Box>
  readonly coll: (key: string) => Coll | undefined
  readonly own: Coll
  readonly i: number
  readonly element: Rec
  readonly label: string
  readonly home: Box | undefined
  /** The part's siblings (sharing its parent) that the scene draws, the part among them. */
  readonly placed: ReadonlyArray<Placed>
}

const fixed = <M>(state: Choice, guess?: Point): Node<M> => ({ _tag: "Fixed", state, guess })
const closest = <M>(nodes: ReadonlyArray<Node<M>>): Node<M> => ({ _tag: "Closest", nodes, stickiness: 8 })
const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const boxSize = (b: Box, axis: "x" | "y") => (axis === "x" ? b.width : b.height)
const boxMid = (b: Box, axis: "x" | "y") => b[axis] + boxSize(b, axis) / 2
const nameOf = (c: Coll, j: number): string => {
  const e = c.elements[j]
  const v = c.info.label !== undefined && Keys.isRec(e) ? e[c.info.label] : undefined
  return typeof v === "string" && v !== "" ? v : (c.keys[j] ?? "")
}
const slotPos = (prev: Placed | undefined, nxt: Placed | undefined, axis: "x" | "y", pad: number, fallback: number) =>
  prev === undefined
    ? (nxt === undefined ? fallback : nxt.box[axis] - pad)
    : nxt === undefined
    ? prev.box[axis] + boxSize(prev.box, axis) + pad
    : (prev.box[axis] + boxSize(prev.box, axis) + nxt.box[axis]) / 2
const slotWhere = (cx: Context, prev: Placed | undefined, nxt: Placed | undefined): string =>
  nxt !== undefined
    ? `before ${nameOf(cx.own, nxt.j)}`
    : prev !== undefined
    ? `after ${nameOf(cx.own, prev.j)}`
    : "alone"
const at = (cx: Context, field: string) => Keys.pointer([cx.part.collection, cx.part.id, field])
/** The grabbed point when the part's box is centred on `c`. */
const grabAt = (cx: Context, home: Box, c: Point): Point =>
  cx.grab._tag === "Body"
    ? { x: c.x + (cx.grab.u - 0.5) * home.width, y: c.y + (cx.grab.v - 0.5) * home.height }
    : c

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
): Plain.Patch => {
  const values = rules.map(Keys.toJson)
  const layout = rec["layout"]
  if (!Keys.isRec(layout)) return [{ op: "add", path: "/layout", value: { rules: values } }]
  const existing = layout["rules"]
  if (!Array.isArray(existing)) return [{ op: "add", path: "/layout/rules", value: values }]
  const ops: Array<Plain.Operation> = []
  for (let i = existing.length - 1; i >= 0; i--) {
    const r: unknown = existing[i]
    if (!Keys.isRec(r)) continue
    const targets = r["targets"]
    const pinned = r["_tag"] === "Pin" && r["part"] === part
    const ranked = r["_tag"] === "Rank" && Keys.isStrings(targets) && targets.includes(part)
    const ordered = r["_tag"] === "Order" && Keys.isStrings(targets) &&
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

/** Into: a parent reference takes each part of its collections (never the part itself or what it holds), or none. */
const intoNodes = <M>(cx: Context): Array<Node<M>> => {
  const out: Array<Node<M>> = []
  for (const r of cx.catalog.refs) {
    const field = r.at[0]
    if (
      r.from !== cx.part.collection || !r.parent || r.at.length !== 1 || field === undefined ||
      cx.grab._tag === "End"
    ) continue
    const current = cx.element[field]
    const held = new Set<string>([cx.part.id])
    for (let grew = r.to.includes(cx.part.collection); grew;) {
      grew = false
      cx.own.elements.forEach((e, j) => {
        const v = Keys.isRec(e) ? e[field] : undefined
        const k = cx.own.keys[j]
        if (typeof v !== "string" || k === undefined || !held.has(v) || held.has(k)) return
        held.add(k)
        grew = true
      })
    }
    for (const t of r.to) {
      const target = cx.coll(t)
      target?.keys.forEach((k, j) => {
        if (k === current || (t === cx.part.collection && held.has(k))) return
        const box = cx.boxes.get(`${t}/${k}`)
        const patch: Plain.Patch = [{ op: current === undefined ? "add" : "replace", path: at(cx, field), value: k }]
        const label = `Move ${cx.label} into ${nameOf(target, j)}`
        out.push(
          fixed({ key: `into:${field}:${t}/${k}`, gesture: "into", label, patch, layout: [] }, box && center(box))
        )
      })
    }
    if (!r.optional || typeof current !== "string") continue
    const parent = r.to.flatMap((t) => {
      const c = cx.coll(t)
      const j = c?.index.get(current)
      return c === undefined || j === undefined ? [] : [{ t, c, j }]
    })[0]
    const box = parent === undefined ? undefined : cx.boxes.get(`${parent.t}/${current}`)
    const label = `Move ${cx.label} out of ${parent === undefined ? current : nameOf(parent.c, parent.j)}`
    const guess = box === undefined || cx.home === undefined
      ? undefined
      : { x: center(cx.home).x, y: box.y + box.height + cx.home.height / 2 + 16 }
    out.push(
      fixed({
        key: `into:${field}:-`,
        gesture: "into",
        label,
        patch: [{ op: "remove", path: at(cx, field) }],
        layout: []
      }, guess)
    )
  }
  return out
}

/** Resolves an array element patch token safely even when collection elements carry numeric IDs like `"0"` or `"1"`. */
const safeIndexToken = (keys: ReadonlyArray<string>, index: number): string | number | undefined => {
  if (index >= keys.length) return "-"
  const text = String(index)
  if (!keys.includes(text) || keys.indexOf(text) === index) return index
  const own = keys[index]
  return own !== undefined && keys.indexOf(own) === index ? own : undefined
}

/** Order: an ordered collection puts the part before each sibling, or after the last. */
const orderNodes = <M>(cx: Context): Array<Node<M>> => {
  const siblings = cx.placed
  if (!cx.own.info.order || siblings.length < 2 || cx.grab._tag === "End") return []
  const spread = (axis: "x" | "y") => {
    const v = siblings.map((s) => boxMid(s.box, axis))
    return Math.max(...v) - Math.min(...v)
  }
  const along: "x" | "y" = spread("x") >= spread("y") ? "x" : "y"
  const others = siblings.filter((s) => s.j !== cx.i).sort((a, b) => a.box[along] - b.box[along])
  const afterKeys = cx.own.keys.filter((_, k) => k !== cx.i)
  const removeTok = safeIndexToken(cx.own.keys, cx.i)
  const out: Array<Node<M>> = []
  for (let s = 0; s <= others.length; s++) {
    const [after, before] = [others[s - 1], others[s]]
    const ref = before ?? after
    if (ref === undefined) continue
    const to = before !== undefined ? (before.j > cx.i ? before.j - 1 : before.j) : ref.j > cx.i ? ref.j : ref.j + 1
    if (to === cx.i) continue
    const [pos, c] = [slotPos(after, before, along, 8, 0), center(ref.box)]
    const addTok = safeIndexToken(afterKeys, to)
    let patch: Plain.Patch
    if (removeTok !== undefined && addTok !== undefined) {
      patch = [
        { op: "remove", path: Keys.pointer([cx.part.collection, removeTok]) },
        { op: "add", path: Keys.pointer([cx.part.collection, addTok]), value: Keys.toJson(cx.own.elements[cx.i]) }
      ]
    } else {
      const reordered = cx.own.elements.filter((_, k) => k !== cx.i)
      reordered.splice(to, 0, cx.own.elements[cx.i])
      patch = [{ op: "replace", path: Keys.pointer([cx.part.collection]), value: Keys.toJson(reordered) }]
    }
    const label = `Put ${cx.label} ${slotWhere(cx, after, before)}`
    out.push(
      fixed(
        { key: `order:${s}`, gesture: "order", label, patch, layout: [] },
        along === "x" ? { x: pos, y: c.y } : { x: c.x, y: pos }
      )
    )
  }
  return out
}

/**
 * End: the grabbed end of a line goes to each other part its reference may name, but where the line would only
 * repeat one already drawn (the same ends, words and look). Such a line is legal, as Mermaid's `A --> B` twice is,
 * and drawn bowed apart; a drag that makes one adds nothing a reader sees but a second copy.
 */
const endNodes = <M>(cx: Context): Array<Node<M>> => {
  if (cx.grab._tag !== "End") return []
  const out: Array<Node<M>> = []
  const [id, el] = [cx.own.info.id, cx.element]
  for (const r of cx.catalog.refs) {
    const field = r.at[0]
    if (r.from !== cx.part.collection || r.end !== cx.grab.end || r.at.length !== 1 || !field) continue
    const other = cx.catalog.refs.find((q) => q.from === r.from && q.end && q.end !== r.end)?.at[0]
    const strip = (x: Rec) => ({ ...x, [id]: undefined, [field]: undefined })
    const [base, taken] = [strip(el), new Set<unknown>([el[field]])]
    cx.own.elements.forEach((x, j) => {
      if (j !== cx.i && Keys.isRec(x) && (!other || x[other] === el[other]) && Keys.same(strip(x), base)) {
        taken.add(x[field])
      }
    })
    for (const t of r.to) {
      const target = cx.coll(t)
      target?.keys.forEach((k, j) => {
        if (taken.has(k)) return
        const [box, label] = [cx.boxes.get(`${t}/${k}`), `Connect ${cx.label} ${r.end} ${nameOf(target, j)}`]
        const patch: Plain.Patch = [{ op: "replace", path: at(cx, field), value: k }]
        out.push(fixed({ key: `end:${field}:${t}/${k}`, gesture: "end", label, patch, layout: [] }, box && center(box)))
      })
    }
  }
  return out
}

/** The direction the scene was drawn in: the author's, else the form's, else top to bottom. */
const directionOf = (rec: Rec, scene: Scene.Scene): string => {
  const layout = rec["layout"]
  const own = Keys.isRec(layout) ? layout["direction"] : undefined
  if (typeof own === "string") return own
  const change = scene.fit.changes.find((c) => c.path === "/layout/direction")
  return change !== undefined && "value" in change && typeof change.value === "string" ? change.value : "TB"
}

/** Drawn boxes at the far end of the part's outgoing lines, resolving cross-collection edge target refs. */
const successorBoxes = (cx: Context): Array<Box | undefined> => {
  const out: Array<Box | undefined> = []
  for (const c of Keys.collsOf(cx.catalog)) {
    const [from, to] = c.ends ?? []
    if (from === undefined || to === undefined) continue
    const fromRef = cx.catalog.refs.find((r) => r.from === c.key && r.end === "from")
    if (fromRef !== undefined && !fromRef.to.includes(cx.part.collection)) continue
    const toColls = cx.catalog.refs.find((r) => r.from === c.key && r.end === "to")?.to ?? [cx.part.collection]
    for (const e of Keys.elementsOf(cx.rec, c.key)) {
      const r = Keys.isRec(e) ? e : {}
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
const pinNode = (cx: Context, home: Box): Core.VaryNode => {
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

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
export const roundAt = (v: number, prec: number): number => Math.abs(v) < 1e15 / prec ? Math.round(v * prec) / prec : v

export interface ValueAxis {
  readonly path: string
  readonly value: number
  readonly step: number
  readonly min?: number | undefined
  readonly max?: number | undefined
}

const valueVary = (
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  prec: number,
  renderPrec?: number
): Core.VaryNode => ({
  _tag: "Vary",
  params: axes.map((a) => a.value),
  state: (params) => {
    const values = axes.map((a, k) => {
      const raw = params[k]
      const bounded = clamp(
        raw !== undefined && Number.isFinite(raw) ? raw : a.value,
        a.min ?? -Infinity,
        a.max ?? Infinity
      )
      return renderPrec !== undefined ? roundAt(bounded, renderPrec) : bounded
    })
    const shown = values.map((v) => roundAt(v, prec))
    const patch: Plain.Patch = axes.map((a, k) => ({ op: "replace", path: a.path, value: values[k] ?? a.value }))
    return { key: `value:${shown.join(",")}`, gesture: "value", label: label(shown), patch, layout: [] }
  },
  ...(axes.some((a) => a.min !== undefined || a.max !== undefined)
    ? {
      constraint: (params) =>
        axes.flatMap((a, k) => {
          const v = params[k] ?? a.value
          return [...(a.min !== undefined ? [a.min - v] : []), ...(a.max !== undefined ? [v - a.max] : [])]
        })
    }
    : {}),
  step: axes.map((a) => a.step)
})

/** Shared value-drag spec: renders exact (or `fine`-rounded) values for accurate slopes, rounds to `precision` on drop. */
export const valueSpec = <M>(
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
): Spec<M> => {
  const prec = options?.precision ?? 100
  return Core.make<M>({
    _tag: "OnDrop",
    node: valueVary(axes, label, prec, options?.fine),
    f: (choice) => ({
      ...choice,
      patch: choice.patch.map((op) =>
        "value" in op && typeof op.value === "number" ? { ...op, value: roundAt(op.value, prec) } : op
      )
    })
  })
}

/** One or two values along the type's scale (`"value"`, `"values/0"`, or `["x", "y"]`): a vary with no guess. */
const valueNode = (cx: Context): Core.VaryNode | undefined => {
  const spec = cx.own.info.value
  if (spec === undefined || cx.grab._tag === "End") return undefined
  const axes: Array<ValueAxis> = []
  for (const s of typeof spec === "string" ? [spec] : spec) {
    const segs: Keys.Path = s.split("/").map((t) => (Keys.isIndex(t) ? Number(t) : t))
    const v0 = Keys.valueAt(cx.element, segs)
    if (typeof v0 !== "number" || !Number.isFinite(v0)) return undefined
    axes.push({
      path: Keys.pointer([cx.part.collection, cx.part.id, ...segs]),
      value: v0,
      step: Math.max(1, Math.abs(v0) / 10)
    })
  }
  return valueVary(axes, (shown) => `Set ${cx.label} to ${shown.join(", ")}`, 100, 100)
}

const drawnBoxes = /*#__PURE__*/ new WeakMap<Scene.Scene, ReadonlyMap<string, Box>>()

/** Each part's main mark box, one pass per scene: the board's walk of the keys and each drag on it share it. */
const boxesOf = (scene: Scene.Scene): ReadonlyMap<string, Box> => {
  const known = drawnBoxes.get(scene)
  if (known !== undefined) return known
  const boxes = new Map<string, Box>()
  for (const [p, m] of Core.mainMarks(scene)) boxes.set(p, Outlines.bounds([m]))
  drawnBoxes.set(scene, boxes)
  return boxes
}

const contextOf = (
  catalog: Part.Catalog,
  model: unknown,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Core.Grab
): Context | undefined => {
  const rec: Rec = Keys.isRec(model) ? model : {}
  const colls = Keys.collsOf(catalog)
  const cache = new Map<string, Coll>()
  const coll = (key: string): Coll | undefined => {
    const known = cache.get(key)
    if (known !== undefined) return known
    const info = catalog.collections.find((c) => c.key === key)
    const shape = colls.find((c) => c.key === key)
    const elements = rec[key]
    if (info === undefined || shape === undefined || !Array.isArray(elements)) return undefined
    const keys = Keys.keysOf(elements, shape)
    // First-wins duplicate keys (matching `Keys.indexOf`).
    const index = new Map<string, number>()
    keys.forEach((k, idx) => {
      if (!index.has(k)) index.set(k, idx)
    })
    const c: Coll = { info, elements, keys, index }
    cache.set(key, c)
    return c
  }
  const own = coll(part.collection)
  const i = own?.index.get(part.id)
  if (own === undefined || i === undefined) return undefined
  const boxes = boxesOf(scene)
  const e = own.elements[i]
  const element: Rec = Keys.isRec(e) ? e : {}
  const parentRef = catalog.refs.find((r) => r.from === part.collection && r.parent && r.at.length === 1)?.at[0]
  const parentOf = (x: unknown) => (parentRef !== undefined && Keys.isRec(x) ? x[parentRef] : undefined)
  const placed: Array<Placed> = []
  own.elements.forEach((x, j) => {
    const id = own.keys[j]
    const box = id === undefined ? undefined : boxes.get(`${part.collection}/${id}`)
    if (id !== undefined && box !== undefined && parentOf(x) === parentOf(e)) placed.push({ j, id, box })
  })
  const home = boxes.get(`${part.collection}/${part.id}`)
  return { catalog, rec, scene, part, grab, boxes, coll, own, i, element, label: nameOf(own, i), home, placed }
}

/** What generating a part's drags reads of its type: the catalog, and the engines, for the moves a layout meets. */
interface Source {
  readonly catalog: Part.Catalog
  readonly engines: ReadonlyArray<Layout.Engine>
}

const moveNodes = <M>(cx: Context, diagram: Source): Core.VaryNode | Array<Node<M>> => {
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

export const generate = <M>(
  diagram: Source,
  model: M,
  scene: Scene.Scene,
  part: Part.Ref,
  grab: Core.Grab
): Generated<M> => {
  const stay = fixed<M>({ key: "stay", gesture: "custom", label: "Put it back", patch: [], layout: [] })
  const cx = contextOf(diagram.catalog, model, scene, part, grab)
  if (cx === undefined) {
    const s = Core.make(stay)
    return { stay: s, into: undefined, order: undefined, move: undefined, value: undefined, end: undefined, all: s }
  }
  const moved = moveNodes<M>(cx, diagram)
  const free = Array.isArray(moved) ? undefined : moved
  const moves = Array.isArray(moved) ? moved : []
  const into = intoNodes<M>(cx)
  const order = orderNodes<M>(cx)
  const end = endNodes<M>(cx)
  const value = valueNode(cx)
  const some = (nodes: ReadonlyArray<Node<M>>) => (nodes.length === 0 ? undefined : Core.make(closest(nodes)))
  const discrete = [...into, ...order, ...moves, ...end]
  // One flat closest over every discrete state, so its stickiness is the only boundary between two of them; past
  // 48 px from all of them the part floats where it was, or moves freely (a pin, a value).
  const background: Node<M> = free ?? value ?? { _tag: "Floating", node: stay }
  const near: Node<M> = { _tag: "Floating", node: closest([stay, ...discrete]) }
  const all: Node<M> = discrete.length === 0 && background._tag === "Vary"
    ? background
    : { _tag: "WhenFar", node: near, background, gap: 48 }
  return {
    stay: Core.make(stay),
    into: some(into),
    order: some(order),
    move: free === undefined ? some(moves) : Core.make(free),
    value: value === undefined ? undefined : Core.make(value),
    end: some(end),
    all: Core.make(all)
  }
}

/** Whether a collection's parts have ends a drag can move (a line's `from` and `to`). */
export const hasEnds = (catalog: Part.Catalog, collection: string): boolean =>
  catalog.refs.some((r) => r.from === collection && r.end !== undefined)

/** The plain check a Schema-free drawable has: the patch applies. */
export const applies = <M>(diagram: Source): Core.Check<M> => (model, patch) => {
  const r = Plain.apply(Keys.collsOf(diagram.catalog), model, patch)
  return "doc" in r && isLike(model, r.doc) ? { next: r.doc } : undefined
}

/** A patched document has its model's shape: a record for a record. */
const isLike = <M>(model: M, doc: unknown): doc is M => Keys.isRec(doc) === Keys.isRec(model)
