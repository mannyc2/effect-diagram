/** The dev questions as MCP tools, asked in memory (`McpTest.makeClient`) under their new names and their old ones. */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as McpTest from "effect/ai/McpTest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Questions from "../../src/dev/questions.ts"

/** Files and paths, and a client that refuses: no tool here may reach the network. */
const Services = Layer.mergeAll(
  BunFileSystem.layer,
  Path.layer,
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) => Effect.die(new Error(`no network in a test: ${request.url}`)))
  )
)

const T0 = 1_700_000_000_000

/** Three draws of a packet diagram, one failed, and a wide event for each. */
const RUN: Observe.TraceBundle = {
  version: 1,
  service: "effect-diagram-test",
  run: "mcp",
  started: T0,
  spans: Array.map([4, 5, 9], (ms, i) => ({
    name: "effect-diagram/draw",
    trace: "t1",
    id: `d${i}`,
    start: T0 + i * 10,
    ms,
    ok: i !== 2,
    attrs: { type: "packet", law: "fitSound" }
  })),
  entries: Array.map([4, 5, 9], (ms, i) => ({
    seq: i,
    at: T0 + i * 10 + ms,
    trace: "t1",
    span: `d${i}`,
    event: { _tag: "WideEvent", unit: "draw", ms, ok: i !== 2, fields: { type: "packet" } }
  })),
  dropped: 0
}

/** JSON text read, any shape. */
const parsed = Schema.decodeEffect(Schema.fromJsonString(Schema.Any))

/** A client of the questions' registrations, over every protocol they are served with. */
const client = McpTest.makeClient(Questions.registrations, { protocols: Questions.PROTOCOLS })

/** A tool's answer: the JSON the question answered with. */
const call = (name: string, args: Readonly<Record<string, unknown>>) =>
  Effect.gen(function*() {
    const mcp = yield* client
    const result = yield* mcp.callTool({ name, arguments: args })
    expect(result.isError).toBe(false)
    const [content] = result.content
    expect(content?.type).toBe("text")
    const json = yield* parsed(content?.type === "text" ? content.text : "null")
    expect(result.structuredContent ?? json).toEqual(json)
    return json
  })

/** A tool's error: what it says of why the question could not be answered. */
const refused = (name: string, args: Readonly<Record<string, unknown>>) =>
  Effect.gen(function*() {
    const mcp = yield* client
    const result = yield* mcp.callTool({ name, arguments: args })
    expect(result.isError).toBe(true)
    const [content] = result.content
    expect(content?.type).toBe("text")
    return content?.type === "text" ? content.text : ""
  })

describe("the dev questions over MCP (Questions.registrations)", () => {
  it.effect("lists every question as ed_obs_<name>, and the six the span log began with as ed_spans_<name> too", () =>
    Effect.gen(function*() {
      const mcp = yield* client
      const { tools } = yield* mcp.listTools()
      const names = Array.map(tools, (t) => t.name)
      const expected = Array.flatMap(Questions.QUESTIONS, Questions.toolNames)
      expect([...names].sort()).toEqual([...expected].sort())
      expect(names).toHaveLength(Questions.QUESTIONS.length + 6)
      for (const old of ["logs", "laws", "count", "list", "get", "diff"]) {
        expect(names).toContain(`ed_spans_${old}`)
        expect(names).toContain(`ed_obs_${old}`)
      }
      for (const name of ["slice", "match_stats", "critical_path", "fibers", "wide", "anomalies", "passes"]) {
        expect(names).toContain(`ed_obs_${name}`)
      }
      for (const name of ["perfetto", "flamegraph", "repro"]) expect(names).toContain(`ed_obs_${name}`)

      const wide = Option.getOrUndefined(Array.findFirst(tools, (t) => t.name === "ed_obs_wide"))
      expect(wide?.description).toContain("wide events")
      expect(wide?.inputSchema).toMatchObject({ type: "object", properties: { from: { type: "string" } } })
      expect(wide?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
      // The tools that write a file say so: an agent's client may ask before running one.
      const hints = (name: string) => Option.getOrUndefined(Array.findFirst(tools, (t) => t.name === name))?.annotations
      for (const name of ["ed_obs_perfetto", "ed_obs_flamegraph", "ed_obs_repro"]) {
        expect(hints(name)).toMatchObject({ readOnlyHint: false, destructiveHint: true })
      }
      for (const name of ["ed_obs_logs", "ed_spans_get", "ed_obs_slice", "ed_obs_anomalies"]) {
        expect(hints(name)).toMatchObject({ readOnlyHint: true, destructiveHint: false })
      }
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("answers a question the same under its new name and its old one", () =>
    Effect.gen(function*() {
      const folder = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())
      const from = `${folder}/run.ndjson`
      yield* Bundle.writeBundle(from, RUN)

      const now = yield* call("ed_obs_count", { from, by: ["type"] })
      expect(now).toMatchObject({ groups: [{ key: { type: "packet" }, count: 3, ms: 18 }], matched: 3, total: 3 })
      // The old tools named the source `log`.
      expect(yield* call("ed_spans_count", { log: from, by: ["type"] })).toEqual(now)
      expect(yield* call("ed_spans_list", { log: from, failed: true })).toMatchObject({
        spans: [{ name: "effect-diagram/draw", ms: 9, ok: false }],
        matched: 1
      })
      expect(yield* call("ed_spans_logs", { folder })).toMatchObject({ runs: [{ folder: from, kind: "bundle" }] })

      expect(yield* call("ed_obs_wide", { from, failed: true })).toMatchObject({
        events: [{ seq: 2, unit: "draw", ms: 9, ok: false }],
        matched: 1,
        total: 3
      })
      const { anomalies } = yield* call("ed_obs_anomalies", { from, kind: "failed-span" })
      expect(anomalies).toEqual([expect.objectContaining({ kind: "failed-span", span: "d2" })])
      expect(yield* call("ed_obs_critical_path", { from })).toMatchObject({ steps: [{ id: "d2" }] })
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("a question that cannot be answered is a tool error that says why", () =>
    Effect.gen(function*() {
      const folder = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())
      expect(yield* refused("ed_obs_passes", { from: `${folder}/none.ndjson` })).toContain(`${folder}/none.ndjson`)
      expect(yield* refused("ed_spans_get", { log: `${folder}/none.ndjson`, index: "first" })).toContain("get")
      expect(yield* refused("ed_obs_count", { from: `${folder}/none.ndjson`, by: "type" })).toContain("by")
    }).pipe(Effect.scoped, Effect.provide(Services)))
})
