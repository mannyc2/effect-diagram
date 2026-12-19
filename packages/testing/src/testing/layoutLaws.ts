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
import * as Graph from "effect/Graph"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { encode, isRec } from "../internal/testing/doc.ts"
import { broken, overModels } from "../internal/testing/run.ts"
import { isAlign, isGap, isNudge, isPin } from "../internal/testing/tags.ts"
import type { LawOptions, LawResult } from "./models.ts"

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

const splitKey = (k: string): Option.Option<Part.Ref> =>
  Option.map(String.indexOf(k, "/"), (i) => ({ collection: String.slice(k, 0, i), id: String.slice(k, i + 1) }))

type KeyedByColl = ReadonlyMap<string, ReadonlyArray<readonly [string, unknown]>>

/** Part keys as the vertices of an `effect/Graph`: each made the first time an edge names it. */
interface KeyGraph {
  readonly graph: Graph.DirectedGraph<string, undefined>
  readonly at: ReadonlyMap<string, Graph.NodeIndex>
}

const keyGraph = (build: (edge: (from: string, to: string) => void) => void): KeyGraph => {
  const at = new Map<string, Graph.NodeIndex>()
  const graph = Graph.directed<string, undefined>((g) => {
    const node = (key: string) => {
      const known = at.get(key)
      if (known !== undefined) return known
      const made = Graph.addNode(g, key)
      at.set(key, made)
      return made
    }
    build((from, to) => {
      Graph.addEdge(g, node(from), node(to), undefined)
    })
  })
  return { graph, at }
}

/** The parts `k` reaches along the graph's edges (`incoming`: against them), `k` among them. */
const reached = (g: KeyGraph, k: string, direction: "outgoing" | "incoming"): ReadonlyArray<string> => {
  const start = g.at.get(k)
  return start === undefined ? [k] : Array.fromIterable(Graph.values(Graph.dfs(g.graph, { start: [start], direction })))
}

/** The parts with an edge into `k`. */
const naming = (g: KeyGraph, k: string): ReadonlyArray<string> => {
  const at = g.at.get(k)
  return at === undefined
    ? []
    : Array.flatMap(Graph.neighborsDirected(g.graph, at, "incoming"), (i) => Option.toArray(Graph.getNode(g.graph, i)))
}

/**
 * A model's part structure as three graphs over part keys: `within` (each part to every part its parent refs name),
 * `group` (each part to the group it sits in: a parent ref's first group collection holding the id, read from the
 * first element of the part's key) and `names` (each part to every part its other refs name).
 */
const structure = <M, E>(diagram: Diagram.Diagram<M, E>, model: M) => {
  const { refs } = diagram.catalog
  const roles = new Map(Array.map(diagram.catalog.collections, (c) => [c.key, c.role] as const))
  const byColl: KeyedByColl = new Map(Array.map(diagram.collections, (c) => [c.key, Part.keyed(model, c)] as const))
  const ids = new Map(Array.map(Array.fromIterable(byColl), ([c, els]) => [c, new Set(Array.map(els, ([id]) => id))]))
  const along = (parent: boolean) =>
    keyGraph((edge) => {
      for (const r of refs) {
        if (r.parent !== parent) continue
        for (const [id, el] of byColl.get(r.from) ?? []) {
          for (const v of refValues(el, r.at)) for (const to of r.to) edge(`${r.from}/${id}`, `${to}/${v}`)
        }
      }
    })
  const group = keyGraph((edge) => {
    for (const r of refs) {
      if (!r.parent) continue
      const seen = new Set<string>()
      for (const [id, el] of byColl.get(r.from) ?? []) {
        if (seen.has(id)) continue
        seen.add(id)
        for (const v of refValues(el, r.at)) {
          const hit = Array.findFirst(r.to, (to) => roles.get(to) === "group" && ids.get(to)?.has(v) === true)
          if (Option.isSome(hit)) edge(`${r.from}/${id}`, `${hit.value}/${v}`)
        }
      }
    }
  })
  return { roles, within: along(true), group, names: along(false) }
}

/**
 * Parts structurally coupled to `k`: `k` itself (plus its members when `k` is a group), enclosing groups that resize
 * around `k`, and parts with non-parent references to them (incident edges, self-loops, attached notes) that move with
 * `k` or stretch between `k` and the rest of the diagram.
 */
const coupledParts = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, k: string): ReadonlySet<string> => {
  const start = splitKey(k)
  if (Option.isNone(start)) return new Set([k])
  const { roles, within, group, names } = structure(diagram, model)
  const moved = roles.get(start.value.collection) === "group" ? reached(within, k, "incoming") : [k]
  return new Set([
    ...moved,
    ...reached(group, k, "outgoing"),
    ...Array.flatMap(moved, (m) => naming(names, m))
  ])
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
  const pins = new Map<
    unknown,
    Array<{ readonly i: number; readonly x: number | undefined; readonly y: number | undefined }>
  >()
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
      // Keyed by the frame's own value: the drawing, and a part whose parent is unset, are one frame.
      const p = Option.getOrUndefined(parent(r.part))
      const delta = (a: "x" | "y") => (r[a] === undefined ? undefined : centre(r.part, b, a) - r[a])
      const pin = { i, x: delta("x"), y: delta("y") }
      const held = pins.get(p)
      if (held === undefined) pins.set(p, [pin])
      else held.push(pin)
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
  for (const frame of pins.values()) {
    for (const axis of ["x", "y"] as const) {
      const set = Array.flatMap(frame, (f) => (f[axis] === undefined ? [] : [{ i: f.i, d: f[axis] }]))
      const first = set[0]
      const off = first === undefined ? Option.none() : Array.findFirst(set, (f) => Math.abs(f.d - first.d) > 1)
      if (first !== undefined && Option.isSome(off)) {
        return `rule ${off.value.i}, Pin, is ${(off.value.d - first.d).toFixed(1)} px off on ${axis}, not reported`
      }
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
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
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
