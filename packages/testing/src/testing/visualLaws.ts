/**
 * The Visual laws (specs/02 §4): Stage 1 and Stage 2 of `Visual` keep their promises on visuals drawn at random.
 *
 * - `ownership`: two relations writing one dimension of a node, or a relation writing what a container places, fail
 *   with `LayoutError("Overconstrained")` naming both.
 * - `cycle`: relations that read what each other write fail with `LayoutError("Cycle")` listing just the members.
 * - `prepareDeterminism`: independent relations in any order give an `Equal` scene.
 * - `localizeSeals`: `localize(qualify(v, p))` shows no name inside it to relations or `boxOf` outside.
 * - `cacheSound`: preparing each step of an edit sequence with `previous` gives the scene a cold preparation does.
 * - `connectAttached`: after Stage 2 moves nodes, every connector still ends on its nodes' outlines (half a pixel),
 *   and an orthogonal route keeps every segment on an axis.
 * - `bounds`: every mark of a stacked, gridded or padded visual lies within the scene's size.
 * - `contiguousGroups`: the marks of each group are one run, as writers draw them, and each group is listed once (a
 *   scene drawn again with a visual behind it too).
 * - `idsOnce`: no id names two marks of a drawn scene, nor two groups, an id given twice or a scene brought in twice
 *   too; or of the scenes given.
 *
 * Each law checks a guide visual first and then `runs` (50 unless given) drawn with `effect/Arbitrary`; a failure
 * carries the shrunk counterexample and the token that replays it (`LawResult`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import {
  attachedVisual,
  AttachSchema,
  type Box,
  BoxSchema,
  detached,
  GUIDE_ATTACH,
  GUIDE_POSED,
  GUIDE_SHAPED,
  int,
  type Move,
  placedOf
} from "../internal/testing/attached.ts"
import { CardSchema, GUIDE_NAMED, LayoutSchema, namedVisual, twice } from "../internal/testing/named.ts"
import { broken, check } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

/** How a Visual law runs: how many visuals it draws, from which seed, a replay token, and the look. */
export type VisualLawOptions = Pick<LawOptions, "runs" | "seed" | "replay" | "look">

const EditSchema = /*#__PURE__*/ Schema.Struct({ at: /*#__PURE__*/ int(0, 255), w: /*#__PURE__*/ int(4, 80) })
type Edit = typeof EditSchema.Type

const boxes = (minLength: number, maxLength = 6) =>
  Arbitrary.array(Arbitrary.schema(BoxSchema), { minLength, maxLength })

const GUIDE: Array<Box> = [{ w: 40, h: 20 }, { w: 30, h: 50 }, { w: 20, h: 20 }, { w: 50, h: 30 }]

const refsOf = (bs: ReadonlyArray<Box>): ReadonlyArray<Visual.Ref> => Array.map(bs, (_, i) => Visual.ref(`n${i}`))

/** A box bound to its ref, its mark's id the ref's name. */
const nodeOf = (b: Box, r: Visual.Ref): Visual.Visual<"sync"> =>
  Visual.rect({ width: b.w, height: b.h }).pipe(Visual.bind(r), Visual.withId(r.id))

const nodes = (bs: ReadonlyArray<Box>, refs: ReadonlyArray<Visual.Ref>) => Array.zipWith(bs, refs, nodeOf)

const optionsOf = (options: VisualLawOptions | undefined) => (options?.look === undefined ? {} : { look: options.look })

/** The visual prepared, a `LayoutError` a broken law at `at`. */
const prepared = (
  v: Visual.Visual,
  at: unknown,
  options: VisualLawOptions | undefined,
  previous?: Visual.PreparedVisual
) =>
  Visual.prepare(v, { ...optionsOf(options), ...(previous === undefined ? {} : { previous }) }).pipe(
    Effect.mapError((e) => ({ at, message: `${e.reason} at ${e.node}: ${e.detail ?? Array.join(e.owners, ", ")}` }))
  )

/** The `LayoutError` preparing the visual fails with; preparing it is a broken law at `at`. */
const failure = (v: Visual.Visual, at: unknown, options: VisualLawOptions | undefined) =>
  Effect.flatMap(
    Effect.result(Visual.prepare(v, optionsOf(options))),
    (r) => (Result.isFailure(r) ? Effect.succeed(r.failure) : broken(at, "prepared, but should have failed"))
  )

const sameSet = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && Array.every(a, (x) => Array.contains(b, x))

// ── ownership and cycles ─────────────────────────────────────────────────────

/**
 * Two relations writing one dimension, and a relation writing what a row places: `Overconstrained`, both named. Two
 * relations given no id that write the same refs on the same axis (two aligns to different guides, two distributes
 * at different gaps) get the same made-up id, and still fail with `Overconstrained` naming two owners apart, each the
 * id of one of them.
 */
export const ownership = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check("ownership", boxes(2), [GUIDE], (bs) =>
    Effect.gen(function*() {
      const refs = refsOf(bs)
      const twice = Visual.canvas(nodes(bs, refs)).pipe(Visual.withRelations([
        Visual.align("left", refs, { id: "one" }),
        Visual.align("right", refs, { id: "two" })
      ]))
      const e = yield* failure(twice, { boxes: bs, relations: "left+right" }, options)
      if (e.reason !== "Overconstrained" || !sameSet(e.owners, ["one", "two"])) {
        return yield* broken({ boxes: bs }, `two aligns on x failed with ${e.reason} [${Array.join(e.owners, ", ")}]`)
      }
      const unnamed: ReadonlyArray<readonly [string, Visual.Relation, Visual.Relation]> = [
        ["align", Visual.align("left", refs), Visual.align("left", refs, { guide: "max" })],
        [
          "distribute",
          Visual.distribute("horizontal", refs, { spacing: 10 }),
          Visual.distribute("horizontal", refs, { spacing: 50 })
        ]
      ]
      for (const [kind, r, s] of unnamed) {
        const clash = Visual.canvas(nodes(bs, refs)).pipe(Visual.withRelations([r, s]))
        const g = yield* failure(clash, { boxes: bs, relations: `two ${kind}s, no ids` }, options)
        const o0 = g.owners[0] ?? ""
        const o1 = g.owners[1] ?? ""
        const named = String.startsWith(r.id)(o0) && String.startsWith(s.id)(o1)
        if (g.reason !== "Overconstrained" || g.owners.length !== 2 || o0 === o1 || !named) {
          return yield* broken(
            { boxes: bs, relations: `two ${kind}s, no ids` },
            `two ${kind}s with no id failed with ${g.reason} [${Array.join(g.owners, ", ")}]`
          )
        }
      }
      const placed = Visual.row(nodes(bs, refs)).pipe(Visual.withRelations([Visual.align("left", refs, { id: "own" })]))
      const f = yield* failure(placed, { boxes: bs, relations: "row+left" }, options)
      if (f.reason !== "Overconstrained" || f.owners.length !== 2 || !Array.contains(f.owners, "own")) {
        return yield* broken({ boxes: bs }, `an align in a row failed with ${f.reason} [${Array.join(f.owners, ", ")}]`)
      }
    }), options)

/** Relations reading what each other write: `Cycle`, listing the cycle's members and no other relation. */
export const cycle = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check("cycle", boxes(2), [GUIDE], (bs) =>
    Effect.gen(function*() {
      const refs = refsOf(bs)
      const a = refs[0] ?? Visual.ref("n0")
      const b = refs[1] ?? Visual.ref("n1")
      const v = Visual.canvas(nodes(bs, refs)).pipe(Visual.withRelations([
        Visual.align("top", refs, { id: "tops" }),
        Visual.align("left", [a, b], { id: "ab" }),
        Visual.distribute("horizontal", [b, a], { spacing: 4, id: "ba" })
      ]))
      const e = yield* failure(v, { boxes: bs }, options)
      if (e.reason !== "Cycle" || !sameSet(e.owners, ["ab", "ba"])) {
        return yield* broken({ boxes: bs }, `the cycle failed with ${e.reason} [${Array.join(e.owners, ", ")}]`)
      }
    }), options)

// ── determinism and sealing ──────────────────────────────────────────────────

const OrderSchema = /*#__PURE__*/ Schema.Struct({
  boxes: /*#__PURE__*/ Schema.Tuple([BoxSchema, BoxSchema, BoxSchema, BoxSchema]),
  keys: /*#__PURE__*/ Schema.Tuple([
    /*#__PURE__*/ int(0, 255),
    /*#__PURE__*/ int(0, 255),
    /*#__PURE__*/ int(0, 255),
    /*#__PURE__*/ int(0, 255)
  ]),
  spacing: /*#__PURE__*/ int(0, 40),
  /**
   * Each box in a canvas of its own, the pairs in two columns that centre them: each relation then reaches across
   * subtrees, and moving a box resizes its canvas, which its column centres again.
   */
  nested: Schema.Boolean
})
type OrderCase = typeof OrderSchema.Type

const GUIDE_ORDER: OrderCase = {
  boxes: [{ w: 40, h: 20 }, { w: 30, h: 50 }, { w: 20, h: 20 }, { w: 50, h: 30 }],
  keys: [3, 2, 1, 0],
  spacing: 12,
  nested: false
}

const GUIDE_NESTED: OrderCase = {
  boxes: [{ w: 40, h: 20 }, { w: 30, h: 50 }, { w: 20, h: 20 }, { w: 50, h: 30 }],
  keys: [3, 2, 1, 0],
  spacing: 12,
  nested: true
}

/** The four boxes free in one canvas, or each in a canvas of its own in two centred columns, side by side. */
const ordered = (c: OrderCase, refs: ReadonlyArray<Visual.Ref>): Visual.Visual<"sync"> => {
  const kids = nodes(c.boxes, refs)
  if (!c.nested) return Visual.canvas(kids)
  const lone = (i: number) => Visual.canvas(Option.toArray(Array.get(kids, i)))
  return Visual.row([
    Visual.column([lone(0), lone(1)], { gap: 8, align: "center" }),
    Visual.column([lone(2), lone(3)], { gap: 8, align: "center" })
  ], { gap: 16 })
}

/** Why the relations do not hold where they were drawn, if they do not: each by its own definition, to 1e-4 px. */
const unheld = (p: Visual.PreparedVisual, c: OrderCase): Option.Option<string> => {
  const box = (i: number) => Option.getOrElse(p.boxOf(`n${i}`), () => ({ x: NaN, y: NaN, width: NaN, height: NaN }))
  const b0 = box(0)
  const b1 = box(1)
  const b2 = box(2)
  const b3 = box(3)
  const held: ReadonlyArray<readonly [string, number, number]> = [
    ["r0: n1's top at n0's", b1.y, b0.y],
    ["r1: n1's left the spacing after n0's right", b1.x, b0.x + b0.width + c.spacing],
    ["r2: n3's left at n2's", b3.x, b2.x],
    ["r3: n3's top the spacing below n2's bottom", b3.y, b2.y + b2.height + c.spacing]
  ]
  return Option.map(
    Array.findFirst(held, ([, got, want]) => !(Math.abs(got - want) <= 1e-4)),
    ([what, got, want]) => `${what}: ${got}, not ${want}`
  )
}

/** A shuffle: by the drawn key, then by place. */
const byKey: Order.Order<readonly [number, number]> = /*#__PURE__*/ Order.mapInput(
  Order.Number,
  ([key, at]: readonly [number, number]) => key * 256 + at
)

/**
 * Independent relations, declared in any order: an `Equal` scene, in which each relation holds. Over boxes free in a
 * canvas and boxes each in a canvas of its own in centred columns, which the relations reach across.
 */
export const prepareDeterminism = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check(
    "prepareDeterminism",
    Arbitrary.schema(OrderSchema),
    [GUIDE_ORDER, GUIDE_NESTED],
    (c) =>
      Effect.gen(function*() {
        const refs = refsOf(c.boxes)
        const n0 = refs[0]
        const n1 = refs[1]
        const n2 = refs[2]
        const n3 = refs[3]
        if (n0 === undefined || n1 === undefined || n2 === undefined || n3 === undefined) return
        const relations = [
          Visual.align("top", [n0, n1], { id: "r0" }),
          Visual.distribute("horizontal", [n0, n1], { spacing: c.spacing, id: "r1" }),
          Visual.align("left", [n2, n3], { id: "r2" }),
          Visual.distribute("vertical", [n2, n3], { spacing: c.spacing, id: "r3" })
        ]
        const order = Array.sort(Array.map(c.keys, (k, i) => [k, i] as const), byKey)
        const shuffled = Array.flatMap(order, ([, i]) => Option.toArray(Array.get(relations, i)))
        const draw = (rs: ReadonlyArray<Visual.Relation>) =>
          prepared(ordered(c, refs).pipe(Visual.withRelations(rs)), c, options)
        const a = yield* draw(relations)
        const b = yield* draw(shuffled)
        if (!Equal.equals(a.scene, b.scene)) {
          return yield* broken(c, "the relations in another order drew another scene")
        }
        const why = unheld(a, c)
        if (Option.isSome(why)) {
          return yield* broken(c, why.value)
        }
      }),
    options
  )

/**
 * `localize(qualify(v, p))`: no name inside resolves outside, short or qualified, for a relation or `boxOf`; and the
 * sealed visual prepared on its own, as the root, shows `boxOf` none of them either.
 */
export const localizeSeals = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check("localizeSeals", boxes(1), [GUIDE], (bs) =>
    Effect.gen(function*() {
      const refs = refsOf(bs)
      const out = Visual.ref("outside")
      const sealed = Visual.canvas(nodes(bs, refs)).pipe(Visual.qualify("p"), Visual.localize)
      const v = Visual.canvas([sealed, Visual.rect({ width: 10, height: 10 }).pipe(Visual.bind(out))])
      const whole = yield* prepared(v, { boxes: bs }, options)
      const alone = yield* prepared(sealed, { boxes: bs, root: true }, options)
      for (const r of refs) {
        for (const name of [r.id, `p.${r.id}`]) {
          if (Option.isSome(whole.boxOf(name))) return yield* broken({ boxes: bs, name }, `boxOf finds "${name}"`)
          if (Option.isSome(alone.boxOf(name))) {
            return yield* broken({ boxes: bs, name, root: true }, `boxOf finds "${name}" in a sealed root`)
          }
          const e = yield* failure(
            v.pipe(Visual.withRelations([Visual.align("left", [Visual.ref(name), out])])),
            { boxes: bs, name },
            options
          )
          if (e.reason !== "Unresolved") {
            return yield* broken({ boxes: bs, name }, `a relation on "${name}" failed with ${e.reason}`)
          }
        }
      }
    }), options)

// ── the Stage-1 cache ────────────────────────────────────────────────────────

/** A card's box, faded: its id and its opacity given in one order, or (`flipped`) the other. */
const cardOf = (b: Box, r: Visual.Ref, flipped: boolean): Visual.Visual<"sync"> => {
  const box = Visual.rect({ width: b.w, height: b.h })
  return flipped
    ? box.pipe(Visual.withOpacity(0.9), Visual.bind(r), Visual.withId(r.id))
    : box.pipe(Visual.bind(r), Visual.withId(r.id), Visual.withOpacity(0.9))
}

const cards = (bs: ReadonlyArray<Box>, flipped = false): Visual.Visual<"sync"> => {
  const refs = refsOf(bs)
  const rows = Array.map(
    Array.zip(bs, refs),
    ([b, r], i) =>
      Visual.row([cardOf(b, r, flipped), Visual.text(`card ${i}`, { size: 12 })], { gap: 6, align: "center" })
  )
  const ends = [refs[0], refs[refs.length - 1]]
  const links = ends[0] === undefined || ends[1] === undefined || ends[0] === ends[1]
    ? []
    : [Visual.connect(ends[0].right, ends[1].right, { route: "orthogonal", id: "link" })]
  return Visual.column(rows, { gap: 10 }).pipe(Visual.withOverlay(links), Visual.pad(8))
}

const edited = (bs: ReadonlyArray<Box>, e: Edit): ReadonlyArray<Box> =>
  Array.map(bs, (b, i) => (i === e.at % bs.length ? { ...b, w: e.w } : b))

/**
 * Each step of an edit sequence prepared with the last as `previous`: the scene a cold preparation gives. The cache
 * finds a subtree by its hash and checks it with `Equal`, so a visual built with its modifiers in another order (an id
 * and an opacity, either first) is `Equal` to it and hashes alike; the steps are built in either order in turn.
 */
export const cacheSound = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check<readonly [Array<Box>, Array<Edit>], Text.TextMetrics>(
    "cacheSound",
    Arbitrary.all([boxes(1), Arbitrary.array(Arbitrary.schema(EditSchema), { maxLength: 6 })]),
    [[GUIDE, [{ at: 1, w: 70 }, { at: 1, w: 70 }, { at: 3, w: 8 }]]],
    ([start, steps]) =>
      Effect.gen(function*() {
        let bs: ReadonlyArray<Box> = start
        const one = cards(bs)
        const other = cards(bs, true)
        if (!Equal.equals(one, other) || Hash.hash(one) !== Hash.hash(other)) {
          return yield* broken(
            { start },
            `built with its modifiers in another order, a visual is ${
              Equal.equals(one, other) ? "Equal but hashes apart" : "not Equal"
            }`
          )
        }
        let warm = yield* prepared(cards(bs), { boxes: bs }, options)
        for (const [step, i] of Array.map(steps, (step, i) => [step, i] as const)) {
          bs = edited(bs, step)
          const cold = yield* prepared(cards(bs), { boxes: bs }, options)
          warm = yield* prepared(cards(bs, i % 2 === 0), { boxes: bs }, options, warm)
          if (!Equal.equals(cold.scene, warm.scene)) {
            return yield* broken({ start, steps, at: step }, "with previous, the scene differs from a cold one")
          }
        }
      }),
    options
  )

// ── connectors under live moves ──────────────────────────────────────────────

/**
 * After Stage 2 moves nodes, every connector ends on its nodes, an orthogonal one keeps to the axes, and a callout's
 * leader ends on its target; with the nodes and links in a posed group too (moved, turned and scaled), where they are
 * drawn. Each node's box is worked out by hand from the row, and the group's map from its pose. A node may be concave
 * (a slot in its right half) or a ring (its hole the first contour): a connector ends on its outer side, which for each
 * of these is its box's, not on a slot's wall or the hole's edge inside it.
 */
export const connectAttached = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check(
    "connectAttached",
    Arbitrary.schema(AttachSchema),
    [GUIDE_ATTACH, GUIDE_POSED, GUIDE_SHAPED],
    (c) =>
      Effect.gen(function*() {
        const refs = refsOf(c.boxes)
        const ready = yield* prepared(attachedVisual(c, refs), c, options)
        const poses = new Map(
          Array.zipWith(refs, c.moves, (r, m: Move): [string, Scene.Pose] => [r.id, { x: m.dx, y: m.dy }])
        )
        const scene = Visual.evaluate(ready, { poses })
        const { boxAt, maps } = placedOf(c)
        for (const i of Array.makeBy(refs.length - 1, (i) => i)) {
          const why = detached(scene, `e${i}`, [boxAt(i), boxAt(i + 1)], c.route === "orthogonal", maps)
          if (Option.isSome(why)) return yield* broken(c, why.value)
        }
        const leader = detached(scene, "note", [undefined, boxAt(0)], false, maps)
        if (Option.isSome(leader)) return yield* broken(c, leader.value)
      }),
    options
  )

// ── what the scene holds ─────────────────────────────────────────────────────

const PlaceSchema = /*#__PURE__*/ Schema.Struct({ x: /*#__PURE__*/ int(-120, 120), y: /*#__PURE__*/ int(-120, 120) })

const ShapeSchema = /*#__PURE__*/ Schema.Struct({
  kind: /*#__PURE__*/ Schema.Literals(["row", "column", "grid", "zStack", "canvas"]),
  gap: /*#__PURE__*/ int(0, 30),
  padding: /*#__PURE__*/ int(0, 30),
  /** Where a canvas places each box (in turn), either side of its origin. */
  places: /*#__PURE__*/ Schema.Tuple([PlaceSchema, PlaceSchema, PlaceSchema]),
  /** A canvas inside another, so the boxes placed are not the scope's own children. */
  nested: Schema.Boolean,
  /** Whether a surround is drawn, and which boxes it takes (box i when bit i is set; none, an empty surround). */
  framed: Schema.Boolean,
  frame: /*#__PURE__*/ int(0, 15),
  /** The relations at the root (padding inside them), or padded at the root (relations inside the padding). */
  atRoot: Schema.Boolean
})
type Shape = typeof ShapeSchema.Type

const shaped = (bs: ReadonlyArray<Box>, s: Shape): Visual.Visual<"sync"> => {
  const refs = refsOf(bs)
  const kids = nodes(bs, refs)
  const placed = () => {
    const canvas = Visual.canvas(
      Array.map(kids, (k, i) => k.pipe(Visual.place(s.places[i % 3] ?? { x: 0, y: 0 })))
    )
    return s.nested ? Visual.canvas([canvas]) : canvas
  }
  const inner = s.kind === "row"
    ? Visual.row(kids, { gap: s.gap, align: "center" })
    : s.kind === "column"
    ? Visual.column(kids, { gap: s.gap, align: "end" })
    : s.kind === "grid"
    ? Visual.grid(kids, { columns: 2, gap: s.gap })
    : s.kind === "zStack"
    ? Visual.zStack(kids)
    : placed()
  const framed = Visual.withRelations(
    s.framed ? [Visual.surround(Array.filter(refs, (_, i) => (s.frame & (1 << i)) !== 0), { label: "frame" })] : []
  )
  return s.atRoot ? inner.pipe(Visual.pad(s.padding), framed) : inner.pipe(framed, Visual.pad(s.padding))
}

const GUIDE_SHAPES: ReadonlyArray<readonly [Array<Box>, Shape]> = [
  [GUIDE, {
    kind: "grid",
    gap: 8,
    padding: 12,
    places: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }],
    nested: false,
    framed: false,
    frame: 0,
    atRoot: false
  }],
  [GUIDE, {
    kind: "canvas",
    gap: 0,
    padding: 0,
    places: [{ x: -50, y: -30 }, { x: 10, y: 10 }, { x: 40, y: -60 }],
    nested: true,
    framed: true,
    frame: 0,
    atRoot: true
  }]
]

/** Whether every number a value holds, at any depth, is finite (a box's bounds hide a mark that is not). */
const allFinite = (u: unknown): boolean =>
  typeof u === "number"
    ? globalThis.Number.isFinite(u)
    : Array.isArray(u)
    ? Array.every(u, allFinite)
    : Predicate.isObject(u)
    ? Array.every(Record.values(u), allFinite)
    : true

/**
 * Every mark of a stacked, gridded, padded or framed visual lies within the scene's size, its numbers finite: boxes
 * placed either side of a canvas's origin (in a canvas of its own too) and a surround of some, all or none of them.
 */
export const bounds = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check<readonly [Array<Box>, Shape], Text.TextMetrics>(
    "bounds",
    Arbitrary.all([boxes(1), Arbitrary.schema(ShapeSchema)]),
    GUIDE_SHAPES,
    ([bs, s]) =>
      Effect.gen(function*() {
        const scene = (yield* prepared(shaped(bs, s), { boxes: bs, shape: s }, options)).scene
        const out = Array.findFirst(scene.marks, (m) => {
          const b = Scene.bounds([m])
          return !allFinite(m) || b.x < -1e-6 || b.y < -1e-6 || b.x + b.width > scene.width + 1e-6 ||
            b.y + b.height > scene.height + 1e-6
        })
        if (Option.isSome(out)) {
          const b = Scene.bounds([out.value])
          return yield* broken(
            { boxes: bs, shape: s },
            allFinite(out.value)
              ? `${out.value.id} is drawn at ${b.x}, ${b.y} (${b.width}×${b.height}), outside ${scene.width}×${scene.height}`
              : `${out.value.id} is drawn with a number that is not finite`
          )
        }
      }),
    options
  )

const ancestors = (scene: Scene.Scene, group: string | undefined): ReadonlyArray<string> => {
  const parents = new Map(Array.map(scene.groups ?? [], (g) => [g.id, g.parent] as const))
  const out: Array<string> = []
  for (let g = group; g !== undefined && !Array.contains(out, g); g = parents.get(g)) out.push(g)
  return out
}

/** Why a scene's groups are not each listed once with their marks one run, if they are not. */
const apart = (scene: Scene.Scene): Option.Option<string> => {
  const within = Array.map(scene.marks, (m) => ancestors(scene, m.group))
  const ids = Array.map(scene.groups ?? [], (g) => g.id)
  const twice = Array.findFirst(ids, (id, i) => Array.contains(Array.take(ids, i), id))
  if (Option.isSome(twice)) return Option.some(`group ${twice.value} is listed twice`)
  return Array.findFirst(ids, (id) => {
    const at = Array.flatMap(within, (gs, i) => (Array.contains(gs, id) ? [i] : []))
    const lo = at[0] ?? 0
    const hi = at[at.length - 1] ?? 0
    return at.length > 0 && hi - lo + 1 !== at.length
      ? Option.some(`group ${id}'s marks are split (${Array.join(Array.map(at, (i) => `${i}`), ", ")})`)
      : Option.none()
  })
}

/**
 * The marks of each group are one run of the scene's marks (writers draw a group's run as one element), and each group
 * is listed once: in the scene drawn, in that scene drawn again with a visual behind it (`withBackdrop(fromScene(s),
 * v)`), and in it taken apart, its marks in front of it emptied of them (as a diagram's drawing compiles back).
 */
export const contiguousGroups = (options?: VisualLawOptions): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  check("contiguousGroups", boxes(2), [GUIDE], (bs) =>
    Effect.gen(function*() {
      const refs = refsOf(bs)
      const rows = Array.map(Array.chunksOf(nodes(bs, refs), 2), (pair, i) =>
        Visual.row(pair, { gap: 4 }).pipe(Visual.withId(`g${i}`), Visual.withOpacity(0.5)))
      const v = Visual.column(rows, { gap: 8 }).pipe(Visual.withId("all"), Visual.withPose({ rotate: 5 }))
      const scene = (yield* prepared(v, { boxes: bs }, options)).scene
      const size = { width: scene.width, height: scene.height }
      const again: ReadonlyArray<readonly [string, Visual.Visual<"sync">]> = [
        ["a visual behind it", Visual.withBackdrop(Visual.fromScene(scene), Visual.rect(size))],
        [
          "taken apart",
          Visual.withBackdrop(
            Visual.fromScene({ ...scene, marks: [] }),
            Visual.fromScene({ ...Scene.empty(size.width, size.height), marks: scene.marks })
          )
        ]
      ]
      const drawn = [
        ["drawn", scene] as const,
        ...yield* Effect.forEach(
          again,
          ([how, w]) =>
            Effect.map(prepared(w, { boxes: bs, how }, options), (p) => [how, p.scene] as const),
          { concurrency: 1 }
        )
      ]
      for (const [how, s] of drawn) {
        const why = apart(s)
        if (Option.isSome(why)) return yield* broken({ boxes: bs, how }, `${how}: ${why.value}`)
      }
    }), options)

// ── ids ──────────────────────────────────────────────────────────────────────

/** How `idsOnce` runs: as every Visual law, or over drawings given in place of the visuals it draws. */
export interface IdsOptions extends VisualLawOptions {
  /** Drawings to check in place of the visuals the law draws, each with its name (the corpus's, say). */
  readonly scenes?: ReadonlyArray<readonly [name: string, scene: Scene.Scene]> | undefined
}

/**
 * No id names two of a drawn scene's marks, nor two of its groups: a writer keys an element by its mark's id (a
 * view's keyed elements, the SVG's `id`), and a morph or a drag's reflow pairs two drawings' marks by it, so a repeat
 * draws one mark in another's place. Over cards of two leaves in a row or a column, each leaf a box, a text, a line
 * with an arrowhead or a scene brought in (`fromScene`, maybe under an id), each card and leaf maybe given an id from a
 * few that repeat or read as ids `Visual` makes (`v`, `v.0`, `a.0`, `a#2`; `c.head0`, `c.gap`, `c.label-bg`, the marks
 * a connector given `c` draws beside its own; `a.head0`, a line's arrowhead); the scene brought in holds a mark in a
 * group and ids that read as ids given or numbers drawn (`a`, `a.0`, `v.0.0.0.0`, `c.head0`), so a case may bring it
 * in twice, or beside the node whose id it spells; the cards maybe joined by labelled connectors with heads, labels on
 * the line and a gap where they cross, the first maybe given the id `c` and called out; maybe framed by a labelled
 * surround, maybe drawn twice as localized copies (whose ids, unlike their names, are not sealed). With `scenes`, over
 * those drawings instead.
 */
export const idsOnce = (options?: IdsOptions): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const onceIn = (scene: Scene.Scene, at: unknown) =>
    Option.match(twice(scene), { onNone: () => Effect.void, onSome: (why) => broken(at, why) })
  if (options?.scenes !== undefined) {
    return check("idsOnce", undefined, options.scenes, ([name, scene]) => onceIn(scene, name), options)
  }
  return check(
    "idsOnce",
    Arbitrary.all([
      Arbitrary.array(Arbitrary.schema(CardSchema), { minLength: 1, maxLength: 4 }),
      Arbitrary.schema(LayoutSchema)
    ]),
    GUIDE_NAMED,
    (c) => Effect.flatMap(prepared(namedVisual(c), c, options), (p) => onceIn(p.scene, c)),
    options
  )
}
