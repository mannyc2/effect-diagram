/**
 * Shows each gate failing once: plants one violation at a time in a scratch clone of this commit, runs the stage of
 * `bun run ready` that must catch it (or, for a gate outside ready, the stage of bench/release.ts), and checks that it
 * fails with the expected line.
 *
 *   bun bench/plant.ts [--only <plant name>] [--keep]
 *
 * The scratch clone shares this repository's objects (git clone --shared) and a copy-on-write clone of
 * node_modules; it is checked green first (`ready` passes), then each plant is applied, checked and reset.
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { flag, hasFlag } from "./lib/cli.ts"
import { budgets, plain, ROOT } from "./lib/workspace.ts"

interface Plant {
  readonly name: string
  /** The `ready` stage that must fail, and extra arguments to ready. */
  readonly stage: string
  readonly args?: ReadonlyArray<string>
  /** Changes the scratch tree. */
  readonly apply: (at: (file: string) => string) => void
  /** The line the stage must print. */
  readonly expect: RegExp
  /** Runs before the stage (a lock, say). */
  readonly before?: ReadonlyArray<ReadonlyArray<string>>
  /** Runs in place of `bench/ready.ts --only <stage>`: a gate outside ready, such as a stage of bench/release.ts. */
  readonly command?: ReadonlyArray<string>
}

const budgetsJson = budgets()
const stepRow: number = budgetsJson.lines.steps["2 Model"].budget
/** ./Fit's byte row and sharing-headroom allowance (matches bench/gates/bytes.ts). */
const fitBudget: number = budgetsJson.bytes.entries["./Fit"].budget
const fitRow: string = fitBudget.toLocaleString("en-US")
const fitAllowed: string = Math.max(fitBudget + 500, Math.ceil(fitBudget * 1.05)).toLocaleString("en-US")

/** The character's chunk row (step 14), read as the other rows are, so a raise through FRICTION.md moves the plant. */
const chunkRow: string = budgetsJson.docs.chunks.character.budget.toLocaleString("en-US")
const galleryRow: string = budgetsJson.docs.pages["/gallery"].budget.toLocaleString("en-US")
/** Letters gzip can barely shrink: a 32-bit xorshift's, exact in JavaScript's integer operations. */
const letters = (length: number): string => {
  let x = 2463534242
  let out = ""
  for (let i = 0; i < length; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    out += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[(x >>> 0) % 62]
  }
  return out
}
/** Replaces text in a scratch file, failing loudly when the text is gone (the plant would plant nothing). */
const edit = (file: string, from: string, to: string): void => {
  const text = fs.readFileSync(file, "utf8")
  if (!text.includes(from)) throw new Error(`plant: ${file} no longer holds ${JSON.stringify(from.slice(0, 60))}`)
  fs.writeFileSync(file, text.replace(from, to))
}

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
const exportsAdd = (at: (file: string) => string, subpath: string, source: string): void => {
  const file = at("packages/effect-diagram/package.json")
  const json = JSON.parse(fs.readFileSync(file, "utf8"))
  json.exports = {
    ...json.exports,
    [subpath]: {
      "@effect-diagram/source": source,
      types: source.replace("./src/", "./dist/").replace(/\.ts$/, ".d.ts"),
      default: source.replace("./src/", "./dist/").replace(/\.ts$/, ".js")
    }
  }
  fs.writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
}

const PLANTS: ReadonlyArray<Plant> = [
  {
    name: "type error",
    stage: "types",
    apply: (at) =>
      write(at("packages/effect-diagram/src/internal/planted.ts"), "export const planted: number = \"not a number\"\n"),
    expect: /planted\.ts\(1,14\): error TS2322/
  },
  {
    name: "experimental Effect API in the core (severity map)",
    stage: "types",
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        "import * as Glob from \"effect/Glob\"\n\nexport const planted = Glob.escape(\"*\")\n"
      ),
    expect: /`effect\/Glob#escape` is an experimental API\. effect\(experimentalApiUsage\)/
  },
  {
    name: "bare import from \"effect\"",
    stage: "lint",
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        "import { Option } from \"effect\"\n\nexport const planted = Option.none()\n"
      ),
    expect: /no-restricted-imports.*Import Effect by subpath/
  },
  {
    name: "Effect UI imported outside src/ui",
    stage: "lint",
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        "import { View } from \"effect/ui\"\n\nexport const planted = View\n"
      ),
    expect: /no-restricted-imports.*Only packages\/effect-diagram\/src\/ui imports Effect UI/
  },
  {
    name: "dprint violation",
    stage: "lint",
    apply: (at) => write(at("packages/effect-diagram/src/internal/planted.ts"), "export const planted   =  { a:1 };\n"),
    expect: /Found 1 not formatted file/
  },
  {
    name: "failing test",
    stage: "tests",
    apply: (at) =>
      write(
        at("packages/effect-diagram/test/planted.test.ts"),
        "import { expect, it } from \"@effect/vitest\"\n\nit(\"is planted\", () => {\n  expect(1 + 1).toBe(3)\n})\n"
      ),
    expect: /FAIL .*planted\.test\.ts > is planted/
  },
  {
    name: "failing laws test",
    stage: "laws",
    apply: (at) =>
      write(
        at("packages/effect-diagram/test/laws/planted.test.ts"),
        "import { expect, it } from \"@effect/vitest\"\n\nit(\"a planted law\", () => {\n  expect([1, 2].reverse()).toEqual([1, 2])\n})\n"
      ),
    expect: /FAIL .*laws\/planted\.test\.ts > a planted law/
  },
  {
    // One line more than step 2's whole row, so the plant fails the gate however much of the row step 2 has used.
    name: `lines over a step budget (step 2, row ${stepRow.toLocaleString("en-US")})`,
    stage: "lines",
    args: ["--step", "2"],
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        Array.from({ length: stepRow + 1 }, (_, i) => `export const v${i} = ${i}`).join("\n") + "\n"
      ),
    expect: new RegExp(`lines: FAIL step 2 Model: [\\d,]+ code lines > ${stepRow.toLocaleString("en-US")}`)
  },
  {
    name: `entry over its byte budget (./Fit, ${fitRow} B)`,
    stage: "bytes",
    apply: (at) => {
      write(at("packages/effect-diagram/src/Fit.ts"), `export const planted = "${letters(6000)}"\n`)
      exportsAdd(at, "./Fit", "./src/Fit.ts")
    },
    expect: new RegExp(`bytes: FAIL entry \\./Fit: [\\d,]+ B gzip > ${fitAllowed} \\(row ${fitRow}\\)`)
  },
  {
    name: "entry missing from budgets.json",
    stage: "bytes",
    apply: (at) => {
      write(at("packages/effect-diagram/src/Planted.ts"), "export const planted = 1\n")
      exportsAdd(at, "./Planted", "./src/Planted.ts")
    },
    expect:
      /bytes: FAIL entry \.\/Planted \(packages\/effect-diagram\/src\/Planted\.ts\) has no row in bench\/budgets\.json/
  },
  {
    name: "effect/Schema on a draw-only page",
    stage: "bytes",
    before: [[process.execPath, "bench/gates/bytes.ts", "--lock"]],
    apply: (at) =>
      write(
        at("bench/fixtures/pie-draw.ts"),
        "import * as Schema from \"effect/Schema\"\n\nexport const page = Schema.decodeUnknownSync(Schema.Struct({ slices: Schema.Array(Schema.Number) }))({ slices: [1, 2] })\n"
      ),
    expect: /bytes: FAIL page pie page, draw only: \d+ effect\/Schema modules on a draw-only page/
  },
  {
    // Step 13's docs rows: a page whose stylesheet grew past its row's 10% headroom.
    name: "docs page over its byte budget",
    stage: "bytes",
    apply: (at) => fs.appendFileSync(at("apps/docs/src/style.css"), `.planted-${letters(4000)} { color: red; }\n`),
    expect: /bytes: FAIL docs page \/[\w/.-]*: [\d,]+ B gzip > [\d,]+/
  },
  {
    name: "docs page with no row in budgets.json",
    stage: "bytes",
    apply: (at) => {
      const file = at("bench/budgets.json")
      const json = JSON.parse(fs.readFileSync(file, "utf8"))
      delete json.docs.pages["/play"]
      fs.writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
    },
    expect: /bytes: FAIL docs page \/play has no row in bench\/budgets\.json docs\.pages/
  },
  {
    // The docs bundle Effect UI without the `production` condition: its development checks come in.
    name: "Effect UI's development code in a docs page",
    stage: "bytes",
    apply: (at) => {
      const file = at("apps/docs/src/build.ts")
      fs.writeFileSync(
        file,
        fs.readFileSync(file, "utf8").replace(`"@effect-diagram/source", "production"`, `"@effect-diagram/source"`)
      )
    },
    expect: /bytes: FAIL docs page \/[\w/.-]*: assets\/[\w.-]+\.js holds Effect UI's development checks/
  },
  {
    // The gallery's island loads on first use, outside the page's weighed files: its scripts are searched all the same.
    name: "Effect UI's development code in an island that loads on first use",
    stage: "bytes",
    apply: (at) =>
      fs.appendFileSync(
        at("apps/docs/src/islands/Gallery.ts"),
        ";(globalThis as any).planted = \"unmounted and mounted again in the same flush\"\n"
      ),
    expect: /bytes: FAIL docs page \/gallery: assets\/[\w.-]+\.js holds Effect UI's development checks/
  },
  {
    name: "module-level call without /*#__PURE__*/, and an unmarked argument call inside a marked one",
    stage: "pure",
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        "import * as Schema from \"effect/Schema\"\n\nexport const A = Schema.Struct({ a: Schema.String })\nexport const B = /*#__PURE__*/ Schema.Struct({ a: Schema.String.pipe(Schema.check(Schema.isMinLength(1))) })\n"
      ),
    expect:
      /pure: FAIL packages\/effect-diagram\/src\/internal\/planted\.ts:3:18: module-level call without[\s\S]*planted\.ts:4:70: module-level call without/
  },
  {
    name: "a property read on a marked call's result",
    stage: "pure",
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        "import * as Schema from \"effect/Schema\"\n\nexport const Read = /*#__PURE__*/ Schema.Struct({ b: Schema.String }).fields\n"
      ),
    expect: /pure: FAIL packages\/effect-diagram\/src\/internal\/planted\.ts:3:71: module-level read of a call's result/
  },
  {
    name: "a module-level object spread",
    stage: "pure",
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        "import * as Schema from \"effect/Schema\"\n\nconst base = /*#__PURE__*/ Schema.Struct({ a: Schema.String })\nexport const Spread = { ...base.fields }\n"
      ),
    expect: /pure: FAIL packages\/effect-diagram\/src\/internal\/planted\.ts:4:25: module-level object spread/
  },
  {
    name: "a module-level read off an imported binding",
    stage: "pure",
    apply: (at) =>
      write(
        at("packages/effect-diagram/src/internal/planted.ts"),
        "import { Struct } from \"effect/Schema\"\n\nexport const Name = Struct.name\n"
      ),
    expect:
      /pure: FAIL packages\/effect-diagram\/src\/internal\/planted\.ts:3:28: module-level read off a local or imported binding/
  },
  {
    name: "a removed path brought back (src/index.ts)",
    stage: "gone",
    apply: (at) => write(at("src/index.ts"), "export {}\n"),
    expect: /FAIL .*gone\.test\.ts > today's removed paths > none comes back/
  },
  // STEP 14, THE CHARACTER: each of its gates in `ready`, failing once.
  {
    name: "character: a docs file imports the library's internals",
    stage: "tests",
    apply: (at) =>
      write(
        at("apps/docs/src/character/planted.ts"),
        "import { planted } from \"effect-diagram/src/internal/planted.ts\"\n\nexport const again = planted\n"
      ),
    expect: /effect-diagram\/src\/internal\/planted\.ts is not an export of effect-diagram/
  },
  {
    name: "character: a model SDK in the docs app",
    stage: "tests",
    apply: (at) =>
      write(
        at("apps/docs/src/character/planted.ts"),
        "import Anthropic from \"@anthropic-ai/sdk\"\n\nexport const planted = Anthropic\n"
      ),
    expect: /apps\/docs\/src\/character\/planted\.ts: @anthropic-ai\/sdk/
  },
  {
    name: "character: a page element written every frame",
    stage: "tests",
    apply: (at) =>
      edit(
        at("apps/docs/src/character/View.ts"),
        "    const ms = a.shown ? Performer.marksAt(perf, a.t, a.reduced) : []",
        "    rt.doc.querySelector(\"main\")?.setAttribute(\"data-planted\", String(a.t))\n    const ms = a.shown ? Performer.marksAt(perf, a.t, a.reduced) : []"
      ),
    expect: /attributes other than a class on the page/
  },
  {
    name: "character: a layout read in the painter",
    stage: "tests",
    apply: (at) =>
      edit(
        at("apps/docs/src/character/View.ts"),
        "    const ms = a.shown ? Performer.marksAt(perf, a.t, a.reduced) : []",
        "    rt.doc.querySelector(\"main\")?.getBoundingClientRect()\n    const ms = a.shown ? Performer.marksAt(perf, a.t, a.reduced) : []"
      ),
    expect: /layout reads inside a frame: expected \d+ to be \+0/
  },
  {
    name: "character: a tour names an anchor its page lacks",
    stage: "tests",
    apply: (at) =>
      edit(
        at("apps/docs/tours/guides-getting-started.json"),
        "\"at\": \"draw-drawn#nodes/read\"",
        "\"at\": \"draw-drawn#nodes/reed\""
      ),
    expect: /unknown-anchor \(closest: draw-drawn#nodes\/read\)/
  },
  {
    name: "character: the body drawn 3 px off where it arrives",
    stage: "tests",
    apply: (at) =>
      edit(
        at("apps/docs/src/character/Shapes.ts"),
        "  return polygon(pts)",
        "  return polygon(pts.map((v, i) => (i % 2 === 0 ? v + 3 : v)))"
      ),
    expect: /at [\d.]+ ms: expected [\d.]+ to be less than or equal to 2/
  },
  {
    name: "character: a breath that is not the same twice",
    stage: "tests",
    apply: (at) =>
      edit(
        at("apps/docs/src/character/Verbs.ts"),
        "squash: -0.03 * (1 - Math.cos((t / 2600) * 2 * Math.PI))",
        "squash: -0.03 * (1 - Math.cos((t / 2600) * 2 * Math.PI)) - Math.random() * 0.01"
      ),
    expect: /tours\.test\.ts > the tours of [\w-]+ > draw byte-identical stills at fixed times on two runs/
  },
  {
    name: "character: reduced motion lands somewhere else",
    stage: "tests",
    apply: (at) =>
      edit(
        at("apps/docs/src/character/Verbs.ts"),
        "    ? breathe(to, mood, t, [], clamp((t - (arrive - FADE)) / FADE, 0, 1))",
        "    ? breathe({ x: to.x + 10, y: to.y }, mood, t, [], clamp((t - (arrive - FADE)) / FADE, 0, 1))"
      ),
    expect: /tours\.test\.ts > the tours of [\w-]+ > end in the same page state and place in full and reduced motion/
  },
  {
    // A frame's time is judged in step 15's one run, as every time row is: a frame budget under its figure fails it.
    name: "character: a frame over its budget",
    stage: "release.ts character",
    command: [process.execPath, "bench/release.ts", "--only", "character"],
    apply: (at) => {
      const file = at("bench/budgets.json")
      const json = JSON.parse(fs.readFileSync(file, "utf8"))
      json.character.frame.quietMs = 0.001
      write(file, `${JSON.stringify(json, null, 2)}\n`)
    },
    expect: /release: FAIL character a frame, the median: [\d.]+ ms <= 0\.0020 \(2 x 0\.0010\)/
  },
  {
    name: "character: its chunk over its byte row",
    stage: "bytes",
    // 40,000 letters from a 32-bit xorshift gzip to about 30 KB, past the row's 10% headroom over a chunk of this
    // size. (A linear congruential generator in floating point would not do: its products pass 2^53, so its letters
    // fall into a cycle, and 200,000 of them gzip to 13 KB.)
    apply: (at) =>
      fs.appendFileSync(at("apps/docs/src/character/main.ts"), `;(globalThis as any).planted = "${letters(40000)}"\n`),
    expect: new RegExp(`bytes: FAIL docs chunk character: [\\d,]+ B gzip > ${chunkRow}`)
  },
  {
    name: "character: its chunk with no row in budgets.json",
    stage: "bytes",
    apply: (at) => {
      const file = at("bench/budgets.json")
      const json = JSON.parse(fs.readFileSync(file, "utf8"))
      delete json.docs.chunks.character
      fs.writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
    },
    expect: /bytes: FAIL docs chunk character has no row in bench\/budgets\.json docs\.chunks/
  },
  {
    // The character is bundled on its own: without the `production` condition, Effect UI's development checks.
    name: "character: Effect UI's development code in its chunk",
    stage: "bytes",
    apply: (at) =>
      edit(
        at("apps/docs/src/build.ts"),
        "  splitting: false,\n",
        "  splitting: false,\n  conditions: [\"@effect-diagram/source\"],\n"
      ),
    expect: /bytes: FAIL docs chunk character: assets\/character\.js holds Effect UI's development checks/
  },
  {
    name: "character: loaded with the page instead of after idle",
    stage: "bytes",
    apply: (at) =>
      edit(
        at("apps/docs/src/build.ts"),
        "`import { asked, onFirstUse } from \"../src/islands/load.ts\"\\nonFirstUse(\"Gallery\"",
        "`import \"../src/character/main.ts\"\\nimport { asked, onFirstUse } from \"../src/islands/load.ts\"\\nonFirstUse(\"Gallery\""
      ),
    expect: new RegExp(`bytes: FAIL docs page /gallery: [\\d,]+ B gzip > ${galleryRow}`)
  },
  {
    name: "public-surface change without an updated API report",
    stage: "api",
    apply: (at) => fs.appendFileSync(at("packages/effect-diagram/src/index.ts"), "export const planted = 1\n"),
    expect:
      /api: FAIL effect-diagram: the public API changed and packages\/effect-diagram\/etc\/effect-diagram\.api\.md was not updated/
  },
  {
    // Step 15's one run judges the yardstick rows ready does not hold: a time budget under its figure fails it.
    name: "a time budget below its figure (drag.behind.allReadyMs at 1 ms)",
    stage: "release.ts behind",
    command: [process.execPath, "bench/release.ts", "--only", "behind"],
    apply: (at) => {
      const file = at("bench/budgets.json")
      const json = JSON.parse(fs.readFileSync(file, "utf8"))
      json.drag.behind.allReadyMs = 1
      write(file, `${JSON.stringify(json, null, 2)}\n`)
    },
    expect: /release: FAIL behind [^\n]*render work until every state is drawn: [\d.]+ ms <= 2\.0/
  }
]

const only = flag("--only")
const keep = hasFlag("--keep")
const sh = (cmd: ReadonlyArray<string>, cwd: string, env: Record<string, string> = {}) => {
  const out = Bun.spawnSync([...cmd], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", STEP: "", ...env }
  })
  return {
    code: out.exitCode ?? 1,
    text: plain(`${out.stdout.toString()}${out.stderr.toString()}`)
  }
}
const head = sh(["git", "rev-parse", "HEAD"], ROOT).text.trim()
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ed-plant-"))
const at = (file: string): string => path.join(scratch, file)
const must = (result: { code: number; text: string }, what: string): void => {
  if (result.code !== 0) throw new Error(`${what} failed:\n${result.text}`)
}
must(sh(["git", "clone", "--quiet", "--shared", "--no-checkout", ROOT, scratch], ROOT), "git clone")
must(sh(["git", "checkout", "--quiet", "--detach", head], scratch), "git checkout")
must(sh(["cp", "-c", "-R", path.join(ROOT, "node_modules"), at("node_modules")], ROOT), "cloning node_modules")
// The scratch clone's branch is detached, so the lines gate is told the step (1) the commit belongs to.
const env = { STEP: "1" }
console.log(`plant: scratch clone of ${head.slice(0, 8)} at ${scratch}`)
const green = sh([process.execPath, "bench/ready.ts"], scratch, env)
console.log(`  baseline: ${green.text.trim().split("\n").pop()}`)
if (green.code !== 0) {
  console.log(green.text)
  process.exit(1)
}
const results: Array<{ name: string; ok: boolean; line: string }> = []
for (const plant of PLANTS) {
  if (only !== undefined && !plant.name.includes(only)) continue
  plant.apply(at)
  for (const cmd of plant.before ?? []) sh(cmd, scratch, env)
  const ran = sh(
    plant.command ?? [process.execPath, "bench/ready.ts", "--only", plant.stage, ...(plant.args ?? [])],
    scratch,
    env
  )
  const match = plant.expect.exec(ran.text)
  const ok = ran.code !== 0 && match !== null
  const line = match?.[0].split("\n").map((l) => l.trim()).filter(Boolean).join(" ... ").slice(0, 220) ??
    ran.text.trim().split("\n").slice(-12).join("\n")
  results.push({ name: plant.name, ok, line })
  console.log(
    `${ok ? "  ok  " : "  MISS"} ${plant.name} -> ${plant.stage} ${ran.code !== 0 ? "fails" : "PASSES"}: ${line}`
  )
  must(sh(["git", "reset", "--quiet", "--hard", head], scratch), "git reset")
  must(sh(["git", "clean", "-fdq"], scratch), "git clean")
}
const after = sh([process.execPath, "bench/ready.ts"], scratch, env)
console.log(`  after the plants, reset: ${after.text.trim().split("\n").pop()}`)
if (keep) console.log(`  kept ${scratch}`)
else fs.rmSync(scratch, { recursive: true, force: true })
const missed = results.filter((r) => !r.ok)
console.log(
  `plant: ${results.length - missed.length} of ${results.length} plants failed their gate as expected${
    missed.length > 0 ? `; missed: ${missed.map((r) => r.name).join("; ")}` : ""
  }`
)
process.exit(missed.length === 0 && after.code === 0 ? 0 : 1)
