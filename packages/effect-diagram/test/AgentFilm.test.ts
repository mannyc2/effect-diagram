/**
 * The agent's motion tools (DESIGN-3 §16): `cast` lists every type served as a character, `film_plan` plans a film
 * written as JSON (each mistake a problem at its place in the film), `film_sheet` draws a line's key states as stills,
 * and the motion skill tells an agent how. Through RpcTest as the other verbs are, and through MCP.
 */
import { expect, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Diagram from "effect-diagram/Diagram"
import * as Script from "effect-diagram/Script"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as McpTest from "effect/ai/McpTest"
import * as Skill from "effect/ai/Skill"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as RpcTest from "effect/rpc/RpcTest"
import * as Schema from "effect/Schema"
import { DotType, film } from "./dot.ts"
import { host, isPng, noPng } from "./host.ts"

const { $is: castIs } = /*#__PURE__*/ Data.taggedEnum<Agent.CastResult>()
const { $is: sheetIs } = /*#__PURE__*/ Data.taggedEnum<Agent.FilmSheetResult>()
const isCast = /*#__PURE__*/ castIs("Cast")
const isCharacter = /*#__PURE__*/ castIs("Character")
const isPngSheet = /*#__PURE__*/ sheetIs("Png")
const isSvgSheet = /*#__PURE__*/ sheetIs("Svg")
const isRefused = /*#__PURE__*/ sheetIs("Refused")

const types = Diagram.register([flowchart, DotType])
const live = Agent.handlers.pipe(Layer.provideMerge(Layer.merge(host, types)))
const client = RpcTest.makeClient(Agent.Verbs)
/** A value as JSON text, to look for a piece of it. */
const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

layer(live)("Agent's motion tools", (it) => {
  it.effect("cast lists every type served as a character, and one type in full", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const all = yield* verbs.cast({})
      expect(all._tag).toBe("Cast")
      if (isCast(all)) {
        expect(all.cast).toEqual([
          { type: "flowchart", use: Flowchart.guide.use, moving: false, facts: ["Patched"], poses: [] },
          {
            type: "dot",
            use: "A dot that hops between parts.",
            moving: true,
            facts: ["Arrived", "Posed", "Pressed"],
            poses: ["rest", "happy", "wince"]
          }
        ])
        expect(all.advice).toBe(Agent.motionInstructions)
      }
      const dot = yield* verbs.cast({ type: "dot" })
      expect(dot._tag).toBe("Character")
      if (isCharacter(dot)) {
        expect(dot.first).toEqual({ x: 20, y: 20, face: "rest" })
        expect(dot.state.dialect).toBe("draft-2020-12")
        // The script's JSON Schema is the one the planner reads: the poses are its own, the shared facts described.
        const script = yield* toJson(dot.script)
        expect(script).toContain("\"enum\":[\"rest\",\"happy\",\"wince\"]")
        expect(script).toContain("The actor is on a part of the page, beside or over another. A state.")
      }
      expect((yield* verbs.cast({ type: "nope" })).advice).toMatch(/No type here is named nope/)
    }))

  it.effect("film_plan plans each line: its moments, contacts and spans on their frames, at the entries written", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const planned = yield* verbs.film_plan({ film })
      expect(planned.problems).toEqual([])
      expect(planned.film).toMatchObject({ width: 400, height: 300, rate: "30" })
      expect(Array.map(planned.lines, (l) => [l.name, l.type, l.at])).toEqual([
        ["flow", "flowchart", "/cast/0"],
        ["dot", "dot", "/cast/1"]
      ])
      const [flow, dot] = planned.lines
      // The flowchart's change ends on its pinned moment, on the frame at 1 s.
      expect(flow?.moments.at(-1)).toMatchObject({ fact: 0, frame: 30, pinned: true })
      expect(Duration.toMillis(flow?.duration ?? Duration.zero)).toBe(1000)
      // The dot lands on the shelf at 0.5 s and on the button at 1.6 s: each moment names its entry and keeps its id.
      const pinned = Array.filter(dot?.moments ?? [], (m) => m.pinned)
      expect(Array.map(pinned, (m) => [m.fact, m.frame])).toEqual([[0, 15], [2, 48]])
      expect(pinned[0]?.id).toBe("call-1")
      expect(Array.map(dot?.spans ?? [], (s) => s.part)).toEqual(["shelf", undefined, "button"])
      expect(planned.summary).toMatch(/^2 lines, 1\.6 s at 30 fps \(49 frames\): no problems$/)
    }))

  it.effect("film_plan's problems are at their places in the film, and what can be planned still is", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const dot = film.cast[1]
      const planned = yield* verbs.film_plan({
        film: {
          ...film,
          cast: [
            {
              ...dot,
              type: "dot",
              script: {
                entries: [
                  { at: 500, fact: { _tag: "Arrived" } },
                  { at: 900, fact: { _tag: "Posed", name: "angry" } },
                  { at: 1200, fact: { _tag: "Arrived", on: "nowhere" } },
                  { at: 1800, fact: { _tag: "Arrived", on: "button" } }
                ]
              }
            },
            { type: "gantt" },
            { type: "flowchart", name: "dot", first: { nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] } }
          ],
          camera: { shots: { entries: [] }, watching: ["dot", "ghost"] }
        }
      })
      expect(Array.map(planned.problems, (p) => [p.code, p.at])).toEqual([
        ["missing-field", "/cast/0/script/entries/0/fact/on"],
        ["wrong-value", "/cast/0/script/entries/1/fact/name"],
        ["unsupported", "/cast/1/type"],
        ["dangling-ref", "/cast/2/first/edges/a->zz/to"],
        ["duplicate-id", "/cast/2/name"],
        ["script/unknown-part", "/cast/0/script/entries/2"],
        ["dangling-ref", "/camera/watching/1"]
      ])
      // The entries that read are planned (a fact on a part the page lacks doesn't happen): the landing is entry 3's.
      const [line] = planned.lines
      expect(Array.map(Array.filter(line?.moments ?? [], (m) => m.pinned), (m) => m.fact)).toEqual([3])
      expect(Array.map(planned.lines, (l) => l.name)).toEqual(["dot", "dot-2", "camera"])
    }))

  it.effect("film_plan's problems include what its frames show: a label the frame cuts, at its line and frames", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const [flow, dot] = film.cast
      // The flowchart at the page's edge: its third label runs past the frame's 400 px; its fourth, wholly past it,
      // shows nothing to read. The plate under the lines is the film's first line, not the cast's.
      const cut = { ...flow, type: "flowchart", at: { x: 0, y: 0 } }
      const planned = yield* verbs.film_plan({
        film: { ...film, plate: { href: "page.png" }, cast: [cut, { ...dot, type: "dot" }] }
      })
      expect(Array.map(planned.problems, (p) => [p.code, p.severity, p.at, p.message])).toEqual([[
        "outside-safe-area",
        "warning",
        "/cast/0",
        "flow/nodes/draw#label runs outside the safe area, on frames 0 to 48 (0 to 1.6 s)"
      ]])
      expect(planned.summary).toMatch(
        /\(49 frames\): 0 errors, 1 warning \(first: outside-safe-area at \/cast\/0: flow\//
      )
    }))

  it.effect("film_sheet draws a line's key states as stills, and says what it can't", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const sheet = yield* verbs.film_sheet({ film, line: "dot" })
      expect(sheet._tag).toBe("Png")
      if (isPngSheet(sheet)) {
        expect(isPng(sheet.png)).toBe(true)
        expect(sheet.line).toBe("dot")
        // Where the line starts, then each key of its moves: three blends of one key each.
        expect(Array.map(sheet.stills, (s) => [Duration.toMillis(s.time), s.fact])).toEqual([
          [0, undefined],
          [500, 0],
          [800, 1],
          [1600, 2]
        ])
      }
      const svg = yield* verbs.film_sheet({ film, as: "svg", columns: 1 })
      expect(isSvgSheet(svg) && svg.line).toBe("flow")
      const none = yield* verbs.film_sheet({ film, line: "ghost" })
      expect(isRefused(none) && Array.map(none.problems, (p) => [p.code, p.at])).toEqual([
        ["dangling-ref", "/line"]
      ])
    }))
})

layer(Layer.merge(noPng, types))("Agent's motion tools without a rasterizer", (it) => {
  it.effect("film_sheet gives the SVG with a note where the host draws no PNGs", () =>
    Effect.gen(function*() {
      const sheet = yield* Agent.filmSheet({ film })
      expect(sheet._tag).toBe("Svg")
      expect(sheet.problems).toMatchObject([{ code: "unsupported", severity: "warning" }])
    }))
})

layer(Layer.merge(host, types))("Agent's motion tools over MCP", (it) => {
  it.effect("serves the motion tools when asked for, a contact sheet as an image beside its text", () =>
    Effect.scoped(Effect.gen(function*() {
      const defaults = Agent.mcp()
      const plain = yield* McpTest.makeClient(defaults.registrations, defaults)
      expect(Array.map((yield* plain.listTools({})).tools, (t) => t.name).sort()).toEqual([
        "check",
        "draw",
        "edit",
        "guide"
      ])
      const served = Agent.mcp({ verbs: ["cast", "film_plan", "film_sheet"] })
      const mcp = yield* McpTest.makeClient(served.registrations, served)
      expect(Array.map((yield* mcp.listTools({})).tools, (t) => t.name).sort()).toEqual([
        "cast",
        "film_plan",
        "film_sheet"
      ])
      const planned = yield* mcp.callTool({ name: "film_plan", arguments: { film } })
      expect(planned.isError).toBe(false)
      expect(planned.structuredContent).toMatchObject({ problems: [], film: { frames: 49 } })
      // A key the film does not have is said beside the plan, and counted in its summary.
      const misspelt = yield* mcp.callTool({ name: "film_plan", arguments: { film: { ...film, widht: 390 } } })
      expect(misspelt.structuredContent).toMatchObject({
        problems: [{ code: "unknown-field", at: "/film/widht" }],
        summary: expect.stringMatching(
          /^2 lines, 1\.6 s at 30 fps \(49 frames\): 0 errors, 1 warning \(first: unknown-field at \/film\/widht: /
        )
      })
      const bad = yield* mcp.callTool({ name: "film_plan", arguments: { film: { cast: 5 } } })
      expect(bad.structuredContent).toMatchObject({ problems: [{ code: "wrong-value" }], lines: [] })
      const sheet = yield* mcp.callTool({ name: "film_sheet", arguments: { film, line: "dot" } })
      expect(Array.map(sheet.content, (c) => c.type)).toEqual(["image", "text"])
    })))

  it.effect("the motion skill: the loop, the facts, the codes, the film's Schema and a page per character", () =>
    Effect.sync(() => {
      const files = Skill.toFiles(Agent.motionSkill([Flowchart, DotType]))
      expect(Record.keys(files).sort()).toEqual([
        "SKILL.md",
        "characters/dot.md",
        "characters/flowchart.md",
        "film.schema.json"
      ])
      const skill = files["SKILL.md"] ?? ""
      expect(skill).toContain(Agent.motionInstructions)
      expect(skill).toContain("- Arrived {on, near?, over?, by?, id?}: The actor is on a part of the page")
      expect(skill).toContain("- LookedAt {at, by?, id?}: The camera looks at something from then on")
      for (const c of Script.codes) expect(skill).toContain(`\`${c.code}\``)
      expect(files["characters/dot.md"]).toContain("Poses: rest, happy, wince")
      expect(files["characters/flowchart.md"]).toContain("It moves by patches to its model")
    }))
})
