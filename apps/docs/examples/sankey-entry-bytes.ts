import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const asJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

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

// Gzip does not add up module by module, so each entry's gzipped bytes are shared out by each module's minified
// bytes in it. A module that is a tenth or more of some entry is a node of its own; the rest of each entry flows
// from one node. Each entry is weighed alone, as the bytes gate weighs it, so a module two entries hold flows
// into both.
const own = new Set(value.entries.flatMap((e) => {
  const total = e.modules.reduce((n, m) => n + m.minified, 0)
  return e.modules.filter((m) => m.minified >= total / 10).map((m) => m.module)
}))
const rest = "smaller modules"
// Shares in tenths of a kB, rounded so they add up to the entry's own total (largest remainders first).
const shared = (total: number, parts: ReadonlyArray<number>): ReadonlyArray<number> => {
  const whole = parts.reduce((n, p) => n + p, 0)
  const exact = parts.map((p) => (total / 100) * (p / whole))
  const floors = exact.map(Math.floor)
  const left = Math.round(total / 100) - floors.reduce((n, f) => n + f, 0)
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0])
  const up = new Set(order.slice(0, left).map(([, i]) => i))
  return floors.map((f, i) => (f + (up.has(i) ? 1 : 0)) / 10)
}
const links = value.entries.flatMap((e) => {
  const others = e.modules.filter((m) => !own.has(m.module)).reduce((n, m) => n + m.minified, 0)
  const sources = [
    ...e.modules.filter((m) => own.has(m.module)).map((m) => [m.module, m.minified] as const),
    ...(others > 0 ? [[rest, others] as const] : [])
  ]
  const kb = shared(e.gzipped, sources.map(([, b]) => b))
  return sources.map(([source], i) => ({ source, target: e.entry, value: kb[i] ?? 0 }))
})
const modules = [...own]
const gz = (entry: string) => {
  const e = value.entries.find((x) => x.entry === entry)
  if (e === undefined) throw new Error(`entry-bytes.json has no ${entry}`)
  return (e.gzipped / 1000).toFixed(1)
}
// The share of an entry the given modules carry, in whole percent of its minified bytes.
const share = (entry: string, modules: ReadonlyArray<string>) => {
  const e = value.entries.find((x) => x.entry === entry)
  if (e === undefined) throw new Error(`entry-bytes.json has no ${entry}`)
  const of = (ms: ReadonlyArray<{ readonly minified: number }>) => ms.reduce((n, m) => n + m.minified, 0)
  return Math.round((100 * of(e.modules.filter((m) => modules.includes(m.module)))) / of(e.modules))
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
  story: `Kilobytes gzipped, from module to entry, as the bytes gate weighs each entry: ./Diagram is ${
    gz("./Diagram")
  } kB, ${share("./Diagram", kit)}% of it the graph drawing kit, the layout composer and the layered engine; ./Board (${
    gz("./Board")
  } kB) adds drag and the board's state; ./ui (${
    gz("./ui")
  } kB) is the Effect UI view over the scene; ./Mermaid and ./Svg stay small. Gzip does not add up by module, so each entry's total is shared out by its modules' minified bytes, and a module two entries hold flows into both.`,
  format: "json",
  // At 390 px two small modules' labels find no room between their neighbours' and sit over the bands: the overlap
  // the library reports.
  problems: ["overlap"],
  data: [data],
  text: asJson({
    title: "Each entry's kB gzipped, by module",
    nodes: [...modules, rest, ...value.entries.map((e) => e.entry)].map((name) => ({ name })),
    links
  })
})
