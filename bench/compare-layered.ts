// MAP.md's decision 3, the comparison: the flow layout against the layered algorithm, Layered.algorithm, over the
// flowcharts of Pele's corpus that Mermaid.Flowchart reads, the examples and guide flows, and the bench's
// random, stress and small graphs. Each is drawn both ways at the same sizes and held to the same checks: what
// Check.scene finds, the pairs of lines that cross, the plane's area, and the median time of runs taken in
// turn. Writes bench/compare-layered.md.
//
//   bun bench/compare-layered.ts
//
// bench/corpus/flowchart-docs.json is Pele 1.13.0's tests/corpus/flowchart-docs.json, the flowchart
// examples of Mermaid's docs: Mermaid and Pele are both MIT licensed.
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path, Result } from "effect"
import * as labelsBank from "../examples/labelsBank.ts"
import * as ptr from "../examples/ptr.ts"
import * as Check from "../src/internal/check/Check.ts"
import type * as Algorithm from "../src/draw/Algorithm.ts"
import * as Arrange from "../src/internal/draw/Arrange.ts"
import * as FlowAlgorithm from "../src/internal/draw/graph/Flow.ts"
import type * as Diagram from "../src/model/Diagram.ts"
import { Mermaid } from "../src/mermaid/index.ts"
import * as Layered from "../src/draw/Layered.ts"
import { crossingsIn } from "../test/crossings.ts"
import * as guide from "../test/guide.ts"
import * as repeats from "../test/repeats.ts"
import corpus from "./corpus/flowchart-docs.json" with { type: "json" }
import { random, SIZES, small, stress } from "./graphs.ts"

type Input = Readonly<{ set: string; name: string; diagram: Diagram.Diagram }>

type Drawn = Readonly<{ problems: ReadonlyArray<string>; crossings: number; area: number; ms: number }>

type Compared = Readonly<{ input: Input; flow: Drawn | string; layered: Drawn | string }>

/** How many of the small grouped graphs the flow's property tests draw, from graphs.ts: totals only, no table. */
const SMALL = 1000

/** The examples' and the tests' flows, each a Flowchart.make, by the file that writes them. */
const EXAMPLES: ReadonlyArray<readonly [string, Readonly<Record<string, Diagram.Diagram>>]> = [
  ["labelsBank", labelsBank],
  ["ptr", ptr],
  ["guide", guide],
  ["repeats", repeats]
]

const titleOf = (text: string, diagram: Diagram.Diagram): string =>
  (diagram.title || text.split("\n").find((line) => line.trim() !== "" && !line.startsWith("---")) || "").trim().slice(0, 40)

const inputs: ReadonlyArray<Input> = [
  ...corpus.flatMap((text, index): ReadonlyArray<Input> =>
    Result.match(Mermaid.Flowchart.decode(text), {
      onFailure: () => [],
      onSuccess: (diagram) => [{ set: "corpus", name: `${index}: ${titleOf(text, diagram)}`, diagram }]
    })
  ),
  ...EXAMPLES.flatMap(([file, module]) =>
    Object.entries(module).flatMap(([name, diagram]): ReadonlyArray<Input> =>
      diagram.layout === undefined || diagram.layout.type === "flow" ? [{ set: "examples", name: `${file}.${name}`, diagram }] : []
    )
  ),
  ...SIZES.map(([nodes, groups]): Input => ({ set: "random", name: `${nodes} nodes`, diagram: random(nodes, groups) })),
  ...stress().map(({ name, diagram }): Input => ({ set: "stress", name, diagram })),
  ...small(SMALL).map((diagram): Input => ({ set: "small", name: diagram.title, diagram }))
]

const unread = corpus.length - inputs.filter((input) => input.set === "corpus").length

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

const flowOf = (diagram: Diagram.Diagram) => (diagram.layout?.type === "flow" ? diagram.layout : undefined)

const arrangements = (diagram: Diagram.Diagram): Readonly<{ flow: Algorithm.Graph; layered: Algorithm.Graph }> => {
  const own = flowOf(diagram)
  const spec = {
    ...(own?.direction === undefined ? {} : { direction: own.direction }),
    ...(own?.lines === undefined ? {} : { lines: own.lines }),
    ...(own?.node === undefined ? {} : { node: own.node }),
    ...(own?.sizes === undefined ? {} : { sizes: own.sizes }),
    ...(own?.gap === undefined ? {} : { gap: own.gap }),
    ...(own?.rankGap === undefined ? {} : { rankGap: own.rankGap })
  }
  return { flow: FlowAlgorithm.algorithm, layered: Layered.algorithm(spec) }
}

const drawn = (diagram: Diagram.Diagram, algorithm: Algorithm.Graph): Drawn | string =>
  Result.match(Arrange.draw(diagram, algorithm), {
    onFailure: (error) => error.problems.map((problem) => problem.code).join(", "),
    onSuccess: (drawing) => ({
      problems: Check.scene(drawing).map((problem) => problem.code),
      crossings: crossingsIn(drawing.scene),
      area: drawing.scene.width * drawing.scene.height,
      ms: 0
    })
  })

const timed = (diagram: Diagram.Diagram, ways: ReadonlyArray<Algorithm.Graph>): ReadonlyArray<number> => {
  const runs = diagram.title.startsWith("small ") ? 5 : diagram.nodes.length > 100 ? 9 : diagram.nodes.length > 30 ? 21 : 41
  const times = ways.map((): Array<number> => [])
  for (let warm = 0; warm < 5; warm++) for (const algorithm of ways) Arrange.draw(diagram, algorithm)
  for (let run = 0; run < runs; run++) {
    ways.forEach((algorithm, index) => {
      const started = performance.now()
      Arrange.draw(diagram, algorithm)
      times[index]?.push(performance.now() - started)
    })
  }
  return times.map(median)
}

const compare = (): ReadonlyArray<Compared> =>
  inputs.map((input) => {
    const { flow, layered } = arrangements(input.diagram)
    const [flowMs = 0, layeredMs = 0] = timed(input.diagram, [flow, layered])
    const withTime = (result: Drawn | string, ms: number): Drawn | string => (typeof result === "string" ? result : { ...result, ms })
    return { input, flow: withTime(drawn(input.diagram, flow), flowMs), layered: withTime(drawn(input.diagram, layered), layeredMs) }
  })

const isDrawn = (result: Drawn | string): result is Drawn => typeof result !== "string"

const ms = (value: number): string => (value < 10 ? value.toFixed(2) : value.toFixed(1))

const cell = (result: Drawn | string): ReadonlyArray<string> =>
  isDrawn(result)
    ? [String(result.problems.length), String(result.crossings), `${(result.area / 1e6).toFixed(2)}`, ms(result.ms)]
    : [`fails: ${result}`, "", "", ""]

const summary = (compared: ReadonlyArray<Compared>) => (set: string): string => {
  const rows = compared.filter((row) => row.input.set === set)
  const both = rows.flatMap((row) => (isDrawn(row.flow) && isDrawn(row.layered) ? [{ flow: row.flow, layered: row.layered }] : []))
  const count = (pick: (row: { flow: Drawn; layered: Drawn }) => boolean): number => both.filter(pick).length
  const sum = (pick: (drawn: Drawn) => number, side: "flow" | "layered"): number => both.reduce((total, row) => total + pick(row[side]), 0)
  return [
    `| ${set} | ${rows.length}`,
    `${rows.filter((row) => isDrawn(row.flow)).length} / ${rows.filter((row) => isDrawn(row.layered)).length}`,
    `${count((row) => row.flow.problems.length > 0)} / ${count((row) => row.layered.problems.length > 0)}`,
    `${sum((drawn) => drawn.problems.length, "flow")} / ${sum((drawn) => drawn.problems.length, "layered")}`,
    `${sum((drawn) => drawn.crossings, "flow")} / ${sum((drawn) => drawn.crossings, "layered")}`,
    `${count((row) => row.flow.crossings < row.layered.crossings)} / ${count((row) => row.flow.crossings === row.layered.crossings)} / ${count((row) => row.flow.crossings > row.layered.crossings)}`,
    `${(median(both.map((row) => row.layered.area / Math.max(1, row.flow.area)))).toFixed(2)}`,
    `${(median(both.map((row) => row.layered.ms / Math.max(1e-6, row.flow.ms)))).toFixed(2)} |`
  ].join(" | ")
}

const codes = (compared: ReadonlyArray<Compared>, side: "flow" | "layered"): string => {
  const counted = new Map<string, number>()
  for (const row of compared) {
    const result = row[side]
    if (isDrawn(result)) for (const code of result.problems) counted.set(code, (counted.get(code) ?? 0) + 1)
  }
  return [...counted].sort((a, b) => b[1] - a[1]).map(([code, count]) => `${code} ${count}`).join(", ") || "none"
}

const table = (compared: ReadonlyArray<Compared>, set: string): ReadonlyArray<string> => [
  "| Input | Nodes | Edges | Flow: problems | crossings | area (Mpx²) | ms | Layered: problems | crossings | area (Mpx²) | ms |",
  "| --- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |",
  ...compared
    .filter((row) => row.input.set === set)
    .map((row) =>
      `| ${row.input.name.replace(/\|/g, "/")} | ${row.input.diagram.nodes.length} | ${row.input.diagram.edges.length} | ${cell(row.flow).join(" | ")} | ${cell(row.layered).join(" | ")} |`
    )
]

/** The page, from the inputs drawn both ways. Its recommendation is written by hand from a run's totals, and says which. */
const page = (compared: ReadonlyArray<Compared>): ReadonlyArray<string> => [
  "# Flow against layered",
  "",
  "MAP.md's decision 3: the default arrangement is the one that wins on checks, crossings and time over the",
  "corpus, and on the user's eye on kace's own flows. This page is the first three. `bun bench/compare-layered.ts`",
  `writes it. The corpus is the ${corpus.length} flowchart examples of Mermaid's docs that Pele 1.13.0 keeps; Mermaid.Flowchart`,
  `reads ${corpus.length - unread} of them, and the ${unread} it doesn't are left out. Both arrangements draw every box at the size its`,
  "layout gives, with the diagram's own direction and lines, and are held to Check.scene. Crossings are the pairs",
  "of lines that cross in the drawing. Time is the median of runs of Arrange.draw taken in turn. The small set is",
  `${SMALL} of graphs.ts's small grouped graphs, drawn as the flow's property tests draw them; it has totals and no table.`,
  "",
  "## Recommendation",
  "",
  "Keep the flow as the default, and offer layered as its own entry point, `effect-diagram/layered`. First written",
  "from the run of Nov 15, after layered's engine became effect-diagram's own, in src/internal/layout/layered, where",
  "it was a port of Pele's; its numbers are the run of Nov 30 on gpu, when layered came back to the core, its",
  "engine as it was, after the flow's layout was made two to four times faster.",
  "",
  "- Checks are a tie. Both draw every input here with nothing for Check.scene to find, the small graphs too. Down",
  "  the page, a titled group's title takes a place of its own, first in the group's first rank, as the flow's",
  "  header vertex does; a label takes 8 more along the line; and a line runs to the edge of its rank before it",
  "  turns, so it clears a taller box beside its own. The property tests' own graphs still find about one in",
  "  60,000 that layered draws down the page with a short line, where the flow found none (Nov 15's runs).",
  "- Crossings lean layered. It crosses less on the small grouped graphs (217 to 884: fewer on 288 of them, more",
  "  on 10), on every random graph from 20 nodes (2,069 to 2,547), on wide (11 to 228) and on nested (378 to 464).",
  "  The flow crosses less on deep (37 to 71) and, narrowly, on dense.",
  "- Room is mixed. Layered's plane is a median 0.95 times the flow's on the random graphs and 1.91 times on the",
  "  stress graphs, where it is about twice the flow's on dense, wide and nested and smaller on deep and labelled.",
  "- Time leans flow, by more than it did. Layered takes about what it took before the flow was made faster, as",
  "  the code of then reads on the same machine the same day (45 to 50 ms at 200 random nodes, both), and the flow",
  "  a quarter to a half of what it took (about 5 ms, where it took 17), so layered is a median about 6 times the",
  "  flow's time on the random graphs and 4 times on the stress graphs, where it was 2.6 and 1.3. Where a layout's",
  "  lines cross, it draws up to three and keeps the one that crosses least. Every stress graph draws in under",
  "  50 ms, where the bench allows the flow 1,000.",
  "- Layered leaves out lanes (it warns) and wrapping, which kace's own pages use. As the default it would add",
  "  about 15 kB gzipped to the main entry point, which is 47 kB today.",
  "",
  "What would change this: the user's eye on kace's own flows drawn both ways, which this page can't give, and the",
  "small graphs where layered crosses less. Those 288 point at the flow's ordering inside groups, and fixing that",
  "there may be worth more than switching.",
  "",
  "## Totals",
  "",
  "Each cell is flow / layered. Crossings won is the count of inputs where flow has fewer / the same / layered has",
  "fewer. Area and time are the median, over the inputs, of layered's over flow's.",
  "",
  "| Set | Inputs | Drawn | With a problem | Problems | Crossings | Crossings won | Area, layered ÷ flow | Time, layered ÷ flow |",
  "| --- | --: | --: | --: | --: | --: | --: | --: | --: |",
  ...["corpus", "examples", "random", "stress", "small"].map(summary(compared)),
  "",
  `Problems by code, flow: ${codes(compared, "flow")}.`,
  "",
  `Problems by code, layered: ${codes(compared, "layered")}.`,
  "",
  "## Every input",
  "",
  ...["corpus", "examples", "random", "stress"].flatMap((set) => [`### ${set}`, "", ...table(compared, set), ""])
]

if (import.meta.main) {
  Effect.gen(function*() {
    const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
    const lines = page(compare())
    yield* fs.writeFileString(yield* path.fromFileUrl(new URL("./compare-layered.md", import.meta.url)), `${lines.join("\n")}\n`)
    yield* Console.log(lines.slice(0, 40).join("\n"))
  }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
