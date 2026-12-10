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
import type * as Scene from "../scene/sceneTypes.ts"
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

const mergeTypes = (a: Types | undefined, b: Types | undefined): Types | undefined => {
  if (a === undefined && b === undefined) return undefined
  const out: Record<string, Look.Override> = {}
  for (const [t, v] of Record.toEntries(a ?? {})) if (v !== undefined) out[t] = combine({}, v)
  for (const [t, v] of Record.toEntries(b ?? {})) if (v !== undefined) out[t] = combine(out[t] ?? {}, v)
  return out
}

/** Two sets of defs as one: each family merged by name, the later's def of a name replacing the earlier's. */
const mergeDefs = (a: Scene.Defs | undefined, b: Scene.Defs | undefined): Scene.Defs | undefined =>
  a === undefined ? b : b === undefined ? a : {
    ...((a.fills !== undefined || b.fills !== undefined) && { fills: { ...a.fills, ...b.fills } }),
    ...((a.effects !== undefined || b.effects !== undefined) && { effects: { ...a.effects, ...b.effects } })
  }

/** Two overrides as one: objects one level deep (skipping explicit `undefined`), rules concatenated. Associative. */
export const combine = (a: Look.Override, b: Look.Override): Look.Override => {
  const out = mergeFields(mergeFields<Look.Override>({}, a, OVER_GROUPS), b, OVER_GROUPS)
  const metrics = a.metrics || b.metrics
    ? mergeFields(mergeFields({}, a.metrics ?? {}, METRIC_GROUPS), b.metrics ?? {}, METRIC_GROUPS)
    : undefined
  const rules = a.rules && b.rules ? [...a.rules, ...b.rules] : b.rules ?? a.rules
  const [types, defs] = [mergeTypes(a.types, b.types), mergeDefs(a.defs, b.defs)]
  return {
    ...out,
    ...(metrics && { metrics }),
    ...(rules && { rules }),
    ...(types && { types }),
    ...(defs && { defs })
  }
}

/** Overrides merged left to right: objects one level deep, skipping explicit `undefined`, rules concatenated. */
export const merge = (look: Look.Look, ...overrides: ReadonlyArray<Look.Override | undefined>): Look.Look =>
  Array.reduce(overrides, look, (out, o) => {
    if (o === undefined) return out
    const light = mergeDefined(out.light, o.light)
    const [types, defs] = [mergeTypes(out.types, o.types), mergeDefs(out.defs, o.defs)]
    return {
      ...out,
      name: o.name ?? out.name,
      metrics: o.metrics === undefined ? out.metrics : mergeFields(out.metrics, o.metrics, METRIC_GROUPS),
      light,
      dark: o.dark === undefined ? out.dark : mergeDefined(out.dark ?? light, o.dark),
      shapes: mergeDefined(out.shapes, o.shapes),
      markers: mergeDefined(out.markers, o.markers),
      motion: mergeDefined(out.motion, o.motion),
      rules: [...out.rules, ...(o.rules ?? [])],
      ...(types === undefined ? {} : { types }),
      ...(defs === undefined ? {} : { defs })
    }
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
export const rulesOf = (look: Look.Look, type: string): ReadonlyArray<Look.Rule> => [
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

/** The style a part's marks of one role get: every rule that picks them, least specific first, ties in order. */
export const styler = (look: Look.Look, type: string) => {
  const rules = ordered(rulesOf(look, type))
  return (collection: string, key: string, element: unknown, role: string): Look.Style => {
    let out: Look.Style = {}
    for (const r of rules) {
      if ((r.when.role === undefined || r.when.role === role) && Part.picks(r.when, type, collection, key, element)) {
        out = { ...out, ...r.set }
      }
    }
    return out
  }
}
