/**
 * The catalog's gestures that edit the model's own fields: into a parent (each part a parent reference may name, or
 * out of it), a place in an ordered collection, a line's end moved to another part. Each state is a `fixed` with its
 * guess. Moved from v1's drag (B7). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Drag from "@effect-diagram/drag/Drag"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Choice } from "./catalogTypes.ts"
import { at, boxMid, center, type Context, fixed, nameOf, type Rec, slotPos, slotWhere } from "./context.ts"

type Spec<M> = Drag.Spec<M, Choice>

/** The part and every part it holds, by a parent reference within its own collection. */
const heldBy = (cx: Context, field: string, inOwn: boolean): ReadonlySet<string> => {
  const held = new Set<string>([cx.part.id])
  for (let grew = inOwn; grew;) {
    grew = false
    Array.forEach(cx.own.elements, (e, j) => {
      const v = Predicate.isObject(e) ? e[field] : undefined
      const k = cx.own.keys[j]
      if (typeof v !== "string" || k === undefined || !held.has(v) || held.has(k)) return
      held.add(k)
      grew = true
    })
  }
  return held
}

/** Out of the parent a part sits in: its parent field removed, guessed just under the parent's box. */
const outOf = <M>(cx: Context, field: string, to: ReadonlyArray<string>, current: string): Spec<M> => {
  const parent = Array.flatMap(to, (t) => {
    const c = cx.coll(t)
    const j = c?.index.get(current)
    return c === undefined || j === undefined ? [] : [{ t, c, j }]
  })[0]
  const box = parent === undefined ? undefined : cx.boxes.get(`${parent.t}/${current}`)
  const label = `Move ${cx.label} out of ${parent === undefined ? current : nameOf(parent.c, parent.j)}`
  const guess = box === undefined || cx.home === undefined
    ? undefined
    : { x: center(cx.home).x, y: box.y + box.height + cx.home.height / 2 + 16 }
  return fixed({
    key: `into:${field}:-`,
    gesture: "into",
    label,
    patch: [{ op: "remove", path: at(cx, field) }],
    layout: []
  }, guess)
}

/** Into: a parent reference takes each part of its collections (never the part itself or what it holds), or none. */
export const intoSpecs = <M>(cx: Context): Array<Spec<M>> => {
  const out: Array<Spec<M>> = []
  for (const r of cx.catalog.refs) {
    const field = r.at[0]
    if (
      r.from !== cx.part.collection || !r.parent || r.at.length !== 1 || field === undefined ||
      cx.grab._tag === "End"
    ) continue
    const current = cx.element[field]
    const held = heldBy(cx, field, r.to.includes(cx.part.collection))
    for (const t of r.to) {
      const target = cx.coll(t)
      if (target === undefined) continue
      Array.forEach(target.keys, (k, j) => {
        if (k === current || (t === cx.part.collection && held.has(k))) return
        const box = cx.boxes.get(`${t}/${k}`)
        const patch: Patch.Patch = [{ op: current === undefined ? "add" : "replace", path: at(cx, field), value: k }]
        const label = `Move ${cx.label} into ${nameOf(target, j)}`
        out.push(
          fixed({ key: `into:${field}:${t}/${k}`, gesture: "into", label, patch, layout: [] }, box && center(box))
        )
      })
    }
    if (r.optional && typeof current === "string") out.push(outOf(cx, field, r.to, current))
  }
  return out
}

/** Resolves an array element patch token safely even when collection elements carry numeric IDs like `"0"` or `"1"`. */
const safeIndexToken = (keys: ReadonlyArray<string>, index: number): string | number | undefined => {
  if (index >= keys.length) return "-"
  const text = `${index}`
  if (!keys.includes(text) || keys.indexOf(text) === index) return index
  const own = keys[index]
  return own !== undefined && keys.indexOf(own) === index ? own : undefined
}

/** The part taken out of its collection and put back at `to`: by index tokens where they are safe, else whole. */
const reorder = (cx: Context, to: number): Patch.Patch => {
  const removeTok = safeIndexToken(cx.own.keys, cx.i)
  const addTok = safeIndexToken(Array.filter(cx.own.keys, (_, k) => k !== cx.i), to)
  if (removeTok !== undefined && addTok !== undefined) {
    return [
      { op: "remove", path: Part.pointer([cx.part.collection, removeTok]) },
      { op: "add", path: Part.pointer([cx.part.collection, addTok]), value: Patch.toJson(cx.own.elements[cx.i]) }
    ]
  }
  const reordered = Array.filter(cx.own.elements, (_, k) => k !== cx.i)
  reordered.splice(to, 0, cx.own.elements[cx.i])
  return [{ op: "replace", path: Part.pointer([cx.part.collection]), value: Patch.toJson(reordered) }]
}

/** Order: an ordered collection puts the part before each sibling, or after the last. */
export const orderSpecs = <M>(cx: Context): Array<Spec<M>> => {
  const siblings = cx.placed
  if (!cx.own.info.order || siblings.length < 2 || cx.grab._tag === "End") return []
  const spread = (axis: "x" | "y") => {
    const v = Array.map(siblings, (s) => boxMid(s.box, axis))
    return Number.ReducerMax.combineAll(v) - Number.ReducerMin.combineAll(v)
  }
  const along: "x" | "y" = spread("x") >= spread("y") ? "x" : "y"
  const others = Array.filter(siblings, (s) => s.j !== cx.i).sort((a, b) => a.box[along] - b.box[along])
  const out: Array<Spec<M>> = []
  for (let s = 0; s <= others.length; s++) {
    const [after, before] = [others[s - 1], others[s]]
    const ref = before ?? after
    if (ref === undefined) continue
    const to = before !== undefined ? (before.j > cx.i ? before.j - 1 : before.j) : ref.j > cx.i ? ref.j : ref.j + 1
    if (to === cx.i) continue
    const [pos, c] = [slotPos(after, before, along, 8, 0), center(ref.box)]
    const label = `Put ${cx.label} ${slotWhere(cx, after, before)}`
    out.push(
      fixed(
        { key: `order:${s}`, gesture: "order", label, patch: reorder(cx, to), layout: [] },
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
export const endSpecs = <M>(cx: Context): Array<Spec<M>> => {
  if (cx.grab._tag !== "End") return []
  const out: Array<Spec<M>> = []
  const [id, el] = [cx.own.info.id, cx.element]
  for (const r of cx.catalog.refs) {
    const field = r.at[0]
    if (r.from !== cx.part.collection || r.end !== cx.grab.end || r.at.length !== 1 || !field) continue
    // The line's other end: a part is taken only by a line that shares it (decided once, not per line).
    const sharesOther = Option.match(
      Option.flatMap(
        Array.findFirst(cx.catalog.refs, (q) => q.from === r.from && q.end !== undefined && q.end !== r.end),
        (q) => Array.head(q.at)
      ),
      { onNone: () => (_: Rec) => true, onSome: (o) => (x: Rec) => x[o] === el[o] }
    )
    const strip = (x: Rec) => ({ ...x, [id]: undefined, [field]: undefined })
    const [base, taken] = [strip(el), new Set<unknown>([el[field]])]
    Array.forEach(cx.own.elements, (x, j) => {
      if (j !== cx.i && Predicate.isObject(x) && sharesOther(x) && Patch.same(strip(x), base)) taken.add(x[field])
    })
    for (const t of r.to) {
      const target = cx.coll(t)
      if (target === undefined) continue
      Array.forEach(target.keys, (k, j) => {
        if (taken.has(k)) return
        const [box, label] = [cx.boxes.get(`${t}/${k}`), `Connect ${cx.label} ${r.end} ${nameOf(target, j)}`]
        const patch: Patch.Patch = [{ op: "replace", path: at(cx, field), value: k }]
        out.push(fixed({ key: `end:${field}:${t}/${k}`, gesture: "end", label, patch, layout: [] }, box && center(box)))
      })
    }
  }
  return out
}
