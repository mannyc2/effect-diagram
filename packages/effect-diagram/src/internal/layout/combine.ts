/** Schema-free `Layout.Settings` combination (avoids importing `Layout.ts` or `compose.ts`). */
import * as Struct from "effect/Struct"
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
