/** Agent: every verb through RpcTest against the types a host serves, the Toolkit's refusals, and the skill. */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Png from "effect-diagram/Png"
import * as Problem from "effect-diagram/Problem"
import * as Testing from "effect-diagram/testing"
import * as TestAgent from "effect-diagram/testing/agent"
import * as Text from "effect-diagram/Text"
import * as Types from "effect-diagram/Types"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as gitgraph } from "effect-diagram/types/gitgraph/mermaid"
import { Kanban } from "effect-diagram/types/kanban"
import { Pie } from "effect-diagram/types/pie"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import { Sequence } from "effect-diagram/types/sequence"
import { mermaid as timeline } from "effect-diagram/types/timeline/mermaid"
import * as McpTest from "effect/ai/McpTest"
import * as Skill from "effect/ai/Skill"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as RpcTest from "effect/rpc/RpcTest"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import agentPackage from "../../agent/package.json" with { type: "json" }
import { once } from "../../agent/src/internal/agent/read.ts"
import { boards, host, isPng, sizeOf } from "./host.ts"
import * as Toy from "./toy.ts"

const { $is: guideIs } = /*#__PURE__*/ Data.taggedEnum<Agent.GuideResult>()
const { $is: drawnIs } = /*#__PURE__*/ Data.taggedEnum<Agent.DrawResult>()
const isTypes = /*#__PURE__*/ guideIs("Types")
const isType = /*#__PURE__*/ guideIs("Type")
const isPngDrawn = /*#__PURE__*/ drawnIs("Png")
const isSvg = /*#__PURE__*/ drawnIs("Svg")
const isScene = /*#__PURE__*/ drawnIs("Scene")
const isParts = /*#__PURE__*/ drawnIs("Parts")

const readProblems = Schema.decodeUnknownEffect(Schema.Struct({ problems: Schema.Array(Problem.Problem) }))

const live = Agent.handlers.pipe(Layer.provideMerge(host))
const client = RpcTest.makeClient(Agent.Verbs)
const PIE = "pie title Pets\n  \"Dogs\" : 386\n  \"Cats\" : 85\n"
const BAD = { type: "flowchart", model: { nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] } }

layer(live)("Agent", (it) => {
  it.effect("guide lists the types, the nearest to a need first, and gives one type's schema, example and codes", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const all = yield* verbs.guide({})
      expect(all._tag).toBe("Types")
      if (isTypes(all)) {
        expect(Array.map(all.types, (t) => t.type)).toEqual(["flowchart", "pie"])
        // The loop to follow, then what this host can do: it draws PNGs, and has no Assets service.
        expect(all.advice).toBe(`${Agent.instructions}\n\n${Agent.describeCapabilities(yield* Agent.capabilities)}`)
        expect(all.advice).toMatch(/PNG drawing available\. Pictures by address unavailable: no Assets service/)
      }
      const need = yield* verbs.guide({ need: "the shares of our budget split by team" })
      expect(isTypes(need) && Array.map(need.types, (t) => t.type)).toEqual(["pie", "flowchart"])
      // Words that no type has: the types in their own order, and what else there is.
      const none = yield* verbs.guide({ need: "zzz qqq" })
      expect(isTypes(none) && Array.map(none.types, (t) => t.type)).toEqual(["flowchart", "pie"])
      expect(none.advice).toMatch(/no diagram is an answer.*effect-diagram\/Visual/)
      const one = yield* verbs.guide({ type: "flowchart" })
      expect(one._tag).toBe("Type")
      if (isType(one)) {
        expect(one.schema.dialect).toBe("draft-2020-12")
        // The parts of a flowchart first, then the look and the layout every type has: an answer cut short keeps them.
        const names = Record.keys(one.schema.definitions)
        expect(names.slice(0, 3)).toEqual(["Node", "Edge", "Group"])
        expect(new Set(names)).toEqual(new Set(Record.keys(Diagram.toJsonSchema(Flowchart).definitions)))
        expect(Record.keys(one).indexOf("example")).toBeLessThan(Record.keys(one).indexOf("schema"))
        expect(one.example).toMatch(/^flowchart\n/)
        expect(Array.map(one.codes, (c) => c.code)).toEqual(Array.map(Problem.codes, (c) => c.code))
      }
      // A type's own codes follow the built-in ones, with their severity, summary and fix.
      const pie = yield* verbs.guide({ type: "pie" })
      expect(isType(pie) && pie.codes).toEqual([...Problem.codes, ...Pie.codes])
      expect(Array.map(Pie.codes, (c) => c.code)).toEqual(["pie/no-slices", "pie/empty"])
      expect((yield* verbs.guide({ type: "nope" })).advice).toMatch(/No type here is named nope/)
    }))

  it.effect("check reads the line form, Mermaid, JSON and refs; mistakes are problems with fixes", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const g = yield* verbs.guide({ type: "flowchart" })
      const example = isType(g) ? g.example : ""
      const lines = yield* verbs.check({ diagram: example })
      expect(lines).toMatchObject({ ok: true, type: "flowchart", problems: [], diagram: example })
      expect(lines.summary).toBe("flowchart, 3 nodes, 2 edges, 0 groups: no problems")
      expect(lines.ok && (yield* verbs.check({ diagram: { ref: lines.ref } })).summary).toBe(lines.summary)
      // Leading # comments on line-form text are recognized cleanly.
      const commented = yield* verbs.check({ diagram: `# header comment\n\n${example}` })
      expect(commented).toMatchObject({ ok: true, type: "flowchart", problems: [] })
      const pie = yield* verbs.check({ diagram: PIE, reply: "json" })
      expect(pie).toMatchObject({ ok: true, type: "pie", diagram: { title: "Pets" } })
      expect((yield* verbs.check({ diagram: PIE, reply: "none" })).diagram).toBeUndefined()
      const bad = yield* verbs.check({ diagram: BAD })
      expect(bad.ok).toBe(false)
      expect(bad.problems[0]).toMatchObject({ code: "dangling-ref", at: "/edges/a->zz/to" })
      expect(bad.problems[0]?.fix?.length).toBeGreaterThan(0)
      expect(bad.diagram).toMatch(/^flowchart/)
      const gone = yield* verbs.check({ diagram: { ref: Agent.RefId.make("0000000") } })
      expect(Array.map(gone.problems, (p) => p.code)).toEqual(["dangling-ref"])
      expect(gone.ref).toBeUndefined()
      const unknown = yield* verbs.check({ diagram: { type: "nope", model: {} } })
      expect(Array.map(unknown.problems, (p) => p.code)).toEqual(["unsupported"])
      expect((yield* verbs.check({ diagram: "zzz\nwhat is this" })).ok).toBe(false)
    }))

  it.effect("text both readers refuse: the Mermaid reader's message first, then the line form's", () =>
    Effect.gen(function*() {
      const refused = {
        "quadrantChart\n  title Reach\n  Campaign A: [1.5, 0.6]\n": "or a point (a name, then [x, y] from 0 to 1)",
        "gitGraph\n  commit\n  branch a\n  branch a\n": "branch a exists already",
        "pie\n  \"Dogs\" : -1\n": "Expected a number from 0",
        "timeline\n  title History\n  : an event\n": "events need a period before them"
      }
      for (const [text, says] of Record.toEntries(refused)) {
        const { problems } = yield* Agent.check({ diagram: text })
        expect(problems[0]?.message).toContain(says)
        expect(problems.at(-1)?.message).toMatch(/^the line form does not read: /)
      }
      // No Mermaid reader takes the word: the line form's message alone.
      const lines = yield* Agent.check({ diagram: "flowchart\na \"unclosed\n" })
      expect(Array.map(lines.problems, (p) => p.message)).toEqual([
        expect.stringMatching(/^the line form does not read/)
      ])
    }).pipe(Effect.provide(Diagram.register([quadrant, gitgraph, pie, timeline, Flowchart]))))

  it.effect("draw gives a PNG, SVG with its fonts, the scene, the parts with boxes, words, and a contact sheet", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const g = yield* verbs.guide({ type: "flowchart" })
      const checked = yield* verbs.check({ diagram: isType(g) ? g.example : "" })
      if (!checked.ok) throw new Error("expected ok check")
      const { ref } = checked
      const png = yield* verbs.draw({ diagram: { ref } })
      expect(png._tag).toBe("Png")
      if (!isPngDrawn(png)) return
      expect(isPng(png.png)).toBe(true)
      expect(png.words).toMatch(/^A flowchart of 3 steps/)
      const svg = yield* verbs.draw({ diagram: { ref }, as: "svg", scheme: "dark" })
      expect(isSvg(svg) && svg.svg).toMatch(/^<svg[^>]*>[\s\S]*@font-face/)
      const parts = yield* verbs.draw({ diagram: { ref }, as: "parts" })
      expect(parts._tag).toBe("Parts")
      if (isParts(parts)) {
        expect(parts.parts).toContainEqual(expect.objectContaining({ at: "/nodes/write", label: "Write the model" }))
        expect(Array.every(parts.parts, (p) => p.box.length === 4 && p.box[2] > 0)).toBe(true)
      }
      const wide = yield* verbs.draw({ diagram: { ref }, as: "scene", width: 900 })
      const narrow = yield* verbs.draw({ diagram: { ref }, as: "scene", width: 200 })
      expect(isScene(narrow) && isScene(wide) && narrow.scene.height > wide.scene.height).toBe(true)
      const words = yield* verbs.draw({ diagram: { ref }, as: "words" })
      expect(words._tag).toBe("Words")
      const sheet = yield* verbs.draw({ diagram: { ref }, widths: [900, 200] })
      expect(isPngDrawn(sheet) && sizeOf(sheet.png)[0] > sizeOf(png.png)[0]).toBe(true)
      // Empty widths: [] falls back to default single draw instead of a 0x0 empty scene.
      const emptyWidths = yield* verbs.draw({ diagram: { ref }, as: "scene", widths: [] })
      expect(isScene(emptyWidths) && emptyWidths.scene.width > 0).toBe(true)
      // Problems from panels 1..5 are preserved on contact sheets.
      const narrowOnly = yield* verbs.draw({ diagram: { ref }, as: "words", width: 60 })
      const multi = yield* verbs.draw({ diagram: { ref }, as: "words", widths: [900, 60] })
      for (const p of narrowOnly.problems) expect(multi.problems).toContainEqual(p)
    }))

  it.effect("edit upserts and removes by line or patch, refuses what would break, and its undo steps back", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const g = yield* verbs.guide({ type: "flowchart" })
      const example = isType(g) ? g.example : ""
      const added = yield* verbs.edit({ diagram: example, lines: "ship \"Ship\"\ndraw -> ship" })
      expect(added.ok).toBe(true)
      if (!added.ok) return
      expect(added.diagram).toMatch(/\nship "Ship"\n[\s\S]*\ndraw -> ship\n/)
      expect(added.changes).toMatch(/added/)
      const back = yield* verbs.edit({ diagram: { ref: added.ref }, ops: added.undo })
      expect(back).toMatchObject({ ok: true, diagram: example })
      // linesPatch evolves the document across lines (-id followed by id) and initializes omitted optional collections.
      const readded = yield* verbs.edit({
        diagram: example,
        lines: "-write\nwrite \"Rewritten\"\ngroups g1 \"Work\""
      })
      expect(readded.ok).toBe(true)
      expect(readded.diagram).toContain("write \"Rewritten\"")
      expect(readded.diagram).toContain("groups g1 \"Work\"")
      // removeOp unquotes quoted IDs with spaces.
      const spaced = {
        type: "flowchart",
        model: { nodes: [{ id: "my node", label: "My Node" }, { id: "keep" }], edges: [] }
      }
      const removedQuoted = yield* verbs.edit({ diagram: spaced, lines: "-\"my node\"" })
      expect(removedQuoted.ok).toBe(true)
      expect(removedQuoted.diagram).not.toContain("my node")
      // Passing both ops and lines refuses cleanly instead of silently ignoring lines.
      const both = yield* verbs.edit({
        diagram: example,
        ops: [{ op: "add", path: "/nodes/-", value: { id: "x" } }],
        lines: "y \"Y\""
      })
      expect(both.ok).toBe(false)
      expect(both.problems[0]?.message).toContain("not both")
      const refused = yield* verbs.edit({ diagram: example, lines: "-write" })
      expect(refused).toMatchObject({ ok: false, diagram: example, undo: [] })
      expect(refused.problems[0]?.code).toBe("dangling-ref")
      const fixed = yield* verbs.edit({
        diagram: example,
        ops: [{ op: "remove", path: "/edges/write->check" }, { op: "remove", path: "/nodes/write" }]
      })
      expect(fixed.ok).toBe(true)
      expect(fixed.diagram).not.toMatch(/write/)
      const unclosed = (yield* verbs.edit({ diagram: example, lines: "x \"unclosed" })).problems[0]
      expect(unclosed?.code).toBe("syntax")
      // The line, then the reader's own words: no preamble of a whole text's reader, no number of the one line read.
      expect(unclosed?.message).toMatch(/^x "unclosed: label does not read: /)
    }))

  it.effect("diff compares two diagrams of a type in words, as a patch and as a picture, preserving salvage problems", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const g = yield* verbs.guide({ type: "flowchart" })
      const example = isType(g) ? g.example : ""
      const after = yield* verbs.edit({ diagram: example, lines: "ship \"Ship\"" })
      if (!after.ok) return
      const diff = yield* verbs.diff({ before: example, after: { ref: after.ref }, as: "png" })
      expect(diff.patch).toEqual([expect.objectContaining({ op: "add", value: { id: "ship", label: "Ship" } })])
      expect(diff.words).toMatch(/ship/)
      expect(isPng(diff.png)).toBe(true)
      expect((yield* verbs.diff({ before: example, after: example })).words).toBe("no change")
      const other = yield* verbs.diff({ before: example, after: PIE })
      expect([other.problems[0]?.code, other.words]).toEqual([
        "wrong-value",
        "before is a flowchart and after a pie: diff takes one type"
      ])
      const salvaged = yield* verbs.diff({ before: BAD, after: example })
      expect(Array.some(salvaged.problems, (p) => p.code === "dangling-ref")).toBe(true)
    }))
})

describe("Agent.guide", () => {
  it.effect("guide ranks a need by meaningful rare words rather than stop words, including 2-char names like er/c4", () =>
    Effect.gen(function*() {
      const pkce = yield* Agent.guide({
        need: "Messages between the client and the token endpoint: where the code verifier travels"
      })
      expect(isTypes(pkce) && pkce.types[0]?.type).toBe("sequence")
      const er = yield* Agent.guide({ need: "er" })
      expect(isTypes(er) && er.types[0]?.type).toBe("er")
      const c4 = yield* Agent.guide({ need: "c4" })
      expect(isTypes(c4) && c4.types[0]?.type).toBe("c4")
      // Words that say nothing move nothing.
      const glue = yield* Agent.guide({ need: "the and with that from to be or" })
      const all = yield* Agent.guide({})
      expect(isTypes(glue) && glue.types).toEqual(isTypes(all) && all.types)
      // A need that no type is for: words it shares by chance choose none, and every type is there to read.
      const plans = yield* Agent.guide({ need: "compare three pricing plans" })
      expect(plans.advice).toMatch(
        /^Those that share words with the need, if any do, come first, which is no choice yet/
      )
      expect(isTypes(plans) && plans.types.length).toBe(isTypes(all) && all.types.length)
      // One date or many, and a word that the type's other sentence has too.
      for (
        const [need, type] of [
          ["a plan with a date for each task", "gantt"],
          ["project plan with dates", "gantt"],
          ["share of a budget", "pie"],
          ["the steps of a refund", "flowchart"]
        ] as const
      ) {
        const found = yield* Agent.guide({ need })
        expect([need, isTypes(found) && found.types[0]?.type]).toEqual([need, type])
      }
    }).pipe(Effect.provide(Types.layer)))
})

describe("Agent.skill and Agent.refs hardening (S10, S12)", () => {
  it("writes the loop and a page per type and sanitizes traversal names under types/", () => {
    const files = Skill.toFiles(Agent.skill([Flowchart]))
    expect(files["SKILL.md"]).toMatch(/^---\n"name": "effect-diagram"[\s\S]*Draw diagrams with effect-diagram/)
    expect(files["SKILL.md"]).toContain("types/flowchart.md")
    expect(files["types/flowchart.md"]).toMatch(/```\nflowchart\n[\s\S]*"dialect": "draft-2020-12"/)
    const evil = Diagram.make(Toy.Model, { ...Toy.options, name: "../../etc/passwd" })
    const evilFiles = Skill.toFiles(Agent.skill([evil]))
    for (const key of Record.keys(evilFiles)) {
      expect(key).not.toContain("..")
      expect(key === "SKILL.md" || /^types\/[A-Za-z0-9_-]+\.md$/.test(key)).toBe(true)
    }
  })

  it.effect("S10: bounds capacity (incl. NaN/0), isolates store nonces, supports TTL, and handles BigInt/cycles safely", () =>
    Effect.gen(function*() {
      const storeA = yield* Effect.service(Agent.Refs).pipe(Effect.provide(Agent.refs({ capacity: 0 })))
      const k1 = yield* storeA.put({ type: "flowchart", model: { n: 1 } })
      const k2 = yield* storeA.put({ type: "flowchart", model: { n: 2 } })
      expect(yield* storeA.get(k1)).toBeUndefined()
      expect(yield* storeA.get(k2)).toEqual({ type: "flowchart", model: { n: 2 } })
      const storeNan = yield* Effect.service(Agent.Refs).pipe(Effect.provide(Agent.refs({ capacity: Number.NaN })))
      const first = yield* storeNan.put({ type: "flowchart", model: { i: 0 } })
      for (let i = 1; i <= 70; i++) yield* storeNan.put({ type: "flowchart", model: { i } })
      expect(yield* storeNan.get(first)).toBeUndefined()
      const storeB = yield* Effect.service(Agent.Refs).pipe(Effect.provide(Agent.refs({ capacity: 4 })))
      const rA = yield* storeA.put({ type: "flowchart", model: { same: true } })
      const rB = yield* storeB.put({ type: "flowchart", model: { same: true } })
      expect(rA).not.toBe(rB)
      // ttlMs expires stale entries cleanly via Effect Clock.
      const storeTtl = yield* Effect.service(Agent.Refs).pipe(Effect.provide(Agent.refs({ ttlMs: 10 })))
      const tk = yield* storeTtl.put({ type: "flowchart", model: { t: 1 } })
      expect(yield* storeTtl.get(tk)).toBeDefined()
      yield* TestClock.adjust("25 millis")
      expect(yield* storeTtl.get(tk)).toBeUndefined()
      // BigInt and circular objects never throw uncaught SchemaError.
      const cyclic: Record<string, unknown> = {}
      cyclic["self"] = cyclic
      expect(yield* storeB.get(yield* storeB.put({ type: "t", model: { big: 1n } }))).toBeDefined()
      expect(yield* storeB.get(yield* storeB.put({ type: "t", model: cyclic }))).toBeDefined()
      // Kernel.Budget maxSource enforced in Agent.check and Agent.edit.
      const over = yield* Agent.check({ diagram: "flowchart\na\nb\na -> b\n" }).pipe(
        Effect.provideService(Kernel.Budget, { ...Kernel.Budget.defaultValue(), maxSource: 8 }),
        Effect.provide(host)
      )
      expect(over.ok).toBe(false)
      expect(over.problems[0]?.code).toBe("too-large")
      const overEdit = yield* Agent.edit({
        diagram: { type: "flowchart", model: { nodes: [], edges: [] } },
        lines: "a \"too long line\""
      }).pipe(
        Effect.provideService(Kernel.Budget, { ...Kernel.Budget.defaultValue(), maxSource: 5 }),
        Effect.provide(host)
      )
      expect(overEdit.ok).toBe(false)
      expect(overEdit.problems[0]?.code).toBe("too-large")
    }))
})

/** A host whose files hold no resvg: the rasterizer loads on the first PNG, so only PNGs fail, as warnings. */
const bare = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Png.layerWasm.pipe(Layer.provide(Layer.merge(FileSystem.layerNoop({}), Path.layer))),
  Diagram.register([flowchart])
)

layer(Agent.handlers.pipe(Layer.provideMerge(bare)))("Agent without resvg", (it) => {
  it.effect("checks and draws words, and a PNG it cannot draw is a warning", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      expect((yield* verbs.check({ diagram: "flowchart\na\nb\na -> b" })).ok).toBe(true)
      const drawn = yield* verbs.draw({ diagram: "flowchart\na\nb\na -> b" })
      expect(drawn._tag).toBe("Refused")
      expect(drawn.words).toMatch(/^A flowchart/)
      expect(drawn.problems).toEqual([expect.objectContaining({ code: "unsupported", severity: "warning" })])
      expect(drawn.problems[0]?.message).toMatch(/^no PNG: /)
    }))
})

/** The toy, served, with a drawing that writes no description. */
const Mute = Diagram.make(Toy.Model, {
  ...Toy.options,
  name: "muteToy",
  drawing: (model, context) => Effect.map(Toy.drawing(model, context), (scene) => ({ ...scene, description: "" }))
})

layer(Agent.handlers.pipe(Layer.provideMerge(Layer.merge(bare, Diagram.register([Mute])))))(
  "Agent, a type unsaid",
  (it) => {
    it.effect("words a drawing that says nothing from the type's catalog, as Diagram.describe", () =>
      Effect.gen(function*() {
        const verbs = yield* client
        const drawn = yield* verbs.draw({ diagram: { type: "muteToy", model: Toy.example }, as: "words" })
        expect(drawn.words).toBe(Diagram.describe(Mute, Toy.example))
        expect(drawn.words).toBe(
          "Review: a mute toy diagram of 3 nodes, 2 edges, 1 group and 1 note: Draft; Review; done."
        )
      }))
  }
)

const example = Kanban.guide.example as Kanban
const DOCS = {
  key: "into:column:columns/done",
  label: "Move Write the docs into Done",
  patch: [{ op: "replace", path: "/cards/docs/column", value: "done" }]
}
const columnOf = (m: Kanban, id: string) => Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === id))?.column

layer(Agent.handlers.pipe(Layer.provideMerge(boards)))("Agent moves, and TestAgent at a page", (it) => {
  it.effect("moves lists the states a drag of one part reaches, each with its key, label and patch", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const diagram = { type: "kanban", model: example }
      const byPointer = yield* verbs.moves({ diagram, part: "/cards/docs" })
      expect(byPointer).toEqual({ problems: [], choices: [DOCS] })
      expect(yield* verbs.moves({ diagram, part: "docs" })).toEqual(byPointer)
      expect(Array.map((yield* verbs.moves({ diagram, part: "/columns/done" })).choices, (c) => c.label)).toEqual([
        "Put Done before Todo"
      ])
      // A choice's patch is an edit to send.
      const edited = yield* verbs.edit({ diagram, ops: byPointer.choices[0]?.patch ?? [], reply: "json" })
      expect([edited.ok, columnOf(edited.diagram as Kanban, "docs")]).toEqual([true, "done"])
      // On a layered drawing a move stays in the part's rank, written as an order rule.
      const flow = "flowchart\na \"Start\"\nb \"Mid\"\nc \"Other\"\nd \"End\"\na -> b\na -> c\nb -> d\nc -> d"
      const across = yield* verbs.moves({ diagram: flow, part: "b" })
      expect(Array.map(across.choices, (c) => [c.label, c.patch[0]?.path])).toEqual([[
        "Move Mid after Other",
        "/layout"
      ]])
      // A line moves by its ends: pressed at each, each end's states named by it.
      const line = "flowchart\na \"Start\"\nb \"Mid\"\nc \"End\"\na -> b\nb -> c"
      const ends = (yield* verbs.moves({ diagram: line, part: "/edges/a->b" })).choices
      expect(Array.sort(Array.map(ends, (c) => [c.key, c.label]), Array.makeOrder(Order.String))).toEqual([
        ["end:from:nodes/b", "Connect a->b from Mid"],
        ["end:from:nodes/c", "Connect a->b from End"],
        ["end:to:nodes/a", "Connect a->b to Start"],
        ["end:to:nodes/c", "Connect a->b to End"]
      ])
      expect(Option.getOrUndefined(Array.findFirst(ends, (c) => c.key === "end:to:nodes/c"))?.patch).toEqual([
        { op: "replace", path: "/edges/a->b/to", value: "c" }
      ])
      // An end offers no part where the line would only repeat one drawn (drag-flowchart-reconnect, lane fixes-e):
      // Mermaid draws `A --> B` twice, and so does this, but a drag that makes the copy adds nothing to see.
      const twice = (ab: string, ac: string) => `flowchart\na "A"\nb "B"\nc "C"\na -> b${ab}\na -> c${ac}`
      const to = (text: string) =>
        verbs.moves({ diagram: text, part: "/edges/a->c" }).pipe(
          Effect.map((r) =>
            Array.map(Array.filter(r.choices, (c) => String.startsWith(c.key, "end:to:")), (c) => c.key)
          )
        )
      expect(yield* to(twice("", ""))).toEqual(["end:to:nodes/a"])
      expect(yield* to(twice(" \"yes\"", " \"yes\""))).toEqual(["end:to:nodes/a"])
      expect((yield* to(twice(" \"yes\"", " \"no\""))).sort()).toEqual(["end:to:nodes/a", "end:to:nodes/b"])
      expect((yield* verbs.moves({ diagram, part: "zz" })).problems).toEqual([
        expect.objectContaining({ code: "dangling-ref", message: "no part here is zz" })
      ])
    }))

  it.effect("the agent proposes a move and the page refuses it: the agent sees the refusal, the board stays", () =>
    Effect.gen(function*() {
      const session = yield* Testing.TestSession.make(Kanban)(example, {
        animate: false,
        accept: (change) => Effect.succeed(Board.acceptWhen(change.by !== "agent:planner", "the planner only proposes"))
      })
      const agent = yield* TestAgent.make(Kanban)(session, { name: "planner" })
      const { ref, version } = yield* agent.look
      const { choices } = yield* agent.verbs.moves({ diagram: { ref }, part: "/cards/docs" })
      expect(choices).toEqual([DOCS])
      const answer = yield* agent.propose(choices[0]?.patch ?? [])
      expect(answer).toEqual({
        ok: false,
        version,
        problems: [expect.objectContaining({ message: "the page refused the change: the planner only proposes" })]
      })
      expect(yield* session.events).toEqual([{
        _tag: "Refused",
        patch: DOCS.patch,
        problems: [expect.objectContaining({ message: "the page refused the change: the planner only proposes" })],
        by: "agent:planner"
      }])
      expect(columnOf((yield* session.state).model, "docs")).toBe("todo")
    }))

  it.effect("a page that takes the agent's move lands it, and the agent reads the new board", () =>
    Effect.gen(function*() {
      const session = yield* Testing.TestSession.make(Kanban)(example, { animate: false })
      const agent = yield* TestAgent.make(Kanban)(session)
      const { ref } = yield* agent.look
      const [move] = (yield* agent.verbs.moves({ diagram: { ref }, part: "docs" })).choices
      expect(yield* agent.propose(move?.patch ?? [])).toEqual({ ok: true, version: 1, problems: [] })
      expect(yield* session.events).toContainEqual({
        _tag: "Edited",
        version: 1,
        hlc: expect.anything(),
        patch: DOCS.patch,
        by: "agent:test"
      })
      const now = yield* agent.look
      expect(now.version).toBe(1)
      expect(Array.map((yield* agent.verbs.moves({ diagram: { ref: now.ref }, part: "docs" })).choices, (c) => c.label))
        .not.toContain(DOCS.label)
      // A patch made against a version the board has moved past, that no longer applies, is refused.
      const stale = yield* agent.propose([{ op: "remove", path: "/cards/nope" }], 0)
      expect([stale.ok, stale.version]).toEqual([false, 1])
    }))
})

layer(host)("Agent.mcp via McpTest", (it) => {
  it.effect("says it is the package's version, as package.json gives it", () =>
    Effect.sync(() => {
      expect([Agent.VERSION, Agent.mcp().version]).toEqual([agentPackage.version, agentPackage.version])
      expect(Agent.mcp({ version: "9" }).version).toBe("9")
    }))

  it.effect("classifies a diagram text as read tells them apart: the line form a type served reads, else Mermaid", () =>
    Effect.gen(function*() {
      expect(yield* Agent.classify("flowchart\na \"Start\"\nb \"End\"\na -> b")).toEqual({
        form: "lines",
        type: "flowchart"
      })
      expect(yield* Agent.classify(PIE)).toEqual({ form: "mermaid" })
      // A first word that names no type served, or a line form its type does not read, is Mermaid's to read.
      expect(yield* Agent.classify("kanban\ntodo")).toEqual({ form: "mermaid" })
      expect(yield* Agent.classify("flowchart LR\n  A --> B")).toEqual({ form: "mermaid" })
    }))

  it.effect("a tool says a key its request does not have, beside the answer; what a request lacks refuses it", () =>
    Effect.gen(function*() {
      const tools = yield* Agent.toolkit.pipe(Effect.provide(Agent.toolkitLayer))
      const lines = "flowchart\na \"Start\"\nb \"End\"\na -> b"
      const draws = (request: Record.ReadonlyRecord<string, unknown>) =>
        tools.handle("draw", { as: "words", ...request }).pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((answers) => answers[0]?.result)
        )
      // No fix: an agent sends each through `edit`, and this one is a patch of the request, not of the diagram.
      expect(yield* draws({ diagram: lines, widht: 390 })).toEqual({
        _tag: "Words",
        problems: [{
          code: "unknown-field",
          severity: "warning",
          at: "/widht",
          message: "widht is not a field; did you mean width?",
          expected: ["diagram", "as", "width", "widths", "look", "scheme"]
        }],
        words: expect.any(globalThis.String),
        ref: expect.any(globalThis.String)
      })
      const { model } = { model: { nodes: [{ id: "a", labl: "Start" }], edges: [] } }
      expect(yield* draws({ diagram: { type: "flowchart", model, note: "mine" } })).toMatchObject({
        _tag: "Words",
        problems: [{ at: "/diagram/note" }, { at: "/nodes/a/labl", fix: [{ op: "remove" }, { op: "add" }] }]
      })
      expect(yield* draws({ diagram: { type: "flowchart", modle: model }, width: "390" })).toMatchObject({
        _tag: "Refused",
        problems: [
          { code: "unknown-field", at: "/diagram/modle" },
          { code: "missing-field", at: "/diagram/model" },
          { code: "wrong-value", at: "/width" }
        ]
      })
      const [guided] = yield* Stream.runCollect(yield* tools.handle("guide", { typ: "flowchart" }))
      expect(guided?.result).toMatchObject({
        advice: expect.stringMatching(/^0 errors, 1 warning .*\/typ.*mean type\?/)
      })
      // A summary counts what is listed beside it: the request's own problem too.
      const [checked] = yield* Stream.runCollect(yield* tools.handle("check", { diagram: lines, rply: "json" }))
      expect(checked?.result).toMatchObject({
        ok: true,
        problems: [{ code: "unknown-field", at: "/rply" }],
        summary: "flowchart, 2 nodes, 1 edges, 0 groups: 0 errors, 1 warning " +
          "(first: unknown-field at /rply: rply is not a field; did you mean reply?)"
      })
    }).pipe(Effect.provide(host)))

  it.effect("a tool tells a mistake made at many places once, with its other places and every fix", () =>
    Effect.gen(function*() {
      const tools = yield* Agent.toolkit.pipe(Effect.provide(Agent.toolkitLayer))
      // Fifty nodes of a shape that is none, half of them a misspelling, and two lines to a part that is not there.
      const nodes = Array.makeBy(50, (i) => ({ id: `n${i}`, shape: i % 2 === 0 ? "banana" : "circl" }))
      const edges = [{ from: "n0", to: "n1" }, { from: "n0", to: "zz" }, { from: "n1", to: "zz" }]
      const diagram = { type: "flowchart", model: { nodes, edges } }
      const [checked] = yield* Stream.runCollect(yield* tools.handle("check", { diagram }))
      const at = (i: number) => `/nodes/n${i}/shape`
      expect(checked?.result).toMatchObject({
        ok: false,
        summary: expect.stringMatching(/: 52 errors, 0 warnings /),
        problems: [
          {
            code: "wrong-value",
            at: at(0),
            message: expect.stringMatching(/^"banana" is not one of .*; the same at 24 more places$/),
            related: Array.makeBy(24, (i) => at(2 * i + 2))
          },
          {
            code: "wrong-value",
            at: at(1),
            message: expect.stringMatching(/; the nearest is circle; the same at 24 more places$/),
            related: Array.makeBy(24, (i) => at(2 * i + 3))
          },
          {
            code: "dangling-ref",
            at: "/edges/n0->zz/to",
            message: "to names zz, which is no part of nodes or groups; the same at 1 more place",
            related: ["/edges/n1->zz/to"]
          }
        ]
      })
      // One call of `edit` with a mistake's fix mends it at every place.
      const { problems } = yield* readProblems(checked?.result)
      const [edited] = yield* Stream.runCollect(yield* tools.handle("edit", { diagram, ops: Problem.fixes(problems) }))
      expect(edited?.result).toMatchObject({ problems: [{ at: at(0), related: { length: 24 } }] })
      // The verb gives one problem a place, as an editor marks them; what is sent of its answer tells it once.
      const answer = yield* Agent.check({ diagram })
      expect(answer.problems).toHaveLength(52)
      expect(Result.getOrThrow(Agent.check.sent(answer)).json["problems"]).toHaveLength(3)
    }).pipe(Effect.provide(host)))

  it.effect("a mistake's one fix lands whole where a mend renames the parts after it", () =>
    Effect.gen(function*() {
      const tools = yield* Agent.toolkit.pipe(Effect.provide(Agent.toolkitLayer))
      /** What `edit` answers to the fix of the one problem that `check` tells of these steps. */
      const mended = (steps: ReadonlyArray<Schema.Json>) =>
        Effect.gen(function*() {
          const diagram = { type: "sequence", model: { participants: [{ id: "client" }, { id: "db" }], steps } }
          const [checked] = yield* Stream.runCollect(yield* tools.handle("check", { diagram }))
          const { problems } = yield* readProblems(checked?.result)
          expect(problems).toHaveLength(1)
          const ops = Problem.fixes(problems)
          const [edited] = yield* Stream.runCollect(yield* tools.handle("edit", { diagram, ops, reply: "json" }))
          return edited?.result
        })
      const message = (to: string, text: string) => ({ type: "message", from: "client", to, text })
      const note = (text: string) => ({ type: "note", side: "over", at: "warehouse", text })
      // Three messages to dbb, a misspelt db: with the first mended, the second is the first to dbb, and #3 is none.
      const misspelt = [message("dbb", "one"), message("dbb", "two"), message("dbb", "three")]
      expect(yield* mended(misspelt)).toMatchObject({
        ok: true,
        problems: [],
        diagram: { steps: [message("db", "one"), message("db", "two"), message("db", "three")] }
      })
      // A note is named by its place, and warehouse is far from any name: with the first gone, every step is one up.
      const lost = [note("wrong"), message("db", "right"), note("wrong too"), message("db", "right too")]
      expect(yield* mended(lost)).toMatchObject({
        ok: true,
        problems: [],
        diagram: { steps: [message("db", "right"), message("db", "right too")] }
      })
    }).pipe(Effect.provide([host, Diagram.register([Sequence])])))

  it.effect("reads each place a few times to tell a mistake once, however many there are", () =>
    Effect.sync(() => {
      const places = 2_000
      let reads = 0
      const wrong = Array.makeBy(places, (i): Problem.Problem => ({
        ...Problem.make("wrong-value", "", "expected a number"),
        get at() {
          reads++
          return `/values/${i}`
        }
      }))
      const [told, ...more] = once(wrong)
      expect([told?.at, told?.related?.length, more]).toEqual(["/values/0", places - 1, []])
      // Looked for in a list of those before it, each would be read some two thousand times.
      expect(reads).toBeLessThanOrEqual(5 * places)
    }))

  it.effect("lists default and requested verbs and runs draw/check/moves in memory", () =>
    Effect.scoped(Effect.gen(function*() {
      const defaults = Agent.mcp()
      const client = yield* McpTest.makeClient(defaults.registrations, {
        name: defaults.name,
        version: defaults.version,
        instructions: defaults.instructions,
        protocols: defaults.protocols
      })
      const listed = yield* client.listTools({})
      expect(Array.map(listed.tools, (t) => t.name).sort()).toEqual(["check", "draw", "edit", "guide"])
      const checked = yield* client.callTool({ name: "check", arguments: { diagram: 5 } })
      expect(checked.isError).toBe(false)
      expect(checked.structuredContent).toMatchObject({ ok: false, problems: [{ code: "wrong-value" }] })

      const full = Agent.mcp({ verbs: ["guide", "check", "draw", "edit", "diff", "moves"] })
      const allClient = yield* McpTest.makeClient(full.registrations, {
        name: full.name,
        version: full.version,
        instructions: full.instructions,
        protocols: full.protocols
      })
      expect(Array.map((yield* allClient.listTools({})).tools, (t) => t.name).sort()).toEqual([
        "check",
        "diff",
        "draw",
        "edit",
        "guide",
        "moves"
      ])
      const flow = "flowchart\na \"Start\"\nb \"Mid\"\nc \"Other\"\nd \"End\"\na -> b\na -> c\nb -> d\nc -> d"
      const moved = yield* allClient.callTool({ name: "moves", arguments: { diagram: flow, part: "b" } })
      expect(moved.isError).toBe(false)
      expect(moved.structuredContent).toMatchObject({
        problems: [],
        choices: [{ label: "Move Mid after Other" }]
      })
    })))
})

layer(live)("Agent, on a type of its own", (it) => {
  it.effect("check gives a type's own warnings: a checkout of a branch never made, a commit id used twice", () =>
    Effect.gen(function*() {
      const unmade = "gitGraph\n  commit\n  checkout zz\n  checkout main\n  commit"
      const twice = "gitGraph\n  commit id: \"a\"\n  branch b\n  commit id: \"a\""
      for (const [diagram, code] of [[unmade, "gitGraph/refused"], [twice, "gitGraph/same-id"]] as const) {
        const checked = yield* Agent.check({ diagram })
        expect([checked.ok, Array.map(checked.problems, (p) => p.code)]).toEqual([true, [code]])
      }
    }).pipe(Effect.provide(Layer.merge(Agent.refs(), Diagram.register([gitgraph])))))
})
