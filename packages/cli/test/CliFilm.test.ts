/**
 * Cli's film: a film written as JSON, or a module's film, recorded on a page of its own and written out: PNG frames,
 * as many as `film_plan` plans; each frame's SVG as the page captured it, with no rasterizer; or a video through a
 * fake ffmpeg at the film's own rate. The film's problems are in the answer at their places, and when no line of the
 * cast can be planned, nothing is filmed.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Film from "@effect-diagram/motion/Film"
import { mermaid as flowchart } from "@effect-diagram/types/types/flowchart/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Rational from "effect/Rational"
import * as String from "effect/String"
import { answer, environment, folder, modules, run, type Spawned, toJson, withFfmpeg } from "./cliHost.ts"
import { DotType, film } from "./dot.ts"
import { host, isPng, noPng, sizeOf } from "./host.ts"

/** Modules for the command to import: on disk, and served by their URL. */
const imports = modules()

/** The types the films cast: a flowchart, and a dot that hops. */
const served = Diagram.register([flowchart, DotType])

/** Frame `n`'s file, the first being 1. */
const frame = (n: number, ext: string) => `frame-${String.padStart(globalThis.String(n), 6, "0")}.${ext}`

const NO_RASTERIZER =
  "effect-diagram: no rasterizer to film frames with: provide Png.layerWasm, Png.layerWasmPool or " +
  "Png.layerNative (a config's rasterizer slot holds one)"

layer(Layer.mergeAll(host, served, environment(imports.importer)))("Cli film", (it) => {
  it.effect("a film written as JSON: its frames as PNG files beside it, as many as film_plan plans", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-film-")
      const file = yield* put("hop.json", yield* toJson(film))
      const { exit, printed } = yield* run("film", file, "--scale", "0.25")
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      expect(answered).toEqual({
        problems: [],
        to: "png",
        frames: 49,
        width: 100,
        height: 75,
        rate: "30",
        duration: 1600,
        wrote: at("hop-frames")
      })
      expect((yield* Agent.filmPlan({ film })).film?.frames).toBe(answered.frames)
      const files = yield* fs.readDirectory(at("hop-frames"))
      expect(Array.sort(files, String.Order)).toEqual(Array.makeBy(49, (i) => frame(i + 1, "png")))
      for (const name of [frame(1, "png"), frame(49, "png")]) {
        const png = yield* fs.readFile(at("hop-frames", name))
        expect([isPng(png), sizeOf(png)]).toEqual([true, [100, 75]])
      }
      expect(yield* staged).toEqual([])
    }))

  it.effect("a video is piped through ffmpeg at the film's own rate, W × H × 4 bytes a frame", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-film-")
      const file = yield* put("ntsc.json", yield* toJson({ ...film, rate: "30000/1001" }))
      const spawned: Array<Spawned> = []
      const { exit, printed } = yield* run("film", file, "--to", "mp4", "--scale", "0.25").pipe(withFfmpeg(spawned))
      expect(exit._tag).toBe("Success")
      const answered = yield* answer(printed)
      expect(answered).toMatchObject({ problems: [], to: "mp4", rate: "30000/1001", wrote: at("ntsc.mp4") })
      const planned = yield* Agent.filmPlan({ film: { ...film, rate: Rational.makeUnsafe(30000n, 1001n) } })
      expect(answered.frames).toBe(planned.film?.frames)
      expect(spawned).toEqual([{
        command: "ffmpeg",
        args: expect.arrayContaining(["-s", "100x75", "-r", "30000/1001", "-f", "mp4"]),
        bytes: 100 * 75 * 4 * answered.frames
      }])
      expect(yield* fs.readFileString(at("ntsc.mp4"))).toBe("a video")
      expect(yield* staged).toEqual([])
    }))

  it.effect("the film's problems are in the answer at their places; with no line of the cast, nothing is filmed", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put } = yield* folder("cli-film-")
      const [flow, dot] = film.cast
      const lost = {
        ...film,
        cast: [
          flow,
          { ...dot, type: "dot", script: { entries: [{ at: 500, fact: { _tag: "Arrived", on: "nowhere" } }] } },
          { type: "ghost" }
        ]
      }
      const file = yield* put("lost.json", yield* toJson(lost))
      const filmed = yield* run("film", file, "--to", "svg")
      expect(filmed.exit._tag).toBe("Success")
      const answered = yield* answer(filmed.printed)
      const problems: ReadonlyArray<{ readonly code: string; readonly at: string }> = answered.problems
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["unsupported", "/cast/2/type"],
        ["script/unknown-part", "/cast/1/script/entries/0"]
      ])
      expect(answered).toMatchObject({ to: "svg", wrote: at("lost-frames") })
      // A film of no line it can plan is not filmed: the answer says why, and so does the one line.
      const ghost = yield* put("ghost.json", yield* toJson({ cast: [{ type: "ghost" }] }))
      const refused = yield* run("film", ghost, "--to", "svg")
      expect([refused.exit._tag, refused.said]).toEqual(["Failure", [
        `effect-diagram: ${ghost}: 1 error, the first unsupported at /cast/0/type: no type here is named ghost; ` +
        "served: flowchart, dot"
      ]])
      expect(yield* answer(refused.printed)).toMatchObject({ frames: 0, problems: [{ code: "unsupported" }] })
      expect(yield* fs.exists(at("ghost-frames"))).toBe(false)
      // A file that is no film is one line, naming it.
      const notFilm = yield* put("not.json", "{\"cast\": 3}")
      const failed = yield* run("film", notFilm, "--to", "svg")
      expect([failed.exit._tag, failed.said]).toEqual(["Failure", [
        expect.stringContaining(`effect-diagram: ${notFilm}: `)
      ]])
    }))

  it.effect("a key that a film does not have is said, from a file and from a module, and the film is filmed", () =>
    Effect.gen(function*() {
      const { at, put } = yield* folder("cli-film-")
      const misspelt = { ...film, widht: 300 }
      const file = yield* put("misspelt.json", yield* toJson(misspelt))
      const data = yield* imports.add(at("data.ts"), () => Promise.resolve({ default: misspelt }))
      for (const input of [file, data]) {
        const { exit, printed } = yield* run("film", input, "--to", "svg")
        expect(exit._tag).toBe("Success")
        // The film keeps the page's width: 400, not 300.
        expect(yield* answer(printed)).toMatchObject({
          problems: [{
            code: "unknown-field",
            severity: "warning",
            at: "/widht",
            message: "widht is not a field; did you mean width?"
          }],
          frames: 49,
          width: 400
        })
      }
    }))

  it.effect("a module's default export is filmed: a film as data, or one made with Film.make", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at } = yield* folder("cli-film-")
      const data = yield* imports.add(at("data.ts"), () => Promise.resolve({ default: film }))
      const fromData = yield* run("film", data, "--to", "svg")
      expect(fromData.exit._tag).toBe("Success")
      expect(yield* answer(fromData.printed)).toMatchObject({ problems: [], frames: 49, wrote: at("data-frames") })
      const planned = yield* Agent.film(film)
      const made = yield* imports.add(at("made.ts"), () => Promise.resolve({ default: planned.film }))
      const fromFilm = yield* run("film", made, "--to", "svg")
      expect(fromFilm.exit._tag).toBe("Success")
      expect(yield* answer(fromFilm.printed)).toMatchObject({ problems: [], frames: Film.length(planned.film) })
      // The frames are the same film's, whichever way it came.
      const a = yield* fs.readFileString(at("data-frames", frame(49, "svg")))
      const b = yield* fs.readFileString(at("made-frames", frame(49, "svg")))
      expect(a).toBe(b)
      const plain = yield* imports.add(at("plain.ts"), () => Promise.resolve({ default: { duration: 400 } }))
      expect((yield* run("film", plain, "--to", "svg")).said).toEqual([
        expect.stringMatching(
          new RegExp(`^effect-diagram: ${plain}: its default export is no film, made with Film.make or as data: `)
        )
      ])
    }))

  it.effect("what a film's frames show is among its problems, a film made in code's too", () =>
    Effect.gen(function*() {
      const { at, put } = yield* folder("cli-film-")
      const [flow, dot] = film.cast
      const cut = { ...film, cast: [{ ...flow, type: "flowchart", at: { x: 0, y: 0 } }, { ...dot, type: "dot" }] }
      const filmed = yield* run("film", yield* put("cut.json", yield* toJson(cut)), "--to", "svg")
      expect(filmed.exit._tag).toBe("Success")
      expect(yield* answer(filmed.printed)).toMatchObject({
        problems: [{
          code: "outside-safe-area",
          severity: "warning",
          at: "/cast/0",
          message: "flow/nodes/draw#label runs outside the safe area, on frames 0 to 48 (0 to 1.6 s)"
        }],
        frames: 49
      })
      // Made in code, the film is audited as it is: each problem at its own line and part.
      const planned = yield* Agent.film(cut)
      const made = yield* imports.add(at("made.ts"), () => Promise.resolve({ default: planned.film }))
      const fromFilm = yield* answer((yield* run("film", made, "--to", "svg")).printed)
      const problems: ReadonlyArray<{ readonly code: string; readonly at: string }> = fromFilm.problems
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["outside-safe-area", "/cast/0/nodes/draw"]])
    }))

  it.effect("refuses a scale that is not above zero before it reads the film", () =>
    Effect.gen(function*() {
      const { at } = yield* folder("cli-film-")
      for (const scale of ["0", "-1"]) {
        const failed = yield* run("film", at("nowhere.json"), "--scale", scale)
        expect(failed.exit._tag).toBe("Failure")
        expect(failed.said).toEqual([
          "effect-diagram: 1 error, the first wrong-value at /: --scale must be a positive number"
        ])
      }
    }))

  it.effect("types --motion-skill writes the motion skill: SKILL.md, the film's Schema and a page per character", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at } = yield* folder("cli-film-")
      const { exit } = yield* run("types", "--motion-skill", at("motion"))
      expect(exit._tag).toBe("Success")
      const files = yield* fs.readDirectory(at("motion"), { recursive: true })
      expect(Array.sort(files, String.Order)).toEqual([
        "SKILL.md",
        "characters",
        "characters/dot.md",
        "characters/flowchart.md",
        "film.schema.json"
      ])
      expect(yield* fs.readFileString(at("motion", "SKILL.md"))).toContain(Agent.motionInstructions)
      const empty = yield* run("types", "--motion-skill", "")
      expect(empty.said[0]).toContain("--motion-skill requires a non-empty directory path")
    }))
})

layer(Layer.mergeAll(noPng, served, environment(imports.importer)))("Cli film without a rasterizer", (it) => {
  it.effect("writes each frame's SVG as the page captured it; frames to rasterize fail before anything is read", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-film-")
      const file = yield* put("hop.json", yield* toJson(film))
      const { exit, printed } = yield* run("film", file, "--to", "svg")
      expect(exit._tag).toBe("Success")
      expect(yield* answer(printed)).toEqual({
        problems: [],
        to: "svg",
        frames: 49,
        width: 400,
        height: 300,
        rate: "30",
        duration: 1600,
        wrote: at("hop-frames")
      })
      const first = yield* fs.readFileString(at("hop-frames", frame(1, "svg")))
      const last = yield* fs.readFileString(at("hop-frames", frame(49, "svg")))
      expect([String.startsWith(first, "<svg"), String.startsWith(last, "<svg")]).toEqual([true, true])
      // The flowchart grows its node at 1 s, and the dot ends on the button.
      expect([String.includes("Ship")(first), String.includes("Ship")(last)]).toEqual([false, true])
      expect([String.includes("cx=\"290\"")(first), String.includes("cx=\"290\"")(last)]).toEqual([false, true])
      for (const to of ["png", "rgba", "mp4"]) {
        const failed = yield* run("film", at("nowhere.json"), "--to", to)
        expect([failed.exit._tag, failed.printed, failed.said]).toEqual(["Failure", "", [NO_RASTERIZER]])
      }
      expect(yield* staged).toEqual([])
    }))
})
