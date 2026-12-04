import * as Data from "effect-diagram/Data"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import { mermaid } from "effect-diagram/types/quadrant/mermaid"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { data, dataJson } from "../src/files.ts"

const file = data("owid-life-gdp-2022.csv")
const { data: note, value } = dataJson("owid-life-gdp-2022.source.json", Schema.Struct({ fetched: Schema.String }))

// Placed by rule: each axis is centred on the median of all the file's countries (GDP per head on a log scale), so
// the quadrants split at the medians, and stretched so the farthest of the drawn countries reaches the edge. The
// twelve most populous countries are drawn; every country counts toward the medians.
const [head = "", ...lines] = file.text.trim().split("\n")
const header = head.split(",")
const col = (name: string) => {
  const i = header.indexOf(name)
  if (i < 0) throw new Error(`the file has no column ${name}`)
  return i
}
const countries = lines.map((l) => l.split(",")).map((r) => ({
  name: r[col("entity")] ?? "",
  gdp: Math.log10(Number(r[col("gdp_per_capita")])),
  life: Number(r[col("life_expectancy_0")]),
  people: Number(r[col("population_historical")])
}))
const median = (xs: ReadonlyArray<number>) => {
  const s = [...xs].sort((a, b) => a - b)
  return ((s[Math.floor((s.length - 1) / 2)] ?? 0) + (s[Math.ceil((s.length - 1) / 2)] ?? 0)) / 2
}
const drawn = [...countries].sort((a, b) => b.people - a.people).slice(0, 12)
const axis = (pick: (c: typeof countries[number]) => number) => {
  const mid = median(countries.map(pick))
  const half = Math.max(...drawn.map((c) => Math.abs(pick(c) - mid)))
  return { mid, at: (c: typeof countries[number]) => (0.5 + (pick(c) - mid) / (2 * half)).toFixed(2) }
}
const [gdp, life] = [axis((c) => c.gdp), axis((c) => c.life)]
const table = ["label,x,y", ...drawn.map((c) => `${c.name},${gdp.at(c)},${life.at(c)}`)].join("\n")
const read = Data.csv(QuadrantChart)(table)
if (Result.isFailure(read)) throw read.failure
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
  ...read.success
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
  text: Schema.encodeSync(mermaid.codec)(model)
})
