/**
 * The format examples: each reads and writes its languages as its story says, and the text reads back to the model
 * it came from.
 */
import { expect } from "@effect/vitest"
import * as Data from "effect-diagram/Data"
import type * as Problem from "effect-diagram/Problem"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as EffectData from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as csvFlows from "../../examples/code/format-csv-flows.ts"
import * as csvSeries from "../../examples/code/format-csv-series.ts"
import * as five from "../../examples/code/format-five-languages.ts"
import * as lazy from "../../examples/code/format-lazy-grammars.ts"
import * as fenced from "../../examples/code/format-markdown-readme.ts"
import * as roundtrip from "../../examples/code/format-mermaid-roundtrip.ts"
import * as ownArrows from "../../examples/code/format-own-arrows.ts"
import { dataJson } from "../../src/files.ts"
import { keys } from "../../src/types.ts"
import { exampleOf, register } from "./checks.ts"

const { $is: reasonIs } = /*#__PURE__*/ EffectData.taggedEnum<Problem.DiagramError["reason"]>()
/** Whether a reading failed on text it could not read. */
const isUnreadable = /*#__PURE__*/ reasonIs("Unreadable")

/** The playground's reader weights: the reading code, all readers, and each type's own chunk, gzipped. */
const Readers = Schema.Struct({
  reading: Schema.Finite,
  all: Schema.Finite,
  types: Schema.Array(Schema.Struct({ type: Schema.String, gzipped: Schema.Finite }))
})

const decodeArrows = Schema.decodeEffect(ownArrows.arrows.codec)
const decodeFlowchartYaml = Schema.decodeEffect(Data.codec(Flowchart, "yaml"))
const encodeArrows = Schema.encodeEffect(ownArrows.arrows.codec)

register("format", {
  "format-markdown-readme": Effect.map(fenced.every, (all) => {
    // Two blocks a page: the example in the line form, typed, checked and drawn in words; the JSON Schema, no diagram.
    expect(Array.map(all, (b) => [b.page, b.fence, b.type ?? null])).toEqual([
      ["types/flowchart.md", "", "flowchart"],
      ["types/flowchart.md", "json", null],
      ["types/pie.md", "", "pie"],
      ["types/pie.md", "json", null]
    ])
    const typed = Array.filter(all, (b) => b.type !== undefined)
    expect(Array.every(typed, (b) => String.endsWith(b.summary, "no problems"))).toBe(true)
    expect(Option.getOrUndefined(Array.findFirst(all, (b) => b.type === "pie"))?.words).toContain("Dogs 386")
    expect(Option.getOrUndefined(Array.findFirst(all, (b) => b.fence === "json"))?.summary).toContain(
      "names no diagram type"
    )
  }),
  "format-csv-flows": Effect.map(csvFlows.fromCsv, (fromCsv) => {
    // The file through Data.csv and the text through Mermaid's reader give one model.
    expect(fromCsv).toEqual(csvFlows.fromMermaid)
    expect([fromCsv.nodes.length, fromCsv.links.length]).toEqual([17, 42])
  }),
  "format-own-arrows": Effect.gen(function*() {
    // The arrows read as the ready gate's flowchart: the same edges as its YAML, and they print back as written.
    const read = ownArrows.readFile("ready.arrows", ownArrows.file)
    if (Result.isFailure(read)) throw new Error("the arrows do not read")
    expect(read.success.type).toBe("flowchart")
    const model = yield* decodeArrows(ownArrows.file)
    const gate = yield* decodeFlowchartYaml(
      (yield* exampleOf("flowchart-ready-gate")).text
    )
    const ends = (m: typeof model) => Array.map(m.edges, (e) => [e.from, e.to, e.label])
    expect(ends(model)).toEqual(ends(gate))
    expect(String.trim(yield* encodeArrows(model))).toBe(ownArrows.file)
    // Mermaid's text still reads by its first word; the .arrows table names arrows alone; dot reads as neither.
    const reason = (r: ReturnType<typeof ownArrows.readFile>) => (Result.isFailure(r) ? r.failure.reason._tag : "read")
    expect(Result.isSuccess(ownArrows.readFile("gate.txt", "flowchart TD\n  a --> b"))).toBe(true)
    expect(reason(ownArrows.readFile("gate.arrows", "flowchart TD\n  a --> b"))).toBe("Unreadable")
    expect(reason(ownArrows.readFile("gate.txt", "dot\n  a -> b"))).toBe("Unreadable")
    const bad = ownArrows.readFile("ready.arrows", `${ownArrows.file}\npassed then merge`)
    if (Result.isSuccess(bad) || !isUnreadable(bad.failure.reason)) throw new Error("a bad line reads")
    expect(Array.map(bad.failure.reason.problems, (p) => [p.code, p.span?.line])).toEqual([
      ["syntax", String.split(ownArrows.file, "\n").length + 1]
    ])
  }),
  "format-five-languages": Effect.sync(() => {
    // Each of the five texts reads back, by its own codec, to the model the Mermaid gave.
    expect(Record.keys(five.texts)).toEqual(["mermaid", "yaml", "json", "json5", "toml"])
    for (const [language, model] of Record.toEntries(five.readBack)) expect(model, language).toEqual(five.model)
  }),
  "format-csv-series": Effect.map(exampleOf("format-csv-series"), (e) => {
    // The first column names the rows, the mean is the one series; the text is what the codec wrote for it.
    expect(Array.map(csvSeries.model.series, (s) => [s.kind, s.title])).toEqual([["line", "CO₂ (ppm), annual mean"]])
    expect(csvSeries.model.rows[0]).toEqual({ label: "1959", values: [315.98] })
    expect(csvSeries.model.rows.length).toBe(67)
    expect(csvSeries.model.x).toEqual({ title: "year", min: 1959, max: 2025 })
    expect(e.text).toBe(csvSeries.text)
    expect(csvSeries.readBack).toEqual(csvSeries.model)
  }),
  "format-mermaid-roundtrip": Effect.map(exampleOf("format-mermaid-roundtrip"), (e) => {
    // Reading and writing back give the text unchanged; the rename changes one line.
    expect(roundtrip.changed(e.text, roundtrip.after)).toEqual([
      { before: "  FINWAIT_2 : FINWAIT-2", after: "  FINWAIT_2 : FIN-WAIT-2" }
    ])
    expect(roundtrip.model.states).toHaveLength(11)
    expect(roundtrip.model.transitions).toHaveLength(20)
  }),
  "format-lazy-grammars": Effect.gen(function*() {
    const e = yield* exampleOf("format-lazy-grammars")
    // Before any reader loads, the text is a typed failure: Unreadable, with the syntax problem that says why.
    const before = lazy.readWithLoaded(e.text)
    const reason = Result.isFailure(before) ? before.failure.reason : undefined
    expect(reason?._tag).toBe("Unreadable")
    expect(isUnreadable(reason) && reason.problems[0]?.message).toMatch(/no reader here takes/)
    // The first word names sequence: its reader alone loads, and the same text reads with no problem.
    const { loaded, read: after } = yield* lazy.readLazily(e.text)
    expect(loaded).toEqual(["sequence"])
    expect(Result.isSuccess(after) && [after.success.type, after.success.problems]).toEqual(["sequence", []])
    // The weights are every type's chunk, and one reader is a small part of all 33.
    const w = dataJson("playground-readers.json", Readers).value
    expect(Array.sort(Array.map(w.types, (t) => t.type), String.Order)).toEqual(Array.sort(keys, String.Order))
    const sequence = Array.findFirst(w.types, (t) => t.type === "sequence").pipe(
      Option.map((t) => t.gzipped),
      Option.getOrElse(() => Infinity)
    )
    expect(w.reading + sequence).toBeLessThan(w.all / 4)
  })
})
