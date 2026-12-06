/** Cli: each verb's subcommand is its Schema (the help read off the AST is the JSON Schema MCP serves), and runs. */
import { expect, it, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Cli from "effect-diagram/Cli"
import * as Diagram from "effect-diagram/Diagram"
import * as Png from "effect-diagram/Png"
import { mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import * as CliOutput from "effect/cli/CliOutput"
import * as Command from "effect/cli/Command"
import type * as HelpDoc from "effect/cli/HelpDoc"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Stdio from "effect/Stdio"
import * as Terminal from "effect/Terminal"
import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { files, host, isPng } from "./host.ts"
import * as Toy from "./toy.ts"

const terminal = Terminal.make({
  columns: Effect.succeed(100),
  rows: Effect.succeed(40),
  size: Effect.die("unused"),
  readInput: Effect.die("unused"),
  readLine: Effect.die("unused"),
  display: () => Effect.void
})
const environment = Layer.mergeAll(
  files,
  Path.layer,
  Stdio.layerTest({}),
  Layer.succeed(Terminal.Terminal, terminal),
  Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, ChildProcessSpawner.make(() => Effect.die("unused")))
)

/** Runs the command, and what it printed: the answer, and the lines on stderr. */
const run = (...argv: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const [printed, said, help]: [Array<string>, Array<string>, Array<HelpDoc.HelpDoc>] = [[], [], []]
    const console = {
      ...globalThis.console,
      log: (...args: ReadonlyArray<unknown>) => printed.push(args.join(" ")),
      error: (...args: ReadonlyArray<unknown>) => said.push(args.join(" "))
    }
    const presenter = {
      present: (e: CliOutput.Presenter.Event) => Effect.sync(() => e._tag === "Help" && help.push(e.helpDoc))
    }
    const exit = yield* Command.runWith(Cli.command, { version: "0" })(argv).pipe(
      Effect.provideService(Console.Console, console),
      Effect.provide(CliOutput.layerPresenter(presenter)),
      Effect.exit
    )
    return { exit, printed: printed.join("\n"), said, help: help[0] }
  })

const PARAMS = {
  guide: Agent.GuideParams,
  check: Agent.CheckParams,
  draw: Agent.DrawParams,
  edit: Agent.EditParams,
  diff: Agent.DiffParams,
  moves: Agent.MovesParams
}
const OWN = ["type", "fix", "png", "svg", "write"]
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-"))
const at = (name: string, text?: string) => {
  const file = path.join(dir, name)
  if (text !== undefined) fs.writeFileSync(file, text)
  return file
}

layer(Layer.merge(host, environment))("Cli", (it) => {
  it.effect("help: a verb's diagrams are arguments, its other fields flags described as its JSON Schema", () =>
    Effect.gen(function*() {
      for (const [verb, params] of Object.entries(PARAMS)) {
        const { help } = yield* run(verb, "--help")
        const schema = Schema.toJsonSchemaDocument(params).schema
        type Property = {
          readonly description?: string
          readonly anyOf?: ReadonlyArray<{ readonly enum?: Array<string> }>
        }
        const properties: Record<string, Property> = Object(schema)["properties"] ?? {}
        const inputs = Object.entries(params.fields).filter(([, f]) => f === Agent.Input).map(([k]) => k)
        expect((help?.args ?? []).map((a) => a.name)).toEqual(inputs)
        // `--type` is the CLI's own where a verb reads diagrams; guide's `type` is its Schema's.
        const own = inputs.length === 0 ? OWN.filter((n) => n !== "type") : OWN
        const flags = (help?.flags ?? []).filter((f) => !own.includes(f.name))
        expect(flags.map((f) => f.name).sort()).toEqual(
          Object.keys(properties).filter((k) => !inputs.includes(k)).sort()
        )
        for (const flag of flags) {
          // A choice's help lists its choices after the description; the JSON Schema has them as an enum.
          const choices = properties[flag.name]?.anyOf?.find((a) => a.enum !== undefined)?.enum
          const described = properties[flag.name]?.description
          const listed = choices === undefined ? described : `${described} (choices: ${choices.join(", ")})`
          expect([verb, flag.name, Option.getOrUndefined(flag.description)]).toEqual([verb, flag.name, listed])
          expect(flag.type).toBe(choices !== undefined ? "choice" : flag.type)
        }
      }
    }))

  it.effect("draw writes the PNG to --png's file, else beside the diagram, and prints the rest with its path", () =>
    Effect.gen(function*() {
      const flow = at("flow.txt", "flowchart\na \"Start\"\nb \"End\"\na -> b\n")
      const { exit, printed } = yield* run("draw", flow, "--png", at("flow.png"), "--width", "300")
      expect(exit._tag).toBe("Success")
      expect(isPng(fs.readFileSync(at("flow.png")))).toBe(true)
      expect(JSON.parse(printed)).toEqual({
        _tag: "Png",
        problems: [],
        words: expect.stringMatching(/^A flowchart/),
        ref: expect.any(String),
        wrote: at("flow.png")
      })
      // With no --png or --svg, the PNG goes beside the diagram: a.mmd to a.png.
      const plain = yield* run("draw", at("beside.mmd", "flowchart LR\n  A --> B\n"))
      expect([plain.exit._tag, JSON.parse(plain.printed).wrote]).toEqual(["Success", at("beside.png")])
      expect(isPng(fs.readFileSync(at("beside.png")))).toBe(true)
      expect(fs.existsSync(at("beside.txt.png"))).toBe(false)
      // Without a rasterizer (no resvg on this host) the PNG is a warning in the answer, and the command exits 1.
      const none = Png.Rasterizer.of({ rasterize: () => Effect.fail(new Png.PngError({ reason: "no resvg here" })) })
      const failed = yield* run("draw", flow, "--png", at("none.png")).pipe(Effect.provideService(Png.Rasterizer, none))
      expect(failed.exit._tag).toBe("Failure")
      expect(fs.existsSync(at("none.png"))).toBe(false)
      expect(JSON.parse(failed.printed).problems).toEqual([
        expect.objectContaining({ message: "no PNG: no resvg here" })
      ])
    }))

  it.effect("check exits 1 on errors with one line on stderr, and takes a bare model's type from its fit", () =>
    Effect.gen(function*() {
      const bare = at("bare.json", JSON.stringify({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] }))
      const failed = yield* run("check", bare)
      expect(failed.exit._tag).toBe("Failure")
      expect(JSON.parse(failed.printed)).toMatchObject({ ok: false, type: "flowchart" })
      expect(failed.said).toEqual([
        `effect-diagram: ${bare}: 1 error, the first dangling-ref at /edges/a->zz/to: to names zz, which is no part of nodes or groups`
      ])
    }))

  it.effect("check --fix applies each problem's fix and writes the file back in its form; salvage's removals never", () =>
    Effect.gen(function*() {
      // The docs' flowchart: the edge to chek is retargeted to check, as its fix says, not removed as salvage does.
      const input = {
        nodes: [{ id: "write", label: "Write" }, { id: "check", label: "Check" }],
        edges: [{ from: "write", to: "chek" }]
      }
      const json = at("chek.json", JSON.stringify(input))
      const fixed = yield* run("check", json, "--fix")
      expect([fixed.exit._tag, JSON.parse(fixed.printed).problems, JSON.parse(fixed.printed).wrote]).toEqual([
        "Success",
        [],
        json
      ])
      expect(JSON.parse(fs.readFileSync(json, "utf8"))).toEqual({ ...input, edges: [{ from: "write", to: "check" }] })
      const lines = at("chek.txt", "flowchart\nwrite \"Write\"\ncheck \"Check\"\nwrite -> chek\n")
      expect((yield* run("check", lines, "--fix")).exit._tag).toBe("Success")
      expect(fs.readFileSync(lines, "utf8")).toBe("flowchart\nwrite \"Write\"\ncheck \"Check\"\nwrite -> check\n")
      // A far name is a guess, not a fix: the edge stays in the file, and its error is what is left.
      const text = JSON.stringify({ ...input, edges: [{ from: "write", to: "qqqqqqqqqqqq" }] })
      const far = at("far.json", text)
      const guessed = yield* run("check", far, "--fix")
      expect([guessed.exit._tag, JSON.parse(guessed.printed).wrote, guessed.said]).toEqual(["Failure", undefined, [
        `effect-diagram: ${far}: 1 error, the first dangling-ref at /edges/write->qqqqqqqqqqqq/to: to names qqqqqqqqqqqq, which is no part of nodes or groups`
      ]])
      expect(fs.readFileSync(far, "utf8")).toBe(text)
      // No node to retarget to: the edge stays in the file, untouched, and its errors are what is left.
      const lone = at("lone.json", JSON.stringify({ nodes: [], edges: [{ from: "a", to: "b" }] }))
      const left = yield* run("check", lone, "--type", "flowchart", "--fix")
      expect(left.exit._tag).toBe("Failure")
      expect(JSON.parse(left.printed)).toMatchObject({
        ok: false,
        problems: [{ code: "dangling-ref" }, { code: "dangling-ref" }]
      })
      expect(JSON.parse(left.printed).wrote).toBeUndefined()
      expect(fs.readFileSync(lone, "utf8")).toBe(JSON.stringify({ nodes: [], edges: [{ from: "a", to: "b" }] }))
      // A form that can't hold the fixed diagram gets nothing, never another form: quadrant's Mermaid can't quote a
      // name holding a quote, which its reader takes bare. The answer still carries the fixed diagram.
      const quoted = "quadrantChart\n  Say \"no\":::hihglight: [0.3, 0.6]\n  classDef highlight color: #ff0000\n"
      const mmd = at("quoted.mmd", quoted)
      const kept = yield* run("check", mmd, "--fix").pipe(Effect.provide(Diagram.types([quadrant])))
      expect([kept.exit._tag, kept.said]).toEqual(["Failure", [
        `effect-diagram: ${mmd}: 1 error, the first unsupported at /: not written: the file is Mermaid, which can't hold the fixed diagram: Mermaid's quadrant chart reads no "Say \\"no\\""`
      ]])
      expect(fs.readFileSync(mmd, "utf8")).toBe(quoted)
      expect(JSON.parse(kept.printed)).toMatchObject({ ok: true, diagram: expect.stringContaining("class=highlight") })
      expect(JSON.parse(kept.printed).problems).toEqual([
        expect.objectContaining({
          code: "unsupported",
          severity: "error",
          message: expect.stringContaining("not written:")
        })
      ])
      expect(JSON.parse(kept.printed).wrote).toBeUndefined()
    }))

  it.effect("edit --write keeps a Mermaid file Mermaid; a refused edit, or one Mermaid can't hold, writes nothing", () =>
    Effect.gen(function*() {
      const mmd = at("flow.mmd", "flowchart LR\n  A[Start] --> B[End]\n")
      expect((yield* run("edit", mmd, "--lines", "C \"Done\"\nB -> C", "--write")).exit._tag).toBe("Success")
      expect(fs.readFileSync(mmd, "utf8")).toMatch(/^flowchart LR\n[\s\S]*C\["Done"\][\s\S]*B --> C/)
      const before = fs.readFileSync(mmd, "utf8")
      expect((yield* run("edit", mmd, "--lines", "-A", "--write")).exit._tag).toBe("Failure")
      expect(fs.readFileSync(mmd, "utf8")).toBe(before)
      // A duplicate id between node and group is refused without touching the file.
      const grouped = "flowchart LR\n  subgraph G [Group]\n    A[Start]\n  end\n  A --> B[End]\n"
      const group = at("group.mmd", grouped)
      const ops = JSON.stringify([{ op: "add", path: "/nodes/-", value: { id: "G", label: "Also G" } }])
      expect((yield* run("edit", group, "--ops", ops, "--write")).exit._tag).toBe("Failure")
      expect(fs.readFileSync(group, "utf8")).toBe(grouped)
      // An edit the file's form can't hold is not written in another: quadrant's Mermaid can't hold a quote in a label.
      const qSrc = "quadrantChart\n  Alpha: [0.3, 0.6]\n"
      const qFile = at("quad-edit.mmd", qSrc)
      const qOps = JSON.stringify([{ op: "replace", path: "/points/Alpha/label", value: "Say \"no\"" }])
      const held = yield* run("edit", qFile, "--ops", qOps, "--write").pipe(Effect.provide(Diagram.types([quadrant])))
      expect([held.exit._tag, held.said]).toEqual(["Failure", [
        `effect-diagram: ${qFile}: 1 error, the first unsupported at /: not written: the file is Mermaid, which can't hold the edited diagram: Mermaid's quadrant chart reads no "Say \\"no\\""`
      ]])
      expect(fs.readFileSync(qFile, "utf8")).toBe(qSrc)
      expect(JSON.parse(held.printed)).toMatchObject({ ok: true, changes: "changed points/Alpha/label" })
      expect(JSON.parse(held.printed).problems).toEqual([
        expect.objectContaining({
          code: "unsupported",
          severity: "error",
          message: expect.stringContaining("not written:")
        })
      ])
      expect(JSON.parse(held.printed).wrote).toBeUndefined()
    }))

  it.effect("hardens flags, paths, comments, reply, verbs, and S12 skill path validation", () =>
    Effect.gen(function*() {
      // Unknown or prototype --verbs fails cleanly instead of silently dropping.
      const badVerbs = yield* run("mcp", "--verbs", "guide,nope")
      expect(badVerbs.exit._tag).toBe("Failure")
      expect(badVerbs.said[0]).toContain("unknown verb: nope")
      const protoVerb = yield* run("mcp", "--verbs", "constructor")
      expect(protoVerb.exit._tag).toBe("Failure")
      // Empty --svg "" and --png "" fail instead of exiting 0 without writing.
      const flow = at("empty-flag.txt", "flowchart\na\nb\na -> b\n")
      expect((yield* run("draw", flow, "--svg", "")).exit._tag).toBe("Failure")
      expect((yield* run("draw", flow, "--png", "")).exit._tag).toBe("Failure")
      // beside preserves dotfiles and never overwrites a .png input.
      const dot = at(".diagram", "flowchart\na\nb\na -> b\n")
      const dotDraw = yield* run("draw", dot)
      expect([dotDraw.exit._tag, JSON.parse(dotDraw.printed).wrote]).toEqual(["Success", at(".diagram.png")])
      const pngIn = at("source.png", "flowchart\na\nb\na -> b\n")
      const pngDraw = yield* run("draw", pngIn)
      expect([pngDraw.exit._tag, JSON.parse(pngDraw.printed).wrote]).toEqual(["Success", at("source.out.png")])
      expect(fs.readFileSync(pngIn, "utf8")).toBe("flowchart\na\nb\na -> b\n")
      // Numeric filenames (e.g. `123`, `2026-12-06`) passed to non-number-array JSON flags read as files.
      const numOps = at("123", JSON.stringify([{ op: "remove", path: "/edges/a->b" }]))
      const cwd = process.cwd()
      process.chdir(dir)
      try {
        const editedNum = yield* run("edit", flow, "--ops", "123")
        expect([editedNum.exit._tag, JSON.parse(editedNum.printed).changes]).toEqual(["Success", "removed edges/a->b"])
        expect(numOps).toContain("123")
        at("2026-12-06", JSON.stringify({ light: { text: "#654321" } }))
        const dateLook = yield* run("draw", flow, "--as", "svg", "--look", "2026-12-06")
        expect([dateLook.exit._tag, JSON.parse(dateLook.printed).svg]).toEqual([
          "Success",
          expect.stringContaining("#654321")
        ])
      } finally {
        process.chdir(cwd)
      }
      // edit --write honors --reply instead of hijacking it to json.
      const replyFile = at("reply.txt", "flowchart\na \"A\"\nb \"B\"\na -> b\n")
      const noneReply = yield* run("edit", replyFile, "--lines", "c \"C\"", "--write", "--reply", "none")
      expect(noneReply.exit._tag).toBe("Success")
      expect(JSON.parse(noneReply.printed).diagram).toBeUndefined()
      expect(fs.readFileSync(replyFile, "utf8")).toContain("c \"C\"")
      const linesReply = yield* run("edit", replyFile, "--lines", "d \"D\"", "--write")
      expect(typeof JSON.parse(linesReply.printed).diagram).toBe("string")
      // Leading # comments in line-form files keep form: "lines" on edit --write.
      const commented = at("commented.txt", "# leading comment\nflowchart\na \"A\"\nb \"B\"\na -> b\n")
      expect((yield* run("edit", commented, "--lines", "c \"C\"", "--write")).exit._tag).toBe("Success")
      expect(fs.readFileSync(commented, "utf8")).toMatch(/^flowchart\n[\s\S]*c "C"\n/)
      // S12: --skill "" fails cleanly (never writes /SKILL.md); traversal diagram name rejected.
      const emptySkill = yield* run("types", "--skill", "")
      expect(emptySkill.exit._tag).toBe("Failure")
      expect(emptySkill.said[0]).toContain("--skill")
      const evil = Diagram.make(Toy.Model, { ...Toy.options, name: "../escape" })
      const evilSkill = yield* run("types", "--skill", at("skill-out")).pipe(Effect.provide(Diagram.types([evil])))
      expect(evilSkill.exit._tag).toBe("Failure")
      expect(evilSkill.said[0]).toContain("unsafe diagram name")
    }))

  it.effect("draw --look fails a look that doesn't decode: one line naming its file and the Schema's message", () =>
    Effect.gen(function*() {
      const flow = at("look.txt", "flowchart\na \"Start\"\nb \"End\"\na -> b\n")
      // A field no look has was dropped without a word, and the look's own colours drawn.
      const look = at("look.json", JSON.stringify({ palette: 3 }))
      const failed = yield* run("draw", flow, "--as", "svg", "--look", look)
      expect([failed.exit._tag, failed.printed, failed.said]).toEqual(["Failure", "", [
        `effect-diagram: ${look}: Expected no excess property; at ["palette"]`
      ]])
      const inline = yield* run("draw", flow, "--as", "svg", "--look", JSON.stringify({ light: { accent: 3 } }))
      expect(inline.said).toEqual([`effect-diagram: --look: Expected string; at ["light"]["accent"]`])
      const fine = at("fine.json", JSON.stringify({ light: { text: "#123456" } }))
      const drawn = yield* run("draw", flow, "--as", "svg", "--look", fine)
      expect([drawn.exit._tag, JSON.parse(drawn.printed).svg]).toEqual(["Success", expect.stringContaining("#123456")])
    }))

  it.effect("moves lists a part's moves; its part is a flag the command requires, as the Schema does", () =>
    Effect.gen(function*() {
      const flow = at(
        "branch.txt",
        "flowchart\na \"Start\"\nb \"Mid\"\nc \"Other\"\nd \"End\"\na -> b\na -> c\nb -> d\nc -> d\n"
      )
      const { exit, printed } = yield* run("moves", flow, "--part", "b")
      expect(exit._tag).toBe("Success")
      expect(JSON.parse(printed)).toEqual({
        problems: [],
        choices: [{
          key: expect.any(String),
          label: "Move Mid after Other",
          patch: [expect.objectContaining({ path: "/layout" })]
        }]
      })
      expect((yield* run("moves", flow)).exit._tag).toBe("Failure")
      expect((yield* run("moves", "--help")).help?.flags.find((f) => f.name === "part")?.required).toBe(true)
    }))

  it.effect("flags of JSON take a file or inline JSON; numbers may be listed", () =>
    Effect.gen(function*() {
      const flow = at("ops.txt", "flowchart\na\nb\na -> b\n")
      const ops = at("ops.json", JSON.stringify([{ op: "remove", path: "/edges/a->b" }]))
      expect(JSON.parse((yield* run("edit", flow, "--ops", ops)).printed).changes).toBe("removed edges/a->b")
      const inline = yield* run(
        "edit",
        flow,
        "--ops",
        "[{\"op\":\"remove\",\"path\":\"/nodes/b\"},{\"op\":\"remove\",\"path\":\"/edges/a->b\"}]"
      )
      expect(JSON.parse(inline.printed).ok).toBe(true)
      const sheet = yield* run("draw", flow, "--widths", "500,200", "--png", at("sheet.png"))
      expect(sheet.exit._tag).toBe("Success")
      expect(JSON.parse((yield* run("guide", "--type", "flowchart")).printed).schema.dialect).toBe("draft-2020-12")
    }))
})

/** The bin itself, on Bun with its own files: what it prints on stdout and stderr, and its exit code. */
const bin = (...argv: ReadonlyArray<string>) => {
  const BIN = new URL("../bin/effect-diagram.ts", import.meta.url).pathname
  const r = spawnSync("bun", ["--conditions=@effect-diagram/source", BIN, ...argv], { encoding: "utf8" })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}

it("the bin: a failure is one line on stderr and exit 1, never a stack; problems are the answer on stdout", () => {
  const missing = at("missing.mmd")
  expect(bin("check", missing)).toEqual({
    status: 1,
    stdout: "",
    stderr: `effect-diagram: cannot read ${missing}: no such file or folder\n`
  })
  const bare = at("dangling.json", JSON.stringify({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "zz" }] }))
  const failed = bin("check", bare, "--type", "flowchart")
  expect([failed.status, JSON.parse(failed.stdout).ok]).toEqual([1, false])
  expect(failed.stderr).toMatch(new RegExp(`^effect-diagram: ${bare}: 1 error, the first dangling-ref at [^\n]+\n$`))
  expect(bin("check")).toEqual({
    status: 1,
    stdout: "",
    stderr: "effect-diagram: Missing required argument: diagram (see effect-diagram check --help)\n"
  })
  // `--devtools` after `--` is a positional argument, not stripped as a devtools flag.
  const afterSep = bin("check", "--", "--devtools")
  expect(afterSep.status).toBe(1)
  expect(afterSep.stderr).toContain("cannot read --devtools")
}, 30_000)
