/**
 * `draw` given several diagrams: an answer each, in their order, and every failure in the one line the command says.
 */
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as String from "effect/String"
import { environment, folder, modules, run } from "./cliHost.ts"
import { host, isPng } from "./host.ts"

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
