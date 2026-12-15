/**
 * The catalog's gestures that edit the model's own fields: into a parent (each part a parent reference may name, or
 * out of it), a place in an ordered collection, a line's end moved to another part. Each state is a `fixed` with its
 * guess, but a move into a container drawn as a frame, a drop zone over the frame as pressed (`intoSpecs`). Moved from
 * v1's drag (B7). Plain.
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
import * as Record from "effect/Record"
import type { Choice } from "./catalogTypes.ts"
import { at, boxMid, center, type Context, fixed, nameOf, type Rec, slotPos, slotWhere } from "./context.ts"

type Spec<M> = Drag.Spec<M, Choice>

/** Whether a point is inside a box, its edges too. */
const inside = (b: Scene.Box, p: Scene.Point): boolean =>
  Number.between(p.x, { minimum: b.x, maximum: b.x + b.width }) &&
  Number.between(p.y, { minimum: b.y, maximum: b.y + b.height })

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

/**
 * Out of the parent a part sits in: its parent field removed, guessed just under the parent's box; where its collection
 * keeps runs (`runs`) and the parent is one of its own parts, carried to where no part holds it (`putIn`).
 */
const outOf = <M>(cx: Context, field: string, to: ReadonlyArray<string>, current: string, runs: boolean): Spec<M> => {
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
  const patch = putIn(cx, field, undefined, runs && parent?.t === cx.part.collection)
  return fixed({ key: `into:${field}:-`, gesture: "into", label, patch, layout: [] }, guess)
}

/** Whether two boxes share some room. */
const overlap = (a: Scene.Box, b: Scene.Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Of the containers named (`zones`), those a part let go anywhere over lands in, as drop zones: each whose main mark,
 * where the engine reads a zone, is a group's frame with room in it, as a sequence's block's is (a Kanban column's is
 * its heading, and a Cynefin domain and a git branch have none); that does not hold the part where pressed (a block
 * around the part's own: the part is in it already, and its own block, which is no move, could not take the pointer
 * back from it); and that shares no room with another such (the zone shown would keep the pointer from a smaller one
 * inside it). Every other container keeps a state, where the part lands in it.
 */
const framesOf = (cx: Context, zones: ReadonlyArray<string>, pressed: Scene.Point | undefined): ReadonlySet<string> => {
  const mains = Drag.mainMarks(cx.scene)
  const frames = Array.flatMap(zones, (zone) => {
    const [main, box] = [mains.get(zone), cx.boxes.get(zone)]
    const framed = main?.role === "group" && box !== undefined && box.width > 0 && box.height > 0 &&
      (pressed === undefined || !inside(box, pressed))
    return framed ? [[zone, box] as const] : []
  })
  return new Set(
    Array.flatMap(frames, ([zone, box]) =>
      Array.some(frames, ([other, b]) => other !== zone && overlap(box, b))
        ? []
        : [zone])
  )
}

/**
 * Into: a parent reference takes each part of its collections (never the part itself or what it holds), or none. In a
 * collection that keeps runs (a sequence's steps, each block's right after it), a move into one of its own parts, or
 * out, carries the part and its run to where the parent holds them (`putIn`). A container drawn as a frame is a drop
 * zone over its box as pressed (`framesOf`): let go anywhere over it, the part lands in it.
 */
export const intoSpecs = <M>(cx: Context): Array<Spec<M>> => {
  const out: Array<Spec<M>> = []
  const pressed = Drag.grabPoint(cx.scene, Part.key(cx.part), cx.grab)
  for (const r of cx.catalog.refs) {
    const field = r.at[0]
    if (
      r.from !== cx.part.collection || !r.parent || r.at.length !== 1 || field === undefined ||
      cx.grab._tag === "End"
    ) continue
    const current = cx.element[field]
    const held = heldBy(cx, field, r.to.includes(cx.part.collection))
    const runs = keepsRuns(cx, field)
    const into = Array.flatMap(r.to, (t) => {
      const target = cx.coll(t)
      return target === undefined ? [] : Array.flatMap(target.keys, (k, j): Array<readonly [string, Choice]> => {
        if (k === current || (t === cx.part.collection && held.has(k))) return []
        const patch = putIn(cx, field, k, runs && t === cx.part.collection)
        const label = `Move ${cx.label} into ${nameOf(target, j)}`
        return [[`${t}/${k}`, { key: `into:${field}:${t}/${k}`, gesture: "into", label, patch, layout: [] }]]
      })
    })
    const frames = framesOf(cx, Array.map(into, ([zone]) => zone), pressed)
    for (const [zone, choice] of into) {
      const box = cx.boxes.get(zone)
      out.push(
        frames.has(zone)
          ? Drag.dropTarget<M, Choice>(zone, choice, { in: "start", key: choice.key, label: choice.label })
          : fixed(choice, box && center(box))
      )
    }
    if (r.optional && typeof current === "string") out.push(outOf(cx, field, r.to, current, runs))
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
 * reads for a part known by its place. `first` rewrites the part on the way (its parent, for a move into another).
 */
const reorder = (cx: Context, to: number, n: number, first: (element: unknown) => unknown = (e) => e): Patch.Patch => [
  ...Array.makeBy(n, (): Patch.Operation => ({
    op: "remove",
    path: Part.pointer([cx.part.collection, indexToken(cx.own.keys, cx.i)])
  })),
  ...Array.makeBy(n, (k): Patch.Operation => ({
    op: "add",
    path: Part.pointer([cx.part.collection, indexToken(cx.own.keys, to + k)]),
    value: Patch.toJson(k === 0 ? first(cx.own.elements[cx.i]) : cx.own.elements[cx.i + k])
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
 * Whether the part's collection keeps runs by `field`: it is ordered, and `field` names a part of its own (a sequence's
 * step's `in`), so a part's place says what holds it (`runAt`).
 */
const keepsRuns = (cx: Context, field: string): boolean => cx.own.info.order && ownParent(cx) === field

/** The part an element names by `field`, if any. */
const parentIn = (element: unknown, field: string): string | undefined => {
  const v = Predicate.isObject(element) ? element[field] : undefined
  return typeof v === "string" ? v : undefined
}

/**
 * What is open before each place of a list kept in runs: each part closes the parts opened after the one it names by
 * `field` (every one where it names none) and opens itself, so a run is open from just after its part to its end. One
 * more place than parts; none where a part names one not open there (the list is not kept in runs).
 */
const openings = (
  keys: ReadonlyArray<string>,
  elements: ReadonlyArray<unknown>,
  field: string
): Option.Option<ReadonlyArray<ReadonlyArray<string>>> => {
  const out: Array<ReadonlyArray<string>> = [[]]
  let open: ReadonlyArray<string> = []
  for (const [j, e] of elements.entries()) {
    const named = parentIn(e, field)
    const at = named === undefined ? -1 : open.indexOf(named)
    if (named !== undefined && at < 0) return Option.none()
    open = [...open.slice(0, at + 1), keys[j] ?? ""]
    out.push(open)
  }
  return Option.some(out)
}

/**
 * Whether a run put where `open` is open, before a part that names `next`, sits in `to` (in none, where `to` is
 * undefined): `to` is open there, and `next` is `to`, a part open around it, or none, so the run closes no part whose
 * run goes on after it.
 */
const fitsAt = (open: ReadonlyArray<string>, next: string | undefined, to: string | undefined): boolean => {
  if (to === undefined) return next === undefined
  const t = open.indexOf(to)
  return t >= 0 && (next === undefined || Array.contains(Array.take(open, t + 1), next))
}

/**
 * The place nearest the part's own where its run (`n` parts from it) sits in `to` (`fitsAt`), the later of two as
 * near, as an index once the run is out; none where the list is not kept in runs, or where the run fits nowhere.
 */
const placeFor = (cx: Context, field: string, n: number, to: string | undefined): Option.Option<number> => {
  const cut = <A>(xs: ReadonlyArray<A>): ReadonlyArray<A> => [...xs.slice(0, cx.i), ...xs.slice(cx.i + n)]
  const rest = cut(cx.own.elements)
  return Option.flatMap(openings(cut(cx.own.keys), rest, field), (open) =>
    Array.reduce(
      Array.range(0, rest.length),
      Option.none<number>(),
      (best, q) =>
        fitsAt(open[q] ?? [], parentIn(rest[q], field), to) &&
          !Option.exists(best, (b) => Math.abs(b - cx.i) < Math.abs(q - cx.i))
          ? Option.some(q)
          : best
    ))
}

/**
 * The part put in `to` by its parent reference `field` (out of any, where `to` is undefined): the field written where
 * the part stands, if `to` holds it there; else, in a collection that keeps runs (`runs`), the part and its run taken
 * out and put back where `to` holds them nearest (`placeFor`), the field written on the way, so a block keeps the steps
 * right after it.
 */
const putIn = (cx: Context, field: string, to: string | undefined, runs: boolean): Patch.Patch => {
  const written: Patch.Patch = [
    to === undefined
      ? { op: "remove", path: at(cx, field) }
      : { op: cx.element[field] === undefined ? "add" : "replace", path: at(cx, field), value: to }
  ]
  if (!runs) return written
  const n = runAt(cx, field, cx.i)
  return Option.match(placeFor(cx, field, n, to), {
    onNone: () => written,
    onSome: (q) =>
      q === cx.i ?
        written :
        reorder(cx, q, n, (e) =>
          !Predicate.isObject(e) ? e : to === undefined ? Record.remove(e, field) : { ...e, [field]: to })
  })
}

/** Whether the part is a line in the model: its element names a part by a reference its collection marks an end. */
const isLine = (cx: Context): boolean =>
  Array.some(cx.catalog.refs, (r) =>
    r.from === cx.part.collection && r.end !== undefined && r.at.length === 1 &&
    cx.element[r.at[0] ?? ""] !== undefined)

/**
 * Order: an ordered collection puts the part before each sibling, or after the last, with the parts after it that it
 * holds (a sequence's block moves with its steps, which must follow it): before a sibling is where the sibling
 * stands, after the last is past the parts that one holds. A slot is guessed across from the sibling it goes by,
 * but a line's across from itself: its ends keep it there (a sequence's message, between its lifelines; D7).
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
  const across = cx.home !== undefined && isLine(cx) ? center(cx.home) : undefined
  const out: Array<Spec<M>> = []
  for (let s = 0; s <= others.length; s++) {
    const [after, before] = [others[s - 1], others[s]]
    const ref = before ?? after
    if (ref === undefined) continue
    const at = before !== undefined ? before.j : ref.j + runAt(cx, field, ref.j)
    const to = at > cx.i ? at - n : at
    if (to === cx.i) continue
    const [pos, c] = [slotPos(after, before, along, 8, 0), across ?? center(ref.box)]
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
