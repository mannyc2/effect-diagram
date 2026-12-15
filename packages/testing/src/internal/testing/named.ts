/**
 * The cases the `idsOnce` law draws, and no user calls: cards of two leaves in a row or a column, each leaf a box, a
 * text, a line with an arrowhead or a scene brought in (`fromScene`, maybe under an id), each card and leaf maybe given
 * an id from a few that repeat or read as ids `Visual` makes (a number, `v`, `v.0`, `a.0`, `a#2`; a mark a connector or
 * a line draws beside its own, `c.head0`, `c.gap`, `c.label-bg`, `a.head0`); the cards maybe joined in turn by
 * labelled connectors with heads, their labels on the line and a gap where they cross, the first maybe given the id
 * `c` and a callout; maybe framed by a labelled surround, and maybe drawn twice as two localized copies; and why a
 * scene's ids are not each drawn once. No Effect.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * An id a node may be given: none (`""`), or one of a few that repeat or read as ids `Visual` makes: numbers, and the
 * marks a connector given `c` or a line given `a` draws beside its own.
 */
const OwnSchema = /*#__PURE__*/ Schema.Literals([
  "",
  "a",
  "b",
  "c",
  "a.0",
  "a#2",
  "v",
  "v.0",
  "v.1",
  "a.head0",
  "c.head0",
  "c.gap",
  "c.label-bg"
])

/** What a leaf draws: a box, a text, a line with an arrowhead, or `BROUGHT` brought in, under its id when it has one. */
const KindSchema = /*#__PURE__*/ Schema.Literals(["box", "text", "line", "scene", "scene-as"])

/** A card: a column of two leaves, padded, on a backdrop. */
export const CardSchema = /*#__PURE__*/ Schema.Struct({
  id: OwnSchema,
  leaves: /*#__PURE__*/ Schema.Tuple([OwnSchema, OwnSchema]),
  kinds: /*#__PURE__*/ Schema.Tuple([KindSchema, KindSchema])
})
export type Card = typeof CardSchema.Type

/** How the cards are drawn: across or down, joined in turn (the first connector given `c` when named), framed, twice. */
export const LayoutSchema = /*#__PURE__*/ Schema.Struct({
  across: Schema.Boolean,
  linked: Schema.Boolean,
  named: Schema.Boolean,
  framed: Schema.Boolean,
  copied: Schema.Boolean
})
export type Layout = typeof LayoutSchema.Type

/** A case: the cards, and how they are drawn. */
export type NamedCase = readonly [cards: ReadonlyArray<Card>, layout: Layout]

const ALONE: Layout = { across: true, linked: false, named: false, framed: false, copied: false }

/** Two boxes, a card of. */
const BOXES = ["box", "box"] as const

/**
 * The scene a leaf brings in: a mark `m` in a group `g`, and marks whose ids read as ids a drawing gives or makes: `a`,
 * an id given; `a.0`, the number of the backdrop of a card given `a`; `v.0.0.0.0`, that of the first card's backdrop
 * where it has no id (as a scene `Visual` drew numbers it); and `c.head0`, the arrowhead of a connector given `c`.
 */
export const BROUGHT: Scene.Scene = /*#__PURE__*/ (() => ({
  ...Scene.empty(30, 12),
  groups: [{ id: "g" }],
  marks: Array.map(["m", "a", "a.0", "v.0.0.0.0", "c.head0"], (id, i): Scene.Mark => ({
    _tag: "Rect",
    id,
    role: "node",
    x: i * 6,
    y: 0,
    width: 6,
    height: 12,
    ...(id === "m" ? { group: "g" } : {})
  }))
}))()

/**
 * The guide cases, a hazard each, then all at once: two cards given one id (each card's marks numbered from it); two
 * boxes given one id; ids that read as the numbers drawn beside them (`v` on a card, `v.0` and `a.0` on boxes); ids
 * that read as the marks a connector given `c` and a line given `a` draw beside their own; a scene brought in twice,
 * and twice under one id; a scene brought in beside the card backdrop its `v.0.0.0.0` reads as, and beside a box given
 * the `a.0` it brings; and cards whose ids and boxes' repeat, joined, called out, framed and drawn twice.
 */
export const GUIDE_NAMED: ReadonlyArray<NamedCase> = [
  [[{ id: "a", leaves: ["", ""], kinds: ["text", "box"] }, { id: "a", leaves: ["", ""], kinds: BOXES }], ALONE],
  [[{ id: "", leaves: ["a", ""], kinds: BOXES }, { id: "", leaves: ["a", ""], kinds: BOXES }], ALONE],
  [[{ id: "v", leaves: ["v.0", ""], kinds: BOXES }, { id: "", leaves: ["", "a.0"], kinds: BOXES }], ALONE],
  [
    [
      { id: "", leaves: ["c.head0", "c.gap"], kinds: BOXES },
      { id: "", leaves: ["c.label-bg", "a"], kinds: ["box", "line"] },
      { id: "", leaves: ["a.head0", ""], kinds: BOXES }
    ],
    { across: true, linked: true, named: true, framed: false, copied: false }
  ],
  [[{ id: "", leaves: ["", ""], kinds: ["scene", "scene"] }, {
    id: "",
    leaves: ["b", "b"],
    kinds: ["scene-as", "scene-as"]
  }], ALONE],
  [[{ id: "", leaves: ["", ""], kinds: ["box", "scene"] }, { id: "", leaves: ["a.0", ""], kinds: BOXES }], ALONE],
  [
    [
      { id: "a", leaves: ["b", "a#2"], kinds: ["text", "box"] },
      { id: "b", leaves: ["", "a"], kinds: BOXES },
      { id: "", leaves: ["", ""], kinds: BOXES }
    ],
    { across: false, linked: true, named: false, framed: true, copied: true }
  ]
]

const shapeOf = (kind: Card["kinds"][number], own: string): Visual.Visual<"sync"> => {
  switch (kind) {
    case "box":
      return Visual.rect({ width: 24, height: 12 })
    case "text":
      return Visual.text("note", { size: 12 })
    case "line":
      return Visual.line({ x: 0, y: 6 }, { x: 24, y: 6 }, { head: "arrow" })
    case "scene":
      return Visual.fromScene(BROUGHT)
    case "scene-as":
      return Visual.fromScene(BROUGHT, own === "" ? undefined : { id: own })
  }
}

const leafOf = (own: string, kind: Card["kinds"][number]): Visual.Visual<"sync"> => {
  const shape = shapeOf(kind, own)
  return own === "" || kind === "scene-as" ? shape : shape.pipe(Visual.withId(own))
}

const cardOf = (c: Card, ref: Visual.Ref | undefined): Visual.Visual<"sync"> => {
  const body = Visual.column([leafOf(c.leaves[0], c.kinds[0]), leafOf(c.leaves[1], c.kinds[1])], { gap: 4 }).pipe(
    Visual.pad(6),
    Visual.withBackdrop(Visual.rect({ radius: 4 }))
  )
  const bound = ref === undefined ? body : body.pipe(Visual.bind(ref))
  return c.id === "" ? bound : bound.pipe(Visual.withId(c.id))
}

/** A case drawn: its cards in a row or a column, each joined to the next, called out and framed as it says. */
const drawnOnce = ([cards, s]: NamedCase): Visual.Visual<"sync"> => {
  const refs = s.linked || s.framed ? Array.map(cards, (_, i) => Visual.ref(`n${i}`)) : []
  const laid = Array.map(cards, (c, i) => cardOf(c, refs[i]))
  const stack = s.across ? Visual.row(laid, { gap: 40 }) : Visual.column(laid, { gap: 40 })
  const joins = Array.map(
    Array.zip(refs, Array.drop(refs, 1)),
    ([a, b], i) =>
      Visual.connect(s.across ? a.right : a.bottom, s.across ? b.left : b.top, {
        label: "to",
        labelSide: "center",
        crossing: "gap",
        arrow: "end",
        ...(s.named && i === 0 ? { id: "c" } : {})
      })
  )
  const first = refs[0]
  const note = first === undefined
    ? []
    : [Visual.callout(first.top, Visual.text("see", { size: 11 }), { arrow: "target" })]
  return stack.pipe(
    Visual.withOverlay(s.linked ? [...joins, ...note] : []),
    Visual.withRelations(s.framed ? [Visual.surround(refs, { label: "all" })] : [])
  )
}

/** A case drawn, and when it says so drawn again beside itself, each copy localized so its names reach only it. */
export const namedVisual = (c: NamedCase): Visual.Visual<"sync"> => {
  const once = drawnOnce(c)
  return c[1].copied ? Visual.row([Visual.localize(once), Visual.localize(once)], { gap: 40 }) : once
}

/** The first id a list holds twice, if one. */
const repeated = (ids: ReadonlyArray<string>): Option.Option<string> => {
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) return Option.some(id)
    seen.add(id)
  }
  return Option.none()
}

/** Why a scene's ids are not each drawn once, if they are not: an id two of its marks share, or two of its groups. */
export const twice = (scene: Scene.Scene): Option.Option<string> =>
  Option.orElse(
    Option.map(repeated(Array.map(scene.marks, (m) => m.id)), (id) => `two marks are drawn with the id ${id}`),
    () =>
      Option.map(repeated(Array.map(scene.groups ?? [], (g) => g.id)), (id) => `two groups are drawn with the id ${id}`)
  )
