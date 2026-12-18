/**
 * `draw` given several diagrams: an answer each, in their order, and every failure in the one line the command says;
 * and the turns they take (`fairly`), by size, so small diagrams named last are not left to the end.
 */
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { fairly } from "../../cli/src/internal/cli/batch.ts"
import { environment, folder, modules, run } from "./cliHost.ts"
import { host, isPng } from "./host.ts"

describe("fairly", () => {
  it.effect("gives each permit let go to the next size with a file waiting, four at once, results in order", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("batch-")
      const named = (names: ReadonlyArray<string>, size: number) =>
        Effect.forEach(names, (name) => put(name, String.repeat("x", size)), { concurrency: 1 })
      const large = yield* named(["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8"], 5000)
      const small = yield* named(["S1", "S2", "S3"], 50)
      const files = [...large, ...small]
      const started: Array<string> = []
      let running = 0
      let most = 0
      const ran = yield* fairly([files[0] ?? "", ...files.slice(1)], (file) =>
        Effect.gen(function*() {
          started.push(String.slice(file, -2))
          most = Math.max(most, ++running)
          yield* Effect.yieldNow
          running--
          return file
        }))
      expect(ran).toEqual(files)
      expect(most).toBe(4)
      // First come, first served, the small ones would start last of all.
      expect(started.slice(0, 4)).toEqual(["L1", "L2", "L3", "L4"])
      expect(started.slice(4, 10).sort()).toEqual(["L5", "L6", "L7", "S1", "S2", "S3"])
      expect(started[10]).toBe("L8")
    }).pipe(Effect.provide(Layer.merge(BunFileSystem.layer, Path.layer))))

  it.effect("one run that does not end holds up no other, and a failure lets its permit go", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("batch-")
      const long = yield* put("long", String.repeat("x", 5000))
      const rest = yield* Effect.forEach(Array.range(1, 9), (n) => put(`s${n}`, "x"), { concurrency: 1 })
      const all = yield* Deferred.make<void>()
      let done = 0
      const ran = yield* fairly([long, ...rest], (file) =>
        Effect.result(
          file === long ? Deferred.await(all) : Effect.suspend(() => {
            done++
            return Effect.andThen(
              done === rest.length ? Deferred.succeed(all, undefined) : Effect.void,
              Effect.fail(file)
            )
          })
        ))
      expect(Array.map(ran, (r) => r._tag)).toEqual(["Success", ...Array.map(rest, () => "Failure")])
    }).pipe(Effect.provide(Layer.merge(BunFileSystem.layer, Path.layer))))
})

layer(Layer.merge(host, environment(modules().importer)))("draw, several diagrams", (it) => {
  it.effect("writes each PNG beside its diagram and prints their answers in the order they are named", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put } = yield* folder("batch-")
      const files = yield* Effect.forEach(
        ["c", "a", "b"],
        (name) => put(`${name}.mmd`, `flowchart LR\n  ${name} --> z\n`),
        { concurrency: 1 }
      )
      const { exit, printed, said } = yield* run("draw", ...files)
      expect([exit._tag, said]).toEqual(["Success", []])
      expect(Array.map([...String.matchAll(printed, /"wrote": "([^"]+)"/g)], (m) => m[1])).toEqual([
        at("c.png"),
        at("a.png"),
        at("b.png")
      ])
      for (const name of ["a", "b", "c"]) expect(isPng(yield* fs.readFile(at(`${name}.png`)))).toBe(true)
    }))

  it.effect("draws what it can, then fails with every failure in one line", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put } = yield* folder("batch-")
      const fine = yield* put("fine.mmd", "flowchart LR\n  a --> b\n")
      const { exit, said } = yield* run("draw", at("x.mmd"), fine, at("y.mmd"))
      expect([exit._tag, said]).toEqual(["Failure", [
        `effect-diagram: cannot read ${at("x.mmd")}: no such file or folder; ` +
        `cannot read ${at("y.mmd")}: no such file or folder`
      ]])
      expect(isPng(yield* fs.readFile(at("fine.png")))).toBe(true)
    }))

  it.effect("refuses one --png or --svg for several, and two diagrams that would write one file, drawing nothing", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, dir, put } = yield* folder("batch-")
      const a = yield* put("a.mmd", "flowchart LR\n  a --> b\n")
      const same = yield* put("a.txt", "flowchart LR\n  a --> b\n")
      const b = yield* put("b.mmd", "flowchart LR\n  a --> b\n")
      const said = (...argv: ReadonlyArray<string>) =>
        Effect.map(run("draw", ...argv), (ran) => [ran.exit._tag, ran.printed, ran.said.length, ran.said[0]])
      for (const flag of ["--png", "--svg"]) {
        expect(yield* said(a, b, flag, at("out"))).toEqual([
          "Failure",
          "",
          1,
          expect.stringContaining(`${flag} names one file, and 2 diagrams are given`)
        ])
      }
      expect(yield* said(a, same)).toEqual([
        "Failure",
        "",
        1,
        expect.stringContaining(`${a} and ${same} would both write ${at("a.png")}`)
      ])
      expect((yield* fs.readDirectory(dir)).sort()).toEqual(["a.mmd", "a.txt", "b.mmd"])
      // Nothing is written for SVG answers, so the same two are drawn.
      expect((yield* run("draw", a, same, "--as", "svg")).exit._tag).toBe("Success")
    }))
})
