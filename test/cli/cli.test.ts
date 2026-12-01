/**
 * The command line (`effect-diagram`): tested in-process through `Commands.run` with scoped temporary directories
 * (avoiding ~100 Bun subprocess spawns and `/tmp` leaks), keeping real Bun binary calls only for `.ts` module
 * dynamic imports and bin smoke checks.
 */
import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it, layer } from "@effect/vitest"
import { Effect, Layer, Result, Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { Format, Paint, Picture, Problem } from "effect-diagram"
import * as Commands from "effect-diagram/cli"
import { Diagrams, Handlers } from "effect-diagram/cli/mcp"
import { type FontFile, Fonts, geistFonts, png } from "effect-diagram/png"
import * as Types from "effect-diagram/types"
import { Flowchart } from "effect-diagram/types"
import { PACKAGE, runBin, runCli, withDir } from "./cliRunner.ts"

type Entry = Parameters<typeof Commands.mended>[0]

const drewIn = (out: string): ReadonlyArray<string> => out.split("\n").flatMap((line) => /^(.+): drew /.exec(line)?.slice(1) ?? [])

const TYPO = "title: Links\nnodes:\n  - id: site\n    label: Site\n  - id: bank\n    label: Bank account\nedges:\n  - from: site\n    to: bnak\n"
const FLOW = 'flowchart LR\n  shipper["Shipper"] -->|"pays $2 a label"| site["LabelsBank.com"]\n  site -.-> usps[(USPS)]\n'
const ORPHAN = "title: Links\nnodes:\n  - id: site\n    label: Site\n  - id: bank\n    label: Bank account\n  - id: other\n    label: Other\nedges:\n  - from: site\n    to: bank\n"
const LOST = TYPO.replace("to: bnak", "to: zzzzzzzz")
const SMALL = "title: Small\nnodes:\n  - id: a\n    label: A\n  - id: b\n    label: B\nedges:\n  - from: a\n    to: b\nlayout:\n  type: pinned\n  node:\n    width: 16\n    height: 16\n  at:\n    a:\n      x: 100\n      y: 60\n    b:\n      x: 260\n      y: 60\n"

describe("the command line", () => {
  it.effect("checks kace's example diagrams through the bin and finds nothing", () =>
    Effect.gen(function*() {
      const { out, code } = yield* runBin("check", "examples")
      expect(out).toContain("9 diagrams checked: 0 errors, 0 warnings")
      expect(code).toBe(0)
    }))

  it.effect("fails on an error, at its line and column, with the line and a caret under it", () =>
    withDir({ "typo.yaml": TYPO }, (dir, _, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("check", path.join(dir, "typo.yaml"))
        expect(code).toBe(1)
        expect(out).toContain("[missing-node] edges[0].to (line 9, column 5)")
        expect(out).toContain("9 |     to: bnak\n        ^")
        expect(out.trimEnd().endsWith("1 diagram checked: 1 error, 1 warning")).toBe(true)
      })))

  it.effect("warns of a box too small to press, once for each box, by the box's id and the layout's field that sizes it, and fails on it with --strict", () =>
    withDir({ "small.yaml": SMALL, "least.yaml": SMALL.replaceAll("16", "24") }, (dir, _, path) =>
      Effect.gen(function*() {
        const small = path.join(dir, "small.yaml")
        const { out, code } = yield* runCli("check", small)
        expect(code).toBe(0)
        expect(out).toContain('[target-size] nodes[0] (line 3, column 5): "a" is 16 by 16 pixels')
        expect(out).toContain('[target-size] nodes[1] (line 5, column 5): "b" is 16 by 16 pixels')
        expect(out).toContain("in `layout.sizes`, or every box in `layout.node`")
        expect(out.split("[target-size]").length - 1).toBe(2)
        expect(out.trimEnd().endsWith("1 diagram checked: 0 errors, 2 warnings")).toBe(true)
        expect((yield* runCli("check", "--strict", small)).code).toBe(1)
        expect((yield* runCli("check", path.join(dir, "least.yaml"))).out.trimEnd()).toBe("1 diagram checked: 0 errors, 0 warnings")
      })))

  it.effect("checks a flowchart and a block diagram with a loop and finds nothing, and draws each loop as a line of its own", () =>
    withDir({ "loop.mmd": "flowchart LR\n  A --> A\n  A --> B\n", "blocks.mmd": "block\n  a b\n  a --> a\n  a --> b\n" }, (dir, fs, path) =>
      Effect.gen(function*() {
        for (const [file, loop] of [["loop.mmd", "edge:A>A"], ["blocks.mmd", "edge:a>a"]] as const) {
          const { out, code } = yield* runCli("check", path.join(dir, file))
          expect([out.trimEnd(), code]).toEqual(["1 diagram checked: 0 errors, 0 warnings", 0])
          const json = path.join(dir, `${file}.json`)
          expect((yield* runCli("draw", path.join(dir, file), "-o", json)).code).toBe(0)
          const marks: ReadonlyArray<{ id: string; role: string }> = JSON.parse(yield* fs.readFileString(json)).marks
          expect(marks.filter((mark) => mark.id === loop).map((mark) => mark.role)).toEqual(["line"])
        }
      })))

  it.effect("fixes the file by each problem's change, and the fixed file checks clean", () =>
    withDir({ "typo.yaml": TYPO }, (dir, fs, path) =>
      Effect.gen(function*() {
        const file = path.join(dir, "typo.yaml")
        expect((yield* runCli("fix", file)).out).toContain("1 change made, 0 problems left")
        expect(yield* fs.readFileString(file)).toContain("to: bank")
        expect((yield* runCli("check", file)).code).toBe(0)
      })))

  it.effect("draws an SVG beside the file, and a PNG an agent can look at", () =>
    withDir({ "flow.mmd": FLOW }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, "flow.mmd"))).code).toBe(0)
        expect(yield* fs.readFileString(path.join(dir, "flow.svg"))).toMatch(/^<svg [^>]*role="img"/)
        expect((yield* runCli("draw", path.join(dir, "flow.mmd"), "-o", path.join(dir, "flow.png"))).code).toBe(0)
        const bytes = yield* fs.readFile(path.join(dir, "flow.png"))
        expect([...bytes.subarray(1, 4)].map((byte) => String.fromCharCode(byte)).join("")).toBe("PNG")
        expect(bytes.length).toBeGreaterThan(5000)
      })))

  it.effect("names a file from the working directory where it is under it, and as given where it isn't", () =>
    withDir({}, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runBin("draw", path.join(PACKAGE, "examples/labelsBank.ts"), "-o", path.join(dir, "links.svg"))
        expect(code).toBe(0)
        expect(out).toContain(`examples/labelsBank.ts#links: drew ${path.join(dir, "links.")}`)
        expect(out).not.toContain(PACKAGE)
        expect((yield* fs.readDirectory(dir)).sort()).toEqual(["links.1.svg", "links.2.svg", "links.3.svg"])
        expect((yield* runCli("describe", ".")).out).toContain("error . [not-read] : The file can't be read: EISDIR: illegal operation on a directory")
      })))

  it.effect("says the diagram in words", () =>
    withDir({ "flow.mmd": FLOW }, (dir, _, path) =>
      Effect.gen(function*() {
        const { out } = yield* runCli("describe", path.join(dir, "flow.mmd"))
        expect(out).toContain("- Shipper to LabelsBank.com: pays $2 a label.")
        expect(out).not.toContain("****")
      })))

  it.effect("reads a file in the format --format names where its extension names none, and a module by its extension alone", () =>
    withDir({ "typo.txt": TYPO }, (dir, _, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("check", path.join(dir, "typo.txt"))).out).toContain("[unknown-format]")
        const named = yield* runCli("check", "--format", "yaml", path.join(dir, "typo.txt"))
        expect(named.out).toContain("[missing-node] edges[0].to (line 9, column 5)")
        expect(named.code).toBe(1)
        expect((yield* runBin("check", "--format", "yaml", "examples/labelsBank.ts")).out).toContain("3 diagrams checked: 0 errors, 0 warnings")
      })))

  it.effect("refuses a module that throws as it's imported, in the error's words, and checks the folder's other files", () =>
    withDir({ "bad.ts": 'throw new Error("broken on purpose")\n', "flow.mmd": FLOW }, (dir) =>
      Effect.gen(function*() {
        const { out, code } = yield* runBin("check", dir)
        expect(out).toContain("[not-imported] : The module can't be imported: broken on purpose.")
        expect(out.trimEnd().endsWith("1 diagram checked: 1 error, 0 warnings")).toBe(true)
        expect(code).toBe(1)
      })))

  it.effect("checks a folder's data files as it checks its Mermaid, so a folder of broken YAML fails", () =>
    withDir({ "typo.yaml": TYPO, "flow.mmd": FLOW }, (dir) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("check", dir)
        expect(out).toContain("[missing-node] edges[0].to (line 9, column 5)")
        expect(out.trimEnd().endsWith("2 diagrams checked: 1 error, 1 warning")).toBe(true)
        expect(code).toBe(1)
      })))

  it.effect("names what it can't read, and fails", () =>
    withDir({ "notes.txt": "hello" }, (dir, _, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("check", path.join(dir, "notes.txt"))
        expect(out).toContain("[unknown-format]")
        expect(code).toBe(1)
      })))

  it.effect("passes a warning, and fails on one when told to be strict", () =>
    withDir({ "orphan.yaml": ORPHAN }, (dir, _, path) =>
      Effect.gen(function*() {
        const file = path.join(dir, "orphan.yaml")
        const plain = yield* runCli("check", file)
        expect([plain.out.includes("1 diagram checked: 0 errors, 1 warning"), plain.code]).toEqual([true, 0])
        const strict = yield* runCli("check", "--strict", file)
        expect([strict.out.includes("1 diagram checked: 0 errors, 1 warning"), strict.code]).toEqual([true, 1])
      })))

  it.effect.each([
    ["draw", ["-o", "out.svg"]],
    ["describe", ["-o", "out.md"]],
    ["fix", []]
  ] as const)("%s says why it can't read a file, fails, and writes nothing", ([command, flags]) =>
    withDir({ "notes.txt": "hello" }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli(command, path.join(dir, "notes.txt"), ...flags.map((flag) => (flag.startsWith("-") ? flag : path.join(dir, flag))))
        expect(out).toContain("[unknown-format]")
        expect(out).not.toContain("holds no diagram")
        expect(code).toBe(1)
        expect(yield* fs.readDirectory(dir)).toEqual(["notes.txt"])
        expect(yield* fs.readFileString(path.join(dir, "notes.txt"))).toBe("hello")
      })))

  it.effect("says a file with no diagram in it holds none, and fails", () =>
    withDir({ "notes.md": "# Notes\n\nNo diagram here.\n" }, (dir, _, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("describe", path.join(dir, "notes.md"))
        expect(out).toContain("notes.md: holds no diagram")
        expect(code).toBe(1)
      })))

  it.effect.each([
    ["a Markdown file", "notes.md", `# Notes\n\n\`\`\`mermaid\n${FLOW}\`\`\`\n`, "fix writes back one diagram in a text format", false],
    ["a module", "links.ts", `export const links = ${JSON.stringify({ title: "Links", nodes: [{ id: "site", label: "Site" }, { id: "bank", label: "Bank" }], edges: [{ from: "site", to: "bank" }] })}\n`, "a module's diagrams are fixed in the editor", true]
  ] as const)("fix leaves %s as it was, says where its diagrams are fixed, and fails", ([, name, text, says, bin]) =>
    withDir({ [name]: text }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = bin ? yield* runBin("fix", path.join(dir, name)) : yield* runCli("fix", path.join(dir, name))
        expect(out).toContain(says)
        expect(code).toBe(1)
        expect(yield* fs.readFileString(path.join(dir, name))).toBe(text)
      })))

  it.effect("fix passes where a warning is all that is left", () =>
    withDir({ "orphan.yaml": ORPHAN }, (dir, _, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("fix", path.join(dir, "orphan.yaml"))
        expect(out).toContain("[orphan-node]")
        expect(out).toContain("0 changes made, 1 problem left")
        expect(code).toBe(0)
      })))

  it.effect("fix fails where an error is left, and shows it", () =>
    withDir({ "lost.yaml": LOST }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("fix", path.join(dir, "lost.yaml"))
        expect(out).toContain("[missing-node]")
        expect(out).toContain("0 changes made, 2 problems left")
        expect(code).toBe(1)
        expect(yield* fs.readFileString(path.join(dir, "lost.yaml"))).toBe(LOST)
      })))

  it.effect.each([
    ["draw", ["-o", "out.svg"]],
    ["sheet", ["-o", "out.svg"]],
    ["diff", ["typo.yaml", "-o", "out.svg"]],
    ["choices", ["node:site"]]
  ] as const)("%s shows a diagram's error, as the server's answer does, draws nothing and fails", ([command, rest]) =>
    withDir({ "typo.yaml": TYPO }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli(command, path.join(dir, "typo.yaml"), ...rest.map((arg) => (arg.includes(".") ? path.join(dir, arg) : arg)))
        expect(out).toContain("[missing-node] edges[0].to (line 9, column 5)")
        expect(code).toBe(1)
        expect(yield* fs.readDirectory(dir)).toEqual(["typo.yaml"])
      })))

  it.effect("draw shows a warning the check finds, as the server's answer does, and draws", () =>
    withDir({ "orphan.yaml": ORPHAN }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("draw", path.join(dir, "orphan.yaml"), "-o", path.join(dir, "orphan.svg"))
        expect(out).toMatch(/^warning \S+orphan\.yaml \[orphan-node\]/m)
        expect(code).toBe(0)
        expect((yield* fs.readDirectory(dir)).sort()).toEqual(["orphan.svg", "orphan.yaml"])
      })))
})

const WALK = "title: A walk\nnodes:\n  - id: a\n    label: A\n  - id: b\n    label: B\n  - id: c\n    label: C\nedges:\n  - from: a\n    to: b\n  - from: b\n    to: c\nsteps:\n  - nodes:\n      - a\n    note: A starts it.\n  - nodes:\n      - b\n      - c\n    note: B hands it to C.\n"
const GROUPED = WALK.replace("  - id: b\n    label: B\n", "  - id: b\n    label: B\n    group: pair\n").replace("  - id: c\n    label: C\n", "  - id: c\n    label: C\n    group: pair\n").replace("edges:", "groups:\n  - id: pair\n    label: The pair\nedges:")
const FOLDED = "title: A fold\nnodes:\n  - id: a\n    label: A\n  - id: b\n    label: B\n    group: fold\n  - id: d\n    label: D\n    group: fold\n  - id: c\n    label: C\ngroups:\n  - id: fold\n    label: The fold\n    collapsed: true\nedges:\n  - from: b\n    to: d\n  - from: a\n    to: b\n  - from: b\n    to: c\n"
const PIE = 'pie title Pets\n  "Dogs" : 386\n  "Cats" : 85\n'
const LANES = "swimlane-beta LR\n  subgraph Customer\n    Browse[Browse]\n    Pay[Pay]\n  end\n  Browse --> Pay\n"

const opacities = (svg: string): Readonly<Record<string, number>> =>
  Object.fromEntries([...svg.matchAll(/<g [^>]*data-mark="ed-([^"]+)"[^>]*>/g)].map((match) => [(match[1] ?? "").replaceAll("&gt;", ">"), Number(/ opacity="([\d.]+)"/.exec(match[0])?.[1] ?? 1)]))

const unlit = (svg: string | undefined, pinned: string): string | undefined =>
  svg
    ?.replaceAll(/ opacity="[\d.]+"/g, "")
    .split(/(?=<g class="ed-m )/)
    .map((mark) => (mark.includes(`data-mark="ed-${pinned}"`) ? mark.replace(`stroke="${Paint.tone("fg")}"`, `stroke="${Paint.tone("line")}"`) : mark))
    .join("")

describe("a step and a pin, drawn", () => {
  it.effect("fades what the board fades at the step given, counted from 1", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "--step", "2", "-o", path.join(dir, "walk.svg"))).code).toBe(0)
        expect(opacities(yield* fs.readFileString(path.join(dir, "walk.svg")))).toEqual({
          "edge:a>b": 0.2,
          "edge:a>b:arrow:0": 0.2,
          "edge:b>c": 1,
          "edge:b>c:arrow:0": 1,
          "node:a": 0.55,
          "node:a:label": 0.55,
          "node:b": 1,
          "node:b:label": 1,
          "node:c": 1,
          "node:c:label": 1
        })
      })))

  it.effect("walks a diagram's steps as one SVG that is its last step's with the walk's rules taken out", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "--walk", "-o", path.join(dir, "walked.svg"))).code).toBe(0)
        yield* runCli("draw", path.join(dir, "walk.yaml"), "--step", "2", "-o", path.join(dir, "last.svg"))
        const walked = yield* fs.readFileString(path.join(dir, "walked.svg"))
        expect(walked).toMatch(/\[data-mark="ed-node:a"\][^{]*\{animation:ed-walk-[a-z0-9]+-\d+ 2800ms /)
        expect(walked.replace(/ ed-walk-[a-z0-9]+(?=")/, "").replace(/<style>@keyframes[^<]*<\/style><\/svg>$/, "</svg>")).toBe(yield* fs.readFileString(path.join(dir, "last.svg")))
      })))

  it.effect.each([
    ["a flowchart with no steps", "flow.mmd", "flowchart LR\n  a --> b\n"],
    ["a pie, whose type gives none", "pie.mmd", PIE],
    ["a swimlane with none", "lanes.mmd", LANES]
  ] as const)("walks %s as it's drawn, by the one rule for every type", ([, name, text]) =>
    withDir({ [name]: text }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, name), "--walk", "-o", path.join(dir, "walked.svg"))).code).toBe(0)
        yield* runCli("draw", path.join(dir, name), "-o", path.join(dir, "still.svg"))
        expect(yield* fs.readFileString(path.join(dir, "walked.svg"))).toBe(yield* fs.readFileString(path.join(dir, "still.svg")))
      })))

  it.effect("walks the drawing at the room given, whose last step is draw --step's there", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "--walk", "--room", "120", "-o", path.join(dir, "walked.svg"))).code).toBe(0)
        yield* runCli("draw", path.join(dir, "walk.yaml"), "--step", "2", "--room", "120", "-o", path.join(dir, "last.svg"))
        yield* runCli("draw", path.join(dir, "walk.yaml"), "--step", "2", "-o", path.join(dir, "roomy.svg"))
        const still = (yield* fs.readFileString(path.join(dir, "walked.svg"))).replace(/ ed-walk-[a-z0-9]+(?=")/, "").replace(/<style>@keyframes[^<]*<\/style><\/svg>$/, "</svg>")
        const last = yield* fs.readFileString(path.join(dir, "last.svg"))
        expect(last).not.toBe(yield* fs.readFileString(path.join(dir, "roomy.svg")))
        expect(still).toBe(last)
      })))

  it.effect("fades what has no tie to the node or line pinned, including inside a collapsed group", () =>
    withDir({ "walk.yaml": WALK, "fold.yaml": FOLDED }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "--pin", "node:c", "-o", path.join(dir, "n.svg"))).code).toBe(0)
        expect(opacities(yield* fs.readFileString(path.join(dir, "n.svg")))).toMatchObject({ "node:c": 1, "node:b": 1, "edge:b>c": 1, "node:a": 0.2, "edge:a>b": 0.2 })

        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "--pin", "edge:b>c:arrow:0", "-o", path.join(dir, "e.svg"))).code).toBe(0)
        expect(opacities(yield* fs.readFileString(path.join(dir, "e.svg")))).toMatchObject({ "edge:b>c": 1, "node:b": 1, "node:c": 1, "edge:a>b": 0.2, "node:a": 0.2 })

        expect((yield* runCli("draw", path.join(dir, "fold.yaml"), "--pin", "node:c", "-o", path.join(dir, "fn.svg"))).code).toBe(0)
        expect((yield* runCli("draw", path.join(dir, "fold.yaml"), "--pin", "edge:fold>c", "-o", path.join(dir, "fe.svg"))).code).toBe(0)
        expect(opacities(yield* fs.readFileString(path.join(dir, "fn.svg")))).toMatchObject({ "node:c": 1, "node:fold": 1, "edge:fold>c": 1, "node:a": 0.2, "edge:a>fold": 0.2 })
        expect(opacities(yield* fs.readFileString(path.join(dir, "fe.svg")))).toMatchObject({ "edge:fold>c": 1, "node:fold": 1, "node:c": 1, "node:a": 0.2, "edge:a>fold": 0.2 })
      })))

  it.effect("writes the drawing it writes with nothing lit, but for each mark's opacity and the tint of the part pinned", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        yield* runCli("draw", path.join(dir, "walk.yaml"), "-o", path.join(dir, "plain.svg"))
        yield* runCli("draw", path.join(dir, "walk.yaml"), "--step", "1", "--pin", "node:b", "-o", path.join(dir, "lit.svg"))
        const plain = yield* fs.readFileString(path.join(dir, "plain.svg"))
        const lit = yield* fs.readFileString(path.join(dir, "lit.svg"))
        expect(lit).not.toBe(plain)
        expect(unlit(lit, "node:b")).toBe(plain)
        expect(unlit(lit, "node:a")).not.toBe(plain)
        expect(plain).toContain("<desc")
      })))

  it.effect("lights a flowchart drawn to its room in that drawing, as narrow as without the pin", () =>
    withDir({ "chain.mmd": `flowchart LR\n${Array.from({ length: 9 }, (_, index) => `  n${index}[Step ${index}] --> n${index + 1}[Step ${index + 1}]`).join("\n")}\n` }, (dir, fs, path) =>
      Effect.gen(function*() {
        yield* runCli("draw", path.join(dir, "chain.mmd"), "--room", "390", "-o", path.join(dir, "plain.svg"))
        yield* runCli("draw", path.join(dir, "chain.mmd"), "--room", "390", "--pin", "node:n3", "-o", path.join(dir, "lit.svg"))
        const plain = yield* fs.readFileString(path.join(dir, "plain.svg"))
        const lit = yield* fs.readFileString(path.join(dir, "lit.svg"))
        expect(Number(/^<svg [^>]*? width="([^"]+)"/.exec(plain)?.[1])).toBeLessThanOrEqual(390 + 16)
        expect(lit).not.toBe(plain)
        expect(unlit(lit, "node:n3")).toBe(plain)
      })))

  it.effect("draws a flowchart in a phone's room on its rail, and respects WxH room dimensions", () =>
    withDir({
      "chain.mmd": "flowchart LR\n  a[Write the label] --> b[Weigh the box] --> c[Pay the postage] --> d[Print the label]\n  d --> e[Drop it off]\n",
      "fan.mmd": "flowchart TD\n  a --> b & c & d & e & f & g\n"
    }, (dir, fs, path) =>
      Effect.gen(function*() {
        const roles = (room: string) =>
          Effect.gen(function*() {
            yield* runCli("draw", path.join(dir, "chain.mmd"), "--room", room, "-o", path.join(dir, "chain.json"))
            const { marks } = JSON.parse(yield* fs.readFileString(path.join(dir, "chain.json"))) as { marks: ReadonlyArray<{ role: string }> }
            return [...new Set(marks.map((mark) => mark.role))].sort()
          })
        expect(yield* roles("390")).toEqual(expect.arrayContaining(["rail", "stop"]))
        expect(yield* roles("900")).not.toContain("rail")

        const sizeAt = (room: string) =>
          Effect.gen(function*() {
            yield* runCli("draw", path.join(dir, "fan.mmd"), "--room", room, "-o", path.join(dir, "fan.json"))
            const { width, height } = JSON.parse(yield* fs.readFileString(path.join(dir, "fan.json"))) as { width: number; height: number }
            return { width, height }
          })
        expect((yield* sizeAt("400")).height).toBeGreaterThan(250)
        const low = yield* sizeAt("400x250")
        expect(low.width).toBeLessThanOrEqual(400)
        expect(low.height).toBeLessThanOrEqual(250)
        expect(yield* sizeAt("300x300")).toEqual(yield* sizeAt("300"))
        const bad = yield* runCli("draw", path.join(dir, "fan.mmd"), "--room", "400 by 250")
        expect([bad.code !== 0, bad.out]).toEqual([true, expect.stringContaining("1920x1080")])
      })))

  it.effect("pins marks in any type (pie slices, flowchart group frames)", () =>
    withDir({ "pie.mmd": PIE, "walk.yaml": GROUPED }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, "pie.mmd"), "--pin", "slice:Dogs", "-o", path.join(dir, "pie.svg"))).code).toBe(0)
        expect(opacities(yield* fs.readFileString(path.join(dir, "pie.svg")))).toEqual({
          title: 0.2,
          "slice:Dogs": 1,
          "slice:Cats": 0.2,
          "share:Dogs": 1,
          "share:Cats": 0.2,
          "legend:Dogs:swatch": 1,
          "legend:Dogs": 1,
          "legend:Cats:swatch": 0.2,
          "legend:Cats": 0.2
        })
        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "--pin", "frame:pair", "-o", path.join(dir, "walk.svg"))).code).toBe(0)
        expect(opacities(yield* fs.readFileString(path.join(dir, "walk.svg")))).toMatchObject({ "frame:pair": 1, "frame:pair:label": 1, "node:a": 0.2, "node:b": 0.2, "edge:b>c": 0.2 })
      })))

  it.effect.each([
    ["a step the diagram doesn't have", "walk.yaml", WALK, ["--step", "3"], "[no-step]", "The diagram has 2 steps, and none is step 3"],
    ["a step counted from 0", "walk.yaml", WALK, ["--step", "0"], "[no-step]", "The diagram has 2 steps, and none is step 0"],
    ["a step of a flowchart with no steps", "flow.mmd", "flowchart LR\n  a --> b\n", ["--step", "1"], "[no-step]", "The diagram has no steps, and none is step 1"],
    ["a step of a type that has no steps", "pie.mmd", PIE, ["--step", "1"], "[no-step]", "The diagram has no steps, and none is step 1"],
    ["a step of a swimlane with none", "lanes.mmd", LANES, ["--step", "1"], "[no-step]", "The diagram has no steps, and none is step 1"],
    ["a pin no mark has", "walk.yaml", WALK, ["--pin", "node:z"], "[no-mark]", 'No mark has the id "node:z"'],
    ["a pin a letter off a mark's id", "walk.yaml", WALK, ["--pin", "node:bb"], "[no-mark]", 'Pin "node:b"']
  ] as const)("fails on %s, says why, and writes nothing", ([, name, text, flags, code, says]) =>
    withDir({ [name]: text }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code: exit } = yield* runCli("draw", path.join(dir, name), ...flags, "-o", path.join(dir, "out.svg"))
        expect([exit, out]).toEqual([1, expect.stringContaining(code)])
        expect(out).toContain(says)
        expect(yield* fs.readDirectory(dir)).toEqual([name])
      })))
})

describe("a part drawn alone", () => {
  const rootOf = (svg: string) => /^<svg [^>]*?viewBox="([^"]+)" width="([^"]+)" height="([^"]+)"/.exec(svg)?.slice(1)

  it.effect("cuts the drawing to the box around the marks named and their parts, 16 pixels out and padded by 8", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        const listing = (flags: ReadonlyArray<string>) =>
          Effect.gen(function*() {
            expect((yield* runCli("draw", path.join(dir, "walk.yaml"), ...flags, "-o", path.join(dir, "walk.json"))).code).toBe(0)
            return JSON.parse(yield* fs.readFileString(path.join(dir, "walk.json"))) as {
              width: number
              view?: { x: number; y: number; width: number; height: number }
              marks: ReadonlyArray<{ id: string; box: { x: number; y: number; width: number; height: number } }>
            }
          })
        const whole = yield* listing([])
        const node = whole.marks.find((mark) => mark.id === "node:b")?.box
        expect(node).toBeDefined()
        const cut = yield* listing(["--around", "node:b"])
        expect(cut.view).toEqual({ x: node!.x - 16, y: node!.y - 16, width: node!.width + 32, height: node!.height + 32 })
        expect(cut.width).toBe(whole.width)
        expect(cut.marks.map((mark) => mark.id)).toContain("node:b:label")
        expect(cut.marks.length).toBeLessThan(whole.marks.length)
        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "--around", "node:b", "-o", path.join(dir, "walk.svg"))).code).toBe(0)
        const view = cut.view!
        expect(rootOf(yield* fs.readFileString(path.join(dir, "walk.svg")))).toEqual([`${view.x} ${view.y} ${view.width + 16} ${view.height + 16}`, `${view.width + 16}`, `${view.height + 16}`])
      })))

  it.effect("fails on a mark no mark has, names the closest, and writes nothing", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("draw", path.join(dir, "walk.yaml"), "--around", "node:b", "--around", "node:bb", "-o", path.join(dir, "out.svg"))
        expect(code).toBe(1)
        expect(out).toContain('[no-mark] : No mark has the id "node:bb"')
        expect(out).toContain('Name "node:b"')
        expect(yield* fs.readDirectory(dir)).toEqual(["walk.yaml"])
      })))
})

describe("a drawing at a size", () => {
  const pngDims = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return [view.getUint32(16), view.getUint32(20)] as const
  }

  it.effect("writes PNGs and SVGs at requested width/height and reports the exact sizes", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        const file = path.join(dir, "walk.yaml")
        expect((yield* runCli("draw", file, "--width", "1200", "--height", "630", "-o", path.join(dir, "card.png"))).code).toBe(0)
        expect(pngDims(yield* fs.readFile(path.join(dir, "card.png")))).toEqual([1200, 630])

        yield* runCli("draw", file, "--scale", "1", "-o", path.join(dir, "own.png"))
        yield* runCli("draw", file, "--width", "320", "-o", path.join(dir, "thumb.png"))
        const [ow, oh] = pngDims(yield* fs.readFile(path.join(dir, "own.png")))
        expect(pngDims(yield* fs.readFile(path.join(dir, "thumb.png")))).toEqual([320, Math.round((oh * 320) / ow)])

        expect((yield* runCli("draw", file, "--height", "90", "-o", path.join(dir, "walk-h.svg"))).code).toBe(0)
        expect(yield* fs.readFileString(path.join(dir, "walk-h.svg"))).toMatch(/^<svg [^>]* height="90"/)

        const said = (out: string, ...flags: ReadonlyArray<string>) =>
          Effect.map(runCli("draw", file, ...flags, "-o", path.join(dir, out)), ({ out: text }) => /\((\S+) by (\S+)\)\n/.exec(text)?.slice(1).map(Number))
        const tenth = (value: number) => Math.round(value * 10) / 10
        const data = yield* said("walk.json")
        const { width, height } = JSON.parse(yield* fs.readFileString(path.join(dir, "walk.json"))) as { width: number; height: number }
        expect(data).toEqual([tenth(width), tenth(height)])
        const padded = { width: tenth(width + 16), height: tenth(height + 16) }
        expect(yield* said("walk.svg")).toEqual([padded.width, padded.height])
        expect(yield* said("wide.svg", "--width", "1200")).toEqual([1200, tenth((padded.height * 1200) / padded.width)])
        expect(yield* said("tall.svg", "--height", "90")).toEqual([tenth((padded.width * 90) / padded.height), 90])
        for (const flags of [[], ["--width", "320"]]) {
          const told = yield* said("walk.png", ...flags)
          expect(told).toEqual([...pngDims(yield* fs.readFile(path.join(dir, "walk.png")))])
        }
      })))

  it.effect.each([
    ["a width of 0", ["--width", "0"], "--width is 0"],
    ["a width under 0", ["--width", "-50"], "--width is -50"],
    ["a height of 0", ["--height", "0"], "--height is 0"],
    ["a height of 0 beside a width that is right", ["--width", "1200", "--height", "0"], "--height is 0"]
  ] as const)("fails on %s, says why, and writes nothing", ([, flags, says]) =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("draw", path.join(dir, "walk.yaml"), ...flags, "-o", path.join(dir, "out.png"))
        expect(code).toBe(1)
        expect(out).toMatch(/^error .*\[too-small\]/m)
        expect(out).toContain(says)
        expect(yield* fs.readDirectory(dir)).toEqual(["walk.yaml"])
      })))
})

layer(Commands.Handlers)("a drawing's marks, written as data", (it) => {
  const WORDY = WALK.replace("label: A\n", "label: Shipper buys a label\n").replace("label: B\n", "label: LabelsBank.com sells it\n").replace("label: C\n", "label: USPS scans the parcel\n")

  it.effect("writes each mark's id, role, box and words to a .json, with the picture's title and size", () =>
    withDir({ "walk.yaml": WORDY, "plain.mmd": "flowchart LR\n  a --> b\n", "step.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        expect((yield* runCli("draw", path.join(dir, "walk.yaml"), "-o", path.join(dir, "walk.json"))).code).toBe(0)
        const text = yield* fs.readFileString(path.join(dir, "walk.json"))
        const written = JSON.parse(text)
        expect(text).toBe(`${JSON.stringify(written, null, 2)}\n`)
        const [entry] = (yield* Format.read({ text: WORDY, format: "yaml" })).entries
        const picture = entry === undefined ? Picture.empty("") : entry.type.draw(entry.model)
        expect(written).toEqual({ title: picture.title, width: picture.width, height: picture.height, marks: Picture.listed(picture) })
        const box = (id: string) => written.marks.find((mark: { id: string }) => mark.id === id)?.box
        expect(box("node:a").x + box("node:a").width).toBeLessThan(box("node:b").x)
        expect(written.marks.find((mark: { id: string }) => mark.id === "node:a:label")?.words).toBe("Shipper buys a label")

        expect((yield* runCli("draw", path.join(dir, "plain.mmd"), "-o", path.join(dir, "plain.json"))).code).toBe(0)
        const drawn = JSON.parse(yield* fs.readFileString(path.join(dir, "plain.json")))
        expect([Object.keys(drawn), drawn.title]).toEqual([["title", "width", "height", "marks"], "Flowchart"])

        yield* runCli("draw", path.join(dir, "step.yaml"), "--step", "2", "-o", path.join(dir, "step.json"))
        const marks: ReadonlyArray<{ id: string; opacity?: number }> = JSON.parse(yield* fs.readFileString(path.join(dir, "step.json"))).marks
        expect(Object.fromEntries(marks.filter((mark) => mark.id.startsWith("node:")).map((mark) => [mark.id, mark.opacity ?? 1]))).toEqual({
          "node:a": 0.55,
          "node:a:label": 0.55,
          "node:b": 1,
          "node:b:label": 1,
          "node:c": 1,
          "node:c:label": 1
        })
      })))
})

describe("a contact sheet of a diagram", () => {
  type SheetData = Readonly<{ width: number; height: number; marks: ReadonlyArray<{ id: string; role: string; box: { x: number; y: number }; words?: string; opacity?: number }> }>

  it.effect("draws rows per room, lights steps, handles forms and writes .sheet.svg / .png", () =>
    withDir({ "walk.yaml": WALK, "lanes.mmd": LANES, "pie.mmd": PIE }, (dir, fs, path) =>
      Effect.gen(function*() {
        const sheetOf = (file: string, ...args: ReadonlyArray<string>) =>
          Effect.gen(function*() {
            expect((yield* runCli("sheet", path.join(dir, file), ...args, "-o", path.join(dir, "sheet.json"))).code).toBe(0)
            return JSON.parse(yield* fs.readFileString(path.join(dir, "sheet.json"))) as SheetData
          })

        const rooms = yield* sheetOf("walk.yaml", "--room", "390", "--room", "768")
        expect(rooms.marks.filter((mark) => mark.role === "sheet-label").map((mark) => mark.words)).toEqual([
          "390 wide", "390 wide, step 1", "390 wide, step 2", "768 wide", "768 wide, step 1", "768 wide, step 2"
        ])
        const at = (marks: SheetData["marks"], id: string) => marks.find((mark) => mark.id === id)?.box
        expect(at(rooms.marks, "cell:4")?.x).toBe(at(rooms.marks, "cell:1")?.x)
        expect(at(rooms.marks, "cell:4")?.y).toBeGreaterThan(at(rooms.marks, "cell:3")?.y ?? Infinity)
        expect(at(rooms.marks, "cell:3")?.y).toBe(at(rooms.marks, "cell:1")?.y)

        expect((yield* runCli("draw", path.join(dir, "lanes.mmd"), "--room", "150", "-o", path.join(dir, "drawn.json"))).code).toBe(0)
        const lanes = yield* sheetOf("lanes.mmd", "--room", "150")
        const drawn = JSON.parse(yield* fs.readFileString(path.join(dir, "drawn.json"))) as { width: number }
        expect([lanes.width, drawn.width]).toEqual([150, 150])

        const stepped = yield* sheetOf("walk.yaml")
        const opacity = (id: string) => stepped.marks.find((mark) => mark.id === id)?.opacity ?? 1
        expect([opacity("1/node:a"), opacity("1/node:c"), opacity("2/node:a"), opacity("2/node:c"), opacity("3/node:a"), opacity("3/node:c")]).toEqual([1, 1, 1, 0.2, 0.55, 1])
        expect(stepped.marks.filter((mark) => mark.role === "sheet-label").map((mark) => mark.words)).toEqual(["As drawn", "Step 1", "Step 2"])

        expect((yield* runCli("sheet", path.join(dir, "walk.yaml"))).code).toBe(0)
        expect(yield* fs.readFileString(path.join(dir, "walk.sheet.svg"))).toMatch(/^<svg /)

        const pie = yield* sheetOf("pie.mmd")
        expect(pie.marks.filter((mark) => mark.role === "sheet-label").map((mark) => mark.words)).toEqual(["As drawn"])

        const forms = yield* sheetOf("pie.mmd", "--forms", "--room", "300")
        expect(forms.marks.filter((mark) => mark.role === "sheet-label").map((mark) => mark.words)).toEqual(["300 wide, beside (any width)", "300 wide, below (where none before it fits)"])
        expect(at(forms.marks, "cell:2")?.y).toBe(at(forms.marks, "cell:1")?.y)

        expect((yield* runCli("sheet", path.join(dir, "walk.yaml"), "-o", path.join(dir, "sheet.png"))).code).toBe(0)
        const bytes = yield* fs.readFile(path.join(dir, "sheet.png"))
        expect(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(16)).toBe(Math.round((Math.round((stepped.width + 16) * 10) / 10) * 2))
      })))
})

describe("a diff of two drawings", () => {
  const LEAST = SMALL.replaceAll("16", "24")
  const MOVED = LEAST.replace("      x: 260", "      x: 300").replace("  - id: b\n    label: B\n", "  - id: b\n    label: B\n  - id: c\n    label: C\n").concat("    c:\n      x: 100\n      y: 140\n")

  it.effect("says what came and moved, draws both as one, writes .diff.svg, and handles self-diff and room", () =>
    withDir({ "least.yaml": LEAST, "moved.yaml": MOVED, "lanes.mmd": LANES }, (dir, fs, path) =>
      Effect.gen(function*() {
        const least = path.join(dir, "least.yaml")
        const moved = path.join(dir, "moved.yaml")
        const { out, code } = yield* runCli("diff", least, moved, "-o", path.join(dir, "diff.svg"))
        expect(code).toBe(0)
        expect(out).toContain(`${moved}: Came: node:c.\n${moved}: Moved: node:b 40 right.\n${moved}: Changed: edge:a>b.\n`)
        expect(yield* fs.readFileString(path.join(dir, "diff.svg"))).toMatch(/data-mark="ed-node:c"[^>]*>\s*<rect [^>]*stroke="var\(--ed-series-3/)

        expect((yield* runCli("diff", least, moved, "-o", path.join(dir, "diff.json"))).code).toBe(0)
        const marks: ReadonlyArray<{ id: string; box: { x: number }; opacity?: number }> = JSON.parse(yield* fs.readFileString(path.join(dir, "diff.json"))).marks
        expect(marks.map((mark) => mark.id).slice(0, 4)).toEqual(["was:edge:a>b", "was:edge:a>b:arrow:0", "was:node:b", "was:node:b:label"])
        expect([marks[2]?.box.x, marks[2]?.opacity]).toEqual([248, 0.2])

        expect((yield* runCli("diff", least, moved)).code).toBe(0)
        expect(yield* fs.exists(path.join(dir, "moved.diff.svg"))).toBe(true)
        expect((yield* runCli("diff", least, least, "-o", path.join(dir, "same.svg"))).out).toContain("least.yaml: Nothing changed.")

        expect((yield* runCli("draw", path.join(dir, "lanes.mmd"), "--room", "150", "-o", path.join(dir, "drawn.json"))).code).toBe(0)
        expect((yield* runCli("diff", path.join(dir, "lanes.mmd"), path.join(dir, "lanes.mmd"), "--room", "150", "-o", path.join(dir, "lanes-diff.json"))).code).toBe(0)
        const drawn = JSON.parse(yield* fs.readFileString(path.join(dir, "drawn.json")))
        const diff = JSON.parse(yield* fs.readFileString(path.join(dir, "lanes-diff.json")))
        expect([diff.width, diff.height]).toEqual([drawn.width, drawn.height])
      })))

  it.effect("takes a message's head and words as the message's where its far end moved, in a type whose heads are markers", () =>
    withDir({
      "was.mmd": "sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi\n",
      "is.mmd": "sequenceDiagram\n  Alice->>Bob: Hello there, how are you today\n  Bob-->>Alice: Hi\n"
    }, (dir, _, path) =>
      Effect.gen(function*() {
        const { out } = yield* runCli("diff", path.join(dir, "was.mmd"), path.join(dir, "is.mmd"), "-o", path.join(dir, "diff.svg"))
        const name = path.join(dir, "is.mmd")
        const said = [
          "Came: message:Alice>Bob:Hello there, how are you today.",
          "Went: message:Alice>Bob:Hello.",
          "Moved: lifeline:Bob 110 right; participant:Bob 110 right.",
          "Changed: message:Bob>Alice:Hi."
        ]
        expect(out).toContain(said.map((line) => `${name}: ${line}\n`).join(""))
      })))

  it.effect("pairs the diagrams of two files in order, and fails where they hold different counts, writing nothing", () => {
    const blocks = (...sources: ReadonlyArray<string>) => sources.map((source) => `\`\`\`mermaid\n${source}\`\`\`\n`).join("\n")
    return withDir({
      "was.md": blocks("flowchart LR\n  x --> y\n", "flowchart LR\n  p --> q\n"),
      "is.md": blocks("flowchart LR\n  x --> y\n", "flowchart LR\n  p --> q\n  z\n"),
      "one.md": blocks("flowchart LR\n  x --> y\n")
    }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("diff", path.join(dir, "was.md"), path.join(dir, "is.md"), "-o", path.join(dir, "diff.svg"))
        expect(code).toBe(0)
        expect(out).toContain("is.md#1: Nothing changed.")
        expect(out).toMatch(/is\.md#2: Came: node:z\./)
        expect((yield* fs.readDirectory(dir)).filter((name) => name.startsWith("diff")).sort()).toEqual(["diff.1.svg", "diff.2.svg"])
        const lone = yield* runCli("diff", path.join(dir, "was.md"), path.join(dir, "one.md"), "-o", path.join(dir, "lone.svg"))
        expect([lone.code, lone.out]).toEqual([1, expect.stringContaining(`${path.join(dir, "was.md")} holds 2 diagrams and ${path.join(dir, "one.md")} 1`)])
        expect((yield* fs.readDirectory(dir)).some((name) => name.startsWith("lone"))).toBe(false)
      }))
  })
})

layer(Commands.Handlers)("what fix does with a diagram", (it) => {
  const entry = (text: string) => Effect.map(Format.read({ text, format: "yaml" }), (found): Entry => ({ ...found.entries[0]!, name: "links.yaml", module: false }))
  const fix = (read: Entry, types?: Layer.Layer<Types.Types>) => (types === undefined ? Commands.mended(read) : Commands.mended(read).pipe(Effect.provide(types)))

  it.effect("gives the text to write where a change was made, and what is left", () =>
    Effect.gen(function*() {
      const mended = yield* fix(yield* entry(TYPO))
      expect([mended.text, mended.left.map((problem) => problem.code), mended.summary]).toEqual([expect.stringContaining("to: bank"), [], "1 change made, 0 problems left"])
    }))

  it.effect("holds each change to the Schema of the type the caller's types give, so a change that doesn't fit it isn't made", () =>
    Effect.gen(function*() {
      const Model = Flowchart.Model.check(Schema.makeFilter((model: Flowchart.Model) => model.edges.every((edge) => edge.to !== "bank") || "No line goes to bank"))
      const mended = yield* fix(yield* entry(TYPO), Types.layer({ type: Flowchart.type, Model, Layout: Flowchart.Layout }))
      expect([mended.text, mended.left.map((problem) => problem.code), mended.summary]).toEqual([undefined, ["missing-node", "orphan-node"], "0 changes made, 2 problems left"])
    }))

  it.effect("gives no text where nothing changed", () =>
    Effect.gen(function*() {
      const mended = yield* fix(yield* entry(LOST))
      expect([mended.text, mended.left.map((problem) => problem.code), mended.summary]).toEqual([undefined, ["missing-node", "orphan-node"], "0 changes made, 2 problems left"])
    }))

  it.effect("gives no text where the writer can't say the changed diagram, and shows the writer's reason, not the read-back one", () =>
    Effect.gen(function*() {
      const read = yield* entry(TYPO)
      const why = { code: "not-written", severity: "error", path: "nodes[0].id", what: "The text can't say this id", why: "It has no way to", fix: "Rename it" } as const
      const mended = yield* fix({ ...read, reader: { ...read.reader!, encode: () => Result.fail(Problem.InvalidDiagram.make({ problems: [why] })) } })
      expect([mended.text, mended.left, mended.summary]).toEqual([undefined, [why], "1 change not made, and the file is as it was"])
    }))

  it.effect("gives no text where the changed diagram's text doesn't read back, and says the file is as it was", () =>
    Effect.gen(function*() {
      const read = yield* entry(TYPO)
      const mended = yield* fix({ ...read, reader: { ...read.reader!, encode: () => Result.succeed("nodes: [") } })
      expect([mended.text, mended.left.map((problem) => [problem.code, problem.severity]), mended.summary]).toEqual([undefined, [["not-written", "error"]], "1 change not made, and the file is as it was"])
    }))
})

describe("the states a part can take", () => {
  const CHOICE = "flowchart LR\n  a[Shipper] --> b[Site]\n  b --> c[(USPS)]\n  a --> d[Bank]\n  subgraph money[Money]\n    d\n  end\n"

  it.effect("draws choices, caps past 24, picks a state, handles errors, and reports slid ranges", () =>
    withDir({
      "flow.mmd": CHOICE,
      "chain.mmd": `flowchart LR\n${Array.from({ length: 39 }, (_, index) => `  n${index} --> n${index + 1}`).join("\n")}\n`,
      "pie.mmd": 'pie\n  "A" : 1\n  "B" : 2\n',
      "q.mmd": "quadrantChart\n  x-axis Low --> High\n  y-axis Low --> High\n  A: [0.3, 0.6]\n  B: [0.7, 0.2]\n"
    }, (dir, fs, path) =>
      Effect.gen(function*() {
        const flowFile = path.join(dir, "flow.mmd")
        const listed = yield* runCli("choices", flowFile, "edge:a>b")
        expect(listed.code).toBe(0)
        expect(listed.out).toContain("flow.mmd: 1. From “Site”. Came: edge:b>b. Went: edge:a>b. Moved: ")
        expect(listed.out).toContain("flow.mmd: 4. From “USPS”. Came: edge:c>b. Went: edge:a>b. Moved: ")
        expect(listed.out).not.toContain("drawn, past the first")
        expect(listed.out).toContain("flow.mmd: 7. To “Bank”. ")
        expect(yield* fs.readFileString(path.join(dir, "flow.choices.svg"))).toContain(">7. To “Bank”<")

        const capped = yield* runCli("choices", path.join(dir, "chain.mmd"), "edge:n0>n1")
        expect([capped.code, capped.out]).toEqual([0, expect.stringContaining("chain.mmd: 24. To “n12”. ")])
        expect(capped.out).toContain("chain.mmd: 80 more states weren't drawn, past the first 24 choices or 96 states")

        const missing = yield* runCli("choices", flowFile, "node:bb")
        expect([missing.code !== 0, missing.out]).toEqual([true, expect.stringContaining('[no-part] : The diagram has no part "node:bb" that a drag can move. A part is a mark a drag can move, named by its id, as marks lists them. Fix: Name "node:b"')])
        const past = yield* runCli("choices", flowFile, "node:b", "--pick", "2")
        expect([past.code !== 0, past.out]).toEqual([true, expect.stringContaining("[no-choice] : node:b has 1 choice, numbered from 1, and none is 2")])

        const picked = yield* runCli("choices", flowFile, "node:b", "--pick", "1")
        expect([picked.code, picked.out]).toEqual([0, expect.stringContaining("flow.mmd: made choice 1, Group “Money”")])
        expect(yield* fs.readFileString(flowFile)).toMatch(/subgraph money\["Money"\]\n(\s+\w+\n)*\s+b\n/)
        expect((yield* runCli("check", flowFile)).out).toContain("1 diagram checked: 0 errors, 0 warnings")

        const pieFile = path.join(dir, "pie.mmd")
        expect((yield* runCli("choices", pieFile, "node:a")).out).toContain('Fix: Name one of its 4 parts, such as "slice:A"')
        const piePicked = yield* runCli("choices", pieFile, "slice:A", "--pick", "1")
        expect([piePicked.code, piePicked.out]).toEqual([0, expect.stringContaining("pie.mmd: made choice 1, Last")])
        expect(yield* fs.readFileString(pieFile)).toBe('pie\n    "B" : 2\n    "A" : 1\n')

        const qFile = path.join(dir, "q.mmd")
        const qList = yield* runCli("choices", qFile, "point:A")
        expect([qList.code, qList.out]).toEqual([0, expect.stringContaining("q.mmd: point:A slides points[0].x from 0 to 1 and points[0].y from 0 to 1, more states than a sheet lists: write the numbers in the text")])
        expect(yield* fs.exists(path.join(dir, "q.choices.svg"))).toBe(false)
        const qPick = yield* runCli("choices", qFile, "point:A", "--pick", "1")
        expect([qPick.code, qPick.out]).toEqual([1, expect.stringContaining("[no-choice] : point:A has 0 choices, numbered from 1, and none is 1")])
      })))
})

layer(Handlers)("the contract's requests, as commands", (it) => {
  const client = RpcTest.makeClient(Diagrams, { flatten: true })
  const asked = <A>(question: (ask: Effect.Success<typeof client>) => Effect.Effect<A>) => Effect.flatMap(client, question)

  it("has a command for each request, by its tag, in the contract's order", () => {
    const commands = Commands.command.subcommands.flatMap((group) => group.commands)
    expect(commands.map((each) => each.name)).toEqual([...Diagrams.requests.keys()])
  })

  it.effect("writes types, schema, marks, and look PNG matching the server contract", () =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        const types = yield* runCli("types")
        expect([types.code, JSON.parse(types.out)]).toEqual([0, yield* asked((ask) => ask("types", {}))])

        const given = yield* runCli("schema", "flowchart")
        expect([given.code, JSON.parse(given.out)]).toEqual([0, (yield* asked((ask) => ask("schema", { type: "flowchart" }))).schema])
        const typo = yield* runCli("schema", "flowchrt")
        expect(typo.code).toBe(1)
        expect(typo.out).toContain('error flowchrt [unknown-type] : No type of diagram called "flowchrt" is drawn here')
        expect(typo.out).toContain('Fix: Name "flowchart"')

        const file = path.join(dir, "walk.yaml")
        expect((yield* runCli("marks", file, "--step", "2")).code).toBe(0)
        const reply = yield* asked((ask) => ask("marks", { text: WALK, format: "yaml", step: 2 }))
        expect(JSON.parse(yield* fs.readFileString(path.join(dir, "walk.marks.json")))).toEqual({ title: reply.title, width: reply.width, height: reply.height, marks: reply.marks })

        expect((yield* runCli("look", file, "--step", "1")).code).toBe(0)
        const bytes = yield* fs.readFile(path.join(dir, "walk.png"))
        expect(new TextDecoder().decode(bytes.subarray(1, 4))).toBe("PNG")
      })))

  it.effect("takes each field of a request's payload as a flag or an argument of its command, its text as a file", () =>
    Effect.gen(function*() {
      const files = new Set(["text", "before", "after", "index"])
      for (const rpc of Diagrams.requests.values()) {
        const fields = "fields" in rpc.payloadSchema ? Object.keys(rpc.payloadSchema.fields).filter((field) => !files.has(field)) : []
        const { out: help } = yield* runCli(rpc._tag, "--help")
        for (const field of fields.map((each) => (each === "rooms" ? "room" : each))) expect(help, `${rpc._tag} ${field}`).toMatch(new RegExp(`--${field}\\b|^  ${field} `, "m"))
      }
    }))

  it.effect.each([
    ["a room under the least", "draw", ["--room", "50"], { room: 50 }, "Expected a value greater than or equal to 120", ""],
    ["a room's height past the most", "draw", ["--room", "390x9000"], { room: { width: 390, height: 9000 } }, "Expected a value less than or equal to 4000", "height"],
    ["a room under the least to check in", "check", ["--room", "50"], { room: 50 }, "Expected a value greater than or equal to 120", ""],
    ["a seventh row of a sheet", "sheet", [390, 400, 410, 420, 430, 440, 450].flatMap((room) => ["--room", `${room}`]), { rooms: [390, 400, 410, 420, 430, 440, 450] }, "Expected a value with a length of at most 6", ""],
    ["a type's name past 64 letters", "draw", ["--type", "x".repeat(65)], { type: "x".repeat(65) }, "Expected a value with a length of at most 64", ""]
  ] as const)("refuses %s at the flag, in the words of the problem the server's payload finds, and writes nothing", ([, command, flags, payload, what, field]) =>
    withDir({ "walk.yaml": WALK }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli(command, ...flags, path.join(dir, "walk.yaml"), ...(command === "check" ? [] : ["-o", path.join(dir, "out.svg")]))
        expect(code).toBe(1)
        expect(out).toContain(`${what}${field === "" ? "" : `, at ${field}`}`)
        expect(out).not.toContain("Schema validation failed")
        expect(yield* fs.readDirectory(dir)).toEqual(["walk.yaml"])
        const rpc = Diagrams.requests.get(command)
        const refused = rpc === undefined ? Result.succeed(undefined) : Schema.decodeUnknownResult(rpc.payloadSchema)({ text: WALK, ...payload })
        expect(Result.isFailure(refused) ? Problem.fromIssue(refused.failure.issue).map((problem) => problem.what) : []).toContain(what)
      })))
})

layer(Commands.Handlers)("a file's diagrams, as the command line reads them", (it) => {
  it.effect("reads each mermaid block of a Markdown file, each diagram by its block's number and each problem at its line in the file", () =>
    withDir({ "notes.md": "# Notes\n\nSome words.\n\n```mermaid\nflowchart LR\n  a --> b\n  c -- oops\n```\n\n```mermaid\nflowchart TD\n  x --> y\n```\n" }, (dir, _, path) =>
      Effect.gen(function*() {
        const file = path.join(dir, "notes.md")
        const { out } = yield* runCli("draw", file)
        expect(drewIn(out)).toEqual([`${file}#2`])
        const problems = out.split("\n").flatMap((line) => {
          const [, name, code, at] = /^(?:error|warning) (.+?) \[([\w-]+)\][^(]*\(line (\d+),/.exec(line) ?? []
          return name === undefined ? [] : [[name, code, Number(at)]]
        })
        expect(problems).toEqual([[file, "syntax", 8]])
      })))

  it.effect("reads a structured file as the one type it fits", () =>
    Effect.gen(function*() {
      expect((yield* Format.read({ text: TYPO, name: "typo.yaml" })).entries.map((entry) => entry.type.name)).toEqual(["flowchart"])
    }))

  it.effect("reads a module's exports that are diagrams, and nothing else", () =>
    withDir({}, (dir, _, path) =>
      Effect.gen(function*() {
        const { out } = yield* runBin("draw", "examples/labelsBank.ts", "-o", path.join(dir, "links.svg"))
        expect([...drewIn(out)].sort()).toEqual([
          "examples/labelsBank.ts#explained",
          "examples/labelsBank.ts#flowing",
          "examples/labelsBank.ts#links"
        ])
      })))
})

describe("the font a command measures in", () => {
  const MONO = `${PACKAGE}/fonts/geist-mono-latin.woff2`
  const LATIN = `${PACKAGE}/fonts/geist-latin.woff2`
  const PETS = 'pie title Pets\n  "Dogs" : 1\n  "Parrots" : 2\n  "Cats and kittens" : 3\n'

  type Legend = ReadonlyArray<Readonly<{ words: string; width: number }>>

  const legendOf = (marks: ReadonlyArray<{ role: string; words?: string | undefined; box: { width: number } }>): Legend =>
    marks.filter((mark) => mark.role === "legend").map((mark) => ({ words: mark.words ?? "", width: mark.box.width }))

  const written = (before: ReadonlyArray<string>, after: ReadonlyArray<string> = []) =>
    withDir({ "pets.mmd": PETS }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli(...before, "marks", path.join(dir, "pets.mmd"), ...after)
        expect([code, out]).toEqual([0, expect.stringContaining("drew")])
        return legendOf(JSON.parse(yield* fs.readFileString(path.join(dir, "pets.marks.json"))).marks)
      }))

  const asked = (faces: ReadonlyArray<FontFile.Face>) =>
    Effect.gen(function*() {
      const ask = yield* RpcTest.makeClient(Diagrams, { flatten: true })
      return legendOf((yield* ask("marks", { text: PETS, format: "mermaid" })).marks ?? [])
    }).pipe(Effect.scoped, Effect.provide(Handlers), Effect.provide(Fonts.fromFiles(faces)), Effect.provide(BunFileSystem.layer))

  it.effect("is the font --font names, given before the command or after it, and Geist's where it names none", () =>
    Effect.gen(function*() {
      const mono = yield* written(["--font", `regular=${MONO}`])
      expect(mono).toEqual(yield* asked([{ role: "regular", path: MONO, weight: 400 }]))
      expect(yield* written([], ["--font", `regular=${MONO}`])).toEqual(mono)
      expect(new Set(mono.map(({ words, width }) => Math.round((width / words.length) * 1000))).size).toBe(1)
      const geist = yield* written([])
      expect(geist).toEqual(yield* asked([]))
      expect(geist).not.toEqual(mono)
      expect(yield* written(["--font", `regular=${LATIN}`, "--font", `mono=${MONO}`])).toEqual(geist)
    }))

  it.effect("sets a PNG's words in the font --font names", () =>
    withDir({ "pets.mmd": PETS }, (dir, fs, path) =>
      Effect.gen(function*() {
        const [, , mono] = yield* geistFonts
        const drawn = (out: string, ...flags: ReadonlyArray<string>) =>
          Effect.gen(function*() {
            const { out: said, code } = yield* runCli("draw", path.join(dir, "pets.mmd"), "-o", path.join(dir, out), "--font", `regular=${mono!}`, ...flags)
            expect([code, said]).toEqual([0, expect.stringContaining("drew")])
            return new Uint8Array(yield* fs.readFile(path.join(dir, out)))
          })
        const svg = new TextDecoder().decode(yield* drawn("pets.svg", "--theme", "light"))
        const inMono = yield* drawn("pets.png")
        expect(inMono).toEqual(yield* png(svg, { fonts: [mono!], systemFonts: false, background: "#ffffff" }))
        expect(inMono).not.toEqual(yield* png(svg, { background: "#ffffff" }))
      })).pipe(Effect.provide(Layer.mergeAll(BunFileSystem.layer, BunPath.layer))))

  it.effect.each([
    ["a face with no role", ["--font", "fonts/geist-latin.woff2"], '"fonts/geist-latin.woff2" is no face'],
    ["a role no face has", ["--font", "italic=fonts/geist-latin.woff2"], '"italic=fonts/geist-latin.woff2" is no face'],
    ["a weight past 1000", ["--font", "bold=fonts/geist-latin.woff2@1200"], "from 1 to 1000"],
    ["a file that isn't there", ["--font", "regular=fonts/no-such-font.woff2"], "fonts/no-such-font.woff2"],
    ["a file that is no font", ["--font", `regular=${PACKAGE}/fonts/OFL.txt`], "fonts/OFL.txt can't be read as a font"],
    ["faces with no regular one", ["--font", `bold=${PACKAGE}/fonts/geist-latin.woff2@600`], "no regular one"]
  ] as const)("refuses %s, says why, and draws nothing", ([, flags, says]) =>
    withDir({ "pets.mmd": PETS }, (dir, fs, path) =>
      Effect.gen(function*() {
        const { out, code } = yield* runCli("marks", path.join(dir, "pets.mmd"), ...flags)
        expect([code, out]).toEqual([1, expect.stringContaining(says)])
        expect(out).not.toContain("FontFailed")
        expect(yield* fs.readDirectory(dir)).toEqual(["pets.mmd"])
      })))
})

layer(Commands.Handlers)("mending a block with an unsaid line", (it) => {
  it.effect.each(["dashed", "invisible"] as const)("writes nothing over the file for a %s link line and says why", (line) =>
    Effect.gen(function*() {
      const [entry] = (yield* Format.read({ text: "block\n  a b\n  a --> b\n", name: "links.mmd" })).entries
      const model = Types.Block.make({ title: "", items: [Types.Block.block("a"), Types.Block.block("b")], links: [{ from: "a", to: "b", label: "calls", line, arrow: "end" }] })
      const off = { ...model, links: model.links.map((link) => ({ ...link, to: "bb" })) }
      const mended = entry === undefined ? "no entry" : yield* Commands.mended({ ...entry, model: off, name: "links.mmd", module: false }).pipe(Effect.provide(Types.layerAll))
      expect(typeof mended === "string" ? mended : [mended.text, mended.left.map((problem) => [problem.code, problem.path, problem.what]), mended.summary]).toEqual([
        undefined,
        [["not-written", "links[0].line", `A block's text draws no ${line} line`]],
        "1 change not made, and the file is as it was"
      ])
    }))
})
