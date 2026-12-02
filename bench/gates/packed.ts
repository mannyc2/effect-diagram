/**
 * check-packed: the package as npm will ship it, used by a consumer (today's scripts/check-packed.sh, on bun).
 *
 *   bun bench/gates/packed.ts [--local] [--keep] [--tarball <file.tgz>]
 *
 * 1. `bun pm pack` (its prepack builds dist/) and the tarball's file list against packages/<name>/etc/files.txt
 *    (`--local` rewrites the list after an intended change).
 * 2. A scratch consumer installs the tarball with Effect at the dev version, and bun imports every entry.
 * 3. TypeScript 5.9 type-checks a file importing every core entry, three ways: bundler resolution with skipLibCheck
 *    false; nodenext; and without DOM (lib ES2023 only; only errors in the package's own declarations count, since
 *    Effect's declarations are not ours to hold to that).
 * 4. Once the views exist (`./ui` and `./ui/testing`, step 12), TypeScript 7 type-checks a file importing them, with
 *    DOM, bundler resolution and skipLibCheck false. The views are DOM code, and Effect 4.2.0's effect/ui
 *    declarations fail TypeScript 5.9 with skipLibCheck false (TS2589 and TS2636 in ui/Component.d.ts) and pass 7.
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { entries, finish, packages, ROOT } from "../lib/workspace.ts"

const local = process.argv.includes("--local")
const keep = process.argv.includes("--keep")
// --tarball <file>: check that archive (the one a release will publish) instead of packing one.
const given = process.argv.includes("--tarball")
  ? path.resolve(process.argv[process.argv.indexOf("--tarball") + 1]!)
  : undefined
const failures: Array<string> = []
const notes: Array<string> = []
const run = (cmd: ReadonlyArray<string>, cwd: string) => {
  const out = Bun.spawnSync([...cmd], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, NO_COLOR: "1" } })
  return { code: out.exitCode ?? 1, text: `${out.stdout.toString()}${out.stderr.toString()}`.trim() }
}
const tsc59 = path.join(ROOT, "node_modules/typescript-5.9/lib/tsc.js")
const tsc7 = path.join(ROOT, "node_modules/.bin/tsc")
/** The views' entries: DOM code on Effect UI, checked apart from the core. */
const isView = (subpath: string): boolean => subpath === "./ui" || subpath.startsWith("./ui/")
const effectVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).devDependencies
  .effect as string

for (const pkg of packages().filter((p) => p.json.private !== true)) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "ed-packed-"))
  try {
    // 1. The tarball and its file list.
    const packed = given !== undefined
      ? { code: 0, text: given }
      : run([process.execPath, "pm", "pack", "--destination", work, "--quiet"], pkg.dir)
    const tarball = packed.text.split("\n").map((line) => line.trim()).filter((line) => line.endsWith(".tgz")).pop()
    if (packed.code !== 0 || tarball === undefined) {
      failures.push(`${pkg.name}: bun pm pack failed\n${packed.text}`)
      continue
    }
    const tgz = path.isAbsolute(tarball) ? tarball : path.join(work, path.basename(tarball))
    const listed = run(["tar", "-tzf", tgz], work).text.split("\n").map((line) => line.replace(/^package\//, ""))
      .filter((line) => line !== "" && !line.endsWith("/")).sort()
    const listFile = path.join(pkg.dir, "etc/files.txt")
    const want = fs.existsSync(listFile) ? fs.readFileSync(listFile, "utf8").split("\n").filter(Boolean) : []
    if (local) fs.writeFileSync(listFile, `${listed.join("\n")}\n`)
    else if (listed.join("\n") !== want.join("\n")) {
      const added = listed.filter((f) => !want.includes(f))
      const gone = want.filter((f) => !listed.includes(f))
      failures.push(
        `${pkg.name}: the tarball's files changed (+${added.join(", +") || " none"}; -${
          gone.join(", -") || " none"
        }); run \`bun run check-packed --local\` and commit etc/files.txt`
      )
    }
    notes.push(`${pkg.name}: ${listed.length} files, ${fs.statSync(tgz).size} B tarball`)

    // 2. A consumer installs it and imports every entry.
    const consumer = path.join(work, "consumer")
    fs.mkdirSync(consumer)
    fs.writeFileSync(
      path.join(consumer, "package.json"),
      `${JSON.stringify({ name: "consumer", private: true, type: "module" })}\n`
    )
    const added = run([process.execPath, "add", "--silent", tgz, `effect@${effectVersion}`], consumer)
    if (added.code !== 0) {
      failures.push(`${pkg.name}: the consumer could not install the tarball\n${added.text}`)
      continue
    }
    const own = entries().filter((entry) => entry.pkg.name === pkg.name)
    const specifiers = own.map((entry) => (entry.subpath === "." ? pkg.name : `${pkg.name}/${entry.subpath.slice(2)}`))
    fs.writeFileSync(
      path.join(consumer, "imports.ts"),
      `const names: Record<string, number> = {}\n${
        specifiers.map((s) => `names[${JSON.stringify(s)}] = Object.keys(await import(${JSON.stringify(s)})).length`)
          .join("\n")
      }\nconsole.log(JSON.stringify(names))\n`
    )
    const imported = run([process.execPath, "imports.ts"], consumer)
    if (imported.code !== 0) failures.push(`${pkg.name}: bun could not import every entry\n${imported.text}`)
    else {notes.push(
        `${pkg.name}: bun imports ${specifiers.length} entries (names per entry ${imported.text.split("\n").pop()})`
      )}

    // 3. TypeScript 5.9 consumers of the core, and 4. a TypeScript 7 consumer of the views once they exist.
    const use = (file: string, from: ReadonlyArray<string>): void =>
      fs.writeFileSync(
        path.join(consumer, file),
        `${from.map((s, at) => `import * as M${at} from ${JSON.stringify(s)}`).join("\n")}\nexport const all = [${
          from.map((_, at) => `M${at}`).join(", ")
        }]\n`
      )
    const views = specifiers.filter((_, at) => isView(own[at]!.subpath))
    use("types.ts", specifiers.filter((_, at) => !isView(own[at]!.subpath)))
    if (views.length > 0) use("views.ts", views)
    const base = {
      target: "ES2022",
      strict: true,
      exactOptionalPropertyTypes: true,
      noEmit: true,
      types: [] as Array<string>,
      skipLibCheck: false
    }
    const bundler = { ...base, module: "ESNext", moduleResolution: "bundler", lib: ["ES2023", "DOM"] }
    const variants = [
      { name: "bundler, skipLibCheck false", ts: "5.9", file: "types.ts", options: bundler, ownOnly: false },
      {
        name: "nodenext",
        ts: "5.9",
        file: "types.ts",
        options: { ...base, module: "NodeNext", moduleResolution: "NodeNext", lib: ["ES2023", "DOM"] },
        ownOnly: false
      },
      {
        name: "no DOM",
        ts: "5.9",
        file: "types.ts",
        options: { ...base, module: "ESNext", moduleResolution: "bundler", lib: ["ES2023"] },
        ownOnly: true
      },
      ...(views.length === 0 ? [] : [
        { name: "views, DOM, skipLibCheck false", ts: "7", file: "views.ts", options: bundler, ownOnly: false }
      ])
    ]
    for (const variant of variants) {
      const config = path.join(consumer, `tsconfig.${variant.name.replace(/[^a-z]+/gi, "-")}.json`)
      fs.writeFileSync(
        config,
        `${JSON.stringify({ compilerOptions: variant.options, files: [variant.file] }, null, 2)}\n`
      )
      const checked = run(
        variant.ts === "7" ? [process.execPath, "--bun", tsc7, "-p", config] : [process.execPath, tsc59, "-p", config],
        consumer
      )
      const errors = checked.text.split("\n").filter((line) => /error TS\d+/.test(line))
      const counted = variant.ownOnly
        ? errors.filter((line) => line.includes(`node_modules/${pkg.name}/`) || line.startsWith(variant.file))
        : errors
      if (counted.length > 0) {
        failures.push(
          `${pkg.name}: TypeScript ${variant.ts} (${variant.name}) reports ${counted.length} errors:\n${
            counted.slice(0, 10).join("\n")
          }`
        )
      } else {notes.push(
          `${pkg.name}: TypeScript ${variant.ts} ${variant.name}: ok${
            variant.ownOnly && errors.length > 0 ? ` (${errors.length} errors outside the package not counted)` : ""
          }`
        )}
    }
    if (views.length === 0) notes.push(`${pkg.name}: no views yet (./ui, ./ui/testing): the TypeScript 7 check waits`)
  } finally {
    if (keep) console.log(`  kept ${work}`)
    else fs.rmSync(work, { recursive: true, force: true })
  }
}
for (const line of notes) console.log(`  ${line}`)
finish("check-packed", failures, `${notes.length} checks`)
