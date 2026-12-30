/**
 * The verbs as tools: what a request's own mistakes come to, how a mistake made at many places is told, what a model is
 * sent of a picture, and the MCP server, in memory and over HTTP, where each session has its own refs.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Png from "@effect-diagram/render/Png"
import { describe, expect, it, layer } from "@effect/vitest"
import * as McpTest from "effect/ai/McpTest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import { chain, host, LINES, named } from "./boxes.ts"

const boxes = (model: Schema.Json) => ({ type: "boxes", model })
/** An answer's problems. */
const readProblems = Schema.decodeUnknownEffect(Schema.Struct({ problems: Schema.Array(Problem.Problem) }))
/** A text of JSON, as the fields it holds. */
const readText = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)))
/** A tool's answer to an input as a model sends it. */
const answer = (name: Agent.Verb, input: Schema.Json) =>
  Effect.gen(function*() {
    const tools = yield* Agent.toolkit
    const [last] = yield* Stream.runCollect(yield* tools.handle(name, input))
    return last?.result
  })
const served = Agent.toolkitLayer.pipe(Layer.provideMerge(host([chain, named("lanes")])))

layer(served)("a tool's request", (it) => {
  it.effect("with a key the verb does not have is answered, and the key said before what the answer has to say", () =>
    Effect.gen(function*() {
      const checked = yield* answer("check", { diagram: boxes({ nodes: [{ id: "c" }] }), rply: "json" })
      expect(checked).toMatchObject({
        ok: true,
        problems: [
          { code: "unknown-field", severity: "warning", at: "/rply" },
          { code: "boxes/alone", at: "/nodes/c" }
        ],
        diagram: "boxes\nc\n",
        summary: expect.stringMatching(
          /^boxes, 1 nodes, 0 links, 0 groups: 0 errors, 2 warnings \(first: unknown-field at \/rply: /
        )
      })
    }))

  it.effect("has its key's fix left out: a fix is a patch of a diagram", () =>
    Effect.gen(function*() {
      const [problem] = (yield* Effect.flatMap(
        answer("check", { diagram: LINES, rply: "json" }),
        readProblems
      )).problems
      expect(problem?.message).toContain("did you mean reply?")
      expect(problem).not.toHaveProperty("fix")
    }))

  it.effect("of guide has it said before the advice", () =>
    Effect.gen(function*() {
      const { advice } = yield* Agent.guide({})
      expect(yield* answer("guide", { typ: "boxes" })).toMatchObject({
        _tag: "Types",
        advice: expect.stringMatching(/^0 errors, 1 warning \(first: unknown-field at \/typ: .*\n\n/)
      })
      expect(yield* answer("guide", {})).toMatchObject({ advice })
    }))

  const refused: ReadonlyArray<readonly [Agent.Verb, Schema.Json, ReadonlyArray<string>, object]> = [
    ["check", { diagram: 5 }, ["/diagram"], { ok: false, summary: expect.stringMatching(/^1 error, 0 warnings/) }],
    ["draw", { diagram: LINES, width: "wide" }, ["/width"], {
      _tag: "Refused",
      words: expect.stringMatching(/^1 error/)
    }],
    ["edit", { lines: "c" }, ["/diagram"], {
      ok: false,
      undo: [],
      changes: expect.stringMatching(/^nothing changed: 1 error/)
    }],
    ["diff", { before: LINES }, ["/after"], { patch: [], words: expect.stringMatching(/^1 error/) }],
    ["moves", { diagram: LINES }, ["/part"], { choices: [] }],
    ["cast", { type: 5 }, ["/type"], { _tag: "Refused", advice: expect.stringMatching(/^1 error/) }],
    ["film_plan", {}, ["/film"], { lines: [], summary: expect.stringMatching(/^1 error/) }],
    ["film_sheet", {}, ["/film"], { _tag: "Refused", words: expect.stringMatching(/^1 error/) }],
    ["animate", { diagram: LINES, fps: 0 }, ["/fps"], { ok: false, durationMs: 0, labels: [], findings: [] }]
  ]
  for (const [name, input, places, more] of refused) {
    it.effect(`that ${name} cannot take is an answer with its problems, not a failure`, () =>
      Effect.gen(function*() {
        const said = yield* answer(name, input)
        expect(said).toMatchObject({ ...more, problems: Array.map(places, (at) => ({ severity: "error", at })) })
      }))
  }

  it.effect("runs under its own budget, not the one its tools were made under", () =>
    Effect.gen(function*() {
      const small = { ...Kernel.Budget.defaultValue(), maxSource: 5 }
      const check = answer("check", { diagram: LINES })
      expect(yield* check).toMatchObject({ ok: true })
      expect(yield* check.pipe(Effect.provideService(Kernel.Budget, small))).toMatchObject({
        ok: false,
        problems: [{ code: "too-large" }]
      })
    }))
})

layer(served)("a mistake made at many places", (it) => {
  const lost = boxes({
    nodes: [{ id: "a" }, { id: "b" }],
    links: [{ from: "a", to: "b" }, { from: "a", to: "zz" }, { from: "b", to: "zz" }, { from: "b", to: "yy" }]
  })

  it.effect("is told once by a tool, at the first, with the others and every fix, the last place's first", () =>
    Effect.gen(function*() {
      const each = (yield* Agent.check({ diagram: lost })).problems
      expect(Array.map(each, (p) => p.at)).toEqual(["/links/a->zz/to", "/links/b->zz/to", "/links/b->yy/to"])
      const [first, second, third] = each
      expect(yield* answer("check", { diagram: lost })).toMatchObject({
        problems: [
          {
            ...first,
            message: `${first?.message}; the same at 1 more place`,
            related: ["/links/b->zz/to"],
            fix: [...(second?.fix ?? []), ...(first?.fix ?? [])]
          },
          { ...third }
        ]
      })
    }))

  it.effect("is mended everywhere by that one fix", () =>
    Effect.gen(function*() {
      const { problems } = yield* Effect.flatMap(
        answer("check", { diagram: lost }),
        readProblems
      )
      expect(yield* answer("edit", { diagram: lost, ops: Problem.fixes(problems), reply: "json" })).toMatchObject({
        ok: true,
        problems: []
      })
    }))

  it.effect("is counted in places where there are more than two", () =>
    Effect.gen(function*() {
      const links = Array.map(["a", "b", "c"], (from) => ({ from, to: "zz" }))
      const nodes = [{ id: "a" }, { id: "b" }, { id: "c" }]
      const said = yield* answer("check", { diagram: boxes({ nodes, links }) })
      expect(said).toMatchObject({
        problems: [
          {
            message: expect.stringMatching(/; the same at 2 more places$/),
            related: ["/links/b->zz/to", "/links/c->zz/to"]
          }
        ]
      })
    }))

  it.effect("is told once in what is sent of a verb's own answer", () =>
    Effect.gen(function*() {
      const checked = yield* Agent.check({ diagram: lost })
      const { json, png } = Result.getOrThrow(Agent.check.sent(checked))
      expect(png).toBeUndefined()
      expect(json["problems"]).toHaveLength(2)
    }))
})

describe("a picture in an answer", () => {
  const rasterizer = Layer.succeed(
    Png.Rasterizer,
    Png.Rasterizer.of({ rasterize: () => Effect.succeed(new Uint8Array([1, 2, 3, 4])) })
  )
  const pictured = Agent.toolkitLayer.pipe(Layer.provideMerge(Layer.merge(host(), rasterizer)))
  const drawn = (input: Schema.Json) =>
    Effect.gen(function*() {
      const tools = yield* Agent.toolkit
      const [last] = yield* Stream.runCollect(yield* tools.handle("draw", input))
      return last?.modelOutput
    })

  it.effect("is sent to a model as an image, then the rest as text without its bytes", () =>
    Effect.gen(function*() {
      const [image, words, ...more] = (yield* drawn({ diagram: LINES })) ?? []
      expect(image).toMatchObject({ type: "file", mediaType: "image/png", data: new Uint8Array([1, 2, 3, 4]) })
      expect(more).toEqual([])
      const rest = yield* readText(words?.type === "text" ? words.text : "")
      expect(Array.sort(Record.keys(rest), Order.String)).toEqual(["_tag", "problems", "ref", "words"])
    }).pipe(Effect.provide(pictured)))

  it.effect("is text alone where it is none", () =>
    Effect.gen(function*() {
      const [words, ...more] = (yield* drawn({ diagram: LINES, as: "svg" })) ?? []
      expect(more).toEqual([])
      const rest = yield* readText(words?.type === "text" ? words.text : "")
      expect(rest["svg"]).toMatch(/^<svg /)
    }).pipe(Effect.provide(pictured)))

  it.effect("is an image and a text to an MCP client", () =>
    Effect.gen(function*() {
      const server = Agent.mcp({ verbs: ["draw", "diff", "check"] })
      const client = yield* McpTest.makeClient(server.registrations, server)
      const call = (name: string, input: Record<string, unknown>) => client.callTool({ name, arguments: input })
      const kinds = (r: { readonly content: ReadonlyArray<{ readonly type: string }> }) =>
        Array.map(r.content, (c) => c.type)
      const png = yield* call("draw", { diagram: LINES })
      expect(png.content[0]).toMatchObject({ type: "image", mimeType: "image/png" })
      expect(kinds(png)).toEqual(["image", "text"])
      expect(kinds(yield* call("diff", { before: LINES, after: LINES, as: "png" }))).toEqual(["image", "text"])
      expect(kinds(yield* call("draw", { diagram: LINES, as: "words" }))).toEqual(["text"])
      expect(kinds(yield* call("check", { diagram: LINES }))).toEqual(["text"])
    }).pipe(Effect.scoped, Effect.provide(pictured)))
})

layer(host())("the MCP server", (it) => {
  // That the version is the package's: packages/effect-diagram/test/Agent.test.ts.
  it.effect("is named after the library at its version, unless told otherwise", () =>
    Effect.sync(() => {
      const { instructions, name, version } = Agent.mcp()
      expect([name, version, instructions]).toEqual(["effect-diagram", Agent.VERSION, Agent.instructions])
      expect(Agent.mcp({ name: "mine", version: "9" })).toMatchObject({ name: "mine", version: "9" })
    }))

  const verbs: ReadonlyArray<readonly [string, Agent.McpOptions | undefined, ReadonlyArray<string>]> = [
    ["guide, check, draw and edit unless told", undefined, ["check", "draw", "edit", "guide"]],
    ["the verbs it is told", { verbs: ["moves", "film_plan"] }, ["film_plan", "moves"]]
  ]
  for (const [name, options, tools] of verbs) {
    it.effect(`serves ${name}, each with its description`, () =>
      Effect.gen(function*() {
        const server = Agent.mcp(options)
        const client = yield* McpTest.makeClient(server.registrations, server)
        const listed = (yield* client.listTools({})).tools
        expect(Array.sort(Array.map(listed, (t) => t.name), Order.String)).toEqual(tools)
        const described: Readonly<Record<string, string>> = Agent.descriptions
        for (const t of listed) expect(t.description).toBe(described[t.name])
      }).pipe(Effect.scoped))
  }

  it.effect("answers a request it cannot take as a tool's answer, no error", () =>
    Effect.gen(function*() {
      const server = Agent.mcp()
      const client = yield* McpTest.makeClient(server.registrations, server)
      const checked = yield* client.callTool({ name: "check", arguments: { diagram: 5 } })
      expect(checked.isError).toBe(false)
      expect(checked.structuredContent).toMatchObject({ ok: false, problems: [{ at: "/diagram" }] })
    }).pipe(Effect.scoped))
})

/** What an MCP reply says that these tests read. */
const Reply = Schema.fromJsonString(Schema.Struct({
  result: Schema.optional(Schema.Struct({
    instructions: Schema.optional(Schema.String),
    structuredContent: Schema.optional(Schema.Record(Schema.String, Schema.Unknown))
  }))
}))
const readReply = Schema.decodeEffect(Reply)
const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** The server over HTTP as a web handler, for the life of the test: a session opened, and one's `check` of a diagram. */
const web = (options?: Parameters<typeof Agent.mcpHttp>[0]) =>
  Effect.gen(function*() {
    // The handler runs on a runtime of its own: the test's clock is given to it.
    const services = Layer.merge(host(), Layer.succeed(Clock.Clock, yield* Clock.Clock))
    const app = yield* Effect.acquireRelease(
      Effect.sync(() =>
        HttpRouter.toWebHandler(Agent.mcpHttp(options).pipe(Layer.provide(services)), { disableLogger: true })
      ),
      ({ dispose }) => Effect.promise(() => dispose())
    )
    let id = 0
    const post = (session: string | undefined, method: string, params?: unknown, path = "/mcp", origin?: string) =>
      Effect.gen(function*() {
        const body = yield* toJson({
          jsonrpc: "2.0",
          method,
          params,
          ...(String.startsWith(method, "notifications/") ? {} : { id: ++id })
        })
        const headers = {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(session === undefined ? {} : { "mcp-session-id": session, "mcp-protocol-version": "2025-06-18" }),
          ...(origin === undefined ? {} : { origin })
        }
        const request = new Request(`http://localhost${path}`, { method: "POST", headers, body })
        const response = yield* Effect.promise(() => app.handler(request))
        const text = yield* Effect.promise(() => response.text())
        const reply = response.ok && text !== "" ? (yield* readReply(text)).result : undefined
        return { status: response.status, session: response.headers.get("mcp-session-id") ?? session, reply }
      })
    const opening = {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" }
    }
    const open = Effect.gen(function*() {
      const { reply, session = "" } = yield* post(undefined, "initialize", opening)
      yield* post(session, "notifications/initialized")
      return { session, instructions: reply?.instructions }
    })
    const check = (session: string, diagram: unknown) =>
      Effect.map(
        post(session, "tools/call", { name: "check", arguments: { diagram } }),
        ({ reply }) => reply?.structuredContent ?? {}
      )
    return { post, open, check, opening }
  })

describe("the MCP server over HTTP", () => {
  it.effect("gives each session refs of its own", () =>
    Effect.gen(function*() {
      const { check, open } = yield* web()
      const a = yield* open
      const b = yield* open
      expect(a.session).not.toBe(b.session)
      const { ref } = yield* check(a.session, LINES)
      expect(yield* check(a.session, { ref })).toMatchObject({ ok: true, type: "boxes" })
      expect(yield* check(b.session, { ref })).toMatchObject({ ok: false, problems: [{ code: "dangling-ref" }] })
    }))

  it.effect("says in its instructions how to go about it and what the host can do", () =>
    Effect.gen(function*() {
      const { open } = yield* web()
      const { instructions } = yield* open
      expect(instructions).toBe(
        `${Agent.instructions}\n\n${Agent.describeCapabilities({ services: [], types: 1 })}`
      )
    }))

  for (
    const [name, path] of [["at /mcp unless told", undefined], ["at the path it is told", "/ask"], [
      "at a path told without its slash",
      "ask"
    ]] as const
  ) {
    it.effect(`answers ${name}`, () =>
      Effect.gen(function*() {
        const { opening, post } = yield* web({ path })
        const [own, other] = path === undefined ? ["/mcp", "/ask"] : ["/ask", "/mcp"]
        expect((yield* post(undefined, "initialize", opening, own)).status).toBe(200)
        expect((yield* post(undefined, "initialize", opening, other)).status).toBe(404)
      }))
  }

  it.effect("refuses a page of another origin than those allowed", () =>
    Effect.gen(function*() {
      const { opening, post } = yield* web({ allowedOrigins: ["https://docs.test"] })
      const from = (origin: string) => post(undefined, "initialize", opening, "/mcp", origin)
      expect((yield* from("https://docs.test")).status).toBe(200)
      expect((yield* from("https://other.test")).status).toBe(403)
    }))

  /** Whether a session still has the ref it was given. */
  const keeps = (at: Effect.Success<ReturnType<typeof web>>, session: string, ref: unknown) =>
    Effect.map(at.check(session, { ref }), ({ ok }) => ok)

  it.effect("drops a session's refs once it has asked for nothing for half an hour", () =>
    Effect.gen(function*() {
      const server = yield* web()
      const { session } = yield* server.open
      const { ref } = yield* server.check(session, LINES)
      yield* TestClock.adjust("29 minutes")
      expect(yield* keeps(server, session, ref)).toBe(true)
      yield* TestClock.adjust("29 minutes")
      expect(yield* keeps(server, session, ref)).toBe(true)
      yield* TestClock.adjust("30 minutes")
      expect(yield* keeps(server, session, ref)).toBe(false)
    }))
})
