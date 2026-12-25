import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as String from "effect/String"
import { apply, mutantsOf, sample } from "../lib/mutants.ts"
import { instrument, starts } from "../lib/mutate-cover.ts"
import { type Outcome, outcomes, staged, statusOf, unmatched } from "../lib/mutate-run.ts"
import { typescript } from "../lib/ts.ts"
import { ROOT } from "../lib/workspace.ts"

// Columns count from 1. Line 1 is a doc comment and line 2 a type, so neither has a mutant; line 3's `/*#__PURE__*/`
// is a comment, so only its 3 has one; `"x" + a` is a string's `+`, which is left alone; and the bare `return` on line
// 6 ends a loop's block, not its function's, so it is removed.
const FIXTURE = Array.join([
  "/** Doc: `a < b`, `1 + 2`, true. */",
  "type Size = 1 | 2",
  "const table = /*#__PURE__*/ make(3)",
  "export function f(a: number, b: number) {",
  "  if (a < b && !table.done) return a * 2",
  "  while (a >= 0) { a -= 1; return }",
  "  return a === b ? true : \"x\" + a",
  "}",
  ""
], "\n")

const EXPECTED = [
  "3:34 numeric 3 → 4",
  "3:34 numeric 3 → 2",
  // The `if`: its condition each way, then its operators left to right, then its `return`'s value.
  "5:7 conditional a < b && !table.done → true",
  "5:7 conditional a < b && !table.done → false",
  "5:9 comparison < → >=",
  "5:9 boundary < → <=",
  "5:13 logical && → ||",
  "5:16 negation ! → ",
  "5:36 return a * 2 → undefined",
  "5:38 arithmetic * → /",
  "5:40 numeric 2 → 3",
  "5:40 numeric 2 → 1",
  "6:10 conditional a >= 0 → true",
  "6:10 conditional a >= 0 → false",
  "6:12 comparison >= → <",
  "6:12 boundary >= → >",
  "6:15 numeric 0 → 1",
  "6:15 numeric 0 → (-1)",
  "6:22 arithmetic -= → +=",
  "6:25 numeric 1 → 2",
  "6:25 numeric 1 → 0",
  "6:28 return return → ;",
  // The `?:`'s condition spans less than the `return`'s value, so its mutants come first.
  "7:10 conditional a === b → true",
  "7:10 conditional a === b → false",
  "7:10 return a === b ? true : \"x\" + a → undefined",
  "7:12 equality === → !==",
  "7:20 boolean true → false"
]

const Services = Layer.mergeAll(BunFileSystem.layer, Path.layer)

layer(Services)("bun run mutate", (it) => {
  it.effect("makes each operator's mutants of a module's code, and none of its comments or types", () =>
    Effect.gen(function*() {
      const found = yield* mutantsOf("x.ts", FIXTURE)
      expect(Array.map(found, (m) => `${m.line}:${m.column} ${m.operator} ${m.original} → ${m.replacement}`))
        .toEqual(EXPECTED)
      const at = (line: number, column: number) => Array.findFirst(found, (m) => m.line === line && m.column === column)
      expect(Option.flatMap(at(6, 28), (m) => Array.get(String.split(apply(FIXTURE, m), "\n"), 5)))
        .toEqual(Option.some("  while (a >= 0) { a -= 1; ; }"))
    }))

  it.effect("ties each mutant to the innermost listed statement around it", () =>
    Effect.gen(function*() {
      const ts = yield* typescript()
      const sf = ts.createSourceFile("x.ts", FIXTURE, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      const line = (start: number) => `${sf.getLineAndCharacterOfPosition(start).line + 1}`
      // The type on line 2 is no statement a test runs; line 6 has the `while`, `a -= 1;` and the `return`.
      expect(Array.map(starts(ts, sf), line)).toEqual(["3", "4", "5", "6", "6", "6", "7"])
      const found = yield* mutantsOf("x.ts", FIXTURE)
      const byStatement = Array.map(found, (m) => `${m.line}:${m.column} ${line(m.place)}`)
      expect(Array.filter(byStatement, (s) => String.startsWith(s, "5:"))).toEqual(
        Array.map(["5:7", "5:7", "5:9", "5:9", "5:13", "5:16", "5:36", "5:38", "5:40", "5:40"], (s) => `${s} 5`)
      )
      const [whileAt, decrementAt, returnAt] = Array.filter(starts(ts, sf), (s) => line(s) === "6")
      expect(Array.map(Array.filter(found, (m) => m.line === 6), (m) => m.place)).toEqual([
        ...Array.replicate(whileAt, 6),
        decrementAt,
        decrementAt,
        decrementAt,
        returnAt
      ])
    }))

  it.effect("ties what a one-line arrow does to its body, which runs only when the arrow is called", () =>
    Effect.gen(function*() {
      const ts = yield* typescript()
      const text = "const add = (a) => (b) => a + b\nconst one = () => ({ n: 1 })\n"
      const sf = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      // The first statement, its arrow's body (an arrow again) and that one's; the second statement and its object.
      expect(starts(ts, sf)).toEqual([0, 19, 26, 32, 50])
      const found = yield* mutantsOf("x.ts", text)
      expect(Array.map(found, (m) => [m.original, m.place])).toEqual([["+", 26], ["1", 50], ["1", 50]])
      const [body] = String.split(instrument(ts, "p/x.ts", text), "\n\nfunction ")
      expect(body).toBe(
        "__effectDiagramMutateHit(0);const add = (a) => (__effectDiagramMutateHit(19),(b) => " +
          "(__effectDiagramMutateHit(26),a + b))\n" +
          "__effectDiagramMutateHit(32);const one = () => (__effectDiagramMutateHit(50),({ n: 1 }))"
      )
    }))

  it.effect("puts a hit before each listed statement and declares the hit's function", () =>
    Effect.gen(function*() {
      const ts = yield* typescript()
      const text = "const a = 1\nif (a) { g() }\n"
      expect(instrument(ts, "p/x.ts", text)).toBe(
        "__effectDiagramMutateHit(0);const a = 1\n__effectDiagramMutateHit(12);if (a) { __effectDiagramMutateHit(21);g() }\n" +
          "\nfunction __effectDiagramMutateHit(at) { const all = (globalThis.__effectDiagramMutateHits ??= new Map()); " +
          "let own = all.get(\"p/x.ts\"); if (own === undefined) { own = new Set(); all.set(\"p/x.ts\", own) } own.add(at) }\n"
      )
    }))

  it("samples the same mutants for the same seed and size, in the order given", () => {
    const all = Array.range(0, 99)
    const a = sample(all, 10, 7)
    expect(sample(all, 10, 7)).toEqual(a)
    expect(a).toHaveLength(10)
    expect(Array.sort(a, Order.Number)).toEqual(a)
    expect(sample(all, 10, 8)).not.toEqual(a)
    expect(sample(all, 100, 7)).toBe(all)
  })

  it.effect("runs a mutant that timed out once more, alone, after the others and with more patience", () =>
    Effect.gen(function*() {
      const runs: Array<string> = []
      const open = yield* Ref.make(0)
      const alone: Array<boolean> = []
      // `slow` ends when it gets more time, as on a busy machine; `loop` never does.
      const run = (name: string, index: number, patience: number) =>
        Effect.gen(function*() {
          runs.push(`${index} ${name} ${patience}`)
          alone.push((yield* Ref.updateAndGet(open, Number.increment)) === 1)
          yield* Effect.yieldNow
          yield* Ref.update(open, Number.decrement)
          const status = name === "loop" || (name === "slow" && patience === 1) ? "timeout" : "survived"
          return { status, ms: patience, tests: 1 } satisfies Outcome
        })
      const found = yield* outcomes(["slow", "quick", "loop"], run, 3)
      expect(Array.map(found, (o) => o.status)).toEqual(["survived", "survived", "timeout"])
      // Each run took as many ms as its patience: one that ran twice took 1 and 3.
      expect(Array.map(found, (o) => o.ms)).toEqual([4, 1, 4])
      expect(runs).toEqual(["0 slow 1", "1 quick 1", "2 loop 1", "0 slow 3", "2 loop 3"])
      expect(alone).toEqual([true, false, false, true, true])
    }))

  it("counts a mutant as killed by a failing test file, and by no other failure", () => {
    const file = (name: string, status: string) => ({ name: `${ROOT}/${name}`, status, startTime: 0, endTime: 1 })
    const ended = (code: number, success: boolean, testResults: ReadonlyArray<ReturnType<typeof file>>) =>
      statusOf({ code, report: Option.some({ success, testResults }), ms: 7 })
    const passed = file("a.test.ts", "passed")
    expect(ended(0, true, [passed])).toEqual({ status: "survived", ms: 7, tests: 0 })
    expect(ended(1, false, [passed, file("b.test.ts", "failed")])).toEqual({
      status: "killed",
      ms: 7,
      tests: 0,
      killedBy: "b.test.ts"
    })
    // No file found; an error outside the files; no report at all.
    expect(ended(1, false, []).status).toBe("error")
    expect(ended(1, true, [passed]).status).toBe("error")
    expect(statusOf({ code: 1, report: Option.none(), ms: 7 }).status).toBe("error")
  })

  it("names each part of --tests that is in no test file's path", () => {
    const files = ["/r/packages/morph/test/Curve.test.ts", "/r/packages/morph/test/Spring.test.ts"]
    expect(unmatched(["packages/morph/test/", "Curve"], files)).toEqual([])
    expect(unmatched(["Curve", "Curves"], files)).toEqual(["Curves"])
  })

  it.effect("removes a run's folder, and the mutant in it, when the run fails or is interrupted", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const scratch = yield* fs.makeTempDirectoryScoped({ prefix: "ed-mutate-test-" })
      const target = path.join(ROOT, "packages/scale/src/Scale.ts")
      const before = yield* fs.readFileString(target)
      const setup = (dir: string) => ({
        root: ROOT,
        mutant: { target, source: "export const MUTANT = 1\n" },
        hits: null,
        order: [],
        cacheDir: path.join(dir, "vite")
      })
      const seen: Array<string> = []
      const failed = yield* Effect.exit(Effect.scoped(Effect.gen(function*() {
        const dir = yield* staged(scratch, "failing", setup)
        seen.push(yield* fs.readFileString(path.join(dir, "vitest.config.mts")))
        return yield* Effect.fail("the run failed")
      })))
      expect(Exit.isFailure(failed)).toBe(true)
      expect(seen[0]).toContain("export const MUTANT = 1")
      const interrupted = yield* Effect.exit(
        Effect.scoped(Effect.andThen(staged(scratch, "interrupted", setup), Effect.interrupt))
      )
      expect(Exit.hasInterrupts(interrupted)).toBe(true)
      expect(yield* fs.readDirectory(scratch)).toEqual([])
      expect(yield* fs.readFileString(target)).toBe(before)
    }))
})
