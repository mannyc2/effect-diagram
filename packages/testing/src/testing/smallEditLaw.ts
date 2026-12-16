/**
 * The small-edit law (spec 05 §3, law 6), `smallEditSmallMoveLaw`, and the edits it makes (`nodeEdits`, `addPart`):
 * one part added or removed moves the parts left alone by at most the kit's `k`. `DiagramLaws` exports it.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as String from "effect/String"
import type { LawResult } from "./law.ts"

/** The first of `checks` that does not hold, as a failed law, else the law holding. */
const first = (law: string, checks: ReadonlyArray<readonly [string, boolean]>): LawResult =>
  Option.match(Array.findFirst(checks, ([, ok]) => !ok), {
    onNone: () => ({ law, ok: true }),
    onSome: ([message]) => ({ law, ok: false, message })
  })

const isRecord = (u: unknown): u is Readonly<Record<string, unknown>> => Predicate.isObject(u) && !Array.isArray(u)

/**
 * A model with one part added or removed, the part's key named: input to draw as an author's edit is, salvaged
 * (`Diagram.drawUnknown`). `collection` is the collection it edits.
 */
export interface Edit {
  readonly name: "added" | "removed"
  readonly part: string
  readonly collection: string
  readonly model: unknown
}

type Collection = Part.Catalog["collections"][number]

/**
 * The collection a small edit is made in, by the diagram's catalog: the first top-level node collection with two or
 * more elements, else with one; else the last item collection (a chart's slices, rows or curves, a board's cards, a
 * plan's tasks) with two or more, else with one; else the first group collection (a grammar's rules).
 */
const editable = (
  collections: ReadonlyArray<Collection>,
  model: Readonly<Record<string, unknown>>
): Option.Option<Collection> => {
  const size = (c: Collection) => {
    const list = model[c.key]
    return Array.isArray(list) ? list.length : 0
  }
  const of = (role: string, least: number) => (c: Collection) => c.role === role && size(c) >= least
  return Option.firstSomeOf([
    Array.findFirst(collections, of("node", 2)),
    Array.findFirst(collections, of("node", 1)),
    Array.findLast(collections, of("item", 2)),
    Array.findLast(collections, of("item", 1)),
    Array.findFirst(collections, of("group", 1))
  ])
}

/**
 * A model with one part added: a copy of the last element of the collection `editable` picks, keyed `key`, its label
 * (when its key is not its label) marked with a `+`. None when the model has no such collection.
 */
export const addPart = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, key: string): Option.Option<Edit> => {
  if (!isRecord(model)) return Option.none()
  return Option.flatMap(editable(diagram.catalog.collections, model), (c) => {
    const field = c.id ?? "id"
    const at = model[c.key]
    const list: ReadonlyArray<unknown> = Array.isArray(at) ? at : []
    const last = list[list.length - 1]
    if (!isRecord(last)) return Option.none()
    const label = field !== "label" && Predicate.isString(last["label"]) ? { label: `${last["label"]}+` } : {}
    return Option.some({
      name: "added",
      part: `${c.key}/${key}`,
      collection: c.key,
      model: { ...model, [c.key]: [...list, { ...last, [field]: key, ...label }] }
    })
  })
}

/**
 * The one-part edits of a model, by its diagram's catalog, in the collection `editable` picks: its last element
 * removed (with every edge whose ends name it) where it has two or more, and a copy of it added under a fresh key
 * (`addPart`). Each element is keyed as its drawing keys it (`Part.keysOf`: its id, else its index). None when the
 * model has no such collection (a tree written nested, a page of one title).
 */
export const nodeEdits = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): ReadonlyArray<Edit> => {
  if (!isRecord(model)) return []
  const picked = editable(diagram.catalog.collections, model)
  if (Option.isNone(picked)) return []
  const { key } = picked.value
  const list: ReadonlyArray<unknown> = Array.isArray(model[key]) ? model[key] : []
  const keys = Part.keysOf(list, { key, id: picked.value.id ?? "id" })
  const gone = keys[keys.length - 1] ?? ""
  const added = addPart(diagram, model, `${String.replace(gone, /^#/, "n")}-added`)
  if (Option.isNone(added)) return []
  if (list.length < 2) return [added.value]
  const ends = Array.filter(diagram.collections, (k) => k.ends !== undefined && k.key !== key)
  const without: Record<string, unknown> = { ...model, [key]: Array.dropRight(list, 1) }
  for (const k of ends) {
    const edges = model[k.key]
    const [from, to] = k.ends ?? ["", ""]
    if (Array.isArray(edges)) {
      without[k.key] = Array.filter(edges, (e) => !isRecord(e) || (e[from] !== gone && e[to] !== gone))
    }
  }
  return [{ name: "removed", part: `${key}/${gone}`, collection: key, model: without }, added.value]
}

/**
 * Each measured part's centre in a scene, by key: the middle of the box round its marks. A part is measured when it
 * draws a node mark or belongs to the edited collection (a pie's slices, a chart's rows), whatever its marks' roles.
 */
const centres = (scene: Scene.Scene, collection: string): ReadonlyMap<string, Scene.Point> => {
  const byPart = new Map<string, Array<Scene.Mark>>()
  for (const m of scene.marks) {
    if (m.part === undefined || (m.role !== "node" && !String.startsWith(`${collection}/`)(m.part))) continue
    const marks = byPart.get(m.part) ?? []
    marks.push(m)
    byPart.set(m.part, marks)
  }
  const out = new Map<string, Scene.Point>()
  for (const [part, marks] of byPart) {
    const b = Scene.bounds(marks)
    out.set(part, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  }
  return out
}

/** How far one edit moves the parts it leaves alone (`mean`), over how many parts (`count`). */
const moves = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  edit: Edit,
  options?: { readonly layout?: Layout.Settings | undefined }
): Effect.Effect<{ readonly mean: number; readonly count: number }, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const layout = options?.layout
    const before = (yield* Diagram.drawTotal(diagram, model, { layout })).scene
    const after = (yield* Diagram.drawUnknown(diagram, edit.model, { layout, previous: before })).scene
    const was = centres(before, edit.collection)
    const now = centres(after, edit.collection)
    const moved = Array.filterMap(Array.fromIterable(was), ([part, p]) => {
      const q = now.get(part)
      return part === edit.part || q === undefined ? Result.failVoid : Result.succeed(Math.hypot(q.x - p.x, q.y - p.y))
    })
    const diagonal = Math.hypot(before.width, before.height)
    const mean = moved.length === 0 || diagonal === 0 ? 0 : Number.sumAll(moved) / moved.length / diagonal
    return { mean, count: moved.length }
  })

/**
 * How far one edit moves the parts it leaves alone: the mean distance their centres move, over the first drawing's
 * diagonal. The edited model is drawn from the first drawing (`previous`), as a story step is.
 */
export const displacement = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  edit: Edit,
  options?: { readonly layout?: Layout.Settings | undefined }
): Effect.Effect<number, never, Text.TextMetrics> => Effect.map(moves(diagram, model, edit, options), (m) => m.mean)

/**
 * Adding or removing one part moves the parts left alone by a normalized mean displacement (`displacement`) of at
 * most `k`, the kit's bound; and the model drawn again from its own drawing doesn't move at all (`nearStill`'s
 * fixpoint). It checks something or fails: a model with no edit (`nodeEdits`, or `edits` given) fails, and so does an
 * edit that leaves no part drawn in both drawings to measure. `layout` draws every drawing under a layout layer (a
 * treemap's `engine: "ordered"`).
 */
export const smallEditSmallMoveLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  k: number,
  options?: {
    readonly layout?: Layout.Settings | undefined
    readonly edits?: ReadonlyArray<Edit> | undefined
  }
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const law = "smallEditSmallMove"
    const layout = options?.layout
    const edits = options?.edits ?? nodeEdits(diagram, model)
    const { scene } = yield* Diagram.drawTotal(diagram, model, { layout })
    const again = (yield* Diagram.drawTotal(diagram, model, { layout, previous: scene })).scene
    const checks: Array<readonly [string, boolean]> = [
      ["the model drawn again from its own drawing is the same drawing", Patch.same(again, scene)],
      ["the model has a part to add or remove: a law that edits nothing checks nothing", edits.length > 0]
    ]
    for (const edit of edits) {
      const m = yield* moves(diagram, model, edit, options)
      checks.push([`with ${edit.part} ${edit.name}, no part left alone was measured`, m.count > 0])
      checks.push([
        `with ${edit.part} ${edit.name}, the other parts moved ${m.mean.toFixed(3)} > k = ${k}`,
        m.mean <= k
      ])
    }
    return first(law, checks)
  })
