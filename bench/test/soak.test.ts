import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { ROOT } from "../lib/workspace.ts"
import * as Project from "../soak/project.ts"
import { deal, failures, named, Seeded, SHARDS, unchecked } from "../soak/soak.ts"

const encodeSeeded = Schema.encodeEffect(Seeded)
const decodeSeeded = Schema.decodeEffect(Seeded)

const settings = (over: Partial<Project.Settings> = {}): Project.Settings => ({
  seeds: 3,
  from: 910001,
  runs: 50,
  types: [],
  ...over
})

describe("the soak", () => {
  it("says each failed law's type, law, seed, message and replay token", () => {
    expect(failures(
      "packet",
      910003,
      Cause.fromReasons([
        Cause.makeFailReason(
          new Testing.LawError({
            law: "roundTrip",
            message: "reads back to\nanother model",
            replay: "[0,\"910003\",4]"
          })
        ),
        Cause.makeFailReason(new Testing.LawError({ law: "contrast", message: "text under 4.5:1" }))
      ])
    )).toEqual([
      "packet roundTrip seed 910003: reads back to\nanother model (replay [0,\"910003\",4])",
      "packet contrast seed 910003: text under 4.5:1"
    ])
  })

  it.effect("passes a seed's lines from its process whole, a line break and quotes in them, on one line", () =>
    Effect.gen(function*() {
      const seeded = {
        seed: 910001,
        lines: ["sequence roundTrip seed 910001: id=\".\" links={\"\\\\\":\"\"}\n (replay [0])"],
        left: ["soak: sequence seed 910001 left 1 fibers: #7: running"]
      }
      const line = yield* encodeSeeded(seeded)
      expect(String.includes(line, "\n")).toBe(false)
      expect(yield* decodeSeeded(line)).toEqual(seeded)
    }))

  it("names the seed a check hung on, and the seeds after it as unchecked", () => {
    const c = { type: "c4", seeds: [910001, 910002, 910003, 910004] as const }
    expect(named(c)).toBe("c4 seeds 910001..910004")
    expect(named({ type: "c4", seeds: [910003] })).toBe("c4 seed 910003")
    expect(unchecked(c, [910001, 910002], "no result in 180 s: it hangs")).toEqual([
      "c4 seed 910003: no result in 180 s: it hangs",
      "c4 seed 910004: not checked, after seed 910003"
    ])
    expect(unchecked(c, [910001, 910002, 910003, 910004], "never said")).toEqual([])
  })

  it("deals every seed of every type once, five seeds a check, a type's checks to neighbouring shards", () => {
    const types = ["a", "b", "c", "d", "e", "f", "g"]
    const shards = Array.map(Array.range(0, SHARDS - 1), (shard) => deal(settings({ seeds: 12 }), types, shard))
    const dealt = Array.flatten(shards)
    expect(dealt).toHaveLength(21)
    const each = Array.flatMap(dealt, (c) => Array.map(c.seeds, (seed) => `${c.type} ${seed}`))
    expect(each).toHaveLength(84)
    expect(new Set(each).size).toBe(84)
    expect(shards[0]).toEqual([
      { type: "a", seeds: [910001, 910002, 910003, 910004, 910005] },
      { type: "e", seeds: [910001, 910002, 910003, 910004, 910005] }
    ])
    expect(shards[2]).toEqual([{ type: "a", seeds: [910011, 910012] }, { type: "e", seeds: [910011, 910012] }])
    expect(shards[3]).toEqual([
      { type: "b", seeds: [910001, 910002, 910003, 910004, 910005] },
      { type: "f", seeds: [910001, 910002, 910003, 910004, 910005] }
    ])
  })

  it("checks only the types SOAK_TYPES names, a name no type has among them", () => {
    const dealt = Array.flatten(
      Array.map(Array.range(0, SHARDS - 1), (shard) => deal(settings({ types: ["c", "nope"] }), ["a", "c"], shard))
    )
    expect(dealt).toEqual([{ type: "c", seeds: [910001, 910002, 910003] }, {
      type: "nope",
      seeds: [910001, 910002, 910003]
    }])
  })

  it("is a project only when a run names it, so `vitest run` and `bun run ready` leave it out", () => {
    expect(Project.named(["run", "--project", "soak"])).toBe(true)
    expect(Project.named(["run", "--project=soak", "--maxWorkers=4"])).toBe(true)
    expect(Project.named(["run"])).toBe(false)
    expect(Project.named(["run", "--project", "laws", "soak"])).toBe(false)
    expect(Project.named(["run", "--project", "effect-diagram", "--project", "laws"])).toBe(false)
    expect(Project.projects(["run"])).toEqual([])
  })
})

layer(Layer.mergeAll(BunFileSystem.layer, Path.layer))("the soak's shard files", (it) => {
  it.effect("are shard-00 to the last shard, each running its own share", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = path.join(ROOT, "bench/soak")
      const files = Array.sort(
        Array.filter(yield* fs.readDirectory(dir), String.endsWith(".test.ts")),
        String.Order
      )
      const expected = Array.map(Array.range(0, SHARDS - 1), (i) => `shard-${String.padStart(2, "0")(`${i}`)}.test.ts`)
      expect(files).toEqual(expected)
      const calls = yield* Effect.forEach(
        files,
        (file) => Effect.map(fs.readFileString(path.join(dir, file)), (text) => String.match(text, /shard\((\d+)\)/)),
        { concurrency: 1 }
      )
      expect(Array.map(calls, (m) => Option.getOrUndefined(Option.map(m, (found) => found[1])))).toEqual(
        Array.map(Array.range(0, SHARDS - 1), (i) => `${i}`)
      )
    }))
})
