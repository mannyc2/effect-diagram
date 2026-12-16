/**
 * Where the layout puts things: every layout rule is honoured or reported (`layoutHonest`), and where a part is drawn,
 * on the scene shown (`geometry`, R-CHAR-39).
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
import { broken, failed, overModels } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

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

/**
 * Whether every other part's marks moved alike between two drawings, by a px or more, each keeping its size: a part
 * that stands where it was has then moved against all the rest. A type that makes room for a move in its frame shows
 * it so: a pie pulls a thin first slice straight up as its centre goes as far down.
 */
const restMoved = (prev: Scene.Scene, scene: Scene.Scene, k: string): boolean => {
  const rest = (s: Scene.Scene) =>
    Array.filter(
      s.marks,
      (m) =>
        m.role !== "legend" && m.part !== undefined && m.part !== k &&
        !(m.parts !== undefined && Array.contains(m.parts, k))
    )
  const was = new Map(Array.map(rest(prev), (m) => [m.id, Scene.bounds([m])] as const))
  const moves = Array.flatMap(rest(scene), (m) => {
    const a = Scene.bounds([m])
    const b = was.get(m.id)
    return b === undefined ? [] : [{ dx: a.x - b.x, dy: a.y - b.y, sized: sameBox({ ...a, x: b.x, y: b.y }, b) }]
  })
  return Option.match(Array.head(moves), {
    onNone: () => false,
    onSome: (first) =>
      Math.hypot(first.dx, first.dy) >= 1 &&
      Array.every(moves, (m) => m.sized && Math.max(Math.abs(m.dx - first.dx), Math.abs(m.dy - first.dy)) < 1)
  })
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
        Array.every(now, ([id, a]) => sameBox(a, was.get(id))) && !restMoved(prev, scene, k)
      ) {
        return `${rule}, leaves ${t} where it was, not reported`
      }
    }
    return undefined
  }
  const checkRule = (i: number, r: Layout.Rule): string | undefined => {
    const rule = `rule ${i}, ${r._tag}`
    if (r._tag === "Pin" && (r.form === undefined || r.form === scene.fit.form)) {
      const b = placed(r.part)
      if (!b) return undefined
      // Keyed by the frame's own value: the drawing, and a part whose parent is unset, are one frame.
      const p = Option.getOrUndefined(parent(r.part))
      const delta = (a: "x" | "y") => (r[a] === undefined ? undefined : centre(r.part, b, a) - r[a])
      const pin = { i, x: delta("x"), y: delta("y") }
      const held = pins.get(p)
      if (held === undefined) pins.set(p, [pin])
      else held.push(pin)
    } else if (r._tag === "Align") {
      const [axis, size] = r.axis === "x" ? (["x", "width"] as const) : (["y", "height"] as const)
      const at = Array.flatMap(named(r.targets), (t) => {
        const b = placed(t)
        return !b ? [] : [!r.at || r.at === "center" ? centre(t, b, axis) : b[axis] + (r.at === "end" ? b[size] : 0)]
      })
      const spread = Number.ReducerMax.combineAll(at) - Number.ReducerMin.combineAll(at)
      if (at.length > 1 && spread > 1) return `${rule} on ${r.axis}, is ${spread.toFixed(1)} px out, not reported`
    } else if (r._tag === "Gap") {
      const a = placed(r.from)
      const b = placed(r.to)
      const d = a && b ? Math.max(centre(r.to, b, r.axis) - centre(r.from, a, r.axis), b[r.axis] - a[r.axis]) : Infinity
      if (d < r.min - 1) return `${rule}, is ${d.toFixed(1)} px on ${r.axis}, under ${r.min}, not reported`
    } else if (r._tag === "Nudge" && before) return checkNudge(r.targets, rule, before)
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

// ---------------------------------------------------------------------------------------------------------------
// Where a part is drawn (R-CHAR-39)
// ---------------------------------------------------------------------------------------------------------------

/** The marks a name picks: the mark of that id, else the marks that show that part. */
const marksOf = (scene: Scene.Scene, name: string): ReadonlyArray<Scene.Mark> => {
  return Option.match(Scene.find(scene, name), { onNone: () => Scene.ofPart(scene, name), onSome: (mark) => [mark] })
}

/** Points along a mark's outline as drawn, its transform applied, at most a quarter pixel apart. */
const along = (mark: Scene.Mark): Array<Scene.Point> => {
  const o = Scene.outline(mark)
  const n = Number.clamp(Math.ceil(Scene.length(o) * 4), { minimum: 8, maximum: 4096 })
  const [a, b, c, d, e, f] = mark.transform ?? [1, 0, 0, 1, 0, 0]
  return Array.makeBy(n + 1, (i) => {
    const { x, y } = Scene.pointAt(o, { share: i / n }).point
    return { x: a * x + c * y + e, y: b * x + d * y + f }
  })
}

const nearest = (marks: ReadonlyArray<Scene.Mark>, p: Scene.Point): number =>
  Array.reduce(marks, Infinity, (d, m) => Math.min(d, Scene.distance(m, p)))

/** How deep a point lies in the closed marks: its distance to the rim of one it is inside, else 0. */
const depth = (marks: ReadonlyArray<Scene.Mark>) => {
  const rims = Array.map(Array.filter(marks, (m) => Array.some(Scene.outline(m).contours, (c) => c.closed)), (m) => {
    const contours = Array.map(Scene.outline(m).contours, ({ points: p }) => ({
      points: [...p, ...p.slice(-2), ...p.slice(0, 2), ...p.slice(0, 2)],
      closed: false
    }))
    return [m, { ...m, _tag: "Path", outline: Scene.cubicOutline(contours) }] as const
  })
  return (p: Scene.Point) =>
    Array.reduce(rims, 0, (d, [m, rim]) => (Scene.distance(m, p) > 0 ? d : Math.max(d, Scene.distance(rim, p))))
}

const most = (marks: ReadonlyArray<Scene.Mark>, f: (p: Scene.Point) => number): number =>
  Array.reduce(Array.flatMap(marks, along), 0, (d, p) => Math.max(d, f(p)))

const least = (from: ReadonlyArray<Scene.Mark>, to: ReadonlyArray<Scene.Mark>): number =>
  Array.reduce(Array.flatMap(from, along), Infinity, (d, p) => Math.min(d, nearest(to, p)))

/**
 * Checks where a part is drawn, on the scene that is shown rather than in the model (R-CHAR-39): `part` (a mark id
 * or part key) in `scene`, or in `timeline.at(t)` for a time, against a target within `tolerance` px (default 0.5).
 * `near`: its outline reaches a point or another part; `inside`: it lies within a box or another part; `apart`: it
 * overlaps none of the parts named. A miss reports the distance in `message`. Plain.
 *
 * Outlines are measured as drawn (`Scene.distance`), at points a quarter pixel apart; a line has no inside, so it
 * overlaps a shape it runs into, never another line.
 */
export const geometry = (
  scene: Scene.Scene,
  part: string,
  expect:
    | { readonly near: Scene.Point | string }
    | { readonly inside: Scene.Box | string }
    | { readonly apart: ReadonlyArray<string> },
  tolerance = 0.5
): LawResult => {
  const ok: LawResult = { law: "geometry", ok: true }
  const own = marksOf(scene, part)
  const targets = "apart" in expect ? expect.apart : "near" in expect ? [expect.near] : [expect.inside]
  const missing = Array.findFirst(
    [part, ...targets],
    (t): t is string => typeof t === "string" && marksOf(scene, t).length === 0
  )
  if (Option.isSome(missing)) return failed("geometry", { part, ...expect }, `${missing.value} is not drawn`)
  const name = (t: Scene.Point | Scene.Box | string) =>
    typeof t === "string" ? t : "width" in t ? `${t.x}, ${t.y}, ${t.width} x ${t.height}` : `${t.x}, ${t.y}`
  const check = (d: number, miss: (d: number) => string): LawResult =>
    d <= tolerance ? ok : failed("geometry", { part, ...expect }, `${part} ${miss(Number.round(d, 1))}`)
  if ("near" in expect) {
    const to = expect.near
    const theirs = typeof to === "string" ? marksOf(scene, to) : []
    const d = typeof to === "string" ? Math.min(least(own, theirs), least(theirs, own)) : nearest(own, to)
    return check(d, (d) => `is ${d} px from ${name(to)}`)
  }
  if ("inside" in expect) {
    const box = expect.inside
    const within = typeof box === "string"
      ? marksOf(scene, box)
      : [{ _tag: "Rect", id: "", role: "note", ...box } as const]
    return check(most(own, (p) => nearest(within, p)), (d) => `reaches ${d} px outside ${name(box)}`)
  }
  for (const other of expect.apart) {
    const theirs = marksOf(scene, other)
    const d = Math.max(most(own, depth(theirs)), most(theirs, depth(own)))
    if (d > tolerance) return check(d, (d) => `overlaps ${other} by ${d} px`)
  }
  return ok
}
