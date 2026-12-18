/** The span log's questions (`src/dev/spans.ts`): a span's tree, and a log read from Jaeger. */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Spans from "../../src/dev/spans.ts"

const T0 = 1_700_000_000_000

/** What reading a log may need besides Jaeger: files, for a source that is one. */
const Platform = Layer.mergeAll(BunFileSystem.layer, Path.layer)

const span = (trace: string, id: string, parent: string | undefined, start: number, ms: number): Observe.SpanData => ({
  name: `s/${id}`,
  trace,
  id,
  ...(parent === undefined ? {} : { parent }),
  start: T0 + start,
  ms,
  ok: true,
  attrs: {}
})

/** A tree's spans as `[id, under, more, children]`, its children the same, to compare by hand. */
type Shape = readonly [string, number, number, ReadonlyArray<Shape>]
const shapeOf = (tree: Spans.Tree): Shape => [tree.id, tree.under, tree.more, Array.map(tree.children, shapeOf)]

const treeAt = (log: Spans.Log, index: number, depth?: number): Shape =>
  Option.match(Spans.get(log, index, depth), { onNone: () => ["none", 0, 0, []], onSome: shapeOf })

describe("a span's tree (Spans.get)", () => {
  it("a parent cycle is cut where it closes: each span shown once, counted once", () => {
    // `a` and `b` name each other their parent, and `c` is its own; `d` hangs under `b`.
    const log = [
      span("t", "a", "b", 0, 3),
      span("t", "b", "a", 1, 2),
      span("t", "c", "c", 2, 1),
      span("t", "d", "b", 3, 1)
    ]
    // Under `a`: `b`, and `d` under `b`; `a` again under `b` closes the cycle and is not shown.
    expect(treeAt(log, 0, 5)).toEqual(["a", 2, 0, [["b", 1, 0, [["d", 0, 0, []]]]]])
    // From `b` the cycle closes at `b`: `a` and `d` are its children.
    expect(treeAt(log, 1, 5)).toEqual(["b", 2, 0, [["a", 0, 0, []], ["d", 0, 0, []]]])
    expect(treeAt(log, 2, 5)).toEqual(["c", 0, 0, []])
  })

  it("a span's children are its own trace's: an id another trace has too is not its parent there", () => {
    const log = [
      span("t1", "root", undefined, 0, 10),
      span("t1", "x", "root", 1, 2),
      span("t2", "root", undefined, 0, 10),
      span("t2", "y", "root", 1, 3),
      span("t2", "z", "root", 2, 1)
    ]
    expect(treeAt(log, 0)).toEqual(["root", 1, 0, [["x", 0, 0, []]]])
    expect(treeAt(log, 2)).toEqual(["root", 2, 0, [["y", 0, 0, []], ["z", 0, 0, []]]])
  })

  it("a chain deeper than any stack is counted, and shown as deep as asked", () => {
    const n = 50_000
    const log = Array.makeBy(n, (i) => span("t", `s${i}`, i === 0 ? undefined : `s${i - 1}`, i, 1))
    expect(treeAt(log, 0, 1)).toEqual(["s0", n - 1, 0, [["s1", n - 2, 1, []]]])
  })

  it("no span at the index is none", () => {
    expect(Option.isNone(Spans.get([span("t", "a", undefined, 0, 1)], 3))).toBe(true)
  })
})

describe("totals by fields (Spans.count)", () => {
  it("a `by` naming no fields totals by name, as leaving it out does", () => {
    const log = [span("t", "a", undefined, 0, 1), span("t", "b", undefined, 1, 2)]
    const byName = Spans.count(log, {})
    expect(Spans.count(log, { by: [] })).toEqual(byName)
    expect(Array.map(byName.groups, (g) => g.key)).toEqual([{ name: "s/b" }, { name: "s/a" }])
    expect(Spans.count(log, { limit: 1 })).toMatchObject({ more: 1, matched: 2 })
  })
})

const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))

/** A Jaeger that answers every query with `file`, and the URLs it was asked. */
const jaegerOf = (file: Bundle.JaegerFile) => {
  const asked: Array<string> = []
  const client = HttpClient.make((request) => {
    asked.push(request.url)
    return Effect.map(Effect.orDie(toJson(file)), (text) => HttpClientResponse.fromWeb(request, new Response(text)))
  })
  return { asked, client }
}

describe("a log read from Jaeger (Spans.read)", () => {
  it.effect("keeps a span's links (FOLLOWS_FROM) and its fiber, as the bundle's Jaeger form holds them", () =>
    Effect.gen(function*() {
      const bundle: Observe.TraceBundle = {
        version: 1,
        service: "svc",
        run: "r",
        started: T0,
        spans: [
          { ...span("t1", "s1", undefined, 0, 4), fiber: "#3", attrs: { type: "packet" } },
          // It ends after `s1`, so the log's order (by end) is the bundle's.
          { ...span("t1", "s2", "s1", 1, 5), links: [{ trace: "t0", span: "s0" }, { trace: "t1", span: "s1" }] }
        ],
        entries: [],
        dropped: 0
      }
      const { asked, client } = jaegerOf(Bundle.toJaeger(bundle))
      const log = yield* Spans.read("trace:t1", "http://jaeger").pipe(
        Effect.provideService(HttpClient.HttpClient, client)
      )
      expect(asked).toEqual(["http://jaeger/api/traces/t1"])
      expect(log).toEqual(bundle.spans)
    }).pipe(Effect.provide(Platform)))

  it.effect("refuses a trace id that would name another path or host, asking nothing", () =>
    Effect.gen(function*() {
      const { asked, client } = jaegerOf({ data: [] })
      const read = (source: string) =>
        Spans.read(source, "http://jaeger").pipe(Effect.provideService(HttpClient.HttpClient, client))
      for (const id of ["../../api/services", "a/b", "a?b=c", "a#b", "a b", "a\tb", "..", ""]) {
        const error = yield* Effect.flip(read(`trace:${id}`))
        expect(error).toMatchObject({ _tag: "BundleError", source: `trace:${id}` })
      }
      expect(asked).toEqual([])
      // An id it takes is escaped in the path.
      expect(yield* read("trace:ab:cd")).toEqual([])
      expect(asked).toEqual(["http://jaeger/api/traces/ab%3Acd"])
    }).pipe(Effect.provide(Platform)))
})
