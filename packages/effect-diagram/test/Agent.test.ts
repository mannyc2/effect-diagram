/** Agent: every verb through RpcTest against the types a host serves, the Toolkit's refusals, and the skill. */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import * as Problem from "effect-diagram/Problem"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as Skill from "effect/ai/Skill"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as RpcTest from "effect/rpc/RpcTest"
import { host, isPng, sizeOf } from "./host.ts"

const live = Agent.handlers.pipe(Layer.provideMerge(host))
const client = RpcTest.makeClient(Agent.Verbs)
const PIE = "pie title Pets\n  \"Dogs\" : 386\n  \"Cats\" : 85\n"
const BAD = { type: "flowchart", model: { nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] } }

layer(live)("Agent", (it) => {
  it.effect("guide lists the types, picks one for a need, and gives one type's schema, example and codes", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const all = yield* verbs.guide({})
      expect(all.types?.map((t) => t.type)).toEqual(["flowchart", "pie"])
      expect(all.advice).toBe(Agent.instructions)
      const need = yield* verbs.guide({ need: "the shares of our budget split by team" })
      expect(need.types?.[0]?.type).toBe("pie")
      expect((yield* verbs.guide({ need: "zzz qqq" })).advice).toMatch(/^No type fits/)
      const one = yield* verbs.guide({ type: "flowchart" })
      expect(one.schema?.dialect).toBe("draft-2020-12")
      expect(Object.keys(one.schema?.definitions ?? {}).length).toBeGreaterThan(0)
      expect(one.example).toMatch(/^flowchart\n/)
      expect(one.codes?.map((c) => c.code)).toEqual(Problem.codes.map((c) => c.code))
      expect((yield* verbs.guide({ type: "nope" })).advice).toMatch(/No type here is named nope/)
    }))

  it.effect("check reads the line form, Mermaid, JSON and refs; mistakes are problems with fixes", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const example = (yield* verbs.guide({ type: "flowchart" })).example ?? ""
      const lines = yield* verbs.check({ diagram: example })
      expect(lines).toMatchObject({ ok: true, type: "flowchart", problems: [], diagram: example })
      expect(lines.summary).toBe("flowchart, 3 nodes, 2 edges, 0 groups: no problems")
      expect((yield* verbs.check({ diagram: { ref: lines.ref } })).summary).toBe(lines.summary)
      const pie = yield* verbs.check({ diagram: PIE, reply: "json" })
      expect(pie).toMatchObject({ ok: true, type: "pie", diagram: { title: "Pets" } })
      expect((yield* verbs.check({ diagram: PIE, reply: "none" })).diagram).toBeUndefined()
      const bad = yield* verbs.check({ diagram: BAD })
      expect(bad.ok).toBe(false)
      expect(bad.problems[0]).toMatchObject({ code: "dangling-ref", at: "/edges/a->zz/to" })
      expect(bad.problems[0]?.fix?.length).toBeGreaterThan(0)
      expect(bad.diagram).toMatch(/^flowchart/)
      const gone = yield* verbs.check({ diagram: { ref: "0000000" } })
      expect(gone.problems.map((p) => p.code)).toEqual(["dangling-ref"])
      const unknown = yield* verbs.check({ diagram: { type: "nope", model: {} } })
      expect(unknown.problems.map((p) => p.code)).toEqual(["unsupported"])
      expect((yield* verbs.check({ diagram: "zzz\nwhat is this" })).ok).toBe(false)
    }))

  it.effect("draw gives a PNG, SVG with its fonts, the scene, the parts with boxes, words, and a contact sheet", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const { ref } = yield* verbs.check({ diagram: (yield* verbs.guide({ type: "flowchart" })).example ?? "" })
      const png = yield* verbs.draw({ diagram: { ref } })
      expect(isPng(png.png)).toBe(true)
      expect(png.words).toMatch(/^A flowchart of 3 steps/)
      const svg = yield* verbs.draw({ diagram: { ref }, as: "svg", scheme: "dark" })
      expect(svg.svg).toMatch(/^<svg[^>]*>[\s\S]*@font-face/)
      expect(svg.png).toBeUndefined()
      const parts = yield* verbs.draw({ diagram: { ref }, as: "parts" })
      expect(parts.parts).toContainEqual(expect.objectContaining({ at: "/nodes/write", label: "Write the model" }))
      expect(parts.parts?.every((p) => p.box.length === 4 && p.box[2] > 0)).toBe(true)
      const [wide, narrow] = [
        yield* verbs.draw({ diagram: { ref }, as: "scene", width: 900 }),
        yield* verbs.draw({ diagram: { ref }, as: "scene", width: 200 })
      ]
      expect(narrow.scene?.height ?? 0).toBeGreaterThan(wide.scene?.height ?? 0)
      const words = yield* verbs.draw({ diagram: { ref }, as: "words" })
      expect([words.png, words.svg, words.scene]).toEqual([undefined, undefined, undefined])
      const sheet = yield* verbs.draw({ diagram: { ref }, widths: [900, 200] })
      expect(sizeOf(sheet.png)[0]).toBeGreaterThan(sizeOf(png.png)[0])
    }))

  it.effect("edit upserts and removes by line or patch, refuses what would break, and its undo steps back", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const example = (yield* verbs.guide({ type: "flowchart" })).example ?? ""
      const added = yield* verbs.edit({ diagram: example, lines: "ship \"Ship\"\ndraw -> ship" })
      expect(added.ok).toBe(true)
      expect(added.diagram).toMatch(/\nship "Ship"\n[\s\S]*\ndraw -> ship\n/)
      expect(added.changes).toMatch(/added/)
      const back = yield* verbs.edit({ diagram: { ref: added.ref }, ops: added.undo })
      expect(back).toMatchObject({ ok: true, diagram: example })
      const refused = yield* verbs.edit({ diagram: example, lines: "-write" })
      expect(refused).toMatchObject({ ok: false, diagram: example, undo: [] })
      expect(refused.problems[0]?.code).toBe("dangling-ref")
      const fixed = yield* verbs.edit({
        diagram: example,
        ops: [{ op: "remove", path: "/edges/write->check" }, { op: "remove", path: "/nodes/write" }]
      })
      expect(fixed.ok).toBe(true)
      expect(fixed.diagram).not.toMatch(/write/)
      expect((yield* verbs.edit({ diagram: example, lines: "x \"unclosed" })).problems[0]?.code).toBe("syntax")
    }))

  it.effect("diff compares two diagrams of a type in words, as a patch and as a picture", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const example = (yield* verbs.guide({ type: "flowchart" })).example ?? ""
      const after = yield* verbs.edit({ diagram: example, lines: "ship \"Ship\"" })
      const diff = yield* verbs.diff({ before: example, after: { ref: after.ref }, as: "png" })
      expect(diff.patch).toEqual([expect.objectContaining({ op: "add", value: { id: "ship", label: "Ship" } })])
      expect(diff.words).toMatch(/ship/)
      expect(isPng(diff.png)).toBe(true)
      expect((yield* verbs.diff({ before: example, after: example })).words).toBe("no change")
      expect((yield* verbs.diff({ before: example, after: PIE })).problems[0]?.code).toBe("wrong-value")
    }))
})

describe("Agent.skill", () => {
  it("writes the loop and a page per type with its example and JSON Schema", () => {
    const files = Skill.toFiles(Agent.skill([Flowchart]))
    expect(files["SKILL.md"]).toMatch(/^---\n"name": "effect-diagram"[\s\S]*Draw diagrams with effect-diagram/)
    expect(files["SKILL.md"]).toContain("types/flowchart.md")
    expect(files["types/flowchart.md"]).toMatch(/```\nflowchart\n[\s\S]*"dialect": "draft-2020-12"/)
  })
})

/** A host whose files hold no resvg: the rasterizer loads on the first PNG, so only PNGs fail, as warnings. */
const bare = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Png.layerWasm.pipe(Layer.provide(Layer.merge(FileSystem.layerNoop({}), Path.layer))),
  Diagram.types([flowchart])
)

layer(Agent.handlers.pipe(Layer.provideMerge(bare)))("Agent without resvg", (it) => {
  it.effect("checks and draws words, and a PNG it cannot draw is a warning", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      expect((yield* verbs.check({ diagram: "flowchart\na\nb\na -> b" })).ok).toBe(true)
      const drawn = yield* verbs.draw({ diagram: "flowchart\na\nb\na -> b" })
      expect(drawn.png).toBeUndefined()
      expect(drawn.words).toMatch(/^A flowchart/)
      expect(drawn.problems).toEqual([expect.objectContaining({ code: "unsupported", severity: "warning" })])
      expect(drawn.problems[0]?.message).toMatch(/^no PNG: /)
    }))
})
