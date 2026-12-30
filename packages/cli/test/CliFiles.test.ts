/**
 * What the command does with the files it is given and the files it names: which form it reads, what it writes back and
 * where, and what is left when it can't. Every text here is written out by the test, never read off the command.
 */
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { answer, environment, folder, modules, run } from "./cliHost.ts"
import { host, isPng, sizeOf } from "./host.ts"

/** Lines as a file of them. */
const text = (...lines: ReadonlyArray<string>) => `${Array.join(lines, "\n")}\n`

/** Two edges that each name a node a letter wrong. */
const misspelt = "{\"nodes\":[{\"id\":\"write\"},{\"id\":\"check\"}]," +
  "\"edges\":[{\"from\":\"write\",\"to\":\"chek\"},{\"from\":\"chck\",\"to\":\"write\"}]}"
const spelt = (edges: string) =>
  text(
    "{",
    "  \"nodes\": [",
    "    {",
    "      \"id\": \"write\"",
    "    },",
    "    {",
    "      \"id\": \"check\"",
    "    }",
    "  ],",
    edges,
    "}"
  )
const both = Array.join([
  "  \"edges\": [",
  "    {",
  "      \"from\": \"write\",",
  "      \"to\": \"check\"",
  "    },",
  "    {",
  "      \"from\": \"check\",",
  "      \"to\": \"write\"",
  "    }",
  "  ]"
], "\n")

layer(Layer.merge(host, environment(modules().importer)))("a diagram's own file", (it) => {
  it.effect("holds every fix after check --fix: a bare model bare, two spaces deep, with a line's end", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { put, staged } = yield* folder("files-")
      const file = yield* put("bare.json", misspelt)
      const { exit, printed, said } = yield* run("check", file, "--fix")
      expect([exit._tag, said]).toEqual(["Success", []])
      expect(yield* answer(printed)).toMatchObject({ ok: true, problems: [], wrote: file })
      expect(yield* fs.readFileString(file)).toBe(spelt(both))
      expect(yield* staged).toEqual([])
    }))

  it.effect("stays a type with its model where it was one", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { put } = yield* folder("files-")
      const file = yield* put("wrapped.json", `{"type":"flowchart","model":${misspelt}}`)
      expect((yield* run("check", file, "--fix")).exit._tag).toBe("Success")
      const written = yield* answer(yield* fs.readFileString(file))
      expect(Record.keys(written)).toEqual(["type", "model"])
      expect([written.type, written.model.edges]).toEqual([
        "flowchart",
        [{ from: "write", to: "check" }, { from: "check", to: "write" }]
      ])
    }))

  it.effect("is not touched where there is nothing to fix, nor by a check or an edit that was not told to write", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { put } = yield* folder("files-")
      // Spaces no printer would leave.
      const fine = "{ \"nodes\": [ {\"id\":\"a\"} ],   \"edges\": [] }"
      const file = yield* put("fine.json", fine)
      const wrong = yield* put("wrong.json", misspelt)
      const checked = yield* run("check", file, "--fix")
      expect([checked.exit._tag, "wrote" in (yield* answer(checked.printed))]).toEqual(["Success", false])
      expect((yield* run("check", wrong)).exit._tag).toBe("Failure")
      const edited = yield* run("edit", file, "--lines", "b \"B\"")
      expect(edited.exit._tag).toBe("Success")
      expect(yield* answer(edited.printed)).toMatchObject({ ok: true, changes: "added nodes/b" })
      expect([yield* fs.readFileString(file), yield* fs.readFileString(wrong)]).toEqual([fine, misspelt])
    }))

  it.effect("is read as the type that --type says where it names none, and as its own where it does", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("files-")
      const empty = yield* put("empty.json", "{}")
      const slices = "{\"slices\":[{\"label\":\"Dogs\",\"value\":3}]}"
      const pie = yield* put("pie.json", `{"type":"pie","model":${slices}}`)
      const typed = function*(...argv: ReadonlyArray<string>) {
        return (yield* answer((yield* run("check", ...argv)).printed)).type
      }
      expect(yield* typed(empty, "--type", "pie")).toBe("pie")
      expect(yield* typed(empty, "--type", "flowchart")).toBe("flowchart")
      expect(yield* typed(pie, "--type", "flowchart")).toBe("pie")
      // A list is JSON too, never Mermaid: it is no model, and is said to be none.
      const list = yield* run("check", yield* put("list.json", "[]"))
      expect(list.exit._tag).toBe("Failure")
    }))

  it.effect("that is no JSON after all is said in one line, by its name", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("files-")
      const broken = yield* put("broken.json", "{\"nodes\": [")
      const { exit, printed, said } = yield* run("check", broken)
      expect([exit._tag, printed, said.length]).toEqual(["Failure", "", 1])
      expect(said[0]).toMatch(/^effect-diagram: .*broken\.json: \S/)
    }))
})

layer(Layer.merge(host, environment(modules().importer)))("a picture's file", (it) => {
  const flow = text("flowchart", "a \"Start\"", "b \"End\"", "a -> b")

  it.effect("is the SVG where --svg names one, which the answer leaves out; --as svg prints it and writes none", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, dir, put } = yield* folder("files-")
      const file = yield* put("flow.txt", flow)
      const drawn = yield* run("draw", file, "--svg", at("out.svg"))
      const said = yield* answer(drawn.printed)
      expect([drawn.exit._tag, said._tag, said.wrote, "svg" in said]).toEqual(["Success", "Svg", at("out.svg"), false])
      const svg = yield* fs.readFileString(at("out.svg"))
      expect(svg).toMatch(/^<svg [\s\S]*Start[\s\S]*End[\s\S]*<\/svg>\s*$/)
      const shown = yield* answer((yield* run("draw", file, "--as", "svg")).printed)
      expect([shown.svg, "wrote" in shown]).toEqual([svg, false])
      expect((yield* fs.readDirectory(dir)).sort()).toEqual(["flow.txt", "out.svg"])
    }))

  it.effect("is the SVG alone where both are named", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put } = yield* folder("files-")
      const file = yield* put("flow.txt", flow)
      const drawn = yield* run("draw", file, "--png", at("out.png"), "--svg", at("out.svg"))
      expect((yield* answer(drawn.printed)).wrote).toBe(at("out.svg"))
      expect([yield* fs.exists(at("out.svg")), yield* fs.exists(at("out.png"))]).toEqual([true, false])
    }))

  it.effect("keeps the mode of the file it replaces, and never takes a folder's place", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("files-")
      const file = yield* put("flow.txt", flow)
      yield* fs.chmod(yield* put("old.svg", "old"), 0o604)
      expect((yield* run("draw", file, "--svg", at("old.svg"))).exit._tag).toBe("Success")
      expect((yield* fs.stat(at("old.svg"))).mode & 0o777).toBe(0o604)
      expect(yield* fs.readFileString(at("old.svg"))).toMatch(/^<svg /)
      yield* fs.makeDirectory(at("taken"))
      yield* fs.writeFileString(at("taken", "kept.txt"), "kept")
      const refused = yield* run("draw", file, "--svg", at("taken"))
      expect([refused.exit._tag, refused.said.length]).toEqual(["Failure", 1])
      expect(refused.said[0]).toContain(`cannot write ${at("taken")}: `)
      expect(yield* fs.readFileString(at("taken", "kept.txt"))).toBe("kept")
      expect(yield* staged).toEqual([])
    }))

  it.effect("of a diff holds both sides, written only where --png names it", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, dir, put } = yield* folder("files-")
      const before = yield* put("before.txt", flow)
      const after = yield* put("after.txt", text("flowchart", "a \"Start\"", "b \"Stop\"", "a -> b"))
      const plain = yield* run("diff", before, after)
      expect([plain.exit._tag, "wrote" in (yield* answer(plain.printed))]).toEqual(["Success", false])
      expect((yield* fs.readDirectory(dir)).sort()).toEqual(["after.txt", "before.txt"])
      const drawn = yield* run("diff", before, after, "--png", at("diff.png"))
      expect([drawn.exit._tag, (yield* answer(drawn.printed)).wrote]).toEqual(["Success", at("diff.png")])
      const png = yield* fs.readFile(at("diff.png"))
      expect(isPng(png)).toBe(true)
      // Side by side: wider than one side alone.
      yield* run("draw", before, "--png", at("one.png"))
      expect(sizeOf(png)[0]).toBeGreaterThan(sizeOf(yield* fs.readFile(at("one.png")))[0])
    }))

  it.effect("named with nothing but spaces is refused by its flag, as an error in the answer too", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("files-")
      const file = yield* put("flow.txt", flow)
      for (const flag of ["--svg", "--png"]) {
        const { exit, printed, said } = yield* run("draw", file, flag, " ")
        const message = `${flag} requires a non-empty file path`
        expect([exit._tag, said]).toEqual(["Failure", [
          `effect-diagram: ${file}: 1 error, the first wrong-value at /: ${message}`
        ]])
        expect((yield* answer(printed)).problems).toEqual([{ code: "wrong-value", severity: "error", at: "", message }])
      }
    }))
})

layer(Layer.merge(host, environment(modules().importer)))("a flag", (it) => {
  const two = text("flowchart", "a \"Start\"", "b \"End\"", "a -> b")

  it.effect("of numbers is one, a list with spaces, JSON, or a file of JSON", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put } = yield* folder("files-")
      const file = yield* put("flow.txt", two)
      const list = yield* put("widths.json", "[500, 200]")
      const sheet = function*(name: string, widths: string) {
        const { exit } = yield* run("draw", file, "--widths", widths, "--png", at(name))
        expect([widths, exit._tag]).toEqual([widths, "Success"])
        return yield* fs.readFile(at(name))
      }
      const wanted = yield* sheet("a.png", "[500,200]")
      expect(yield* sheet("b.png", "500, 200")).toEqual(wanted)
      expect(yield* sheet("c.png", "500,200.0")).toEqual(wanted)
      expect(yield* sheet("d.png", list)).toEqual(wanted)
      expect(sizeOf(yield* sheet("e.png", "500"))).not.toEqual(sizeOf(wanted))
      const missing = yield* run("draw", file, "--widths", at("none.json"))
      expect(missing.said).toEqual([`effect-diagram: cannot read ${at("none.json")}: no such file or folder`])
      const cut = yield* run("draw", file, "--widths", "[500")
      expect(cut.said[0]).toMatch(/^effect-diagram: --widths: \S/)
    }))

  it.effect("that names verbs takes them with spaces between, and says each it does not know", () =>
    Effect.gen(function*() {
      const said = function*(verbs: string) {
        const { exit, said } = yield* run("mcp", "--verbs", verbs)
        expect([verbs, exit._tag, said.length]).toEqual([verbs, "Failure", 1])
        return said[0]
      }
      expect(yield* said(" , ")).toContain("--verbs cannot be empty; choose from: ")
      expect(yield* said("draw, fly ,check,swim")).toContain("unknown verbs: fly, swim; choose from: ")
      expect(yield* said("fly")).toContain("unknown verb: fly; choose from: ")
      for (const verb of ["guide", "check", "draw", "edit", "diff", "moves"]) expect(yield* said("fly")).toContain(verb)
    }))
})

layer(Layer.merge(host, environment(modules().importer)))("several faults", (it) => {
  it.effect("are counted, with the first of them", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("files-")
      const file = yield* put("two.json", misspelt)
      const { printed, said } = yield* run("check", file)
      const [first] = (yield* answer(printed)).problems
      expect(said).toEqual([
        `effect-diagram: ${file}: 2 errors, the first ${first.code} at ${first.at}: ${first.message}`
      ])
    }))
})

layer(Layer.merge(host, environment(modules().importer)))("an answer", (it) => {
  it.effect("is printed with what fits a line of 110 on it, and the rest opened two spaces deep", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("files-")
      const file = yield* put("two.json", misspelt)
      const { printed } = yield* run("check", file)
      // The answer is longer than a line, so it opens; a list in it that fits stays on its name's line.
      expect(String.startsWith("{\n  \"ok\": false,\n")(printed)).toBe(true)
      expect(printed).toContain("\n      \"expected\": [\"write\",\"check\"],\n")
      const lines = String.split((yield* run("guide", "--type", "flowchart")).printed, "\n")
      // A line is longer only where one text is: a name and its words can't be broken in JSON.
      const long = Array.filter(lines, (line) => line.length > 110)
      expect(Array.filter(long, (line) => !/^ *("[^"]+": )?"([^"\\]|\\.)*",?$/.test(line))).toEqual([])
      // Some of its parts share a line, or it would not be shorter than one line for each name.
      expect(Array.some(lines, (line) => /^ +"[^"]+": \{.+\},?$/.test(line))).toBe(true)
    }))
})
