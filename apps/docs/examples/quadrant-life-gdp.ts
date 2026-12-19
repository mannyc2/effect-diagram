import * as Data from "effect-diagram/Data"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { mermaid } from "effect-diagram/types/quadrant/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { data, dataJson } from "../src/files.ts"

const file = data("owid-life-gdp-2022.csv")
const { data: note, value } = dataJson("owid-life-gdp-2022.source.json", Schema.Struct({ fetched: Schema.String }))

// Placed by rule: each axis is centred on the median of all the file's countries (GDP per head on a log scale), so
// the quadrants split at the medians, and stretched so the farthest of the drawn countries reaches the edge. The
// twelve most populous countries are drawn; every country counts toward the medians.
const [head, ...lines] = String.split(String.trim(file.text), "\n")
const header = String.split(head, ",")
const col = (name: string) => {
  const i = header.indexOf(name)
  if (i < 0) throw new Error(`the file has no column ${name}`)
  return i
}
const countries = Array.map(Array.map(lines, (l) => String.split(l, ",")), (r) => ({
  name: r[col("entity")] ?? "",
  gdp: Math.log10(globalThis.Number(r[col("gdp_per_capita")])),
  life: globalThis.Number(r[col("life_expectancy_0")]),
  people: globalThis.Number(r[col("population_historical")])
}))
const median = (xs: ReadonlyArray<number>) => {
  const s = Array.sort(xs, Number.Order)
  return ((s[Math.floor((s.length - 1) / 2)] ?? 0) + (s[Math.ceil((s.length - 1) / 2)] ?? 0)) / 2
}
const drawn = [...countries].sort((a, b) => b.people - a.people).slice(0, 12)
const axis = (pick: (c: typeof countries[number]) => number) => {
  const mid = median(Array.map(countries, pick))
  const half = Number.ReducerMax.combineAll(Array.map(drawn, (c) => Math.abs(pick(c) - mid)))
  return { mid, at: (c: typeof countries[number]) => (0.5 + (pick(c) - mid) / (2 * half)).toFixed(2) }
}
const gdp = axis((c) => c.gdp)
const life = axis((c) => c.life)
const table = Array.join(["label,x,y", ...Array.map(drawn, (c) => `${c.name},${gdp.at(c)},${life.at(c)}`)], "\n")
const read = Effect.runSync(Data.csv(QuadrantChart)(table))
const model = {
  title: "Life expectancy and GDP per head, 2022",
  xAxis: { low: "Lower GDP per head", high: "Higher" },
  yAxis: { low: "Shorter lives", high: "Longer lives" },
  quadrants: {
    topRight: "Richer, longer lives",
    topLeft: "Poorer, longer lives",
    bottomLeft: "Poorer, shorter lives",
    bottomRight: "Richer, shorter lives"
  },
  ...read
}

export default Example.make({
  id: "quadrant-life-gdp",
  title: "Life expectancy and GDP per capita",
  types: ["quadrant"],
  features: ["csv"],
  level: 2,
  source: {
    from: "data",
    cite:
      "Our World in Data, Life expectancy vs. GDP per capita: Riley (2005); Zijdeman et al. (2015); HMD (2025); UN WPP (2024); Bolt and van Zanden, Maddison Project Database 2023",
    url: "https://ourworldindata.org/grapher/life-expectancy-vs-gdp-per-capita",
    at: value.fetched,
    licence: "CC BY 4.0 (Our World in Data)"
  },
  story:
    `The twelve most populous countries by period life expectancy and GDP per head (international-$ at 2011 prices), split at the medians of all ${countries.length} countries in 2022: ${
      Math.round(10 ** gdp.mid).toLocaleString("en-US")
    } $ and ${
      life.mid.toFixed(1)
    } years. GDP is on a log scale, and each axis stretches until the farthest of the twelve reaches its edge. The rows are read into a label,x,y table, which Data.csv reads as the chart's points.`,
  format: "mermaid",
  data: [file, note],
  text: Result.getOrThrow(Schema.encodeResult(mermaid.codec)(model))
})
