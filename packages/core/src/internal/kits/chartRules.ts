/**
 * The layout rules a chart honours (`rules`): those it does not, and an engine it has none of, said once; targets as
 * part keys; numbers held to a sane range. Then the last `Size` on a target, a `Gap`'s length, and `Nudge` offsets
 * applied to the marks they name.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Targets from "./rules.ts"
import { matchRule } from "./tags.ts"

/** A part a rule may name: its collection, its key and its element (for selectors). */
export interface Named {
  /** Its collection in the model (`slices`). */
  readonly collection: string
  /** Its key in that collection. */
  readonly key: string
  /** The model element itself, for selectors that match on its fields. */
  readonly element: unknown
}

/**
 * A chart's rules: the tags it does not honour (`unhonored`) and an engine it has none of (`unknown-engine`; its own
 * `layouts`, which its forms name, are not) said once; targets as part keys; numbers held to a sane range and said
 * as `unmet` when they were not (a Size of 10⁹ px).
 */
/** A rule's targets as given (`targets`, `lines`). */
const targetsOf = (r: { readonly targets: Layout.Targets }): Layout.Targets => r.targets

/** The parts a rule names, as the author wrote them: its part, its two ends, its group, its lines or its targets. */
const namesOf: (r: Layout.Rule) => Layout.Targets = /*#__PURE__*/ matchRule({
  Pin: (r) => [r.part],
  Gap: (r) => [r.from, r.to],
  Group: (r) => [r.group],
  Port: (r) => r.lines,
  Nudge: targetsOf,
  Align: targetsOf,
  Distribute: targetsOf,
  Order: targetsOf,
  Rank: targetsOf,
  Near: targetsOf,
  Size: targetsOf
})

export const rules = (
  settings: Layout.Settings,
  parts: ReadonlyArray<Named>,
  type: string,
  honors: ReadonlyArray<Layout.Tag>,
  layouts: ReadonlyArray<string> = []
) => {
  const problems: Array<Problem.Problem> = []
  const all = settings.rules ?? []
  const named = Array.map(
    parts,
    (p) => [p.collection, p.key, p.element, Part.key({ collection: p.collection, id: p.key })] as const
  )
  const targets = (t: Layout.Targets) => Targets.targetsOf(t, named, type)
  if (settings.engine !== undefined && !layouts.includes(settings.engine)) {
    problems.push(
      Problem.removable("unknown-engine", "/layout/engine", `a ${type} has its own layout, not ${settings.engine}`)
    )
  }
  Array.forEach(all, (r, i) => {
    if (honors.includes(r._tag)) return
    problems.push(
      Problem.removable(
        "unhonored",
        Layout.ruleAt(i),
        `a ${type} does not honour ${r._tag}; it honours ${Array.join(honors, ", ")}`
      )
    )
  })
  const unmet = (r: Layout.Rule, why: string, index = all.indexOf(r)) => {
    const at = Layout.ruleAt(Math.max(0, index))
    if (!Array.some(problems, (p) => p.code === "unmet" && p.at === at)) {
      problems.push(Problem.removable("unmet", at, `${r._tag} not met: ${why}`))
    }
  }
  // A rule it honours that names no part, nor a name the chart knows (its own, `plot`, `legend`, `title`), does nothing.
  const known = (t: string) => [type, "plot", "legend", "title"].includes(t) || Array.some(named, (p) => t === p[3])
  Array.forEach(all, (r, i) => {
    if (honors.includes(r._tag) && !Array.some(targets(namesOf(r)), known)) unmet(r, "it names no part", i)
  })
  return {
    problems,
    unmet,
    targets,
    of: <T extends Layout.Tag>(tag: T) =>
      Array.filter(all, (r): r is Extract<Layout.Rule, { readonly _tag: T }> => Predicate.isTagged(r, tag)),
    hold: (r: Layout.Rule, v: number, [lo, hi]: readonly [number, number]) => {
      const h = Number.clamp(v, { minimum: lo, maximum: hi })
      if (h !== v) unmet(r, `${v} is held to ${h}`)
      return h
    }
  }
}

/**
 * What `rules` gives back: the problems found, the rules of a tag (`of`), targets as part keys (`targets`), and
 * `unmet` and `hold` to report a rule the drawing could not meet or held to a range.
 */
export type Rules = ReturnType<typeof rules>

/** Finds the last `Size` rule targeting `target`, reporting any rule matching none of `allow` as unmet. */
export const sizeRule = (
  r: Rules,
  target: string,
  why: string,
  allow: (k: string) => boolean = (k) => k === target
) => {
  const all = r.of("Size")
  for (const rule of all) if (!Array.some(r.targets(rule.targets), allow)) r.unmet(rule, why)
  return Option.getOrUndefined(Array.findLast(all, (rule) => r.targets(rule.targets).includes(target)))
}

/** Reads a `Gap` rule between `from` and `to`, clamped to `[0, max]`, else `fallback`. */
export const gapOf = (r: Rules, from: string, to: string, fallback: number, max: number): number => {
  return Option.match(Array.findFirst(r.of("Gap"), (q) => q.from === from && q.to === to), {
    onNone: () => fallback,
    onSome: (rule) => r.hold(rule, rule.min, [0, max])
  })
}

/** Resolves `Nudge` rules into a `key -> [dx, dy]` px offset map (clamped to ±50 em). */
export const nudges = (r: Rules, em: number): Map<string, readonly [number, number]> => {
  const moved = new Map<string, readonly [number, number]>()
  for (const rule of r.of("Nudge")) {
    const by = [r.hold(rule, rule.dx ?? 0, [-50, 50]) * em, r.hold(rule, rule.dy ?? 0, [-50, 50]) * em] as const
    for (const k of r.targets(rule.targets)) moved.set(k, by)
  }
  return moved
}

/** Shifts marks whose `part` (or `id` when `includeId`), or any `parts` entry, appears in `moved`. */
export const applyNudges = (
  marks: ReadonlyArray<Scene.Mark>,
  moved: ReadonlyMap<string, readonly [number, number]>,
  includeId = false
): Array<Scene.Mark> =>
  moved.size === 0 ? [...marks] : Array.map(marks, (k) => {
    const key = includeId ? k.part ?? k.id : k.part
    const by = Option.orElse(
      Option.fromNullishOr(key === undefined ? undefined : moved.get(key)),
      () => Array.findFirst(k.parts ?? [], (q) => Option.fromNullishOr(moved.get(q)))
    )
    return Option.match(by, { onNone: () => k, onSome: ([x, y]) => Scene.move(k, { x, y }) })
  })
