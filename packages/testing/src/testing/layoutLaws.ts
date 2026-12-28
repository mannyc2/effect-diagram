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
import { broken, countedOver, overModels } from "../internal/testing/run.ts"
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
 * collection (else its first) that sit in one frame: two pins, an alignment, a gap and a nudge. Nothing where no two
 * parts share the first one's frame, and no rules where some do that none can name, as parts with no ids.
 */
const probes = (cat: Part.Catalog, model: unknown): ReadonlyArray<ReadonlyArray<Layout.Rule>> | undefined => {
  const lead = Option.orElse(
    Array.findFirst(cat.collections, (c) => c.role === "node"),
    () => Array.head(cat.collections)
  )
  if (Option.isNone(lead)) return undefined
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
  if (Option.isNone(j) || !named(first)) return Array.some(ids, (_, i) => i > 0 && withFirst(i)) ? [] : undefined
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
  const { catalog, collections } = diagram
  const parts = Array.map(collections, (c) => Array.map(Part.keyed(model, c), ([id]) => `${c.key}/${id}`))
  const drawn = new Map(Array.map(collections, (c, i) => [c.key, parts[i]] as const))
  const groups = Array.filter(catalog.collections, (c) => c.role === "group")
  const isGroup = (key: string) => Array.some(groups, (c) => drawn.get(c.key)?.includes(key) === true)
  /** Each reference a part holds: the part, and the parts its value may name. */
  const links = Array.map(Part.references(catalog.refs, model), ({ i, site, v }) => ({
    part: drawn.get(site.from)?.[i] ?? "",
    names: Array.map(site.to, (to) => `${to}/${globalThis.String(v)}`),
    parent: site.parent === true
  }))
  const naming = (parent: boolean) => (key: string) =>
    Array.flatMap(links, (l) => (l.parent === parent && l.names.includes(key) ? [l.part] : []))
  /** The groups a part sits in: the first group each parent ref of its may name that the model holds. */
  const holding = (key: string) =>
    Array.flatMap(links, (l) => (l.parent && l.part === key ? Array.take(Array.filter(l.names, isGroup), 1) : []))
  const moved = isGroup(k) ? [...reached(k, naming(true))] : [k]
  return new Set([...moved, ...reached(k, holding), ...Array.flatMap(moved, naming(false))])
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

/** Where a part is drawn on one axis: its box's start and end, and its middle, its named point's when it has one. */
type Span = Readonly<Record<"start" | "center" | "end", number>>

const LENGTH = { x: "width", y: "height" } as const
type Axis = keyof typeof LENGTH

/** A drawing as rules speak of it: a part by its key, or by its id in the first collection that holds it. */
const placement = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, scene: Scene.Scene) => {
  const select = Part.select(diagram)
  const keyOf = (name: string): string =>
    String.includes(name, "/")
      ? name
      : Option.match(Array.head(select(model, { ids: [name] })), { onNone: () => name, onSome: Part.key })
  /** A part's own marks, else those that show it among others. */
  const marksOf = (key: string): ReadonlyArray<Scene.Mark> => {
    const shown = Scene.ofPart(scene, key)
    const own = Array.filter(shown, (m) => m.part === key)
    return own.length > 0 ? own : shown
  }
  // A type that names its parts' points places only those: a graph's nodes, not its lines.
  const pointed = Array.some(Record.keys(scene.points), (key) => marksOf(key).length > 0)
  return {
    keyOf,
    keysOf: (targets: Layout.Targets): ReadonlyArray<string> =>
      "length" in targets ? Array.map(targets, keyOf) : Array.map(select(model, targets), Part.key),
    /** Where the layout put a part: none for one it does not place, as a line, or a self-loop with no node drawn. */
    span: (axis: Axis) => (name: string): Option.Option<Span> => {
      const key = keyOf(name)
      const point = scene.points[key]
      const marks = marksOf(key)
      // The lines into a part that a type draws as its own (an event model's arrows) are not in its box.
      const body = Array.filter(marks, (m) => m.role !== "edge")
      const line = body.length < marks.length && Array.every(body, (m) => m.role === "label" || m.role === "note")
      if (marks.length === 0 || (point === undefined && (pointed || line))) return Option.none()
      const box = Scene.bounds(body.length > 0 ? body : marks)
      const start = box[axis]
      const end = start + box[LENGTH[axis]]
      return Option.some({ start, center: point?.[axis] ?? (start + end) / 2, end })
    },
    /** What a pin places a part in: the group its parent ref names, nothing for the drawing. */
    frameOf: (name: string): unknown =>
      Option.getOrUndefined(Option.gen(function*() {
        const { collection, id } = yield* Part.fromKey(keyOf(name))
        const up = yield* Array.findFirst(Part.refsFrom(diagram.catalog, collection), (r) => r.parent === true)
        const coll = yield* Array.findFirst(diagram.collections, (c) => c.key === collection)
        const [, element] = yield* Array.findFirst(Part.keyed(model, coll), ([key]) => key === id)
        return Part.valueAt(element, up.at)
      }))
  }
}
type Placement = ReturnType<typeof placement>

/** A rule with its place in the list, which its pointer names. */
interface Asked<R extends Layout.Rule = Layout.Rule> {
  readonly i: number
  readonly rule: R
}

/** How far the parts an `Align` names are from sharing their centre, start or end, or a `Gap`'s from their distance. */
const missed = (at: Placement, r: Layout.Rule): Option.Option<string> => {
  if (Layout.isAlign(r)) {
    const lines = Array.map(
      Array.getSomes(Array.map(at.keysOf(r.targets), at.span(r.axis))),
      (s) => s[r.at ?? "center"]
    )
    const out = Number.ReducerMax.combineAll(lines) - Number.ReducerMin.combineAll(lines)
    return out > 1 ? Option.some(` on ${r.axis}, is ${out.toFixed(1)} px out`) : Option.none()
  }
  if (!Layout.isGap(r)) return Option.none()
  const span = at.span(r.axis)
  const gap = Option.zipWith(span(r.from), span(r.to), (a, b) => Math.max(b.center - a.center, b.start - a.start))
  const short = Option.filter(gap, (d) => d < r.min - 1)
  return Option.map(short, (d) => `, is ${d.toFixed(1)} px on ${r.axis}, under ${r.min}`)
}

/** The first pin whose part stands off, by more than a px, from where the first pin of its frame puts the frame. */
const pinOff = (at: Placement, pins: ReadonlyArray<Asked<Extract<Layout.Rule, { readonly _tag: "Pin" }>>>) =>
  Array.findFirst(["x", "y"] as const, (axis) => {
    const offs = Array.flatMap(
      pins,
      ({ i, rule }) =>
        Option.match(rule[axis] === undefined ? Option.none() : at.span(axis)(rule.part), {
          onNone: () => [],
          onSome: (s) => [{ i, frame: at.frameOf(rule.part), by: s.center - (rule[axis] ?? 0) }]
        })
    )
    return Array.findFirst(offs, ({ by, frame, i }) => {
      const apart = by - (Array.filter(offs, (o) => o.frame === frame)[0]?.by ?? by)
      return Math.abs(apart) > 1
        ? Option.some(`rule ${i}, Pin, is ${apart.toFixed(1)} px off on ${axis}, not reported`)
        : Option.none()
    })
  })

/** A part's marks' boxes by mark id, a legend's left out. */
const boxesOf = (scene: Scene.Scene, key: string): ReadonlyMap<string, Scene.Box> => {
  const marks = Array.filter(Scene.ofPart(scene, key), (m) => m.role !== "legend")
  return new Map(Array.map(marks, (m) => [m.id, Scene.bounds([m])] as const))
}

/**
 * Why a drawing neither honours nor reports one of its rules, measured on the parts' boxes: aligned parts share their
 * centre, start or end, a gap holds between centres, a nudge moves its parts from where `before` drew them, or every
 * other part from them (`restMoved`), and pins in one frame keep the distances they ask for.
 */
const dishonest = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  rules: ReadonlyArray<Layout.Rule>,
  { problems, scene }: Diagram.Drawn,
  before: Scene.Scene | undefined
): string | undefined => {
  const at = placement(diagram, model, scene)
  const reported = (i: number) =>
    Array.some(problems, (p) => REPORTS.includes(p.code) && String.startsWith(`${p.at}/`, `/layout/rules/${i}/`))
  const asked = Array.filter(Array.map(rules, (rule, i): Asked => ({ i, rule })), ({ i }) => !reported(i))
  /** A nudged part drawn just where `prev` had it, while the parts round it stayed too. */
  const unmoved = (targets: Layout.Targets, prev: Scene.Scene) =>
    Array.findFirst(at.keysOf(targets), (key) => {
      const was = boxesOf(prev, key)
      const now = [...boxesOf(scene, key)]
      return Array.some(now, ([, b]) => b.width * b.height > 0) &&
        Array.every(now, ([id, b]) => sameBox(b, was.get(id))) &&
        !restMoved(prev, scene, coupledParts(diagram, model, key))
    })
  const why = Array.findFirst(asked, ({ i, rule }) => {
    const how = Layout.isNudge(rule) && before !== undefined
      ? Option.map(unmoved(rule.targets, before), (key) => `, leaves ${key} where it was`)
      : missed(at, rule)
    return Option.map(how, (how) => `rule ${i}, ${rule._tag}${how}, not reported`)
  })
  const inForm = (a: Asked): a is Asked<Extract<Layout.Rule, { readonly _tag: "Pin" }>> =>
    Layout.isPin(a.rule) && (a.rule.form === undefined || a.rule.form === scene.fit.form)
  return Option.getOrUndefined(Option.orElse(why, () => pinOff(at, Array.filter(asked, inForm))))
}

/** A model's own layout rules, read through their Schema. */
const isRules = /*#__PURE__*/ Schema.is(/*#__PURE__*/ Schema.Array(Layout.Rule))

/** Why a run of `layoutHonest` that measured no rule checked nothing. */
const UNASKED = "no model it drew has a rule, or two parts in one frame to give one: draw more (`runs`)"

/**
 * Every layout rule in a model is honoured, or reported `unhonored`, `unmet`, `clash` or `pin-against-flow` at its pointer
 * (`/layout/rules/<i>`): each model's own rules, and rules of each kind the law gives two of its parts in the draw's
 * layout layer, one kind at a time, on the model without its own. Honoured is measured on the drawn parts' boxes for
 * `Pin`, `Align`, `Gap` and `Nudge` (its own nudge: how far a part moves is the type's, a pie pulling a slice out
 * along its bisector); the other kinds count as honoured unless reported. A run whose models gave it no two parts to
 * ask a rule of checked nothing, and fails; two parts with no ids are two that no rule can name, so they hold.
 */
export const layoutHonest = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<void, LawError, Text.TextMetrics> => {
  const draw = (model: M, rules?: ReadonlyArray<Layout.Rule>) =>
    Diagram.drawTotal(diagram, model, { look: options?.look, ...(rules && { layout: { rules } }) })
  return countedOver(
    "layoutHonest",
    diagram,
    options,
    UNASKED,
    (tally) =>
      overModels("layoutHonest", diagram, (model) =>
        Effect.gen(function*() {
          const own = Part.valueAt(model, ["layout", "rules"])
          if (isRules(own) && own.length > 0) {
            const why = dishonest(diagram, model, own, yield* draw(model), undefined)
            if (why !== undefined) return yield* broken({ model }, why)
            tally.checked += 1
          }
          // Without its own rules, through its Schema, so the law's are the only ones and keep their pointers.
          const bare = Data.check(diagram.schema, ruled(encode(diagram, model), []))
          if (Result.isFailure(bare)) return
          const sets = probes(diagram.catalog, bare.success)
          if (sets === undefined) return
          tally.checked += 1
          const plain = sets.length === 0 ? undefined : (yield* draw(bare.success)).scene
          for (const rules of sets) {
            const why = dishonest(diagram, bare.success, rules, yield* draw(bare.success, rules), plain)
            if (why !== undefined) return yield* broken({ model: bare.success, layout: { rules } }, why)
          }
        }), options)
  )
}
