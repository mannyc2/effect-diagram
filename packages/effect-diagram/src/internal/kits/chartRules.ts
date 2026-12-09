/**
 * The layout rules a chart honours (`rules`): those it does not, and an engine it has none of, said once; targets as
 * part keys; numbers held to a sane range. Then the last `Size` on a target, a `Gap`'s length, and `Nudge` offsets
 * applied to the marks they name.
 */
import * as Layout from "../../Layout.ts"
import * as Problem from "../../Problem.ts"
import * as Scene from "../../Scene.ts"
import * as Targets from "./targets.ts"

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
export const rules = (
  settings: Layout.Settings,
  parts: ReadonlyArray<Named>,
  type: string,
  honors: ReadonlyArray<Layout.Tag>,
  layouts: ReadonlyArray<string> = []
) => {
  const problems: Array<Problem.Problem> = []
  const all = settings.rules ?? []
  const named = parts.map((p) => [p.collection, p.key, p.element, `${p.collection}/${p.key}`] as const)
  const targets = (t: Layout.Targets) => Targets.targetsOf(t, named, type)
  if (settings.engine !== undefined && !layouts.includes(settings.engine)) {
    problems.push(
      Problem.removable("unknown-engine", "/layout/engine", `a ${type} has its own layout, not ${settings.engine}`)
    )
  }
  all.forEach((r, i) => {
    if (honors.includes(r._tag)) return
    problems.push(
      Problem.removable(
        "unhonored",
        Layout.ruleAt(i),
        `a ${type} does not honour ${r._tag}; it honours ${honors.join(", ")}`
      )
    )
  })
  const unmet = (r: Layout.Rule, why: string, index = all.indexOf(r)) => {
    const at = Layout.ruleAt(Math.max(0, index))
    if (!problems.some((p) => p.code === "unmet" && p.at === at)) {
      problems.push(Problem.removable("unmet", at, `${r._tag} not met: ${why}`))
    }
  }
  // A rule it honours that names no part, nor a name the chart knows (its own, `plot`, `legend`, `title`), does nothing.
  const known = (t: string) => [type, "plot", "legend", "title"].includes(t) || named.some((p) => t === p[3])
  all.forEach((r, i) => {
    const names = r._tag === "Pin"
      ? [r.part]
      : r._tag === "Gap"
      ? [r.from, r.to]
      : r._tag === "Group"
      ? [r.group]
      : r._tag === "Port"
      ? r.lines
      : r.targets
    if (honors.includes(r._tag) && !targets(names).some(known)) unmet(r, "it names no part", i)
  })
  return {
    problems,
    unmet,
    targets,
    of: <T extends Layout.Tag>(tag: T) =>
      all.filter((r): r is Extract<Layout.Rule, { readonly _tag: T }> => r._tag === tag),
    hold: (r: Layout.Rule, v: number, [lo, hi]: readonly [number, number]) => {
      const h = Math.min(hi, Math.max(lo, v))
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
  for (const rule of all) if (!r.targets(rule.targets).some(allow)) r.unmet(rule, why)
  return all.findLast((rule) => r.targets(rule.targets).includes(target))
}

/** Reads a `Gap` rule between `from` and `to`, clamped to `[0, max]`, else `fallback`. */
export const gapOf = (r: Rules, from: string, to: string, fallback: number, max: number): number => {
  const rule = r.of("Gap").find((q) => q.from === from && q.to === to)
  return rule === undefined ? fallback : r.hold(rule, rule.min, [0, max])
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
  moved.size === 0 ? [...marks] : marks.map((k) => {
    const key = includeId ? k.part ?? k.id : k.part
    const by = (key === undefined ? undefined : moved.get(key)) ??
      k.parts?.map((q) => moved.get(q)).find((b) => b !== undefined)
    return by === undefined ? k : Scene.move(k, { x: by[0], y: by[1] })
  })
