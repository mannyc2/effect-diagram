/**
 * The plain half of `Look`: looks merged with overrides and overrides combined, the look one type sees, which half of
 * a drawing a change of look touches, and the styler, which gives a part's marks of one role their style by the
 * look's rules. No Schema, so a page that only draws loads none.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import { combineDefs } from "../scene/place.ts"
import type * as Look from "./lookTypes.ts"

/**
 * `base` with each field `patch` defines put over it, `undefined` ones skipped; with `deep`, a field that is an object
 * is put over the base's own the same way, one level down.
 */
const put = <T extends object>(base: T, patch: object, deep = false): T => ({
  ...base,
  ...Record.map(Record.filter({ ...patch }, Predicate.isNotUndefined), (v: unknown, k) => {
    const prev: unknown = Reflect.get(base, k)
    return deep && Predicate.isObject(v) ? put(Predicate.isObject(prev) ? prev : {}, v) : v
  })
})

type Types = Readonly<Record<string, Look.Override>>

const mergeTypes = (a: Types, b: Types): Types => {
  const out: Record<string, Look.Override> = { ...a }
  for (const [t, v] of Record.toEntries(b)) if (v !== undefined) out[t] = combine(out[t] ?? {}, v)
  return out
}

/** A look, or an override, with an override's fields put over its own (see `merge`). */
const over = <A extends Look.Override>(a: A, b: Look.Override): A => ({
  ...put(a, b, true),
  ...(b.metrics && { metrics: put(a.metrics ?? {}, b.metrics, true) }),
  ...(b.rules && { rules: [...(a.rules ?? []), ...b.rules] }),
  ...(b.types && { types: mergeTypes(a.types ?? {}, b.types) }),
  ...(b.defs && { defs: combineDefs(a.defs ?? {}, b.defs) }),
  ...(b.finish && {
    finish: {
      ...put(a.finish ?? {}, b.finish, true),
      ...(b.finish.defs && { defs: combineDefs(a.finish?.defs ?? {}, b.finish.defs) })
    }
  })
})

/** Two overrides as one: objects one level deep (skipping explicit `undefined`), rules concatenated. Associative. */
export const combine = (a: Look.Override, b: Look.Override): Look.Override => over(over({}, a), b)

/** What part of a finish is put over in a look that has none: every surface and line much as the look has it. */
const BARE: NonNullable<Look.Look["finish"]> = {
  surfaces: { surface: [{ fill: "surface" }, { name: "edge", open: true, stroke: "border" }] },
  line: { stroke: "text" }
}

/** Overrides merged left to right: objects one level deep, skipping explicit `undefined`, rules concatenated. */
export const merge = (look: Look.Look, ...overrides: ReadonlyArray<Look.Override | undefined>): Look.Look =>
  Array.reduce(overrides, look, (out, o) => {
    if (o === undefined) return out
    // A look with no dark palette takes a dark override over its light one.
    const dark = out.dark ?? (o.dark && put(out.light, o.light ?? {}))
    const finish = out.finish ?? (o.finish && BARE)
    const same = dark === out.dark && finish === out.finish
    return over(same ? out : { ...out, ...(dark && { dark }), ...(finish && { finish }) }, o)
  })

/**
 * The look one type draws in: the base, then that type's refinements, holding no type's refinements itself, so its
 * rules are all the type sees.
 */
export const forType = (look: Look.Look, type: string): Look.Look => {
  if (look.types === undefined) return look
  const own = look.types[type]
  return { ...(own === undefined ? look : merge(look, own)), types: undefined }
}

/**
 * The rules one type sees, as `forType(look, type).rules` holds them, with nothing else of the look merged: a drawing
 * that paints by rules needs no more, so its entry carries no `merge`.
 */
const rulesOf = (look: Look.Look, type: string): ReadonlyArray<Look.Rule> => [
  ...look.rules,
  ...(look.types?.[type]?.rules ?? [])
]

/** Rule fields that change what is measured or how much room a part takes. */
const LAYOUT = ["size", "weight", "font", "shape", "icon", "hidden"] as const

/** What a drawing measures by: its metrics but for the faces' files, and the rules that set a `LAYOUT` field. */
const layoutOf = ({ metrics: m, rules = [] }: Look.Override) => ({
  metrics: m && {
    ...m,
    ...(m.font && { font: { ...m.font, src: undefined } }),
    ...(m.mono && { mono: { ...m.mono, src: undefined } })
  },
  rules: Array.flatMap(rules, (r) => {
    const set = Array.map(LAYOUT, (f) => r.set[f])
    return Array.some(set, Predicate.isNotUndefined) ? [[r.when, set] as const] : []
  })
})

/**
 * What a drawing reads but does not measure: shapes, markers, rules, font sources, and the palettes, since a type
 * chooses by contrast as it draws (a rim where a slice meets a canvas of its colour, an edge on a pale bar, the
 * colours a line may take, text that reads on its fill).
 */
const redrawOf = (
  { dark, light, markers, metrics, rules, shapes }: Look.Override
) => [shapes, markers, rules, light, dark, metrics?.font?.src, metrics?.mono?.src]

/** Whether two looks give the same `of`, themselves and by type; a type whose override gives nothing counts as none. */
const agree = (a: Look.Look, b: Look.Look, of: (o: Look.Override) => unknown): boolean => {
  const none = of({})
  const all = (
    look: Look.Look
  ) => [of(look), Record.filter(Record.map(look.types ?? {}, of), (v) => !Patch.same(v, none))]
  return Patch.same(all(a), all(b))
}

/**
 * What work a look change needs: `layout`, `redraw`, `paint` (`Scene.repaint`: the defs, which no drawing reads), or
 * `none`.
 */
export const affects = (before: Look.Look, after: Look.Look): "layout" | "redraw" | "paint" | "none" =>
  Patch.same(before, after)
    ? "none"
    : !agree(before, after, layoutOf)
    ? "layout"
    : !agree(before, after, redrawOf)
    ? "redraw"
    : "paint"

/** What a selector names, most telling first: ids, class, each `where` field, collection, role, type. */
const spec = (s: Part.Select): ReadonlyArray<number> => [
  Predicate.isUndefined(s.ids) ? 0 : 1,
  Predicate.isUndefined(s.class) ? 0 : 1,
  Record.size(s.where ?? {}),
  Predicate.isUndefined(s.collection) ? 0 : 1,
  Predicate.isUndefined(s.role) ? 0 : 1,
  Predicate.isUndefined(s.type) ? 0 : 1
]

/** Least specific first: specificities compared field by field. */
const LEAST_FIRST: Order.Order<Look.Rule> = /*#__PURE__*/ Order.mapInput(
  /*#__PURE__*/ Array.makeOrder(Order.Number),
  (r) => spec(r.when)
)

/** Rules least specific first, ties in order: the order a style takes them in. */
export const ordered = (rules: ReadonlyArray<Look.Rule>): ReadonlyArray<Look.Rule> => Array.sort(rules, LEAST_FIRST)

/** A part as a rule tests it: its collection, its own key and its element in the model. */
export type Styled = readonly [collection: string, key: string, element: unknown]

/** A rule that names no part. */
const partless = (w: Part.Select) =>
  w.ids === undefined && w.class === undefined && w.where === undefined && w.collection === undefined

/**
 * Whether a rule styles the marks of one role that draw a part: it picks the part, and names their role or none. The
 * chrome's marks, which draw no part, take only a rule that names their role and no part.
 */
export const suits = (w: Part.Select, type: string, part: Styled | undefined, role: string): boolean =>
  part === undefined
    ? w.role === role && partless(w) && (w.type ?? type) === type
    : (w.role === undefined || w.role === role) && Part.picks(w, type, ...part)

/** What the rules that suit some marks set, each over the ones before it. */
export const styled = (
  rules: ReadonlyArray<Look.Rule>,
  type: string,
  part: Styled | undefined,
  role: string
): Look.Style => Array.reduce(rules, {}, (out, r) => (suits(r.when, type, part, role) ? { ...out, ...r.set } : out))

/** The style a part's marks of one role get: every rule that picks them, least specific first, ties in order. */
export const styler = (look: Look.Look, type: string) => {
  const rules = ordered(rulesOf(look, type))
  return (collection: string, key: string, element: unknown, role: string): Look.Style =>
    styled(rules, type, [collection, key, element], role)
}
