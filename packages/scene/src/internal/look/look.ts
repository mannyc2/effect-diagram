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

const METRIC_GROUPS = ["font", "mono", "type", "space", "stroke", "radius", "arrowhead", "label", "maxWidth"] as const
const OVER_GROUPS = ["light", "dark", "shapes", "markers", "motion"] as const

/** An object's own fields that are not `undefined`. */
const defined = (o: object): { readonly [k: string]: unknown } =>
  Predicate.isObject(o) ? Record.filter(o, Predicate.isNotUndefined) : {}

/** `base` with each field `patch` defines put over it. */
const mergeDefined = <T extends object>(base: T, patch: object | undefined): T =>
  patch === undefined ? base : { ...base, ...defined(patch) }

/** `base` with each field `patch` defines put over it, the `nested` ones merged one level down. */
const mergeFields = <T extends object>(base: T, patch: object, nested: ReadonlyArray<string>): T => ({
  ...base,
  ...Record.map(defined(patch), (v, k) => {
    const prev: unknown = Reflect.get(base, k)
    return nested.includes(k) && Predicate.isObject(v) ? mergeDefined(Predicate.isObject(prev) ? prev : {}, v) : v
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
  ...mergeFields(a, b, OVER_GROUPS),
  ...(b.metrics && { metrics: mergeFields(a.metrics ?? {}, b.metrics, METRIC_GROUPS) }),
  ...(b.rules && { rules: [...(a.rules ?? []), ...b.rules] }),
  ...(b.types && { types: mergeTypes(a.types ?? {}, b.types) }),
  ...(b.defs && { defs: combineDefs(a.defs ?? {}, b.defs) })
})

/** Two overrides as one: objects one level deep (skipping explicit `undefined`), rules concatenated. Associative. */
export const combine = (a: Look.Override, b: Look.Override): Look.Override => over(over({}, a), b)

/** Overrides merged left to right: objects one level deep, skipping explicit `undefined`, rules concatenated. */
export const merge = (look: Look.Look, ...overrides: ReadonlyArray<Look.Override | undefined>): Look.Look =>
  Array.reduce(overrides, look, (out, o) => {
    if (o === undefined) return out
    // A look with no dark palette takes a dark override over its light one.
    return over(
      o.dark === undefined || out.dark !== undefined ? out : { ...out, dark: mergeDefined(out.light, o.light) },
      o
    )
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
const layoutRules = (list: ReadonlyArray<Look.Rule> | undefined) =>
  Array.flatMap(list ?? [], (r) => {
    const vals = Array.map(LAYOUT, (f) => r.set[f])
    return Array.some(vals, Predicate.isNotUndefined) ? [[r.when, vals] as const] : []
  })
const layoutMetrics = (o: Look.Override["metrics"]) =>
  o === undefined ? undefined : {
    ...o,
    ...(o.font === undefined ? {} : { font: { ...o.font, src: undefined } }),
    ...(o.mono === undefined ? {} : { mono: { ...o.mono, src: undefined } })
  }
const layoutOf = (look: Look.Look) => ({
  metrics: layoutMetrics(look.metrics),
  rules: layoutRules(look.rules),
  types: Record.filter(
    Record.map(look.types ?? {}, (o) => ({ m: layoutMetrics(o.metrics), r: layoutRules(o.rules) })),
    ({ m, r }) => m !== undefined || r.length > 0
  )
})
const pickRedraw = (o: Look.Look | Look.Override) => ({
  shapes: o.shapes,
  markers: o.markers,
  rules: o.rules,
  fontSrc: o.metrics?.font?.src,
  monoSrc: o.metrics?.mono?.src
})
/**
 * What a drawing reads but does not measure: shapes, markers, rules, font sources, and the palettes, since a type
 * chooses by contrast as it draws (a rim where a slice meets a canvas of its colour, an edge on a pale bar, the
 * colours a line may take, text that reads on its fill).
 */
const redrawOf = (look: Look.Look) => ({
  ...pickRedraw(look),
  light: look.light,
  dark: look.dark,
  types: look.types && Record.map(look.types, (o) => ({ ...pickRedraw(o), light: o.light, dark: o.dark }))
})

/**
 * What work a look change needs: `layout`, `redraw`, `paint` (`Scene.repaint`: the defs, which no drawing reads), or
 * `none`.
 */
export const affects = (before: Look.Look, after: Look.Look): "layout" | "redraw" | "paint" | "none" =>
  Patch.same(before, after)
    ? "none"
    : !Patch.same(layoutOf(before), layoutOf(after))
    ? "layout"
    : !Patch.same(redrawOf(before), redrawOf(after))
    ? "redraw"
    : "paint"

const one = (v: unknown) => (v === undefined ? 0 : 1)
/** What a selector names, most telling first: ids, class, each `where` field, collection, role, type. */
const spec = (
  s: Part.Select
) => [one(s.ids), one(s.class), Record.size(s.where ?? {}), one(s.collection), one(s.role), one(s.type)]

/** Least specific first: specificities compared field by field. */
const LEAST_FIRST: Order.Order<{ readonly s: ReadonlyArray<number> }> = /*#__PURE__*/ Order.mapInput(
  /*#__PURE__*/ Array.makeOrder(Order.Number),
  ({ s }) => s
)

/**
 * Rules least specific first, ties in order: the order a style takes them in. None or one is already in order (a
 * preset has none), so every draw that sets no rule skips the sort, twice.
 */
export const ordered = (rules: ReadonlyArray<Look.Rule>): ReadonlyArray<Look.Rule> =>
  rules.length < 2
    ? rules
    : Array.map(Array.sort(Array.map(rules, (r) => ({ r, s: spec(r.when) })), LEAST_FIRST), ({ r }) => r)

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
