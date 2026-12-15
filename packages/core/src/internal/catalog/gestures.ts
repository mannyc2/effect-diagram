/**
 * The catalog's gestures that edit the model's own fields: into a parent (each part a parent reference may name, or
 * out of it), a place in an ordered collection, a line's end moved to another part. Each state is a `fixed` with its
 * guess. Moved from v1's drag (B7). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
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

/**
 * An index as a token no key takes: the index, `#`-prefixed while a part's key is that text (the fallback a pointer
 * resolves as the index). `keys` are the list's keys before the move: a removal takes none away that the add's token
 * must step round, and a part keyed by its place (`#3`) names that place, so stepping round it is safe too.
 */
const indexToken = (keys: ReadonlyArray<string>, index: number): string | number => {
  let token: string | number = index
  while (keys.includes(`${token}`)) token = `#${token}`
  return token
}

/**
 * The part and the `n - 1` after it that it holds taken out of its collection and put back from `to` (the index once
 * they are out; the length, at the end), all by index tokens, so the patch says where the part goes: what `heldAfter`
 * reads for a part known by its place.
 */
const reorder = (cx: Context, to: number, n: number): Patch.Patch => [
  ...Array.makeBy(n, (): Patch.Operation => ({
    op: "remove",
    path: Part.pointer([cx.part.collection, indexToken(cx.own.keys, cx.i)])
  })),
  ...Array.makeBy(n, (k): Patch.Operation => ({
    op: "add",
    path: Part.pointer([cx.part.collection, indexToken(cx.own.keys, to + k)]),
    value: Patch.toJson(cx.own.elements[cx.i + k])
  }))
]

/** The field of the part's parent reference within its own collection (a sequence's step's `in`), if it has one. */
const ownParent = (cx: Context): string | undefined =>
  Option.getOrUndefined(
    Option.flatMap(
      Array.findFirst(cx.catalog.refs, (r) =>
        r.from === cx.part.collection && r.parent && r.at.length === 1 && r.to.includes(cx.part.collection)),
      (r) =>
        Array.head(r.at)
    )
  )

/**
 * How many parts from index `j` on the part there holds as a run: itself and every part right after it that it
 * holds by the parent reference `field`, however deep (a sequence's block and the steps that name it, which follow
 * it). One where there is no such reference.
 */
const runAt = (cx: Context, field: string | undefined, j: number): number => {
  const held = new Set<string | undefined>([cx.own.keys[j]])
  let k = j + 1
  for (; field !== undefined && k < cx.own.elements.length; k++) {
    const e = cx.own.elements[k]
    const v = Predicate.isObject(e) ? e[field] : undefined
    if (typeof v !== "string" || !held.has(v)) break
    held.add(cx.own.keys[k])
  }
  return k - j
}

/**
 * Order: an ordered collection puts the part before each sibling, or after the last, with the parts after it that it
 * holds (a sequence's block moves with its steps, which must follow it): before a sibling is where the sibling
 * stands, after the last is past the parts that one holds.
 */
export const orderSpecs = <M>(cx: Context): Array<Spec<M>> => {
  const siblings = cx.placed
  if (!cx.own.info.order || siblings.length < 2 || cx.grab._tag === "End") return []
  const field = ownParent(cx)
  const n = runAt(cx, field, cx.i)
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
    const at = before !== undefined ? before.j : ref.j + runAt(cx, field, ref.j)
    const to = at > cx.i ? at - n : at
    if (to === cx.i) continue
    const [pos, c] = [slotPos(after, before, along, 8, 0), center(ref.box)]
    const label = `Put ${cx.label} ${slotWhere(cx, after, before)}`
    out.push(
      fixed(
        { key: `order:${s}`, gesture: "order", label, patch: reorder(cx, to, n), layout: [] },
        along === "x" ? { x: pos, y: c.y } : { x: c.x, y: pos }
      )
    )
  }
  return out
}

/**
 * Whether an engine lays groups out level by level, as `Layout`'s composer does an engine that honours `Group` (one
 * that places the whole drawing at once only where a `Group` rule, the last for its group, gives a group a gap or an
 * engine of its own): it draws no line between a group and a part inside it.
 */
const levels = (cx: Context, engine: Layout.Engine): boolean => {
  const level = engine.level ?? engine
  if (!level.honors.includes("Group")) return false
  if ((engine.meta ?? level.meta)?.wholeGraph !== true) return true
  const layout = cx.rec["layout"]
  const rules = Predicate.isObject(layout) ? layout["rules"] : undefined
  const own = new Map<unknown, Rec>()
  if (Array.isArray(rules)) {
    for (const r of rules) if (Predicate.isObject(r) && r["_tag"] === "Group") own.set(r["group"], r)
  }
  return Array.some([...own.values()], (r) => r["gap"] !== undefined || (r["engine"] ?? engine.name) !== engine.name)
}

/** Whether a move's drawing may lay groups out level by level: an engine it may be laid out by (`drawnBy`) does. */
const levelled = (cx: Context, engines: ReadonlyArray<Layout.Engine>, drawnBy: ReadonlyArray<string>): boolean =>
  Array.some(engines, (e) => Array.contains(drawnBy, e.name) && levels(cx, e))

/** The part a part sits in (`collection/key`), by the first parent reference of its own that names one. */
const parentOf = (cx: Context, part: string): Option.Option<string> =>
  Option.flatMap(Part.fromKey(part), (ref) => {
    const own = cx.coll(ref.collection)
    const j = own?.index.get(ref.id)
    const e = j === undefined ? undefined : own?.elements[j]
    return Array.findFirst(cx.catalog.refs, (r) => {
      const field = r.at[0]
      const v = Predicate.isObject(e) && r.from === ref.collection && r.parent && field !== undefined
        ? e[field]
        : undefined
      return typeof v === "string" && r.at.length === 1
        ? Option.map(Array.findFirst(r.to, (t) => cx.coll(t)?.index.has(v) === true), (t) => `${t}/${v}`)
        : Option.none()
    })
  })

/** The parts around a part, at any depth (a node's group, that group's parent, ...), each once. */
const around = (cx: Context, part: string): ReadonlySet<string> => {
  const out = new Set<string>()
  for (let up = parentOf(cx, part); Option.isSome(up) && !out.has(up.value); up = parentOf(cx, up.value)) {
    out.add(up.value)
  }
  return out
}

/**
 * Whether the line's grabbed end may go to the part `to` without joining a part to a group around it: neither `to`
 * nor the other end (`other`, the part it names) holds the other, at any depth. A part and itself are apart: a loop
 * is drawn.
 */
const apartFrom = (cx: Context, other: Option.Option<string>) => {
  if (Option.isNone(other)) return () => true
  const outside = around(cx, other.value)
  return (to: string) => !outside.has(to) && !around(cx, to).has(other.value)
}

/** The part the line's other end names, by its reference (`q`): `collection/key`, in the first collection that has it. */
const otherEnd = (cx: Context, q: Option.Option<Part.RefSite>): Option.Option<string> =>
  Option.flatMap(q, (ref) => {
    const v = Option.getOrUndefined(Option.map(Array.head(ref.at), (field) => cx.element[field]))
    return typeof v === "string"
      ? Option.map(Array.findFirst(ref.to, (t) => cx.coll(t)?.index.has(v) === true), (t) => `${t}/${v}`)
      : Option.none()
  })

/**
 * End: the grabbed end of a line goes to each other part its reference may name, but where the line would only
 * repeat one already drawn (the same ends, words and look), and, where an engine the move's drawing may be laid out
 * by lays groups out level by level (`drawnBy`, by name among `engines`), where the line would join a part to a group
 * around it, which that layout draws not at all. A repeat is legal, as Mermaid's `A --> B` twice is, and drawn bowed
 * apart; a drag that makes one adds nothing a reader sees but a second copy.
 */
export const endSpecs = <M>(
  cx: Context,
  engines: ReadonlyArray<Layout.Engine>,
  drawnBy: ReadonlyArray<string>
): Array<Spec<M>> => {
  if (cx.grab._tag !== "End") return []
  const out: Array<Spec<M>> = []
  const [id, el, nested] = [cx.own.info.id, cx.element, levelled(cx, engines, drawnBy)]
  for (const r of cx.catalog.refs) {
    const field = r.at[0]
    if (r.from !== cx.part.collection || r.end !== cx.grab.end || r.at.length !== 1 || !field) continue
    // Only an end the element has: a step among lines (a sequence's else) has none to move.
    if (el[field] === undefined) continue
    const q = Array.findFirst(cx.catalog.refs, (q) => q.from === r.from && q.end !== undefined && q.end !== r.end)
    // The line's other end: a part is taken only by a line that shares it (decided once, not per line).
    const sharesOther = Option.match(Option.flatMap(q, (q) => Array.head(q.at)), {
      onNone: () => (_: Rec) => true,
      onSome: (o) => (x: Rec) => x[o] === el[o]
    })
    const strip = (x: Rec) => ({ ...x, [id]: undefined, [field]: undefined })
    const [base, taken] = [strip(el), new Set<unknown>([el[field]])]
    Array.forEach(cx.own.elements, (x, j) => {
      if (j !== cx.i && Predicate.isObject(x) && sharesOther(x) && Patch.same(strip(x), base)) taken.add(x[field])
    })
    const apart = nested ? apartFrom(cx, otherEnd(cx, q)) : () => true
    for (const t of r.to) {
      const target = cx.coll(t)
      if (target === undefined) continue
      Array.forEach(target.keys, (k, j) => {
        if (taken.has(k) || !apart(`${t}/${k}`)) return
        const [box, label] = [cx.boxes.get(`${t}/${k}`), `Connect ${cx.label} ${r.end} ${nameOf(target, j)}`]
        const patch: Patch.Patch = [{ op: "replace", path: at(cx, field), value: k }]
        out.push(fixed({ key: `end:${field}:${t}/${k}`, gesture: "end", label, patch, layout: [] }, box && center(box)))
      })
    }
  }
  return out
}
