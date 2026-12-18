/**
 * The runs under a folder (`src/dev/workbench/source.ts`, `dev logs`, and the latest run a question names none of): a
 * path that is no folder is said to be one, a file gone or a broken link is passed over, a `.json` bundle is a run and
 * other JSON is not, and a span logs' folder that cannot be listed is an answer that says so, not a defect.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Questions from "../../src/dev/questions.ts"
import { runsIn } from "../../src/dev/workbench/source.ts"
import { folderOf, json, q, runOf, served, Services } from "./workbench-fixtures.ts"

describe("the runs under a folder (H20)", () => {
  it.effect("passes over a broken link and other JSON, and lists a .json bundle", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* folderOf
      yield* Bundle.writeBundle(`${folder}/a.ndjson`, runOf("a", 1))
      yield* Bundle.writeBundle(`${folder}/b.json`, runOf("b", 1))
      yield* fs.writeFileString(`${folder}/perfetto.json`, `{"traceEvents":[]}`)
      yield* fs.symlink(`${folder}/gone.ndjson`, `${folder}/broken.ndjson`)
      yield* fs.symlink(`${folder}/loop.jsonl`, `${folder}/loop.jsonl`)
      const runs = yield* runsIn(folder)
      expect(Array.sort(Array.map(runs, (r) => `${r.kind} ${r.folder}`), (x: string, y: string) => x < y ? -1 : 1))
        .toEqual([`bundle ${folder}/a.ndjson`, `bundle ${folder}/b.json`])
      // A folder that is not there holds no runs.
      expect(yield* runsIn(`${folder}/none`)).toEqual([])
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("says a path that is no folder is not one", () =>
    Effect.gen(function*() {
      const folder = yield* folderOf
      const file = `${folder}/a.ndjson`
      yield* Bundle.writeBundle(file, runOf("a", 1))
      const exit = yield* Effect.exit(runsIn(file))
      expect(exit).toMatchObject({ _tag: "Failure" })
      const refused = yield* (yield* served({ from: file }))(`/api/logs?folder=${q(file)}`)
      expect(refused.status).toBe(404)
      expect((yield* json(refused)).detail).toContain(`${file} is not a folder`)
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("answers that the span logs' folder cannot be listed, rather than dying", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* folderOf
      yield* fs.makeDirectory(`${folder}/.cache`)
      yield* fs.writeFileString(`${folder}/.cache/telemetry`, "not a folder")
      const was = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const cwd = process.cwd()
          process.chdir(folder)
          return cwd
        }),
        (cwd) => Effect.sync(() => process.chdir(cwd))
      )
      expect(was).not.toBe(folder)
      const exit = yield* Effect.exit(Questions.sourceOf(undefined))
      expect(Exit.isFailure(exit) && Exit.hasFails(exit)).toBe(true)
      expect(exit).toMatchObject({ cause: { reasons: [{ error: { _tag: "Unanswered", reason: "source" } }] } })
    }).pipe(Effect.scoped, Effect.provide(Services)))
})
