/**
 * The index of the bundles under a folder (`src/dev/store.ts`): what it says of each, that only a bundle new or changed
 * is read again, that a damaged index is made again and no bundle touched, and that only the command writes it.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Questions from "../../src/dev/questions.ts"
import * as Store from "../../src/dev/store.ts"

const Services = Layer.mergeAll(
  BunFileSystem.layer,
  Path.layer,
  Layer.succeed(HttpClient.HttpClient, HttpClient.make(() => Effect.die(new Error("no network in a test"))))
)

const T0 = 1_700_000_000_000

/** A run of one draw, `at` ms after `T0`. */
const runOf = (run: string, at: number, more: Partial<Observe.TraceBundle> = {}): Observe.TraceBundle => ({
  version: 1,
  service: "effect-diagram-test",
  run,
  started: T0 + at,
  spans: [{
    name: "effect-diagram/draw",
    trace: `trace-${run}`,
    id: "s1",
    start: T0 + at + 1,
    ms: 4,
    ok: true,
    attrs: { type: "packet", width: 390 }
  }],
  entries: [],
  dropped: 0,
  ...more
})

const SOAK = runOf("soak", 10, {
  meta: { triggerReason: "lint: scene/lint found 2 problems", pid: 7, "clock.wallMs": T0 },
  entries: [{
    seq: 0,
    at: T0 + 60,
    event: { _tag: "WideEvent", unit: "law/model", ms: 3, ok: false, fields: { law: "fitSound", seed: 42 } }
  }]
})

/** A folder with a plain run and a soak's, and `use` with an index no other test holds in memory. */
const inStore = <A, E>(
  use: (folder: string, fs: FileSystem.FileSystem) => Effect.Effect<A, E, Questions.Services | Scope.Scope>,
  persist = true
) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const folder = yield* fs.realPath(yield* fs.makeTempDirectoryScoped())
    yield* Bundle.writeBundle(`${folder}/plain.ndjson`, runOf("plain", 0))
    yield* Bundle.writeBundle(`${folder}/deep/soak.bin`, SOAK)
    return yield* use(folder, fs)
  }).pipe(
    Effect.provideService(Store.Persist, persist),
    Effect.provideService(Store.Held, new Map()),
    Effect.scoped,
    Effect.provide(Services)
  )

/** The index as a process that has none in memory opens it: from the folder alone. */
const reopened = (folder: string) => Effect.provideService(Store.open(folder), Store.Held, new Map())

const filesOf = (index: Store.Index) => Array.sort(Array.map(index.rows, (r) => r.file), Order.String)

describe("the trace store (src/dev/store.ts)", () => {
  it.effect("says what each bundle holds", () =>
    inStore((folder) =>
      Effect.gen(function*() {
        const index = yield* Store.open(folder)
        expect(index).toMatchObject({ read: 2, past: 0, unread: [] })
        const row = Array.findFirst(index.rows, (r) => r.run === "soak")
        expect(row).toMatchObject({
          value: {
            file: "deep/soak.bin",
            service: "effect-diagram-test",
            startMs: T0 + 10,
            durationMs: 50,
            spans: 1,
            events: 1,
            hasErrors: true,
            triggerReason: "lint: scene/lint found 2 problems",
            seeds: ["42"],
            traceIds: ["trace-soak"],
            spanNames: ["effect-diagram/draw"],
            subsystems: ["draw"],
            tags: { type: ["packet"], width: ["390"], pid: ["7"] },
            clipped: []
          }
        })
      })
    ))

  it.effect("reads again only a bundle new or changed, and drops one gone", () =>
    inStore((folder, fs) =>
      Effect.gen(function*() {
        yield* Store.open(folder)
        expect((yield* reopened(folder)).read).toBe(0)
        yield* Bundle.writeBundle(`${folder}/plain.ndjson`, runOf("plain", 0, { run: "changed" }))
        yield* Bundle.writeBundle(`${folder}/new.json`, runOf("new", 20))
        const index = yield* reopened(folder)
        expect(index.read).toBe(2)
        expect(filesOf(index)).toEqual(["deep/soak.bin", "new.json", "plain.ndjson"])
        expect(Array.map(index.rows, (r) => r.run)).toContain("changed")
        yield* fs.remove(`${folder}/deep/soak.bin`)
        expect(yield* reopened(folder)).toMatchObject({ read: 0, rows: [{}, {}] })
        // The row gone is gone from the file too.
        expect(yield* fs.readFileString(`${folder}/${Store.INDEX_FILE}`)).not.toContain("soak")
      })
    ))

  it.effect("makes a missing or damaged index again, and never writes a bundle", () =>
    inStore((folder, fs) =>
      Effect.gen(function*() {
        const before = yield* fs.readFile(`${folder}/plain.ndjson`)
        const first = yield* Store.open(folder)
        for (const damaged of ["", "{", "{\"version\":2,\"rows\":[],\"unread\":[]}", "[]"]) {
          yield* fs.writeFileString(`${folder}/${Store.INDEX_FILE}`, damaged)
          const again = yield* reopened(folder)
          expect(again).toEqual(first)
        }
        expect((yield* reopened(folder)).read).toBe(0)
        expect(yield* fs.readFile(`${folder}/plain.ndjson`)).toEqual(before)
        expect(Array.filter(yield* fs.readDirectory(folder), String.endsWith(".partial"))).toEqual([])
      })
    ))

  it.effect("keeps the index in memory alone unless the host says it may write", () =>
    inStore((folder, fs) =>
      Effect.gen(function*() {
        expect((yield* Store.open(folder)).read).toBe(2)
        expect((yield* Store.open(folder)).read).toBe(0)
        expect(yield* fs.exists(`${folder}/${Store.INDEX_FILE}`)).toBe(false)
      }), false))

  it.effect("passes over a link that leads out of the folder, and says which bundle does not read", () =>
    inStore((folder, fs) =>
      Effect.gen(function*() {
        const outside = yield* fs.makeTempDirectoryScoped()
        yield* Bundle.writeBundle(`${outside}/secret.ndjson`, runOf("secret", 0))
        yield* fs.symlink(`${outside}/secret.ndjson`, `${folder}/link.ndjson`)
        yield* fs.symlink(`${folder}/plain.ndjson`, `${folder}/inside.ndjson`)
        yield* fs.writeFileString(`${folder}/broken.ndjson`, "not a line\n{}\n")
        const index = yield* Store.open(folder)
        expect(filesOf(index)).toEqual(["deep/soak.bin", "inside.ndjson", "plain.ndjson"])
        expect(Array.map(index.unread, (f) => f.file)).toEqual(["broken.ndjson"])
        // It is not read again until it changes.
        expect((yield* reopened(folder)).read).toBe(0)
      })
    ))

  it.effect("finds what a row was too long to hold, by reading that bundle", () =>
    inStore((folder) =>
      Effect.gen(function*() {
        const spans = Array.makeBy(300, (i) => ({
          name: "effect-diagram/draw",
          trace: `many-${i}`,
          id: `s${i}`,
          start: T0 + i,
          ms: 1,
          ok: true,
          attrs: { width: i }
        }))
        yield* Bundle.writeBundle(`${folder}/many.ndjson`, runOf("many", 30, { spans }))
        const runs = (query: Store.Query) =>
          Effect.map(Store.search(folder, query), ({ rows }) => Array.map(rows, (r) => r.run))
        expect(yield* runs({ trace: "many-299" })).toEqual(["many"])
        expect(yield* runs({ where: { width: "250" } })).toEqual(["many"])
        expect(yield* runs({ trace: "many-300" })).toEqual([])
        const row = Array.findFirst((yield* Store.open(folder)).rows, (r) => r.run === "many")
        expect(row).toMatchObject({ value: { clipped: ["traceIds", "tags.width"] } })
      })
    ))
})

describe("the store question (src/dev/storeQuestion.ts)", () => {
  const asked = (input: Readonly<Record<string, unknown>>) =>
    Effect.map(Questions.questionNamed("store")!.answer(input), (answer) => answer.json)

  it.effect("picks runs by each thing the index says, the latest first, each with its source", () =>
    inStore((folder) =>
      Effect.gen(function*() {
        const all = yield* asked({ folder })
        expect(all).toMatchObject({
          runs: [{ run: "soak", source: `${folder}/deep/soak.bin` }, { run: "plain" }],
          matched: 2,
          total: 2,
          more: 0,
          read: 2
        })
        expect(yield* asked({ folder, limit: 1 })).toMatchObject({ runs: [{ run: "soak" }], more: 1, read: 0 })
        for (
          const query of [
            { seed: 42 },
            { kind: "lint" },
            { failed: true },
            { trace: "trace-soak" },
            { runs: ["soak"] },
            { minMs: 20 },
            { where: { pid: "7" }, name: "draw", subsystem: "draw" }
          ]
        ) {
          expect([query, yield* asked({ folder, ...query })]).toMatchObject([query, {
            runs: [{ run: "soak" }],
            matched: 1
          }])
        }
        expect(yield* asked({ folder, failed: false })).toMatchObject({ runs: [{ run: "plain" }], matched: 1 })
        expect(yield* asked({ folder, seed: 1 })).toMatchObject({ runs: [], matched: 0, total: 2 })
      })
    ))

  it.effect("a folder that is not there is an answer that says so", () =>
    inStore((folder) =>
      Effect.gen(function*() {
        const none = yield* Effect.flip(Questions.questionNamed("store")!.answer({ folder: `${folder}/none` }))
        expect(none).toMatchObject({ reason: "source" })
        expect(none.message).toContain("cannot index the runs under")
      })
    ))
})
