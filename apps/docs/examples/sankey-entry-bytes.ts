import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "entry-bytes.json",
  Schema.Struct({
    at: Schema.String,
    entries: Schema.Array(Schema.Struct({
      entry: Schema.String,
      gzipped: Schema.Finite,
      minified: Schema.Finite,
      modules: Schema.Array(Schema.Struct({ module: Schema.String, minified: Schema.Finite }))
    }))
  })
)

/** The minified bytes of some modules, summed. */
const minified = (ms: ReadonlyArray<{ readonly minified: number }>) => Number.sumAll(Array.map(ms, (m) => m.minified))

// Gzip does not add up module by module, so each entry's gzipped bytes are shared out by each module's minified
// bytes in it. A module that is a tenth or more of some entry is a node of its own; the rest of each entry flows
// from one node. Each entry is weighed alone, so a module two entries hold flows into both.
const own = new Set(Array.flatMap(value.entries, (e) => {
  const total = minified(e.modules)
  return Array.map(Array.filter(e.modules, (m) => m.minified >= total / 10), (m) => m.module)
}))
const rest = "smaller modules"
// Shares in tenths of a kB, rounded so they add up to the entry's own total (largest remainders first).
const shared = (total: number, parts: ReadonlyArray<number>): ReadonlyArray<number> => {
  const whole = Number.sumAll(parts)
  const exact = Array.map(parts, (p) => (total / 100) * (p / whole))
  const floors = Array.map(exact, Math.floor)
  const left = Math.round(total / 100) - Number.sumAll(floors)
  const order = Array.sortWith(
    Array.map(exact, (x, i) => [x - Math.floor(x), i] as const),
    (p: readonly [number, number]) => p[0],
    Order.flip(Number.Order)
  )
  const up = new Set(Array.map(order.slice(0, left), ([, i]) => i))
  return Array.map(floors, (f, i) => (f + (up.has(i) ? 1 : 0)) / 10)
}
const links = Array.flatMap(value.entries, (e) => {
  const others = minified(Array.filter(e.modules, (m) => !own.has(m.module)))
  const sources = [
    ...Array.map(Array.filter(e.modules, (m) => own.has(m.module)), (m) => [m.module, m.minified] as const),
    ...(others > 0 ? [[rest, others] as const] : [])
  ]
  const kb = shared(e.gzipped, Array.map(sources, ([, b]) => b))
  return Array.map(sources, ([source], i) => ({ source, target: e.entry, value: kb[i] ?? 0 }))
})
const modules = [...own]
const entryOf = (entry: string) =>
  Option.getOrThrowWith(
    Array.findFirst(value.entries, (x) => x.entry === entry),
    () => new Error(`entry-bytes.json has no ${entry}`)
  )
const gz = (entry: string) => (entryOf(entry).gzipped / 1000).toFixed(1)
// The share of an entry the given modules carry, in whole percent of its minified bytes.
const share = (entry: string, modules: ReadonlyArray<string>) => {
  const e = entryOf(entry)
  return Math.round((100 * minified(Array.filter(e.modules, (m) => modules.includes(m.module)))) / minified(e.modules))
}
const kit = ["internal/graph.ts", "internal/compose.ts", "engines/layered.ts"]

export default Example.make({
  id: "sankey-entry-bytes",
  title: "Where each entry's bytes come from",
  types: ["sankey"],
  features: ["json", "perf"],
  level: 3,
  source: {
    from: "own",
    cite:
      "bench/lib/bytes.ts (each entry minified for a browser, Effect outside, gzipped at level 6) and Bun.build's metafile (each module's bytes in the output)",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts",
    at: value.at
  },
  story: `Kilobytes gzipped, from module to entry, each entry weighed alone: ./Diagram is ${gz("./Diagram")} kB, ${
    share("./Diagram", kit)
  }% of it the graph drawing kit, the layout composer and the layered engine; ./Board (${
    gz("./Board")
  } kB) adds drag and the board's state; ./ui (${
    gz("./ui")
  } kB) is the Effect UI view over the scene; ./Mermaid and ./Svg stay small. Gzip does not add up by module, so each entry's total is shared out by its modules' minified bytes, and a module two entries hold flows into both.`,
  format: "json",
  // At 390 px two small modules' labels find no room between their neighbours' and sit over the bands: the overlap
  // the library reports.
  problems: ["overlap"],
  data: [data],
  text: Example.json({
    title: "Each entry's kB gzipped, by module",
    nodes: Array.map([...modules, rest, ...Array.map(value.entries, (e) => e.entry)], (name) => ({ name })),
    links
  })
})
