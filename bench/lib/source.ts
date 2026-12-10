/**
 * The first import of a bench script that runs the library's source (reel.ts, behind.ts, hydration.ts, press.ts,
 * fx/compare.ts; audit/audit.ts imports it before it loads a probe). The library's packages import each other by name
 * (`@effect-diagram/scene/Scene`), and a name reaches a package's source only under the source condition, so such a
 * script runs as
 *
 *   bun --conditions=@effect-diagram/source bench/<script>.ts
 *
 * Without it a name reaches the package's dist/. When there is none, Bun stops before the script runs: it can't find
 * the module. When there is one, it may be older than the source: this module, evaluated before any module of the
 * library, stops the script then, and says how to run it.
 */
import * as String from "effect/String"
import { ROOT, SOURCE } from "./workspace.ts"

/** Where `effect-diagram` resolves from the bench: its source under the condition, else its dist/. */
const resolved = (): string => {
  try {
    return import.meta.resolve("effect-diagram")
  } catch {
    return "nowhere"
  }
}

if (!String.endsWith(resolved(), "/packages/effect-diagram/src/index.ts")) {
  const script = String.replace(Bun.main, `${ROOT}/`, "")
  throw new Error(
    `${script} runs the library's source: run it as bun --conditions=${SOURCE} ${script} ` +
      `(without the condition, effect-diagram resolves to ${resolved()})`
  )
}
