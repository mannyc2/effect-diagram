/**
 * check-packed: each package as npm will ship it, used by a consumer (today's scripts/check-packed.sh, on bun).
 *
 *   bun bench/gates/packed.ts [--local] [--keep] [--tarball <file.tgz>]...
 *
 * 1. `bun pm pack` (its prepack builds dist/), or the `--tarball` given for it (`<name>-<version>.tgz`), and the
 *    tarball's file list against packages/<name>/etc/files.txt (`--local` rewrites the list after an intended change).
 * 2. A scratch consumer installs the tarball with Effect at the dev version, and the tarballs of the workspace's
 *    packages it depends on (as a release publishes them together), and bun imports every entry; the bin runs there
 *    with nothing else installed (a bare `bunx`), and a PNG names the optional peer it needs.
 * 3. TypeScript 7, the TypeScript effect-diagram supports for its consumers (the user's ruling), type-checks the
 *    installed package three ways, with skipLibCheck false: bundler resolution and nodenext, each over every entry
 *    with DOM (the views, `./ui` and `./ui/testing`, as soon as step 12 makes them); and the core entries without
 *    DOM (lib ES2023 only; only errors in the package's own declarations count, since Effect's declarations are not
 *    ours to hold to that).
 */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { hasFlag } from "../lib/cli.ts"
import { entries, finish, packages, ROOT } from "../lib/workspace.ts"

const local = hasFlag("--local")
const keep = hasFlag("--keep")
// --tarball <file>, once per package: check those archives (the ones a release will publish) instead of packing.
const given = process.argv.slice(2).flatMap((arg, at, all) => (all[at - 1] === "--tarball" ? [path.resolve(arg)] : []))
const failures: Array<string> = []
const notes: Array<string> = []
const run = (cmd: ReadonlyArray<string>, cwd: string) => {
  const out = Bun.spawnSync([...cmd], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, NO_COLOR: "1" } })
  return { code: out.exitCode ?? 1, text: `${out.stdout.toString()}${out.stderr.toString()}`.trim() }
}
const tsc7 = path.join(ROOT, "node_modules/.bin/tsc")
/** The views' entries: DOM code on Effect UI, left out of the no-DOM check. */
const isView = (subpath: string): boolean => subpath === "./ui" || subpath.startsWith("./ui/")
const effectVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).devDependencies
  .effect as string

const published = packages().filter((p) => p.json.private !== true)
const packs = fs.mkdtempSync(path.join(os.tmpdir(), "ed-packs-"))
// 1. Every tarball first, since a package's consumer installs those of the packages it depends on.
const tarballs = new Map<string, string>()
for (const pkg of published) {
  const named = `${pkg.name}-${pkg.json.version}.tgz`
  const packed = given.length > 0
    ? { code: given.some((file) => path.basename(file) === named) ? 0 : 1, text: given.join("\n") }
    : run([process.execPath, "pm", "pack", "--destination", packs, "--quiet"], pkg.dir)
  const tarball = packed.text.split("\n").map((line) => line.trim()).filter((line) => line.endsWith(named)).pop()
  if (packed.code !== 0 || tarball === undefined) failures.push(`${pkg.name}: no ${named}\n${packed.text}`)
  else tarballs.set(pkg.name, path.isAbsolute(tarball) ? tarball : path.join(packs, path.basename(tarball)))
}
for (const pkg of published) {
  const tgz = tarballs.get(pkg.name)
  if (tgz === undefined) continue
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "ed-packed-"))
  try {
    // 1. Its file list.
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

    // 2. A consumer installs it, with the workspace's packages it depends on from their tarballs, not the registry.
    const consumer = path.join(work, "consumer")
    fs.mkdirSync(consumer)
    const siblings = Object.keys(pkg.json.dependencies ?? {}).flatMap((name) => {
      const file = tarballs.get(name)
      return file === undefined ? [] : [[name, file] as const]
    })
    const overrides = Object.fromEntries(siblings.map(([name, file]) => [name, `file:${file}`]))
    fs.writeFileSync(
      path.join(consumer, "package.json"),
      `${JSON.stringify({ name: "consumer", private: true, type: "module", overrides })}\n`
    )
    const added = run(
      [process.execPath, "add", "--silent", tgz, ...siblings.map(([, file]) => file), `effect@${effectVersion}`],
      consumer
    )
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
    else if (specifiers.length > 0) {
      notes.push(
        `${pkg.name}: bun imports ${specifiers.length} entries (names per entry ${imported.text.split("\n").pop()})`
      )
    }

    // 2b. The bin with nothing but the package and its peer `effect` (a bare `bunx effect-diagram`): it runs and
    // serves every type, and a PNG, whose rasterizer is the optional peer this consumer lacks, fails naming it.
    for (const [name] of Object.entries((pkg.json.bin ?? {}) as Record<string, string>)) {
      const bin = path.join(consumer, "node_modules/.bin", name)
      const served = run([bin, "types"], consumer)
      const count = served.text.split("\n").filter((line) => /^\w+: /.test(line) && !line.startsWith("error:")).length
      if (served.code !== 0 || count !== 33) {
        failures.push(`${pkg.name}: \`${name} types\` with only effect installed served ${count} types\n${served.text}`)
      }
      fs.writeFileSync(path.join(consumer, "a.mmd"), "flowchart LR\n  a --> b\n")
      const png = run([bin, "draw", "a.mmd", "--png", "a.png"], consumer)
      if (png.code === 0 || !png.text.includes("bun add @resvg/resvg-wasm")) {
        failures.push(`${pkg.name}: \`${name} draw --png\` without resvg did not name the package\n${png.text}`)
      } else notes.push(`${pkg.name}: \`${name}\` runs with only effect installed (${count} types; no PNG names resvg)`)
    }

    // 3. TypeScript 7 consumers: every entry with DOM, by two resolutions; the core without DOM. A package with no
    // entries (the command's) has none to check.
    if (specifiers.length === 0) continue
    const use = (file: string, from: ReadonlyArray<string>): void =>
      fs.writeFileSync(
        path.join(consumer, file),
        `${from.map((s, at) => `import * as M${at} from ${JSON.stringify(s)}`).join("\n")}\nexport const all = [${
          from.map((_, at) => `M${at}`).join(", ")
        }]\n`
      )
    const core = specifiers.filter((_, at) => !isView(own[at]!.subpath))
    const views = specifiers.length - core.length
    use("every.ts", specifiers)
    use("core.ts", core)
    const base = {
      target: "ES2022",
      strict: true,
      exactOptionalPropertyTypes: true,
      noEmit: true,
      types: [] as Array<string>,
      skipLibCheck: false
    }
    const dom = ["ES2023", "DOM"]
    const every = `${specifiers.length} entries, ${views} of them views`
    const variants = [
      {
        name: "bundler, skipLibCheck false",
        file: "every.ts",
        what: `${every}, DOM`,
        options: { ...base, module: "ESNext", moduleResolution: "bundler", lib: dom },
        ownOnly: false
      },
      {
        name: "nodenext",
        file: "every.ts",
        what: `${every}, DOM`,
        options: { ...base, module: "NodeNext", moduleResolution: "NodeNext", lib: dom },
        ownOnly: false
      },
      {
        name: "core without DOM",
        file: "core.ts",
        what: `${core.length} core entries, lib ES2023`,
        options: { ...base, module: "ESNext", moduleResolution: "bundler", lib: ["ES2023"] },
        ownOnly: true
      }
    ]
    for (const variant of variants) {
      const config = path.join(consumer, `tsconfig.${variant.name.replace(/[^a-z]+/gi, "-")}.json`)
      fs.writeFileSync(
        config,
        `${JSON.stringify({ compilerOptions: variant.options, files: [variant.file] }, null, 2)}\n`
      )
      const checked = run([process.execPath, "--bun", tsc7, "-p", config, "--pretty", "false"], consumer)
      const errors = checked.text.split("\n").filter((line) => /error TS\d+/.test(line))
      const counted = variant.ownOnly
        ? errors.filter((line) => line.includes(`node_modules/${pkg.name}/`) || line.startsWith(variant.file))
        : errors
      if (counted.length > 0 || (checked.code !== 0 && errors.length === 0)) {
        failures.push(
          `${pkg.name}: TypeScript 7 (${variant.name}) reports ${counted.length} errors:\n${
            (counted.length > 0 ? counted : [checked.text]).slice(0, 10).join("\n")
          }`
        )
      } else {notes.push(
          `${pkg.name}: TypeScript 7 ${variant.name} (${variant.what}): ok${
            variant.ownOnly && errors.length > 0 ? ` (${errors.length} errors outside the package not counted)` : ""
          }`
        )}
    }
  } finally {
    if (keep) console.log(`  kept ${work}`)
    else fs.rmSync(work, { recursive: true, force: true })
  }
}
if (keep) console.log(`  kept ${packs}`)
else fs.rmSync(packs, { recursive: true, force: true })
for (const line of notes) console.log(`  ${line}`)
finish("check-packed", failures, `${notes.length} checks`)
