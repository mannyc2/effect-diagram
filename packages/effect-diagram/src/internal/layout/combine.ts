/** Schema-free `Layout.Settings` combination and active-engine scope (avoids importing `Layout.ts` or `compose.ts`). */
import * as Struct from "effect/Struct"
import type * as Kernel from "../../Kernel.ts"
import type * as Layout from "./layoutTypes.ts"

/** `base` with each field `patch` sets, to anything but `undefined`, put over it. */
const defined = <T extends object>(base: T, patch: T): T => {
  const out = { ...base }
  for (const k of Struct.keys(patch)) {
    const v = patch[k]
    if (v !== undefined) out[k] = v
  }
  return out
}

/** Later settings win per key (skipping explicit `undefined`); spacing merges, rules concatenate. */
export const combine = (a: Layout.Settings, b: Layout.Settings): Layout.Settings => {
  const spacing = a.spacing && b.spacing ? defined(a.spacing, b.spacing) : b.spacing ?? a.spacing
  const rules = a.rules && b.rules ? [...a.rules, ...b.rules] : b.rules ?? a.rules
  return defined(defined(a, b), { spacing, rules })
}

/** The engines a draw offers, seen by the composer while one of its slices runs. */
// pattern-exception: PAT-14 — engines are plain code, out of reach of Context, so a draw's engines reach the composer through this scope, set round each slice and restored after; phase 5 passes them in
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
export const withEngines = <Out>(
  engines: ReadonlyArray<Layout.Engine>,
  make: () => Kernel.Run<Out>
): Kernel.Run<Out> => {
  const run = scoped(engines, make)
  return {
    get units() {
      return run.units
    },
    step: (budget) => scoped(engines, () => run.step(budget)),
    ...(run.peek && { peek: () => scoped(engines, () => run.peek?.()) })
  }
}
