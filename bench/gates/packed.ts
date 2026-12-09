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
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { hasFlag } from "../lib/cli.ts"
import * as Host from "../lib/host.ts"
import * as Json from "../lib/json.ts"
import * as Proc from "../lib/proc.ts"
import { entries, type Entry, finish, type Package, packages, ROOT } from "../lib/workspace.ts"

/** What one package's checks found: its failures, and the notes the summary prints. */
interface Found {
  readonly failures: Array<string>
  readonly notes: Array<string>
}

/** A command run to its end in `cwd`, with no colours: its exit code and its output, stdout then stderr, trimmed. */
const run = (cmd: Array.NonEmptyReadonlyArray<string>, cwd: string) =>
  Effect.map(
    Proc.run(cmd, { cwd, env: { NO_COLOR: "1" } }),
    (ran) => ({ code: ran.code, text: String.trim(`${ran.stdout}${ran.stderr}`) })
  )

/** The views' entries: DOM code on Effect UI, left out of the no-DOM check. */
const isView = (subpath: string): boolean => subpath === "./ui" || String.startsWith(subpath, "./ui/")

/** The Effect version the workspace develops against (the root package.json's devDependencies). */
const Root = Schema.fromJsonString(Schema.Struct({ devDependencies: Schema.Struct({ effect: Schema.String }) }))
const decodeRoot = Schema.decodeEffect(Root)

/** A scratch folder, deleted with the scope unless --keep asks to keep it (it says where it is). */
const scratch = (prefix: string, keep: boolean) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    return yield* Effect.acquireRelease(
      fs.makeTempDirectory({ prefix }),
      (dir) => keep ? Console.log(`  kept ${dir}`) : Effect.ignore(fs.remove(dir, { recursive: true, force: true }))
    )
  })

/** 1. The tarball's file list, against packages/<name>/etc/files.txt (rewritten with --local). */
const fileList = Effect.fnUntraced(function*(pkg: Package, tgz: string, work: string, local: boolean, found: Found) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const listed = Array.sort(
    Array.filter(
      Array.map(
        String.split((yield* run(["tar", "-tzf", tgz], work)).text, "\n"),
        (line) => String.replace(line, /^package\//, "")
      ),
      (line) => line !== "" && !String.endsWith(line, "/")
    ),
    String.Order
  )
  const listFile = path.join(pkg.dir, "etc/files.txt")
  const want = (yield* fs.exists(listFile))
    ? Array.filter(String.split(yield* fs.readFileString(listFile), "\n"), String.isNonEmpty)
    : []
  if (local) yield* fs.writeFileString(listFile, `${Array.join(listed, "\n")}\n`)
  else if (Array.join(listed, "\n") !== Array.join(want, "\n")) {
    const added = Array.filter(listed, (f) => !Array.contains(want, f))
    const gone = Array.filter(want, (f) => !Array.contains(listed, f))
    found.failures.push(
      `${pkg.name}: the tarball's files changed (+${Array.join(added, ", +") || " none"}; -${
        Array.join(gone, ", -") || " none"
      }); run \`bun run check-packed --local\` and commit etc/files.txt`
    )
  }
  const size = ByteSize.toNumberUnsafe((yield* fs.stat(tgz)).size)
  found.notes.push(`${pkg.name}: ${listed.length} files, ${size} B tarball`)
})

/**
 * 2b. The bin with nothing but the package and its peer `effect` (a bare `bunx effect-diagram`): it runs and serves
 * every type, and a PNG, whose rasterizer is the optional peer this consumer lacks, fails naming it.
 */
const bins = Effect.fnUntraced(function*(pkg: Package, consumer: string, found: Found) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  for (const name of Record.keys((pkg.json.bin ?? {}) as Record<string, string>)) {
    const bin = path.join(consumer, "node_modules/.bin", name)
    const served = yield* run([bin, "types"], consumer)
    const count = Array.filter(
      String.split(served.text, "\n"),
      (line) => /^\w+: /.test(line) && !String.startsWith(line, "error:")
    ).length
    if (served.code !== 0 || count !== 33) {
      found.failures.push(
        `${pkg.name}: \`${name} types\` with only effect installed served ${count} types\n${served.text}`
      )
    }
    yield* fs.writeFileString(path.join(consumer, "a.mmd"), "flowchart LR\n  a --> b\n")
    const png = yield* run([bin, "draw", "a.mmd", "--png", "a.png"], consumer)
    if (png.code === 0 || !String.includes(png.text, "bun add @resvg/resvg-wasm")) {
      found.failures.push(`${pkg.name}: \`${name} draw --png\` without resvg did not name the package\n${png.text}`)
    } else {found.notes.push(
        `${pkg.name}: \`${name}\` runs with only effect installed (${count} types; no PNG names resvg)`
      )}
  }
})

/**
 * 3. TypeScript 7 consumers: every entry with DOM, by two resolutions; the core without DOM, where only errors in the
 * package's own declarations count.
 */
const typeChecks = Effect.fnUntraced(
  function*(
    pkg: Package,
    consumer: string,
    own: ReadonlyArray<Entry>,
    quoted: ReadonlyArray<string>,
    found: Found
  ) {
    const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
    const tsc7 = path.join(ROOT, "node_modules/.bin/tsc")
    const use = (file: string, from: ReadonlyArray<string>) =>
      fs.writeFileString(
        path.join(consumer, file),
        `${Array.join(Array.map(from, (s, at) => `import * as M${at} from ${s}`), "\n")}\nexport const all = [${
          Array.join(Array.map(from, (_, at) => `M${at}`), ", ")
        }]\n`
      )
    const core = Array.filter(quoted, (_, at) => !isView(own[at]!.subpath))
    const views = quoted.length - core.length
    yield* use("every.ts", quoted)
    yield* use("core.ts", core)
    const base = {
      target: "ES2022",
      strict: true,
      exactOptionalPropertyTypes: true,
      noEmit: true,
      types: [] as Array<string>,
      skipLibCheck: false
    }
    const dom = ["ES2023", "DOM"]
    const every = `${quoted.length} entries, ${views} of them views`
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
      const config = path.join(consumer, `tsconfig.${String.replace(variant.name, /[^a-z]+/gi, "-")}.json`)
      yield* Json.write(config, { compilerOptions: variant.options, files: [variant.file] })
      const checked = yield* run([process.execPath, "--bun", tsc7, "-p", config, "--pretty", "false"], consumer)
      const errors = Array.filter(String.split(checked.text, "\n"), (line) => /error TS\d+/.test(line))
      const counted = variant.ownOnly
        ? Array.filter(
          errors,
          (line) => String.includes(line, `node_modules/${pkg.name}/`) || String.startsWith(line, variant.file)
        )
        : errors
      if (counted.length > 0 || (checked.code !== 0 && errors.length === 0)) {
        found.failures.push(
          `${pkg.name}: TypeScript 7 (${variant.name}) reports ${counted.length} errors:\n${
            Array.join(Array.take(counted.length > 0 ? counted : [checked.text], 10), "\n")
          }`
        )
      } else {
        const outside = variant.ownOnly && errors.length > 0
          ? ` (${errors.length} errors outside the package not counted)`
          : ""
        found.notes.push(`${pkg.name}: TypeScript 7 ${variant.name} (${variant.what}): ok${outside}`)
      }
    }
  }
)

/** 2. A consumer installs the package, with the workspace's packages it depends on from their tarballs. */
const consume = Effect.fnUntraced(function*(
  pkg: Package,
  tgz: string,
  work: string,
  tarballs: ReadonlyMap<string, string>,
  effectVersion: string,
  found: Found
) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const consumer = path.join(work, "consumer")
  yield* fs.makeDirectory(consumer)
  const siblings = Array.flatMap(Record.keys((pkg.json.dependencies ?? {}) as Record<string, string>), (name) => {
    const file = tarballs.get(name)
    return file === undefined ? [] : [[name, file] as const]
  })
  const overrides = Record.fromEntries(Array.map(siblings, ([name, file]) => [name, `file:${file}`] as const))
  yield* fs.writeFileString(
    path.join(consumer, "package.json"),
    `${yield* Json.line({ name: "consumer", private: true, type: "module", overrides })}\n`
  )
  const added = yield* run(
    [process.execPath, "add", "--silent", tgz, ...Array.map(siblings, ([, file]) => file), `effect@${effectVersion}`],
    consumer
  )
  if (added.code !== 0) {
    found.failures.push(`${pkg.name}: the consumer could not install the tarball\n${added.text}`)
    return
  }
  const own = Array.filter(yield* entries(), (entry) => entry.pkg.name === pkg.name)
  const specifiers = Array.map(
    own,
    (entry) => entry.subpath === "." ? pkg.name : `${pkg.name}/${String.slice(entry.subpath, 2)}`
  )
  const quoted = yield* Effect.forEach(specifiers, (s) => Json.line(s), { concurrency: 1 })
  yield* fs.writeFileString(
    path.join(consumer, "imports.ts"),
    `const names: Record<string, number> = {}\n${
      Array.join(Array.map(quoted, (s) => `names[${s}] = Object.keys(await import(${s})).length`), "\n")
    }\nconsole.log(JSON.stringify(names))\n`
  )
  const imported = yield* run([process.execPath, "imports.ts"], consumer)
  if (imported.code !== 0) found.failures.push(`${pkg.name}: bun could not import every entry\n${imported.text}`)
  else if (specifiers.length > 0) {
    const last = Option.getOrElse(Array.last(String.split(imported.text, "\n")), () => "")
    found.notes.push(`${pkg.name}: bun imports ${specifiers.length} entries (names per entry ${last})`)
  }
  yield* bins(pkg, consumer, found)
  // A package with no entries (the command's) has none to type-check.
  if (specifiers.length > 0) yield* typeChecks(pkg, consumer, own, quoted, found)
})

Host.main(Effect.gen(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const local = hasFlag("--local")
  const keep = hasFlag("--keep")
  // --tarball <file>, once per package: check those archives (the ones a release will publish) instead of packing.
  const argv = Array.drop(process.argv, 2)
  const given = Array.flatMap(argv, (arg, at) => (argv[at - 1] === "--tarball" ? [path.resolve(arg)] : []))
  const root = yield* decodeRoot(yield* fs.readFileString(path.join(ROOT, "package.json")))
  const published = Array.filter(yield* packages(), (p) => p.json.private !== true)
  const found: Found = { failures: [], notes: [] }
  yield* Effect.scoped(Effect.gen(function*() {
    const packs = yield* scratch("ed-packs-", keep)
    // 1. Every tarball first, since a package's consumer installs those of the packages it depends on.
    const tarballs = new Map<string, string>()
    for (const pkg of published) {
      const named = `${pkg.name}-${pkg.json.version}.tgz`
      const packed = given.length > 0
        ? { code: Array.some(given, (file) => path.basename(file) === named) ? 0 : 1, text: Array.join(given, "\n") }
        : yield* run([process.execPath, "pm", "pack", "--destination", packs, "--quiet"], pkg.dir)
      const tarball = Array.last(
        Array.filter(Array.map(String.split(packed.text, "\n"), String.trim), String.endsWith(named))
      )
      if (packed.code !== 0 || Option.isNone(tarball)) found.failures.push(`${pkg.name}: no ${named}\n${packed.text}`)
      else {
        tarballs.set(
          pkg.name,
          path.isAbsolute(tarball.value) ? tarball.value : path.join(packs, path.basename(tarball.value))
        )
      }
    }
    for (const pkg of published) {
      const tgz = tarballs.get(pkg.name)
      if (tgz === undefined) continue
      yield* Effect.scoped(Effect.gen(function*() {
        const work = yield* scratch("ed-packed-", keep)
        yield* fileList(pkg, tgz, work, local, found)
        yield* consume(pkg, tgz, work, tarballs, root.devDependencies.effect, found)
      }))
    }
  }))
  yield* Effect.forEach(found.notes, (line) => Console.log(`  ${line}`), { concurrency: 1, discard: true })
  yield* finish("check-packed", found.failures, `${found.notes.length} checks`)
}))
