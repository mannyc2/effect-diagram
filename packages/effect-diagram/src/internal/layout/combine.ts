/** Schema-free `Layout.Settings` combination and active-engine scope (avoids importing `Layout.ts` or `compose.ts`). */
import type * as Run from "../run/run.ts"
import type * as Layout from "./layoutTypes.ts"

const defined = <T extends object>(base: T, patch: T): T => {
  const out = { ...base }
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) Reflect.set(out, k, v)
  return out
}

/** Later settings win per key (skipping explicit `undefined`); spacing merges, rules concatenate. */
export const combine = (a: Layout.Settings, b: Layout.Settings): Layout.Settings => {
  const spacing = a.spacing && b.spacing ? defined(a.spacing, b.spacing) : b.spacing ?? a.spacing
  const rules = a.rules && b.rules ? [...a.rules, ...b.rules] : b.rules ?? a.rules
  return { ...defined(a, b), ...(spacing && { spacing }), ...(rules && { rules }) }
}

let active: ReadonlyArray<Layout.Engine> = []
export const activeEngines = (): ReadonlyArray<Layout.Engine> => active

const scoped = <A>(engines: ReadonlyArray<Layout.Engine>, fn: () => A): A => {
  const prev = active
  active = engines
  try {
    return fn()
  } finally {
    active = prev
  }
}

/** Wraps a resumable run so each slice executes with `engines` visible to `Compose`'s `Group.engine` lookup. */
export const withEngines = <Out>(engines: ReadonlyArray<Layout.Engine>, make: () => Run.Run<Out>): Run.Run<Out> => {
  const run = scoped(engines, make)
  return {
    get units() {
      return run.units
    },
    step: (budget) => scoped(engines, () => run.step(budget)),
    ...(run.peek && { peek: () => scoped(engines, () => run.peek?.()) })
  }
}
