/**
 * The bin's and the MCP server's examples: each runs the command or the server as a reader would, in a folder of
 * its own, and gets what its story says.
 */
import { expect } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as ci from "../../examples/code/cli-check-in-ci.ts"
import * as cliDescribe from "../../examples/code/cli-describe.ts"
import * as review from "../../examples/code/cli-diff-review.ts"
import * as cliFix from "../../examples/code/cli-fix-yaml.ts"
import * as schemaFor from "../../examples/code/cli-schema-for-agents.ts"
import * as cliTypes from "../../examples/code/cli-types-marks-look.ts"
import * as agentFix from "../../examples/code/mcp-agent-fix.ts"
import * as choices from "../../examples/code/mcp-choices.ts"
import * as mcpConfig from "../../examples/code/mcp-client-config.ts"
import * as lookPng from "../../examples/code/mcp-look-png.ts"
import * as schemaWrite from "../../examples/code/mcp-schema-write.ts"
import * as pngCli from "../../examples/code/png-cli-draw.ts"
import catalog from "../../src/catalog.json" with { type: "json" }
import { at, prepareExample } from "../../src/draw.ts"
import { exampleIds, exampleOf, examplesNamed, folder, pngSignature, recorded, register } from "./checks.ts"

/** The edges a fixed file draws out of the tests stage, by where they go. */
const Fixed = Schema.fromJsonString(
  Schema.Struct({
    model: Schema.Struct({ edges: Schema.Array(Schema.Struct({ from: Schema.String, to: Schema.String })) })
  })
)

const decodeFixed = Schema.decodeEffect(Fixed)

const fromTests = (text: string) =>
  Effect.map(
    decodeFixed(text),
    (fixed) => Array.map(Array.filter(fixed.model.edges, (e) => e.from === "tests"), (e) => e.to)
  )

/** A box the bin reports: x, y, width and height. */
type Box = readonly [number, number, number, number]
const inside = ([x, y, w, h]: Box, [X, Y, W, H]: Box) => x >= X && y >= Y && x + w <= X + W && y + h <= Y + H

register("bin", {
  "cli-check-in-ci": Effect.gen(function*() {
    // The flowchart group and the misspelt flow: the CLI exits 1 exactly where the diagram has an error.
    const flowcharts = new Set(Array.map(Array.filter(catalog, (r) => r.group === "Flowchart"), (r) => r.id))
    const group = yield* examplesNamed(
      Array.filter(yield* exampleIds, (id) => flowcharts.has(id) || id === "check-misspelt-node")
    )
    const runs = yield* ci.checkAll(yield* folder, group)
    expect(runs.length).toBeGreaterThan(6)
    for (const [i, r] of runs.entries()) {
      const e = group[i]
      expect(e?.id).toBe(r.id)
      const errors = e !== undefined && Array.some(prepareExample(e).found, (p) => p.severity === "error")
      expect(r.status, r.id).toBe(errors ? 1 : 0)
    }
    expect(Array.map(Array.filter(runs, (r) => r.status === 1), (r) => r.id)).toEqual(["check-misspelt-node"])
  }),
  "cli-fix-yaml": Effect.gen(function*() {
    // check finds the dangling-ref with its retarget; edit writes that fix back, and the file checks clean.
    const run = yield* cliFix.fix(yield* folder)
    expect(run.checked.status).toBe(1)
    expect(Array.map(run.checked.problems, (p) => [p.code, p.at])).toEqual([["dangling-ref", "/edges/tests->lasw/to"]])
    expect(run.edited.status, run.edited.stderr).toBe(0)
    expect(run.again.status).toBe(0)
    expect(yield* fromTests(run.after)).toEqual(["laws"])
    // check --fix makes the same fix in one step and writes the same file as edit --ops fix.json --write: the edge
    // retargeted to laws, not dropped as salvage drops it.
    expect(yield* fromTests(run.fixed)).toEqual(["laws"])
    expect(run.fixed).toBe(run.after)
  }),
  "cli-diff-review": Effect.gen(function*() {
    // One change: the tests stage's label, in words and as a one-operation patch; the PNG is written.
    const run = yield* review.diff(yield* folder)
    expect(run.status).toBe(0)
    expect(run.answer.patch).toEqual([
      { op: "replace", path: "/nodes/tests/label", value: "tests: vitest effect-diagram, bench, docs" }
    ])
    expect(run.answer.words).toContain("tests")
    expect(run.png).toBe(true)
  }),
  "cli-describe": Effect.gen(function*() {
    // The bin's words are the description the sheet's SVG carries, and name every participant.
    const run = yield* cliDescribe.describe(yield* folder)
    expect(run.status).toBe(0)
    expect(run.answer.words).toBe(at(prepareExample(yield* exampleOf("cli-describe")), 390).scene.description)
    for (const name of ["Client", "Authorization endpoint", "Token endpoint"]) expect(run.answer.words).toContain(name)
  }),
  "cli-types-marks-look": Effect.gen(function*() {
    // 33 types listed; each area's box inside the one around it; a PNG no wider than the room at two pixels a px.
    const run = yield* cliTypes.run(yield* folder)
    expect(run.status).toEqual([0, 0, 0])
    expect(run.types).toHaveLength(33)
    expect(run.types).toEqual(expect.arrayContaining([expect.stringMatching(/^block: /)]))
    const boxOf = (id: string): Box =>
      Array.findFirst(run.parts, (p) => p.at === `/blocks/${id}`).pipe(
        Option.map((p) => p.box),
        Option.getOrElse((): Box => [0, 0, 0, 0])
      )
    expect(inside(boxOf("content"), boxOf("padding"))).toBe(true)
    expect(inside(boxOf("padding"), boxOf("border"))).toBe(true)
    expect(inside(boxOf("border"), boxOf("margin"))).toBe(true)
    expect([...run.png.subarray(0, 8)]).toEqual(pngSignature)
    expect(pngCli.sizeOf(run.png)[0] / 2).toBeLessThanOrEqual(390)
  }),
  "cli-schema-for-agents": Effect.gen(function*() {
    // The bin's answer: a draft 2020-12 Schema, the codes, and the example this page draws.
    const answer = yield* schemaFor.guide("gantt")
    expect(answer.schema.dialect).toBe("draft-2020-12")
    expect(answer.codes.length).toBeGreaterThan(10)
    expect(String.trimEnd(answer.example)).toBe((yield* exampleOf("cli-schema-for-agents")).text)
  }),
  "png-cli-draw": Effect.gen(function*() {
    const run = yield* pngCli.draw(yield* folder, 390)
    expect(run.status, run.stderr).toBe(0)
    expect([...run.png.subarray(0, 8)]).toEqual(pngSignature)
    const [width] = pngCli.sizeOf(run.png)
    // At 390 px of room, the PNG is no wider than the room (at the bin's pixel ratio).
    expect(width).toBeGreaterThan(0)
    expect(width / 2).toBeLessThanOrEqual(390)
  }),
  "mcp-look-png": Effect.map(lookPng.session, (turns) => {
    // The agent's two looks answer as recorded: a PNG at each room, no wider than two pixels a CSS pixel.
    expect(turns).toEqual(recorded("mcp-look-png.session.json"))
    expect(Array.map(turns, (t) => (t.answer.png?.[0] ?? Infinity) / 2 <= Number(/\d+/.exec(t.agent)?.[0]))).toEqual([
      true,
      true
    ])
  }),
  "mcp-schema-write": Effect.map(schemaWrite.session, (s) => {
    // The YAML as text reads as no diagram; read and sent as a model, it checks clean and is drawn in words.
    expect(s.schema?.schema).toEqual({ $ref: "#/$defs/Gantt" })
    expect(s.asText).toContain("no reader here takes title")
    expect(s.checked).toMatch(/^gantt, .*: no problems$/)
    expect(s.words).toContain("Python 3.x support")
  }),
  "mcp-choices": Effect.map(choices.session, (s) => {
    // The numbered states start with the moves into other columns; the agent's pick, number 1, moves the issue to Bug.
    expect(s.numbered[0]).toMatch(/into Bug$/)
    expect([s.picked, s.patch, s.ok]).toEqual([
      1,
      [{ op: "replace", path: `/cards/${s.card}/column`, value: "bug" }],
      true
    ])
  }),
  "mcp-client-config": Effect.map(mcpConfig.exchange, (answer) => {
    // The server answers the start of a session as it did when recorded.
    expect(answer).toEqual(recorded("mcp-client-config.session.json"))
  }),
  "mcp-agent-fix": Effect.map(agentFix.session, (turns) => {
    // The session replayed answers what was recorded, turn by turn: drift fails here.
    expect(turns).toEqual(recorded("mcp-agent-fix.session.json"))
  })
})
