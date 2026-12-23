/**
 * A recorded run, run again (`src/dev/repro.ts`, `repro-run`): what a bundle says of how to run it again, that a draw,
 * a type's laws and a board come out alike, and that a run which does not is said not to, with what differs.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Types from "@effect-diagram/types/Types"
import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Bundle from "../../src/dev/bundle.ts"
import * as Questions from "../../src/dev/questions.ts"
import * as Repro from "../../src/dev/repro.ts"

const Services = Layer.mergeAll(
  BunFileSystem.layer,
  Path.layer,
  Layer.succeed(HttpClient.HttpClient, HttpClient.make(() => Effect.die(new Error("no network in a test"))))
)

const T0 = 1_700_000_000_000

const jsonOf = Schema.decodeUnknownOption(Schema.Json)
const asJson = (value: unknown) => Option.getOrThrow(jsonOf(value))
const PACKET = asJson(Types.byFolder.packet.mermaid.diagram.guide.example)
const FLOWCHART = asJson(Types.byFolder.flowchart.mermaid.diagram.guide.example)

const DRAW: Repro.Recipe = { _tag: "Draw", type: "packet", model: PACKET, width: 390 }
const LAWS: Repro.Recipe = { _tag: "Laws", type: "packet", seed: 7, runs: 2 }

/** Whether an event is a board's commit. */
const isBoardCommit = /*#__PURE__*/ Observe.Event.isAnyOf(["BoardCommit"])

/** A check a law told of, as a recorded run holds it. */
const checked = (seq: number, law: string, run: number, message?: string): Observe.Entry => ({
  seq,
  at: T0 + seq,
  event: {
    _tag: "WideEvent",
    unit: "law/model",
    ms: 1,
    ok: message === undefined,
    fields: { law, type: "packet", seed: 7, run, draws: 1, ...(message === undefined ? {} : { message }) }
  }
})

const recorded = (more: Partial<Observe.TraceBundle>): Observe.TraceBundle => ({
  version: 1,
  service: "effect-diagram-test",
  run: "recorded",
  started: T0,
  spans: [],
  entries: [],
  dropped: 0,
  ...more
})

describe("how to run a run again (Repro.recipeIn)", () => {
  it.effect("by the recipe its meta holds, and by what it recorded where that does not read", () =>
    Effect.gen(function*() {
      expect(yield* Repro.recipeIn(recorded({ meta: yield* Repro.metaOf(DRAW) }))).toEqual(Option.some(DRAW))
      expect(yield* Repro.recipeIn(recorded({ meta: { [Repro.RECIPE]: "{" } }))).toEqual(Option.none())
      expect(yield* Repro.recipeIn(recorded({}))).toEqual(Option.none())
    }))

  it.effect("by the law that failed and its seed, with as many models as the laws that held drew", () =>
    Effect.gen(function*() {
      // Two laws held over the type's example and 4 drawn; the one that failed stopped at its second and shrank on.
      const held = Array.flatMap(["drawTotal", "contrast"], (law) => Array.makeBy(5, (run) => checked(0, law, run)))
      const failed = [checked(0, "fitSound", 0), ...Array.makeBy(9, (i) => checked(0, "fitSound", i + 1, "too wide"))]
      expect(yield* Repro.recipeIn(recorded({ entries: [...failed, ...held] }))).toEqual(
        Option.some({ _tag: "Laws", type: "packet", seed: 7, runs: 4, law: "fitSound" })
      )
      // With no law that held to say how many, as many as a law draws unless told.
      expect(yield* Repro.recipeIn(recorded({ entries: failed }))).toEqual(
        Option.some({ _tag: "Laws", type: "packet", seed: 7, runs: 50, law: "fitSound" })
      )
    }))

  it.effect("by a soak's seed, even one that hung: its root span is still open", () =>
    Effect.gen(function*() {
      const open = {
        trace: "t",
        id: "s",
        name: "effect-diagram/soak/seed",
        start: T0,
        ms: 0,
        ok: true,
        attrs: { seed: 3, types: "packet" }
      }
      expect(yield* Repro.recipeIn(recorded({ breadcrumbs: [open] }))).toEqual(
        Option.some({ _tag: "Laws", type: "packet", seed: 3, runs: 50 })
      )
    }))
})

describe("a run, run again (Repro.rerunRepro)", () => {
  it.effect("a draw comes out alike, at the time it was recorded", () =>
    Effect.gen(function*() {
      const was = yield* Repro.capture(DRAW, T0)
      expect(was.started).toBe(T0)
      const { fresh, scene, ...again } = yield* Repro.rerunRepro(was, DRAW)
      expect(again).toMatchObject({ reproduced: true, expectedProblems: again.actualProblems })
      expect(again.diffSummary).toMatch(/boxes: 0 moved, 0 added, 0 removed, \d+ unchanged/)
      expect(scene?.actual).toBe(scene?.expected)
      expect(fresh.started).toBe(T0)
    }))

  it.effect("a draw that came out otherwise is not reproduced, and what moved is said", () =>
    Effect.gen(function*() {
      const was = yield* Repro.capture(DRAW, T0)
      const wider = yield* Repro.capture({ ...DRAW, width: 1200 }, T0)
      const { diffSummary, reproduced, scene } = Repro.compare(DRAW, was, wider)
      expect(reproduced).toBe(false)
      expect(scene?.actual).not.toBe(scene?.expected)
      expect(diffSummary).toMatch(/boxes: [1-9]\d* moved/)
    }))

  it.effect("a type's laws check the same models: a failure recorded and gone now is not reproduced", () =>
    Effect.gen(function*() {
      const was = yield* Repro.capture(LAWS, T0)
      const again = yield* Repro.rerunRepro(was, LAWS)
      expect(again).toMatchObject({ reproduced: true, expectedProblems: [], actualProblems: [] })
      // What the run recorded is all it takes to find how to run it again.
      expect(yield* Repro.recipeIn({ ...was, meta: {} })).toEqual(Option.some(LAWS))

      const broke = recorded({ entries: [...was.entries, checked(9999, "fitSound", 1, "too wide")] })
      const gone = Repro.compare({ ...LAWS, law: "fitSound" }, broke, again.fresh)
      expect(gone).toMatchObject({ reproduced: false, expectedProblems: ["fitSound: too wide"], actualProblems: [] })
      expect(gone.diffSummary).toBe("recorded, and not now: fitSound: too wide")
    }))

  it("a failure both runs told of is reproduced; a run that lost events is held to those it kept", () => {
    const once = recorded({ entries: [checked(0, "fitSound", 1, "too wide")] })
    const twice = recorded({ entries: [...once.entries, checked(1, "fitSound", 2, "too tall")] })
    expect(Repro.compare(LAWS, once, once)).toMatchObject({ reproduced: true })
    expect(Repro.compare(LAWS, once, twice)).toMatchObject({ reproduced: false })
    expect(Repro.compare(LAWS, { ...once, dropped: 1 }, twice)).toMatchObject({ reproduced: true })
    expect(Repro.compare(LAWS, { ...twice, dropped: 1 }, once)).toMatchObject({ reproduced: false })
  })

  it("a defect no draw told of, and a run that recorded nothing to compare, are not reproduced", () => {
    const draw: Observe.Entry = {
      seq: 0,
      at: T0,
      event: { _tag: "WideEvent", unit: "draw", ms: 1, ok: true, fields: { type: "packet", problemCodes: "" } }
    }
    const defect: Observe.Entry = {
      seq: 1,
      at: T0,
      event: { _tag: "Failure", severity: "Error", tag: "Error", message: "boom", defect: true }
    }
    const fine = recorded({ entries: [draw] })
    expect(Repro.compare(DRAW, recorded({ entries: [draw, defect] }), fine)).toMatchObject({
      reproduced: false,
      expectedProblems: ["defect: Error: boom"]
    })
    expect(Repro.compare(DRAW, recorded({}), fine)).toMatchObject({
      reproduced: false,
      diffSummary: "the recorded run holds no draw to compare"
    })
  })

  it.effect("a board plays each step given, and comes out alike", () =>
    Effect.gen(function*() {
      const still: Repro.Recipe = { _tag: "Board", type: "flowchart", model: FLOWCHART, width: 600, steps: [] }
      const steps: ReadonlyArray<Repro.Step> = [
        { _tag: "Edit", patch: [{ op: "add", path: "/title", value: "Edited" }] },
        { _tag: "Press", at: { x: 5, y: 5 } },
        { _tag: "Frame", ms: 400 },
        { _tag: "Resize", width: 320 },
        { _tag: "Undo" },
        { _tag: "Redo" }
      ]
      const recipe: Repro.Recipe = { ...still, steps }
      const was = yield* Repro.capture(recipe, T0)
      expect(Array.some(was.entries, (e) => isBoardCommit(e.event))).toBe(true)
      expect(yield* Repro.rerunRepro(was, recipe)).toMatchObject({ reproduced: true })
      expect(yield* Repro.rerunRepro(was, still)).toMatchObject({ reproduced: false })
    }))

  it.effect("a type there is none of fails with its name", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Repro.rerunRepro(recorded({}), { ...DRAW, type: "doodle" }))
      expect(error.message).toBe("no built-in type is named doodle")
    }))
})

describe("repro and repro-run (src/dev/reproQuestion.ts)", () => {
  const asked = (name: string, input: Readonly<Record<string, unknown>>) =>
    Effect.map(Questions.questionNamed(name)!.answer(input), (answer) => answer.json)
  const temp = FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())

  it.effect("a reproducer's zip holds its recipe, and is run again from the zip alone", () =>
    Effect.gen(function*() {
      const folder = yield* temp
      const from = `${folder}/draw.ndjson`
      yield* Bundle.writeBundle(from, yield* Repro.capture(DRAW, T0))
      const made = yield* asked("repro", { from, out: `${folder}/repro.zip` })
      expect(made).toMatchObject({ files: expect.arrayContaining(["bundle.ndjson", Repro.RECIPE_FILE]) })
      const out = `${folder}/fresh.ndjson`
      expect(yield* asked("repro-run", { from: `${folder}/repro.zip`, out })).toMatchObject({
        reproduced: true,
        recipe: { kind: "Draw", type: "packet" },
        freshBundle: out
      })
      // The fresh run's bundle is one the other questions read.
      expect(yield* asked("geometry-diff", { before: from, after: out })).toMatchObject({ moved: [], added: [] })
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("a file the command drew is drawn from the file, which its reproducer then holds", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* temp
      const file = `${folder}/a.mmd`
      yield* fs.writeFileString(file, "packet-beta\n0-15: \"Source\"\n16-31: \"Target\"\n")
      const recipe = { _tag: "Draw", type: "packet", width: 500, text: "fonts" } as const
      const model = asJson({ fields: [{ id: "source", label: "Source", bits: 16 }] })
      const { meta: _meta, ...ran } = yield* Repro.capture({ ...recipe, model }, T0)
      const bundle = { ...ran, meta: { argv: `draw ${file} --width 500` } }
      const read = yield* Repro.recipeOf(bundle)
      expect(read).toMatchObject({ value: { ...recipe, model: { fields: [{ bits: 16 }, { bits: 16 }] } } })
      // By the bundle alone, as a `GET` asks, no file it names is read.
      expect(yield* Repro.recipeIn(bundle)).toEqual(Option.none())
      yield* fs.remove(file)
      expect(yield* Repro.recipeOf(bundle)).toEqual(Option.none())
    }).pipe(Effect.scoped, Effect.provide(Services)))

  it.effect("a run that does not say what it ran, and a zip that is no reproducer, are answers that say so", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const folder = yield* temp
      yield* Bundle.writeBundle(`${folder}/none.ndjson`, recorded({}))
      yield* fs.writeFileString(`${folder}/not.zip`, "no zip")
      const why = (from: string) => Effect.flip(Questions.questionNamed("repro-run")!.answer({ from }))
      expect((yield* why(`${folder}/none.ndjson`)).message).toContain("recorded does not say what it ran")
      expect((yield* why(`${folder}/not.zip`)).message).toContain("no reproducer to read at")
    }).pipe(Effect.scoped, Effect.provide(Services)))
})
