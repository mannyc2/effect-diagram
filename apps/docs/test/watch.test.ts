/**
 * The preview kept fresh (src/watch.ts): a build kept in a `LayerRef`, made at once, shared by the reads between two
 * changes, and released and made again by a change. The build here is a counter that logs when it is made and when
 * it is released, and the changes are a queue, so the order is the test's own.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { fresh, SOURCES } from "../src/watch.ts"

/** The nth build. */
class Build extends Context.Service<Build, number>()("docs/test/Build") {}

/** The theme a build was made with. */
class Theme extends Context.Service<Theme, string>()("docs/test/Theme") {}

/** A build that logs its making and its release, and fails where `fails` says its number does. */
const counted = (log: globalThis.Array<string>, fails: (n: number) => boolean = () => false) =>
  Layer.effect(
    Build,
    Effect.gen(function*() {
      const n = Array.filter(log, String.startsWith("build")).length + 1
      log.push(`build ${n}`)
      if (fails(n)) return yield* Effect.fail(`build ${n} failed`)
      yield* Effect.addFinalizer(() => Effect.sync(() => log.push(`release ${n}`)))
      return n
    })
  )

/** A build kept fresh over `layer`: the changes to send, how each build ended, and a read of the build there is. */
const kept = (layer: Layer.Layer<Build, string>) =>
  Effect.gen(function*() {
    const changes = yield* Queue.unbounded<void>()
    const ended = yield* Queue.unbounded<number | string>()
    const { read } = yield* fresh(layer, Stream.fromQueue(changes), (exit) =>
      Queue.offer(
        ended,
        Exit.match(exit, { onFailure: () => "failed", onSuccess: (context) => Context.get(context, Build) })
      ))
    return {
      change: Queue.offer(changes, undefined),
      ended: Queue.take(ended),
      read,
      now: Effect.scoped(Effect.map(read, (context) => Context.get(context, Build)))
    }
  })

describe("the preview kept fresh", () => {
  it.effect("builds at once, and the reads between two changes share that build", () =>
    Effect.gen(function*() {
      const log: globalThis.Array<string> = []
      const { ended, now } = yield* kept(counted(log))
      // Built with no read yet.
      expect(yield* ended).toBe(1)
      expect([yield* now, yield* now, yield* now]).toEqual([1, 1, 1])
      expect(log).toEqual(["build 1"])
    }).pipe(Effect.scoped))

  it.effect("a change releases the build, its finalizer run, and builds again: the next read is of the new one", () =>
    Effect.gen(function*() {
      const log: globalThis.Array<string> = []
      const { change, ended, now } = yield* kept(counted(log))
      expect(yield* ended).toBe(1)
      yield* change
      expect(yield* ended).toBe(2)
      expect(yield* now).toBe(2)
      // One build at a time: the first is released before the second is made.
      expect(log).toEqual(["build 1", "release 1", "build 2"])
      yield* change
      expect(yield* ended).toBe(3)
      expect(log).toEqual(["build 1", "release 1", "build 2", "release 2", "build 3"])
    }).pipe(Effect.scoped))

  it.effect("a read that holds a build across a change keeps it: it is released when the read lets go", () =>
    Effect.gen(function*() {
      const log: globalThis.Array<string> = []
      const { change, ended, now, read } = yield* kept(counted(log))
      expect(yield* ended).toBe(1)
      const holding = yield* Scope.make()
      expect(Context.get(yield* Scope.provide(read, holding), Build)).toBe(1)
      yield* change
      expect(yield* ended).toBe(2)
      expect(yield* now).toBe(2)
      expect(log).toEqual(["build 1", "build 2"])
      yield* Scope.close(holding, Exit.void)
      expect(log).toEqual(["build 1", "build 2", "release 1"])
    }).pipe(Effect.scoped))

  it.effect("a build that fails is told, and the next change builds again", () =>
    Effect.gen(function*() {
      const log: globalThis.Array<string> = []
      const { change, ended, now } = yield* kept(counted(log, (n) => n === 1))
      expect(yield* ended).toBe("failed")
      yield* change
      expect(yield* ended).toBe(2)
      expect(yield* now).toBe(2)
      // The failed build left nothing to release.
      expect(log).toEqual(["build 1", "build 2"])
    }).pipe(Effect.scoped))

  it.effect("the whole scope's end releases the build there is", () =>
    Effect.gen(function*() {
      const log: globalThis.Array<string> = []
      yield* Effect.scoped(Effect.gen(function*() {
        const { ended } = yield* kept(counted(log))
        expect(yield* ended).toBe(1)
      }))
      expect(log).toEqual(["build 1", "release 1"])
    }))

  it.effect("a theme edited between two builds: the next read draws in the new one, and a held page keeps the old", () =>
    Effect.gen(function*() {
      const log: globalThis.Array<string> = []
      // The config a build reads as it starts, as `serve --watch` reads its sources.
      const config = yield* Ref.make("light")
      const themed = Layer.effect(
        Theme,
        Effect.gen(function*() {
          const name = yield* Ref.get(config)
          yield* Effect.acquireRelease(
            Effect.sync(() => log.push(`open ${name}`)),
            () => Effect.sync(() => log.push(`close ${name}`))
          )
          return name
        })
      )
      const changes = yield* Queue.unbounded<void>()
      const built = yield* Queue.unbounded<boolean>()
      yield* Effect.scoped(Effect.gen(function*() {
        const { read } = yield* fresh(
          themed,
          Stream.fromQueue(changes),
          (exit) => Queue.offer(built, Exit.isSuccess(exit))
        )
        const theme = Effect.map(read, (context) => Context.get(context, Theme))
        expect(yield* Queue.take(built)).toBe(true)
        // An edit alone changes nothing: a build is of the config it read.
        yield* Ref.set(config, "dark")
        expect(yield* Effect.scoped(theme)).toBe("light")
        yield* Effect.scoped(Effect.gen(function*() {
          const held = yield* theme
          yield* Queue.offer(changes, undefined)
          expect(yield* Queue.take(built)).toBe(true)
          expect([held, yield* Effect.scoped(theme)]).toEqual(["light", "dark"])
          expect(log).toEqual(["open light", "open dark"])
        }))
        expect(log).toEqual(["open light", "open dark", "close light"])
      }))
      // The server's scope ends: nothing a build opened is left open.
      expect(log).toEqual(["open light", "open dark", "close light", "close dark"])
    }))

  it("watches what a build reads, and nothing a build writes", () => {
    expect([...SOURCES]).toEqual(["guides", "examples", "src", "tours", "scripts"])
    for (const written of ["dist", ".build", "exp"]) expect(SOURCES).not.toContain(written)
  })
})
