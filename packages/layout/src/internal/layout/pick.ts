/**
 * Choosing an engine: by name, with problems for an unknown one and for rules it does not honour, or the best of
 * several by a placement's quality (crossings, total edge length, bends, area, aspect ratio).
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { sample } from "./geom.ts"
import { ALWAYS, unhonored, unknownEngine } from "./groups.ts"
import type * as Layout from "./layoutTypes.ts"
import * as P from "./place.ts"

type Placed = Layout.Placed
type Engine = Layout.Engine

/** Whether two polylines (flat x, y pairs) cross: a segment of each meets one of the other, ends half-open. */
const crosses = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean => {
  for (let i = 0; i + 3 < a.length; i += 2) {
    const x1 = P.v(a, i)
    const y1 = P.v(a, i + 1)
    const dx1 = P.v(a, i + 2) - x1
    const dy1 = P.v(a, i + 3) - y1
    for (let j = 0; j + 3 < b.length; j += 2) {
      const x3 = P.v(b, j)
      const y3 = P.v(b, j + 1)
      const dx2 = P.v(b, j + 2) - x3
      const dy2 = P.v(b, j + 3) - y3
      const d = dx1 * dy2 - dy1 * dx2
      if (d === 0) continue
      const t = ((x3 - x1) * dy2 - (y3 - y1) * dx2) / d
      const u = ((x3 - x1) * dy1 - (y3 - y1) * dx1) / d
      if (t >= 0 && t < 1 && u >= 0 && u < 1) return true
    }
  }
  return false
}

/** Two lines that share an end: their meeting there is no crossing. */
const adjacent = (a: Layout.Graph["edges"][number] | undefined, b: Layout.Graph["edges"][number] | undefined) =>
  a !== undefined && b !== undefined && (a.from === b.from || a.to === b.to || a.from === b.to || a.to === b.from)

/** Crossings (of lines with no end in common), total edge length, bends, area and aspect ratio of a placement. */
export const quality = (graph: Layout.Graph, placed: Placed) => {
  const lines = Array.map(placed.routes, (r) => sample(r))
  let crossings = 0
  let length = 0
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? []
    for (let k = 0; k + 3 < l.length; k += 2) {
      length += Math.hypot(P.v(l, k + 2) - P.v(l, k), P.v(l, k + 3) - P.v(l, k + 1))
    }
    for (let j = i + 1; j < lines.length; j++) {
      if (!adjacent(graph.edges[i], graph.edges[j]) && crosses(l, lines[j] ?? [])) crossings++
    }
  }
  const bends = Number.sumAll(Array.map(placed.routes, (r) => Math.max(0, (r.length - 2) / 6 - 1)))
  const { height, width } = placed
  return {
    crossings,
    length,
    bends,
    area: width * height,
    aspect: width === 0 || height === 0 ? 1 : Math.max(width / height, height / width)
  }
}

export const pick = (
  available: ReadonlyArray<Engine>,
  settings: Layout.Settings,
  fallback: Engine
): { readonly engine: Engine; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const problems = Array.empty<Problem.Problem>()
  const names = Array.map(available, (e) => e.name)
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

/** A candidate's score, an infinite one (or `NaN`) as the greatest finite number: what a round's event may hold. */
const told = (score: number): number => (globalThis.Number.isFinite(score) ? score : globalThis.Number.MAX_VALUE)

/**
 * An engine that runs several in turn, under one cap on units, and keeps the placement of the lowest score, the first
 * of equals. Each candidate is a round of `layout/best` (phase `candidate`) to a sink that takes `SOLVER`: its place
 * among `engines` and its score.
 */
export const best = (engines: ReadonlyArray<Engine>, score?: (placed: Placed) => number): Engine => {
  const scored = (graph: Layout.Graph, placed: Placed): number => {
    const value = score === undefined ? quality(graph, placed).crossings : score(placed)
    return globalThis.Number.isNaN(value) ? Infinity : value
  }
  const resumables = Array.filterMap(engines, (e) => Result.fromNullishOr(e.resumable, () => undefined))
  return {
    name: `best(${Array.join(Array.map(engines, (e) => e.name), ",")})`,
    honors: Array.filter(engines[0]?.honors ?? [], (t) => Array.every(engines, (e) => e.honors.includes(t))),
    run: (graph, spacing, options) =>
      Effect.withFiber((fiber) => {
        const sink = Observe.boundIn(fiber, Observe.SOLVER)
        const candidates = Effect.forEach(engines, (engine, round) =>
          Effect.map(engine.run(graph, spacing, options), (placed) => {
            const value = scored(graph, placed)
            sink?.emit({ _tag: "EngineRound", engine: "layout/best", phase: "candidate", round, value: told(value) })
            return { placed, value }
          }), { concurrency: 1 })
        return Effect.map(P.metered(fiber, candidates, engines.length), (all) =>
          Array.match(all, {
            onEmpty: () =>
              P.empty(graph),
            onNonEmpty: (some) =>
              Array.reduce(some, some[0], (low, c) => (c.value < low.value ? c : low)).placed
          }))
      }),
    ...(resumables.length !== engines.length ? {} : {
      resumable: (graph, spacing, options) =>
        engines.length === 0
          ? Kernel.done(P.empty(graph))
          : Kernel.best(Array.map(resumables, (run) => run(graph, spacing, options)), (placed) => scored(graph, placed))
    })
  }
}
