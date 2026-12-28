/**
 * Cli: each verb's subcommand is its Schema (the help read off the AST is the JSON Schema MCP serves), and runs, on real
 * files, with what it prints caught by `TestConsole`: the answer on stdout, and a failure as one line on stderr.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Png from "@effect-diagram/render/Png"
import * as Types from "@effect-diagram/types/Types"
import { mermaid as quadrant } from "@effect-diagram/types/types/quadrant/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import { answer, environment, folder, helpOf, modules, run, toJson } from "./cliHost.ts"
import { host, isPng } from "./host.ts"
import * as Toy from "./toy.ts"

const PARAMS = {
  guide: Agent.GuideParams,
  check: Agent.CheckParams,
  draw: Agent.DrawParams,
  edit: Agent.EditParams,
  diff: Agent.DiffParams,
  moves: Agent.MovesParams
}
const OWN = ["type", "fix", "png", "svg", "write", "cache-dir", "cache"]

layer(Layer.merge(host, environment(modules().importer)))("Cli", (it) => {
  it.effect("help: a verb's diagrams are arguments, its other fields flags described as its JSON Schema", () =>
    Effect.gen(function*() {
      for (const [verb, params] of Record.toEntries(PARAMS)) {
        const help = yield* helpOf(verb)
        const schema = Schema.toJsonSchemaDocument(params).schema
        type Property = {
          readonly description?: string
          readonly anyOf?: ReadonlyArray<{ readonly enum?: Array<string> }>
        }
        const properties: Record<string, Property> = Object(schema)["properties"] ?? {}
        const fields: Readonly<Record<string, unknown>> = params.fields
        const inputs = Array.map(Array.filter(Record.toEntries(fields), ([, f]) => f === Agent.Input), ([k]) => k)
        expect(Array.map(help?.args ?? [], (a) => a.name)).toEqual(inputs)
        // `--type` is the CLI's own where a verb reads diagrams; guide's `type` is its Schema's.
        const own = inputs.length === 0 ? Array.filter(OWN, (n) => n !== "type") : OWN
        const flags = Array.filter(help?.flags ?? [], (f) => !own.includes(f.name))
        expect(Array.map(flags, (f) => f.name).sort()).toEqual(
          Array.filter(Record.keys(properties), (k) => !inputs.includes(k)).sort()
        )
        for (const flag of flags) {
          // A choice's help lists its choices after the description; the JSON Schema has them as an enum.
          const choices = Option.getOrUndefined(
            Array.findFirst(properties[flag.name]?.anyOf ?? [], (a) => a.enum !== undefined)
          )?.enum
          const described = properties[flag.name]?.description
          const listed = choices === undefined ? described : `${described} (choices: ${Array.join(choices, ", ")})`
          expect([verb, flag.name, Option.getOrUndefined(flag.description)]).toEqual([verb, flag.name, listed])
          expect(flag.type).toBe(choices !== undefined ? "choice" : flag.type)
        }
      }
    }))

  it.effect("draw writes the PNG to --png's file, else beside the diagram, and prints the rest with its path", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { at, put, staged } = yield* folder("cli-")
      const flow = yield* put("flow.txt", "flowchart\na \"Start\"\nb \"End\"\na -> b\n")
      const { exit, printed } = yield* run("draw", flow, "--png", at("flow.png"), "--width", "300")
      expect(exit._tag).toBe("Success")
      expect(isPng(yield* fs.readFile(at("flow.png")))).toBe(true)
      expect(yield* answer(printed)).toEqual({
        _tag: "Png",
        problems: [],
        words: expect.stringMatching(/^A flowchart/),
        ref: expect.any(globalThis.String),
        wrote: at("flow.png")
      })
      // With no --png or --svg, the PNG goes beside the diagram: a.mmd to a.png.
      const plain = yield* run("draw", yield* put("beside.mmd", "flowchart LR\n  A --> B\n"))
      expect([plain.exit._tag, (yield* answer(plain.printed)).wrote]).toEqual(["Success", at("beside.png")])
      expect(isPng(yield* fs.readFile(at("beside.png")))).toBe(true)
      expect(yield* fs.exists(at("beside.txt.png"))).toBe(false)
      // Without a rasterizer (no resvg on this host) the PNG is a warning in the answer, and the command exits 1.
      const none = Png.Rasterizer.of({ rasterize: () => Effect.fail(new Png.PngError({ reason: "no resvg here" })) })
      const failed = yield* run("draw", flow, "--png", at("none.png")).pipe(Effect.provideService(Png.Rasterizer, none))
      expect(failed.exit._tag).toBe("Failure")
      expect(yield* fs.exists(at("none.png"))).toBe(false)
      expect((yield* answer(failed.printed)).problems).toEqual([
        expect.objectContaining({ message: "no PNG: no resvg here" })
      ])
      // A file is written whole or not at all: staged beside its target, then renamed over it.
      const nowhere = at("no-such-folder", "flow.png")
      const unwritten = yield* run("draw", flow, "--png", nowhere)
      expect([unwritten.exit._tag, unwritten.said]).toEqual(["Failure", [
        `effect-diagram: cannot write ${nowhere}: no such file or folder`
      ]])
      expect(yield* staged).toEqual([])
    }))

  it.effect("check exits 1 on errors with one line on stderr, and takes a bare model's type from its fit", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("cli-")
      const bare = yield* put("bare.json", yield* toJson({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] }))
      const failed = yield* run("check", bare)
      expect(failed.exit._tag).toBe("Failure")
      expect(yield* answer(failed.printed)).toMatchObject({ ok: false, type: "flowchart" })
      expect(failed.said).toEqual([
        `effect-diagram: ${bare}: 1 error, the first dangling-ref at /edges/a->zz/to: to names zz, which is no part of nodes or groups`
      ])
    }))

  it.effect("a bare model is taken for the type that has its keys, not for one that knows none of them", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("cli-")
      const bare = {
        journey: { tasks: [{ name: "Make tea", score: 5, actors: ["Me"] }] },
        pie: { slices: [{ label: "Dogs", value: 3 }] },
        timeline: { periods: [{ name: "1991", events: ["The first website"] }] },
        venn: { sets: [{ id: "A" }, { id: "B" }], overlaps: [{ sets: ["A", "B"], label: "both" }] }
      }
      for (const [type, model] of Record.toEntries(bare)) {
        const { printed } = yield* run("check", yield* put(`${type}.json`, yield* toJson(model)))
        expect(yield* answer(printed)).toMatchObject({ ok: true, type, problems: [] })
      }
    }).pipe(Effect.provide(Types.layer)))

  it.effect("a bare model at fault is still taken for the type that has its keys, and that type's fault is told", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("cli-")
      const task = { name: "Make tea", score: 5, actors: ["Me"] }
      const faulty = [
        ["flowchart", "dangling-ref", { nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] }],
        ["pie", "pie/empty", { slices: [{ label: "Dogs", value: 0 }] }],
        ["pie", "wrong-value", { slices: [{ label: "Dogs", value: "3" }] }],
        ["journey", "journey/score", { tasks: [{ ...task, score: 9 }] }],
        ["journey", "wrong-value", { tasks: [{ ...task, score: "5" }] }]
      ] as const
      for (const [type, code, model] of faulty) {
        const { printed } = yield* run("check", yield* put("faulty.json", yield* toJson(model)))
        expect(yield* answer(printed)).toMatchObject({ type, problems: [{ code }] })
      }
    }).pipe(Effect.provide(Types.layer)))

  it.effect("check --fix applies each problem's fix and writes the file back in its form; salvage's removals never", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { put } = yield* folder("cli-")
      // The docs' flowchart: the edge to chek is retargeted to check, as its fix says, not removed as salvage does.
      const input = {
        nodes: [{ id: "write", label: "Write" }, { id: "check", label: "Check" }],
        edges: [{ from: "write", to: "chek" }]
      }
      const json = yield* put("chek.json", yield* toJson(input))
      yield* fs.chmod(json, 0o640)
      const fixed = yield* run("check", json, "--fix")
      const fixedAnswer = yield* answer(fixed.printed)
      expect([fixed.exit._tag, fixedAnswer.problems, fixedAnswer.wrote]).toEqual(["Success", [], json])
      expect(yield* answer(yield* fs.readFileString(json))).toEqual({
        ...input,
        edges: [{ from: "write", to: "check" }]
      })
      // The file replaced keeps its mode.
      expect((yield* fs.stat(json)).mode & 0o777).toBe(0o640)
      const lines = yield* put("chek.txt", "flowchart\nwrite \"Write\"\ncheck \"Check\"\nwrite -> chek\n")
      expect((yield* run("check", lines, "--fix")).exit._tag).toBe("Success")
      expect(yield* fs.readFileString(lines)).toBe("flowchart\nwrite \"Write\"\ncheck \"Check\"\nwrite -> check\n")
      // A far name is a guess, not a fix: the edge stays in the file, and its error is what is left.
      const text = yield* toJson({ ...input, edges: [{ from: "write", to: "qqqqqqqqqqqq" }] })
      const far = yield* put("far.json", text)
      const guessed = yield* run("check", far, "--fix")
      expect([guessed.exit._tag, (yield* answer(guessed.printed)).wrote, guessed.said]).toEqual(["Failure", undefined, [
        `effect-diagram: ${far}: 1 error, the first dangling-ref at /edges/write->qqqqqqqqqqqq/to: to names qqqqqqqqqqqq, which is no part of nodes or groups`
      ]])
      expect(yield* fs.readFileString(far)).toBe(text)
      // No node to retarget to: the edge stays in the file, untouched, and its errors are what is left.
      const lone = yield* put("lone.json", yield* toJson({ nodes: [], edges: [{ from: "a", to: "b" }] }))
      const left = yield* run("check", lone, "--type", "flowchart", "--fix")
      expect(left.exit._tag).toBe("Failure")
      expect(yield* answer(left.printed)).toMatchObject({
        ok: false,
        problems: [{ code: "dangling-ref" }, { code: "dangling-ref" }]
      })
      expect((yield* answer(left.printed)).wrote).toBeUndefined()
      expect(yield* fs.readFileString(lone)).toBe(yield* toJson({ nodes: [], edges: [{ from: "a", to: "b" }] }))
      // A form that can't hold the fixed diagram gets nothing, never another form: quadrant's Mermaid can't quote a
      // name holding a quote, which its reader takes bare. The answer still carries the fixed diagram.
      const quoted = "quadrantChart\n  Say \"no\":::hihglight: [0.3, 0.6]\n  classDef highlight color: #ff0000\n"
      const mmd = yield* put("quoted.mmd", quoted)
      const kept = yield* run("check", mmd, "--fix").pipe(Effect.provide(Diagram.register([quadrant])))
      expect([kept.exit._tag, kept.said]).toEqual(["Failure", [
        `effect-diagram: ${mmd}: 1 error, the first unsupported at /: not written: the file is Mermaid, which can't hold the fixed diagram: Mermaid reads no name "Say \\"no\\""`
      ]])
      expect(yield* fs.readFileString(mmd)).toBe(quoted)
      const keptAnswer = yield* answer(kept.printed)
      expect(keptAnswer).toMatchObject({ ok: true, diagram: expect.stringContaining("class=highlight") })
      expect(keptAnswer.problems).toEqual([
        expect.objectContaining({
          code: "unsupported",
          severity: "error",
          message: expect.stringContaining("not written:")
        })
      ])
      expect(keptAnswer.wrote).toBeUndefined()
    }))
})

layer(Layer.merge(host, environment(modules().importer)))("Cli", (it) => {
  it.effect("edit --write keeps a Mermaid file Mermaid; a refused edit, or one Mermaid can't hold, writes nothing", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { put } = yield* folder("cli-")
      const mmd = yield* put("flow.mmd", "flowchart LR\n  A[Start] --> B[End]\n")
      expect((yield* run("edit", mmd, "--lines", "C \"Done\"\nB -> C", "--write")).exit._tag).toBe("Success")
      expect(yield* fs.readFileString(mmd)).toMatch(/^flowchart LR\n[\s\S]*C\["Done"\][\s\S]*B --> C/)
      const before = yield* fs.readFileString(mmd)
      expect((yield* run("edit", mmd, "--lines", "-A", "--write")).exit._tag).toBe("Failure")
      expect(yield* fs.readFileString(mmd)).toBe(before)
      // A duplicate id between node and group is refused without touching the file.
      const grouped = "flowchart LR\n  subgraph G [Group]\n    A[Start]\n  end\n  A --> B[End]\n"
      const group = yield* put("group.mmd", grouped)
      const ops = yield* toJson([{ op: "add", path: "/nodes/-", value: { id: "G", label: "Also G" } }])
      expect((yield* run("edit", group, "--ops", ops, "--write")).exit._tag).toBe("Failure")
      expect(yield* fs.readFileString(group)).toBe(grouped)
      // An edit the file's form can't hold is not written in another: quadrant's Mermaid can't hold a quote in a label.
      const qSrc = "quadrantChart\n  Alpha: [0.3, 0.6]\n"
      const qFile = yield* put("quad-edit.mmd", qSrc)
      const qOps = yield* toJson([{ op: "replace", path: "/points/Alpha/label", value: "Say \"no\"" }])
      const held = yield* run("edit", qFile, "--ops", qOps, "--write").pipe(
        Effect.provide(Diagram.register([quadrant]))
      )
      expect([held.exit._tag, held.said]).toEqual(["Failure", [
        `effect-diagram: ${qFile}: 1 error, the first unsupported at /: not written: the file is Mermaid, which can't hold the edited diagram: Mermaid reads no name "Say \\"no\\""`
      ]])
      expect(yield* fs.readFileString(qFile)).toBe(qSrc)
      const heldAnswer = yield* answer(held.printed)
      expect(heldAnswer).toMatchObject({ ok: true, changes: "changed points/Alpha/label" })
      expect(heldAnswer.problems).toEqual([
        expect.objectContaining({
          code: "unsupported",
          severity: "error",
          message: expect.stringContaining("not written:")
        })
      ])
      expect(heldAnswer.wrote).toBeUndefined()
    }))

  it.effect("hardens flags, paths, comments, reply, verbs, and S12 skill path validation", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const { dir, at, put } = yield* folder("cli-")
      // Unknown or prototype --verbs fails cleanly instead of silently dropping.
      const badVerbs = yield* run("mcp", "--verbs", "guide,nope")
      expect(badVerbs.exit._tag).toBe("Failure")
      expect(badVerbs.said[0]).toContain("unknown verb: nope")
      const protoVerb = yield* run("mcp", "--verbs", "constructor")
      expect(protoVerb.exit._tag).toBe("Failure")
      // Empty --svg "" and --png "" fail instead of exiting 0 without writing.
      const flow = yield* put("empty-flag.txt", "flowchart\na\nb\na -> b\n")
      expect((yield* run("draw", flow, "--svg", "")).exit._tag).toBe("Failure")
      expect((yield* run("draw", flow, "--png", "")).exit._tag).toBe("Failure")
      // beside preserves dotfiles and never overwrites a .png input.
      const dot = yield* put(".diagram", "flowchart\na\nb\na -> b\n")
      const dotDraw = yield* run("draw", dot)
      expect([dotDraw.exit._tag, (yield* answer(dotDraw.printed)).wrote]).toEqual(["Success", at(".diagram.png")])
      const pngIn = yield* put("source.png", "flowchart\na\nb\na -> b\n")
      const pngDraw = yield* run("draw", pngIn)
      expect([pngDraw.exit._tag, (yield* answer(pngDraw.printed)).wrote]).toEqual(["Success", at("source.out.png")])
      expect(yield* fs.readFileString(pngIn)).toBe("flowchart\na\nb\na -> b\n")
      // Numeric filenames (e.g. `123`, `2026-12-06`) passed to non-number-array JSON flags read as files.
      const numOps = yield* put("123", yield* toJson([{ op: "remove", path: "/edges/a->b" }]))
      const cwd = process.cwd()
      process.chdir(dir)
      try {
        const editedNum = yield* run("edit", flow, "--ops", "123")
        expect([editedNum.exit._tag, (yield* answer(editedNum.printed)).changes]).toEqual([
          "Success",
          "removed edges/a->b"
        ])
        expect(numOps).toContain("123")
        yield* put("2026-12-06", yield* toJson({ light: { text: "#654321" } }))
        const dateLook = yield* run("draw", flow, "--as", "svg", "--look", "2026-12-06")
        expect([dateLook.exit._tag, (yield* answer(dateLook.printed)).svg]).toEqual([
          "Success",
          expect.stringContaining("#654321")
        ])
      } finally {
        process.chdir(cwd)
      }
      // edit --write honors --reply instead of hijacking it to json.
      const replyFile = yield* put("reply.txt", "flowchart\na \"A\"\nb \"B\"\na -> b\n")
      const noneReply = yield* run("edit", replyFile, "--lines", "c \"C\"", "--write", "--reply", "none")
      expect(noneReply.exit._tag).toBe("Success")
      expect((yield* answer(noneReply.printed)).diagram).toBeUndefined()
      expect(yield* fs.readFileString(replyFile)).toContain("c \"C\"")
      const linesReply = yield* run("edit", replyFile, "--lines", "d \"D\"", "--write")
      expect(typeof (yield* answer(linesReply.printed)).diagram).toBe("string")
      // Leading # comments in line-form files keep form: "lines" on edit --write.
      const commented = yield* put("commented.txt", "# leading comment\nflowchart\na \"A\"\nb \"B\"\na -> b\n")
      expect((yield* run("edit", commented, "--lines", "c \"C\"", "--write")).exit._tag).toBe("Success")
      expect(yield* fs.readFileString(commented)).toMatch(/^flowchart\n[\s\S]*c "C"\n/)
      // S12: --skill "" fails cleanly (never writes /SKILL.md); traversal diagram name rejected.
      const emptySkill = yield* run("types", "--skill", "")
      expect(emptySkill.exit._tag).toBe("Failure")
      expect(emptySkill.said[0]).toContain("--skill")
      const evil = Diagram.make(Toy.Model, { ...Toy.options, name: "../escape" })
      const evilSkill = yield* run("types", "--skill", at("skill-out")).pipe(Effect.provide(Diagram.register([evil])))
      expect(evilSkill.exit._tag).toBe("Failure")
      expect(evilSkill.said[0]).toContain("unsafe diagram name")
    }))

  it.effect("draw --look fails a look that doesn't decode: one line naming its file and the Schema's message", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("cli-")
      const flow = yield* put("look.txt", "flowchart\na \"Start\"\nb \"End\"\na -> b\n")
      // A field no look has was dropped without a word, and the look's own colours drawn.
      const look = yield* put("look.json", yield* toJson({ palette: 3 }))
      const failed = yield* run("draw", flow, "--as", "svg", "--look", look)
      expect([failed.exit._tag, failed.printed, failed.said]).toEqual(["Failure", "", [
        `effect-diagram: ${look}: Expected no excess property; at ["palette"]`
      ]])
      const inline = yield* run("draw", flow, "--as", "svg", "--look", yield* toJson({ light: { accent: 3 } }))
      expect(inline.said).toEqual([`effect-diagram: --look: Expected string; at ["light"]["accent"]`])
      const fine = yield* put("fine.json", yield* toJson({ light: { text: "#123456" } }))
      const drawn = yield* run("draw", flow, "--as", "svg", "--look", fine)
      expect([drawn.exit._tag, (yield* answer(drawn.printed)).svg]).toEqual([
        "Success",
        expect.stringContaining("#123456")
      ])
    }))

  it.effect("moves lists a part's moves; its part is a flag the command requires, as the Schema does", () =>
    Effect.gen(function*() {
      const { put } = yield* folder("cli-")
      const flow = yield* put(
        "branch.txt",
        "flowchart\na \"Start\"\nb \"Mid\"\nc \"Other\"\nd \"End\"\na -> b\na -> c\nb -> d\nc -> d\n"
      )
      const { exit, printed } = yield* run("moves", flow, "--part", "b")
      expect(exit._tag).toBe("Success")
      expect(yield* answer(printed)).toEqual({
        problems: [],
        choices: [{
          key: expect.any(globalThis.String),
          label: "Move Mid after Other",
          patch: [expect.objectContaining({ path: "/layout" })]
        }]
      })
      // An invalid invocation is one line too, with the help to read.
      const partless = yield* run("moves", flow)
      expect([partless.exit._tag, partless.printed, partless.said]).toEqual(["Failure", "", [
        "effect-diagram: Missing required flag: --part (see effect-diagram moves --help)"
      ]])
      const flags = (yield* helpOf("moves"))?.flags ?? []
      expect(Option.getOrUndefined(Array.findFirst(flags, (f) => f.name === "part"))?.required).toBe(true)
    }))

  it.effect("flags of JSON take a file or inline JSON; numbers may be listed", () =>
    Effect.gen(function*() {
      const { at, put } = yield* folder("cli-")
      const flow = yield* put("ops.txt", "flowchart\na\nb\na -> b\n")
      const ops = yield* put("ops.json", yield* toJson([{ op: "remove", path: "/edges/a->b" }]))
      expect((yield* answer((yield* run("edit", flow, "--ops", ops)).printed)).changes).toBe("removed edges/a->b")
      const inline = yield* run(
        "edit",
        flow,
        "--ops",
        "[{\"op\":\"remove\",\"path\":\"/nodes/b\"},{\"op\":\"remove\",\"path\":\"/edges/a->b\"}]"
      )
      expect((yield* answer(inline.printed)).ok).toBe(true)
      const sheet = yield* run("draw", flow, "--widths", "500,200", "--png", at("sheet.png"))
      expect(sheet.exit._tag).toBe("Success")
      expect((yield* answer((yield* run("guide", "--type", "flowchart")).printed)).schema.dialect).toBe("draft-2020-12")
    }))
})
