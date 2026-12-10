/** Choosing an engine: by name, with problems for an unknown one and for rules it does not honour, or the best of several. Plain. */
import * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { ALWAYS, unhonored, unknownEngine } from "./groups.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"
import { quality } from "./quality.ts"

type Placed = Layout.Placed
type Engine = Layout.Engine

export const pick = (
  available: ReadonlyArray<Engine>,
  settings: Layout.Settings,
  fallback: Engine
): { readonly engine: Engine; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const [problems, names] = [Array.empty<Problem.Problem>(), Array.map(available, (e) => e.name)]
  const found = settings.engine === undefined
    ? fallback
    : Option.getOrUndefined(Array.findFirst(available, (e) => e.name === settings.engine))
  if (settings.engine !== undefined && found === undefined) {
    const msg = `no engine named ${settings.engine} is available; drawn with ${fallback.name}`
    problems.push(unknownEngine("/layout/engine", msg, names, fallback.name))
  }
  const engine = found ?? fallback
  Array.forEach(settings.rules ?? [], (r, i) => {
    if (r._tag === "Group" && r.engine !== undefined && !names.includes(r.engine) && r.engine !== engine.name) {
      const msg = `no engine named ${r.engine} is available for group ${r.group}`
      problems.push(unknownEngine(`/layout/rules/${i}/engine`, msg, names, engine.name))
    }
    if (!engine.honors.includes(r._tag) && !ALWAYS.includes(r._tag)) {
      problems.push(unhonored(r, `/layout/rules/${i}`, engine, available))
    }
  })
  return { engine, problems }
}

export const best = (engines: ReadonlyArray<Engine>, score?: (placed: Placed) => number): Engine => ({
  name: `best(${Array.join(Array.map(engines, (e) => e.name), ",")})`,
  honors: Array.filter(engines[0]?.honors ?? [], (t) => Array.every(engines, (e) => e.honors.includes(t))),
  run: (graph, spacing, options) =>
    engines.length === 0
      ? Kernel.done(P.empty(graph))
      : Kernel.best(
        Array.map(engines, (e) => e.run(graph, spacing, options)),
        score ?? ((p) => quality(graph, p).crossings)
      )
})
