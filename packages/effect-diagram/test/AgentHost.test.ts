/**
 * Agent and what its host gives it: what the host can do (`capabilities`), PNG as an optional capability (the SVG,
 * with a note, where no rasterizer is provided), a picture nothing resolves as a `missing-image` problem, a tool
 * running in its request's own context, and one store of refs per MCP session over HTTP.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Assets from "effect-diagram/Assets"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as RpcTest from "effect/rpc/RpcTest"
import * as Stream from "effect/Stream"
import { host } from "./host.ts"
import * as Toy from "./toy.ts"

const client = RpcTest.makeClient(Agent.Verbs)
const FLOW = "flowchart\na\nb\na -> b\n"

/** Enough of a PNG to read as one: its signature and the start of its header. */
const PICTURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])

const photo = (id: string, href: string): Scene.Image => ({
  _tag: "Image",
  id: `${id}-photo`,
  role: "node",
  part: `nodes/${id}`,
  x: 10,
  y: 10,
  width: 40,
  height: 30,
  href
})

/** The toy, served, drawing two pictures: one the host's Assets hold, one nothing resolves. */
const Pictured = Diagram.make(Toy.Model, {
  ...Toy.options,
  name: "pictured",
  drawing: (model, context) =>
    Kernel.map(Toy.drawing(model, context), (scene) => ({
      ...scene,
      marks: [...scene.marks, photo("draft", "asset:here"), photo("review", "asset:gone")]
    }))
})
const pictured = { type: "pictured", model: Toy.example }

/** A host with fonts, two types and one picture, and no rasterizer. */
const noPng = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Diagram.register([flowchart, Pictured]),
  Assets.layerMemory({ "asset:here": PICTURE })
)

/** A rasterizer that keeps the pictures it is handed and answers with a PNG's signature. */
const handed: Array<ReadonlyMap<string, Uint8Array> | undefined> = []
const fakeRasterizer = Layer.succeed(Png.Rasterizer, {
  rasterize: (_svg, options) =>
    Effect.sync(() => {
      handed.push(options.images)
      return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    })
})

const missing = (problems: ReadonlyArray<{ readonly code: string }>) =>
  problems.filter((p) => p.code === "missing-image")

layer(Agent.handlers.pipe(Layer.provideMerge(noPng)))("Agent without a rasterizer", (it) => {
  it.effect("lists what the host can do, and guide's advice says it", () =>
    Effect.gen(function*() {
      const can = yield* Agent.capabilities
      expect(can).toEqual({ services: [{ id: "png", active: false }, { id: "assets", active: true }], types: 2 })
      const words = Agent.describeCapabilities(can)
      expect(words).toMatch(/^This host serves 2 diagram types\. PNG drawing unavailable: no rasterizer provided/)
      expect(words).toContain("Pictures by address available.")
      const verbs = yield* client
      const all = yield* verbs.guide({})
      expect(all.advice).toBe(`${Agent.instructions}\n\n${words}`)
      const one = yield* verbs.guide({ type: "flowchart" })
      expect(one.advice).toContain("PNG drawing unavailable: no rasterizer provided")
    }))

  it.effect("draws the SVG where a PNG is asked, with a note on how to draw PNGs", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const drawn = yield* verbs.draw({ diagram: FLOW })
      expect(drawn._tag).toBe("Svg")
      expect(drawn._tag === "Svg" && drawn.svg).toMatch(/^<svg /)
      expect(drawn.problems).toEqual([
        expect.objectContaining({
          code: "unsupported",
          severity: "warning",
          message: expect.stringMatching(
            /^PNG drawing unavailable: no rasterizer provided.*Png\.layerWasm or Png\.layerNative/
          )
        })
      ])
      // An SVG asked for carries no note.
      const svg = yield* verbs.draw({ diagram: FLOW, as: "svg" })
      expect([svg._tag, svg.problems]).toEqual(["Svg", []])
      // diff gives the two side by side as SVG, with the note.
      const diff = yield* verbs.diff({ before: FLOW, after: `${FLOW}c\nb -> c\n`, as: "png" })
      expect(diff.png).toBeUndefined()
      expect(diff.svg).toMatch(/^<svg /)
      expect(diff.problems.map((p) => p.message)).toEqual([expect.stringMatching(/^PNG drawing unavailable/)])
      // Png.write itself fails with a PngError that says what to provide.
      expect(yield* Effect.flip(Png.write(Scene.empty(10, 10)))).toMatchObject({
        _tag: "PngError",
        reason: "no rasterizer: provide Png.layerWasm or Png.layerNative for PNGs"
      })
    }))

  it.effect("a picture nothing resolves is one missing-image problem, and the SVG draws a placeholder for it", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      const drawn = yield* verbs.draw({ diagram: pictured, as: "svg" })
      expect(drawn._tag).toBe("Svg")
      expect(missing(drawn.problems)).toEqual([
        expect.objectContaining({ code: "missing-image", severity: "warning", at: "/nodes/review" })
      ])
      expect(missing(drawn.problems)[0]).toMatchObject({ message: expect.stringContaining("asset:gone") })
      const svg = drawn._tag === "Svg" ? drawn.svg : ""
      // The picture the host holds is inlined; the other is a dashed placeholder.
      expect(svg.match(/<image [^>]*>/g)).toEqual([expect.stringContaining("href=\"data:image/png;base64,")])
      expect(svg).toMatch(/<rect [^>]*data-mark="review-photo"[^>]*stroke-dasharray="4 4"/)
      // Two widths side by side name each picture twice: still one problem a picture.
      const sheet = yield* verbs.draw({ diagram: pictured, as: "svg", widths: [400, 600] })
      expect(missing(sheet.problems)).toHaveLength(1)
      // Words and the scene write no picture, so they say nothing of it.
      expect(missing((yield* verbs.draw({ diagram: pictured, as: "words" })).problems)).toEqual([])
    }))

  it.effect("reads each picture once a draw, so what draws and what the answer says agree", () =>
    Effect.gen(function*() {
      const asked: Array<string> = []
      const assets = Assets.Assets.of({
        resolve: (href) =>
          Effect.suspend(() => {
            asked.push(href)
            return href === "asset:here"
              ? Effect.succeed({ bytes: PICTURE, mime: "image/png" as const })
              : Effect.fail(new Assets.AssetError({ href, reason: "not here" }))
          }),
        probe: (href) => Effect.fail(new Assets.AssetError({ href, reason: "not asked" }))
      })
      const drawn = yield* Agent.draw({ diagram: pictured, as: "svg" }).pipe(
        Effect.provideService(Assets.Assets, assets)
      )
      expect(missing(drawn.problems)).toEqual([expect.objectContaining({ at: "/nodes/review" })])
      expect(drawn._tag === "Svg" && drawn.svg).toContain("href=\"data:image/png;base64,")
      expect([...asked].sort()).toEqual(["asset:gone", "asset:here"])
    }))
})

layer(Agent.handlers.pipe(Layer.provideMerge(Layer.merge(noPng, fakeRasterizer))))("Agent with pictures", (it) => {
  it.effect("a PNG hands the rasterizer the picture that resolves and names the one that does not", () =>
    Effect.gen(function*() {
      const verbs = yield* client
      handed.length = 0
      const drawn = yield* verbs.draw({ diagram: pictured })
      expect(drawn._tag).toBe("Png")
      expect(missing(drawn.problems)).toEqual([expect.objectContaining({ at: "/nodes/review" })])
      expect(handed.map((images) => images?.size)).toEqual([1])
      const diff = yield* verbs.diff({ before: pictured, after: pictured, as: "png" })
      expect([diff.png !== undefined, diff.svg, missing(diff.problems).length]).toEqual([true, undefined, 1])
    }))
})

describe("Agent.toolkitLayer", () => {
  it.effect("runs each tool in its request's own context: the request's budget, not the build's", () =>
    Effect.gen(function*() {
      const tools = yield* Agent.toolkit
      const check = Effect.flatMap(tools.handle("check", { diagram: FLOW }), Stream.runCollect)
      const [built] = yield* check
      expect(built?.result).toMatchObject({ ok: true })
      const [small] = yield* check.pipe(
        Effect.provideService(Kernel.Budget, { ...Kernel.Budget.defaultValue(), maxSource: 8 })
      )
      expect(small?.result).toMatchObject({ ok: false, problems: [{ code: "too-large" }] })
    }).pipe(
      Effect.provide(
        Agent.toolkitLayer.pipe(
          Layer.provideMerge(Layer.merge(host, Layer.succeed(Kernel.Budget, Kernel.Budget.defaultValue())))
        )
      )
    ))
})

describe("Agent.mcpHttp", () => {
  it("keeps each MCP session's refs to itself, and its instructions say what the host can do", async () => {
    const app = HttpRouter.toWebHandler(Agent.mcpHttp().pipe(Layer.provide(noPng)), { disableLogger: true })
    let id = 0
    const post = async (session: string | undefined, method: string, params?: unknown) => {
      const response = await app.handler(
        new Request("http://localhost/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            ...(session === undefined ? {} : { "mcp-session-id": session, "mcp-protocol-version": "2025-06-18" })
          },
          body: JSON.stringify(
            method.startsWith("notifications/")
              ? { jsonrpc: "2.0", method, params }
              : { jsonrpc: "2.0", id: ++id, method, params }
          )
        })
      )
      const text = await response.text()
      return {
        session: response.headers.get("mcp-session-id") ?? session,
        body: text === "" ? undefined : JSON.parse(text)
      }
    }
    const open = async () => {
      const init = await post(undefined, "initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "1" }
      })
      await post(init.session, "notifications/initialized")
      return { session: init.session ?? "", instructions: String(init.body?.result?.instructions) }
    }
    const check = async (session: string, diagram: unknown) =>
      (await post(session, "tools/call", { name: "check", arguments: { diagram } })).body?.result?.structuredContent
    try {
      const [a, b] = [await open(), await open()]
      expect(a.session).not.toBe(b.session)
      expect(a.instructions).toMatch(/^Draw diagrams with effect-diagram/)
      expect(a.instructions).toContain("PNG drawing unavailable: no rasterizer provided")
      const first = await check(a.session, FLOW)
      expect(first).toMatchObject({ ok: true })
      expect((await check(b.session, { ref: first.ref })).problems).toEqual([
        expect.objectContaining({ code: "dangling-ref" })
      ])
      expect(await check(a.session, { ref: first.ref })).toMatchObject({ ok: true, type: "flowchart" })
    } finally {
      await app.dispose()
    }
  })
})
