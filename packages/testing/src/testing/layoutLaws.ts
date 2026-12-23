/**
 * Where the layout puts things: every layout rule is honoured or reported (`layoutHonest`). Where a part is drawn, on
 * the scene shown, is `geometry` (`./geometry.ts`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Data from "@effect-diagram/doc/Data"
import * as Part from "@effect-diagram/doc/Part"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { encode, isRec } from "../internal/testing/doc.ts"
import { broken, overModels } from "../internal/testing/run.ts"
import { isAlign, isGap, isNudge, isPin } from "../internal/testing/tags.ts"
import type { LawError, LawOptions } from "./models.ts"

/** The codes that say a layout rule was not honoured. */
const REPORTS: ReadonlyArray<string> = ["unhonored", "unmet", "clash", "pin-against-flow"]

/** The model with these layout rules for its own. */
const ruled = (model: unknown, rules: ReadonlyArray<Layout.Rule>): unknown => {
  const doc = isRec(model) ? model : {}
  return { ...doc, layout: { ...(isRec(doc["layout"]) ? doc["layout"] : {}), rules } }
}

/**
 * Rules of each kind the law measures, one kind at a time, on the first two parts of the model's first node
 * collection (else its first) that sit in one frame: two pins, an alignment, a gap and a nudge.
 */
const probes = (cat: Part.Catalog, model: unknown): Array<ReadonlyArray<Layout.Rule>> => {
  const lead = Option.orElse(
    Array.findFirst(cat.collections, (c) => c.role === "node"),
    () => Array.head(cat.collections)
  )
  if (Option.isNone(lead)) return []
  const { key } = lead.value
  const up = Array.findFirst(cat.refs, (r) => r.from === key && r.parent)
  const elements = Part.elementsOf(model, key)
  // In the first part's frame: the group its parent ref names, else the drawing.
  const withFirst = (i: number) =>
    Option.match(up, {
      onNone: () => true,
      onSome: (u) => Part.valueAt(elements[i], u.at) === Part.valueAt(elements[0], u.at)
    })
  const ids = Part.keysOf(elements, lead.value)
  const named = (id: string | undefined): id is string => id !== undefined && id !== "" && !String.startsWith(id, "#")
  const first = ids[0]
  const j = Array.findFirstIndex(ids, (id, i) => i > 0 && withFirst(i) && named(id))
  if (Option.isNone(j) || !named(first)) return []
  // By key, as a rule names a part whose id another collection repeats.
  const a = `${key}/${first}`
  const b = `${key}/${ids[j.value] ?? ""}`
  return [
    [{ _tag: "Pin", part: a, x: 0, y: 0 }, { _tag: "Pin", part: b, x: 240, y: 200 }],
    [{ _tag: "Align", targets: [a, b], axis: "y" }],
    [{ _tag: "Gap", from: a, to: b, axis: "x", min: 160 }],
    [{ _tag: "Nudge", targets: [a], dx: 2, dy: 1 }]
  ]
}

const sameBox = (a: Scene.Box, b: Scene.Box | undefined) =>
  b !== undefined &&
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height)) < 1

/** String reference values reached at `path` inside `value` (`*` walks array elements). */
const refValues = (value: unknown, path: ReadonlyArray<string>): ReadonlyArray<string> => {
  if (path.length === 0) return typeof value === "string" ? [value] : []
  const [step, ...rest] = path
  if (step === "*") return Array.isArray(value) ? Array.flatMap(value, (v) => refValues(v, rest)) : []
  return isRec(value) && step !== undefined ? refValues(value[step], rest) : []
}

/** What `next` leads to from `start`, a step at a time, `start` among it. */
const reached = (start: string, next: (key: string) => ReadonlyArray<string>): ReadonlySet<string> => {
  const found = new Set([start])
  // A Set's walk takes in what is added on the way.
  for (const key of found) for (const to of next(key)) found.add(to)
  return found
}

/**
 * Parts structurally coupled to `k`: `k` itself (plus its members when `k` is a group), enclosing groups that resize
 * around `k`, and parts with non-parent references to them (incident edges, self-loops, attached notes) that move with
 * `k` or stretch between `k` and the rest of the diagram.
 */
const coupledParts = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, k: string): ReadonlySet<string> => {
  const keyed = new Map(Array.map(diagram.collections, (c) => [c.key, Part.keyed(model, c)] as const))
  const partsOf = (collection: string) => keyed.get(collection) ?? []
  const isGroup = (collection: string) =>
    Array.some(diagram.catalog.collections, (c) => c.key === collection && c.role === "group")
  const parents = Array.filter(diagram.catalog.refs, (r) => r.parent)
  const others = Array.filter(diagram.catalog.refs, (r) => !r.parent)
  /** The parts whose refs among `refs` name `key`. */
  const naming = (refs: Part.Catalog["refs"]) => (key: string) =>
    Array.flatMap(refs, (r) => {
      const names = ([, element]: readonly [string, unknown]) =>
        Array.some(refValues(element, r.at), (v) => Array.some(r.to, (to) => `${to}/${v}` === key))
      return Array.map(Array.filter(partsOf(r.from), names), ([id]) => `${r.from}/${id}`)
    })
  /** The groups a part sits in: a parent ref's first group collection that holds the id it names. */
  const groupsOf = (key: string) =>
    Array.flatMap(parents, (r) => {
      const element = Array.findFirst(partsOf(r.from), ([id]) => `${r.from}/${id}` === key)
      const named = Option.match(element, { onNone: () => [], onSome: ([, e]) => refValues(e, r.at) })
      return Array.getSomes(Array.map(named, (v) =>
        Option.map(
          Array.findFirst(r.to, (to) => isGroup(to) && Array.some(partsOf(to), ([id]) => id === v)),
          (to) => `${to}/${v}`
        )))
    })
  const moved = isGroup(String.split(k, "/")[0]) ? [...reached(k, naming(parents))] : [k]
  return new Set([...moved, ...reached(k, groupsOf), ...Array.flatMap(moved, naming(others))])
}

/**
 * Whether every other uncoupled part's marks moved by a px or more between two drawings, each keeping its size: a part
 * that stands where it was has then moved against all the rest. A type that makes room for a move in its frame shows
 * it so: a pie pulls a thin first slice straight up as its centre goes as far down, a class whose self-loops anchor
 * the top-left shifts the other classes while its incident edges stretch, and a Wardley map shrinks its plot to fit
 * the room around a nudged edge node so every other node moves away from it.
 */
const restMoved = (prev: Scene.Scene, scene: Scene.Scene, coupled: ReadonlySet<string>): boolean => {
  const rest = (s: Scene.Scene) =>
    Array.filter(
      s.marks,
      (m) =>
        m.role !== "legend" && m.part !== undefined && !coupled.has(m.part) &&
        !(m.parts !== undefined && Array.some(m.parts, (p) => coupled.has(p)))
    )
  const was = new Map(Array.map(rest(prev), (m) => [m.id, Scene.bounds([m])] as const))
  const moves = Array.flatMap(rest(scene), (m) => {
    const a = Scene.bounds([m])
    const b = was.get(m.id)
    return b === undefined ? [] : [{ dx: a.x - b.x, dy: a.y - b.y, sized: sameBox({ ...a, x: b.x, y: b.y }, b) }]
  })
  return moves.length > 0 && Array.every(moves, (m) => m.sized && Math.hypot(m.dx, m.dy) >= 1)
}

/** A pin as drawn: its rule, its frame, and how far its part stands from where it asks, on each axis it pins. */
interface Pinned {
  readonly i: number
  readonly frame: unknown
  readonly x: number | undefined
  readonly y: number | undefined
}

/**
 * Why a drawing neither honours nor reports one of its rules, measured on the parts' boxes: pins in one frame keep the
 * distances they ask for, aligned parts share their centre, start or end, a gap holds between centres, and a nudge
 * moves its parts from where `before` drew them, or every other part from them (`restMoved`).
 */
const dishonest = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  rules: ReadonlyArray<Layout.Rule>,
  { problems, scene }: Diagram.Drawn,
  before: Scene.Scene | undefined
): string | undefined => {
  const said = (i: number) =>
    Array.some(
      problems,
      (p) =>
        REPORTS.includes(p.code) && (p.at === `/layout/rules/${i}` || String.startsWith(p.at, `/layout/rules/${i}/`))
    )
  // A rule names a part by its key, or by its id in the first collection that holds it.
  const keyOf = (name: string) => {
    const ref = String.includes(name, "/") ? undefined : Part.select(diagram)(model, { ids: [name] })[0]
    return ref ? Part.key(ref) : name
  }
  // A part's box: its own marks (else those that show it among others), but the lines into it a type draws as its
  // own (an event model's arrows) when it has more.
  const marksOf = (name: string) => {
    const k = keyOf(name)
    const own = Array.filter(scene.marks, (m) => m.part === k)
    return own.length > 0 ? own : Array.filter(scene.marks, (m) => m.parts !== undefined && Array.contains(m.parts, k))
  }
  const boxOf = (name: string) => {
    const marks = marksOf(name)
    const body = Array.filter(marks, (m) => m.role !== "edge")
    return marks.length === 0 ? undefined : Scene.bounds(body.length > 0 ? body : marks)
  }
  // Where the layout put a part: its named point, which a shape's own bounds or an outside label do not move. A type
  // that names its parts' points places only those (a graph's nodes, not its lines); another, its parts' boxes.
  // Edge-only parts without a named point (e.g. a zero-node graph with self-loops) are never placed nodes.
  const pointed = Array.some(Record.keys(scene.points), (k) => scene.points[k] !== undefined && boxOf(k) !== undefined)
  const placed = (name: string) => {
    const k = keyOf(name)
    const ms = marksOf(name)
    const edgeOnly = Array.some(ms, (m) => m.role === "edge") &&
      Array.every(ms, (m) => m.role === "edge" || m.role === "label" || m.role === "note")
    if (scene.points[k] === undefined && (pointed || edgeOnly)) return undefined
    return boxOf(name)
  }
  const centre = (name: string, b: Scene.Box, axis: "x" | "y") =>
    scene.points[keyOf(name)]?.[axis] ?? (axis === "x" ? b.x + b.width / 2 : b.y + b.height / 2)
  const named = (t: Layout.Targets) => ("length" in t ? t : Array.map(Part.select(diagram)(model, t), Part.key))
  // A pin places a part in its frame: the group its parent ref names, else (none) the drawing. A part is named by
  // its key or its id.
  const parent = (name: string): Option.Option<unknown> =>
    Option.gen(function*() {
      const at = yield* Array.head(Part.select(diagram)(model, { ids: [String.replace(name, /^[^/]*\//, "")] }))
      const coll = yield* Array.findFirst(diagram.catalog.collections, (c) => c.key === at.collection)
      const up = yield* Array.findFirst(diagram.catalog.refs, (r) => r.from === at.collection && r.parent)
      const elements = Part.elementsOf(model, coll.key)
      const i = yield* Array.findFirstIndex(Part.keysOf(elements, coll), (k) => k === at.id)
      return Part.valueAt(elements[i], up.at)
    })
  const pins: Array<Pinned> = []
  const pmarks = (s: Scene.Scene, k: string) =>
    Array.map(
      Array.filter(s.marks, (m) =>
        m.role !== "legend" && (m.part === k || (m.parts !== undefined && Array.contains(m.parts, k)))),
      (m) =>
        [m.id, Scene.bounds([m])] as const
    )
  const checkNudge = (targets: Layout.Targets, rule: string, prev: Scene.Scene) => {
    for (const t of named(targets)) {
      const k = keyOf(t)
      const was = new Map(pmarks(prev, k))
      const now = pmarks(scene, k)
      if (
        Array.some(now, ([, a]) => a.width * a.height > 0) &&
        Array.every(now, ([id, a]) => sameBox(a, was.get(id))) &&
        !restMoved(prev, scene, coupledParts(diagram, model, k))
      ) {
        return `${rule}, leaves ${t} where it was, not reported`
      }
    }
    return undefined
  }
  const checkRule = (i: number, r: Layout.Rule): string | undefined => {
    const rule = `rule ${i}, ${r._tag}`
    if (isPin(r) && (r.form === undefined || r.form === scene.fit.form)) {
      const b = placed(r.part)
      if (!b) return undefined
      const off = (a: "x" | "y") => (r[a] === undefined ? undefined : centre(r.part, b, a) - r[a])
      // A part whose parent is unset sits in the drawing, as one with none.
      pins.push({ i, frame: Option.getOrUndefined(parent(r.part)), x: off("x"), y: off("y") })
    } else if (isAlign(r)) {
      const [axis, size] = r.axis === "x" ? (["x", "width"] as const) : (["y", "height"] as const)
      const at = Array.flatMap(named(r.targets), (t) => {
        const b = placed(t)
        return !b ? [] : [!r.at || r.at === "center" ? centre(t, b, axis) : b[axis] + (r.at === "end" ? b[size] : 0)]
      })
      const spread = Number.ReducerMax.combineAll(at) - Number.ReducerMin.combineAll(at)
      if (at.length > 1 && spread > 1) return `${rule} on ${r.axis}, is ${spread.toFixed(1)} px out, not reported`
    } else if (isGap(r)) {
      const a = placed(r.from)
      const b = placed(r.to)
      const d = a && b ? Math.max(centre(r.to, b, r.axis) - centre(r.from, a, r.axis), b[r.axis] - a[r.axis]) : Infinity
      if (d < r.min - 1) return `${rule}, is ${d.toFixed(1)} px on ${r.axis}, under ${r.min}, not reported`
    } else if (isNudge(r) && before) return checkNudge(r.targets, rule, before)
    return undefined
  }
  for (const [i, r] of rules.entries()) {
    const why = said(i) ? undefined : checkRule(i, r)
    if (why) return why
  }
  for (const axis of ["x", "y"] as const) {
    for (const pin of pins) {
      const first = Array.findFirst(pins, (p) => p.frame === pin.frame && p[axis] !== undefined)
      const apart = (pin[axis] ?? NaN) - (Option.getOrUndefined(first)?.[axis] ?? NaN)
      if (Math.abs(apart) > 1) return `rule ${pin.i}, Pin, is ${apart.toFixed(1)} px off on ${axis}, not reported`
    }
  }
  return undefined
}

/** A model's own layout rules, read through their Schema. */
const isRules = /*#__PURE__*/ Schema.is(/*#__PURE__*/ Schema.Array(Layout.Rule))

/**
 * Every layout rule in a model is honoured, or reported `unhonored`, `unmet`, `clash` or `pin-against-flow` at its pointer
 * (`/layout/rules/<i>`): each model's own rules, and rules of each kind the law gives two of its parts in the draw's
 * layout layer, one kind at a time, on the model without its own. Honoured is measured on the drawn parts' boxes for
 * `Pin`, `Align`, `Gap` and `Nudge` (its own nudge: how far a part moves is the type's, a pie pulling a slice out
 * along its bisector); the other kinds count as honoured unless reported.
 */
export const layoutHonest = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> => {
  const draw = (model: M, rules?: ReadonlyArray<Layout.Rule>) =>
    Diagram.drawTotal(diagram, model, { look: options?.look, ...(rules && { layout: { rules } }) })
  return overModels("layoutHonest", diagram, (model) =>
    Effect.gen(function*() {
      const own = Part.valueAt(model, ["layout", "rules"])
      if (isRules(own) && own.length > 0) {
        const why = dishonest(diagram, model, own, yield* draw(model), undefined)
        if (why !== undefined) return yield* broken({ model }, why)
      }
      // Without its own rules, through its Schema, so the law's are the only ones and keep their pointers.
      const bare = Data.check(diagram.schema, ruled(encode(diagram, model), []))
      if (Result.isFailure(bare)) return
      const sets = probes(diagram.catalog, bare.success)
      const plain = sets.length === 0 ? undefined : (yield* draw(bare.success)).scene
      for (const rules of sets) {
        const why = dishonest(diagram, bare.success, rules, yield* draw(bare.success, rules), plain)
        if (why !== undefined) return yield* broken({ model: bare.success, layout: { rules } }, why)
      }
    }), options)
}
