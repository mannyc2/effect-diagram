/**
 * The cases the `idsOnce` law draws, and no user calls: cards of two leaves in a row or a column, each card and leaf
 * maybe given an id from a few that repeat or read as the numbers `Visual` makes (`v`, `v.0`, `a.0`, `a#2`); the
 * cards maybe joined in turn by labelled connectors with heads, the first given a callout, maybe framed by a labelled
 * surround, and maybe drawn twice as two localized copies; and why a scene's ids are not each drawn once. No Effect.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/** An id a node may be given: none (`""`), or one of a few that repeat or read as the numbers `Visual` makes. */
const OwnSchema = /*#__PURE__*/ Schema.Literals(["", "a", "b", "a.0", "a#2", "v", "v.0", "v.1"])

/** A card: a column of two leaves (the first a text when `worded`, else a box), padded, on a backdrop. */
export const CardSchema = /*#__PURE__*/ Schema.Struct({
  id: OwnSchema,
  leaves: /*#__PURE__*/ Schema.Tuple([OwnSchema, OwnSchema]),
  worded: Schema.Boolean
})
export type Card = typeof CardSchema.Type

/** How the cards are drawn: across or down, joined in turn, framed, and twice. */
export const LayoutSchema = /*#__PURE__*/ Schema.Struct({
  across: Schema.Boolean,
  linked: Schema.Boolean,
  framed: Schema.Boolean,
  copied: Schema.Boolean
})
export type Layout = typeof LayoutSchema.Type

/** A case: the cards, and how they are drawn. */
export type NamedCase = readonly [cards: ReadonlyArray<Card>, layout: Layout]

const ALONE: Layout = { across: true, linked: false, framed: false, copied: false }

/**
 * The guide cases, a hazard each, then all at once: two cards given one id (each card's marks numbered from it); two
 * boxes given one id; ids that read as the numbers drawn beside them (`v` on a card, `v.0` and `a.0` on boxes); and
 * cards whose ids and boxes' repeat, joined, called out, framed and drawn twice.
 */
export const GUIDE_NAMED: ReadonlyArray<NamedCase> = [
  [[{ id: "a", leaves: ["", ""], worded: true }, { id: "a", leaves: ["", ""], worded: false }], ALONE],
  [[{ id: "", leaves: ["a", ""], worded: false }, { id: "", leaves: ["a", ""], worded: false }], ALONE],
  [[{ id: "v", leaves: ["v.0", ""], worded: false }, { id: "", leaves: ["", "a.0"], worded: false }], ALONE],
  [
    [
      { id: "a", leaves: ["b", "a#2"], worded: true },
      { id: "b", leaves: ["", "a"], worded: false },
      { id: "", leaves: ["", ""], worded: false }
    ],
    { across: false, linked: true, framed: true, copied: true }
  ]
]

const leafOf = (own: string, worded: boolean): Visual.Visual<"sync"> => {
  const shape = worded ? Visual.text("note", { size: 12 }) : Visual.rect({ width: 24, height: 12 })
  return own === "" ? shape : shape.pipe(Visual.withId(own))
}

const cardOf = (c: Card, ref: Visual.Ref | undefined): Visual.Visual<"sync"> => {
  const body = Visual.column([leafOf(c.leaves[0], c.worded), leafOf(c.leaves[1], false)], { gap: 4 }).pipe(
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
  const joins = Array.zipWith(
    refs,
    Array.drop(refs, 1),
    (a, b) => Visual.connect(s.across ? a.right : a.bottom, s.across ? b.left : b.top, { label: "to", arrow: "end" })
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
