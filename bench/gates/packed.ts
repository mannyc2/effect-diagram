/**
 * check-packed: each package as npm will ship it, used by a consumer (today's scripts/check-packed.sh, on bun).
 *
 *   bun bench/gates/packed.ts [--local] [--keep] [--built] [--tarball <file.tgz>]...
 *
 * 1. Every package built once, in dependency order (bench/build.ts; --built takes the dist/ there is, as `ready` builds
 *    it once before), and packed by `bun pm pack`, a few at a time, each into a folder
 *    of its own, since two names can give one file name (`@effect-diagram/cli` and `effect-diagram-cli` both pack to
 *    `effect-diagram-cli-<version>.tgz`, from packages/cli and apps/cli); or the `--tarball`s given, each known by the
 *    package.json inside it. Each tarball's file list is held to its folder's etc/files.txt (`--local` rewrites the
 *    list after an intended change).
 * 2. A scratch consumer installs the tarball with Effect at the dev version, and the tarballs of the workspace's
 *    packages it depends on, all the way down (as a release publishes them together), and bun imports every entry;
 *    the bin runs there with nothing else installed (a bare `bunx`), and a PNG names the optional peer it needs.
 * 3. TypeScript 7, the TypeScript effect-diagram supports for its consumers (the user's ruling), type-checks the
 *    installed package three ways, with skipLibCheck false: bundler resolution and nodenext, each over every entry
 *    with DOM (the views, `./ui` and `./ui/testing`, as soon as step 12 makes them); and the core entries without
 *    DOM (lib ES2023 only; only errors in the package's own declarations count, since Effect's declarations are not
 *    ours to hold to that).
 * 4. Then the optional peers of the package and of those it depends on, at the dev versions, join the consumer: bun
 *    imports every entry again, and the bin draws a PNG.
 *
 * Each package's checks, 1 to 4, run in a consumer of its own, a few packages at once; the report lists them in the
 * packages' order.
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
import { dependenciesOf, entries, type Entry, finish, type Package, packages, ROOT } from "../lib/workspace.ts"

/** How many packages are packed, or checked in their consumers, at once. */
const AT_ONCE = 4

/** What one package's checks found: its failures, and the notes the summary prints. */
interface Found {
  readonly failures: Array<string>
  readonly notes: Array<string>
}

/**
 * A command run to its end in `cwd`, with no colours and any variables given: its exit code and its output, stdout
 * then stderr, trimmed.
 */
const run = (cmd: Array.NonEmptyReadonlyArray<string>, cwd: string, env?: Readonly<Record<string, string>>) =>
  Effect.map(
    Proc.run(cmd, { cwd, env: { NO_COLOR: "1", ...env } }),
    (ran) => ({ code: ran.code, text: String.trim(`${ran.stdout}${ran.stderr}`) })
  )

/** The views' entries: DOM code on Effect UI, left out of the no-DOM check. */
const isView = (subpath: string): boolean => subpath === "./ui" || String.startsWith(subpath, "./ui/")

/** The versions the workspace develops against: the root package.json's devDependencies (Effect, the peers). */
const Root = Schema.fromJsonString(Schema.Struct({ devDependencies: Schema.Record(Schema.String, Schema.String) }))
const decodeRoot = Schema.decodeEffect(Root)

/** The name a tarball's package.json gives it. */
const Manifest = Schema.fromJsonString(Schema.Struct({ name: Schema.String }))
const decodeManifest = Schema.decodeEffect(Manifest)

/** The packages of the workspace a package depends on, all the way down, in dependency order. */
const closureOf = (pkg: Package, all: ReadonlyArray<Package>): ReadonlyArray<Package> => {
  const below = (p: Package): ReadonlyArray<Package> =>
    Array.flatMap(dependenciesOf(p, all), (dep) => Array.append(below(dep), dep))
  const names = Array.map(below(pkg), (p) => p.name)
  return Array.filter(all, (p) => Array.contains(names, p.name))
}

/** The optional peers of some packages, each `name@version` at the version the workspace develops against. */
const optionalPeers = (of: ReadonlyArray<Package>, versions: Readonly<Record<string, string>>) =>
  Array.dedupe(Array.flatMap(of, (pkg) =>
    Array.flatMap(
      Record.keys((pkg.json.peerDependenciesMeta ?? {}) as Record<string, unknown>),
      (name) => Option.match(Record.get(versions, name), { onNone: () => [], onSome: (v) => [`${name}@${v}`] })
    )))

/** A scratch folder, deleted with the scope unless --keep asks to keep it (it says where it is). */
const scratch = (prefix: string, keep: boolean) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    return yield* Effect.acquireRelease(
      fs.makeTempDirectory({ prefix }),
      (dir) => keep ? Console.log(`  kept ${dir}`) : Effect.ignore(fs.remove(dir, { recursive: true, force: true }))
    )
  })

/**
 * Where the consumers' installs keep what they unpack, from the root. Bun's own cache is the user's, and bun never
 * lets go of a tarball it unpacked from a file: one a package each run, under a path no later run has. In a cache of
 * their own those go with the run (`installs`), and what came from npm (some 116 MB) stays for the next. Each checkout
 * has its own, so the first run in a new worktree downloads all of it and needs the network.
 */
const CACHE = "node_modules/.cache/check-packed"

/** The installs' cache, made for the run: the tarballs unpacked into it (`@T@…`) are removed as the scope closes. */
const installs = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dir = path.join(ROOT, CACHE)
  yield* Effect.acquireRelease(
    fs.makeDirectory(dir, { recursive: true }),
    () =>
      Effect.ignore(Effect.flatMap(fs.readDirectory(dir), (names) =>
        Effect.forEach(
          Array.filter(names, String.startsWith("@T@")),
          (name) => fs.remove(path.join(dir, name), { recursive: true, force: true }),
          { concurrency: AT_ONCE, discard: true }
        )))
  )
})

/** 1. The tarball's file list, against the package folder's etc/files.txt (rewritten with --local). */
const fileList = Effect.fnUntraced(function*(pkg: Package, tgz: string, work: string, local: boolean, found: Found) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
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
  if (local) {
    yield* fs.makeDirectory(path.dirname(listFile), { recursive: true })
    yield* fs.writeFileString(listFile, `${Array.join(listed, "\n")}\n`)
  } else if (Array.join(listed, "\n") !== Array.join(want, "\n")) {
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
 * 2b. The bin with nothing but the package, those it depends on and their peer `effect` (a bare `bunx effect-diagram`):
 * it runs and serves every type, and a PNG, whose rasterizer is the optional peer this consumer lacks, fails naming it.
 */
const bins = Effect.fnUntraced(function*(pkg: Package, consumer: string, found: Found) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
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

/** 4b. The bin once the optional peers are installed: a PNG is drawn, with the faces its package ships. */
const binsWithPeers = Effect.fnUntraced(function*(pkg: Package, consumer: string, found: Found) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  for (const name of Record.keys((pkg.json.bin ?? {}) as Record<string, string>)) {
    const bin = path.join(consumer, "node_modules/.bin", name)
    const out = path.join(consumer, "b.png")
    const drawn = yield* run([bin, "draw", "a.mmd", "--png", out], consumer)
    const bytes = (yield* fs.exists(out)) ? yield* fs.readFile(out) : new Uint8Array()
    // A PNG's signature: 0x89, then "PNG".
    if (drawn.code !== 0 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
      found.failures.push(`${pkg.name}: \`${name} draw --png\` with the optional peers drew no PNG\n${drawn.text}`)
    } else found.notes.push(`${pkg.name}: \`${name} draw --png\` with the optional peers draws ${bytes.length} B`)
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
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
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

/** 2a. bun imports every entry of the installed package, and says how many names each has. */
const imports = Effect.fnUntraced(
  function*(pkg: Package, consumer: string, quoted: ReadonlyArray<string>, found: Found, how: string) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.writeFileString(
      path.join(consumer, "imports.ts"),
      `const names: Record<string, number> = {}\n${
        Array.join(Array.map(quoted, (s) => `names[${s}] = Object.keys(await import(${s})).length`), "\n")
      }\nconsole.log(JSON.stringify(names))\n`
    )
    const imported = yield* run([process.execPath, "imports.ts"], consumer)
    if (imported.code !== 0) {
      found.failures.push(`${pkg.name}: bun could not import every entry ${how}\n${imported.text}`)
    } else {
      const last = Option.getOrElse(Array.last(String.split(imported.text, "\n")), () => "")
      found.notes.push(`${pkg.name}: bun imports ${quoted.length} entries ${how} (names per entry ${last})`)
    }
  }
)

/** 2. A consumer installs the package, with the workspace's packages it depends on from their tarballs. */
const consume = Effect.fnUntraced(function*(
  pkg: Package,
  tgz: string,
  work: string,
  tarballs: ReadonlyMap<string, string>,
  closure: ReadonlyArray<Package>,
  versions: Readonly<Record<string, string>>,
  found: Found
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const consumer = path.join(work, "consumer")
  yield* fs.makeDirectory(consumer)
  const siblings = Array.flatMap(closure, (dep) => {
    const file = tarballs.get(dep.name)
    return file === undefined ? [] : [[dep.name, file] as const]
  })
  const overrides = Record.fromEntries(Array.map(siblings, ([name, file]) => [name, `file:${file}`] as const))
  yield* fs.writeFileString(
    path.join(consumer, "package.json"),
    `${yield* Json.line({ name: "consumer", private: true, type: "module", overrides })}\n`
  )
  const effect = Option.getOrElse(Record.get(versions, "effect"), () => "latest")
  // bun extracts each tarball it installs in a temp folder and leaves it there: this one, removed with the consumer.
  const tmp = path.join(work, "tmp")
  yield* fs.makeDirectory(tmp)
  const installing = { TMPDIR: tmp, BUN_TMPDIR: tmp, BUN_INSTALL_CACHE_DIR: path.join(ROOT, CACHE) }
  const added = yield* run(
    [process.execPath, "add", "--silent", tgz, ...Array.map(siblings, ([, file]) => file), `effect@${effect}`],
    consumer,
    installing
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
  if (specifiers.length > 0) yield* imports(pkg, consumer, quoted, found, "")
  yield* bins(pkg, consumer, found)
  // A package with no entries (the command's) has none to type-check.
  if (specifiers.length > 0) yield* typeChecks(pkg, consumer, own, quoted, found)
  // 4. The optional peers of the package and of those it depends on.
  const peers = optionalPeers([...closure, pkg], versions)
  if (peers.length === 0) return
  const peered = yield* run([process.execPath, "add", "--silent", ...peers], consumer, installing)
  if (peered.code !== 0) {
    found.failures.push(`${pkg.name}: the consumer could not add ${Array.join(peers, ", ")}\n${peered.text}`)
    return
  }
  if (specifiers.length > 0) yield* imports(pkg, consumer, quoted, found, `with ${Array.join(peers, ", ")}`)
  yield* binsWithPeers(pkg, consumer, found)
})

/** The tarball of each package: packed here, or among those given, known by the package.json inside each. */
const tarballsOf = Effect.fnUntraced(function*(
  published: ReadonlyArray<Package>,
  given: ReadonlyArray<string>,
  packs: string,
  found: Found,
  built: boolean
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tarballs = new Map<string, string>()
  if (given.length > 0) {
    for (const file of given) {
      const inside = yield* run(["tar", "-xOzf", file, "package/package.json"], packs)
      const manifest = yield* Effect.option(decodeManifest(inside.text))
      if (inside.code !== 0 || Option.isNone(manifest)) found.failures.push(`${file}: no package.json inside`)
      else tarballs.set(manifest.value.name, file)
    }
    for (const pkg of published) if (!tarballs.has(pkg.name)) found.failures.push(`${pkg.name}: no --tarball for it`)
    return tarballs
  }
  // Built once, in dependency order (unless --built says it is), then packed with the build left out of each pack.
  if (!built) {
    const build = yield* run([process.execPath, path.join(ROOT, "bench/build.ts")], ROOT)
    if (build.code !== 0) {
      found.failures.push(`the build failed\n${build.text}`)
      return tarballs
    }
  }
  const packed = yield* Effect.forEach(published, (pkg) =>
    Effect.gen(function*() {
      // A folder per package, named by its folder from the root (packages-cli, apps-cli): both clis are "cli" by name.
      const destination = path.join(packs, String.replace(path.relative(ROOT, pkg.dir), /[\\/]/g, "-"))
      yield* fs.makeDirectory(destination, { recursive: true })
      const ran = yield* run(
        [process.execPath, "pm", "pack", "--ignore-scripts", "--destination", destination, "--quiet"],
        pkg.dir
      )
      const tarball = Array.last(
        Array.filter(Array.map(String.split(ran.text, "\n"), String.trim), String.endsWith(".tgz"))
      )
      return { pkg, destination, ran, tarball }
    }), { concurrency: AT_ONCE })
  for (const { destination, pkg, ran, tarball } of packed) {
    if (ran.code !== 0 || Option.isNone(tarball)) found.failures.push(`${pkg.name}: no tarball\n${ran.text}`)
    else {
      tarballs.set(
        pkg.name,
        path.isAbsolute(tarball.value) ? tarball.value : path.join(destination, path.basename(tarball.value))
      )
    }
  }
  return tarballs
})

Host.main(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const local = hasFlag("--local")
  const keep = hasFlag("--keep")
  const built = hasFlag("--built")
  // --tarball <file>, once per package: check those archives (the ones a release will publish) instead of packing.
  const argv = Array.drop(process.argv, 2)
  const given = Array.flatMap(argv, (arg, at) => (argv[at - 1] === "--tarball" ? [path.resolve(arg)] : []))
  const root = yield* decodeRoot(yield* fs.readFileString(path.join(ROOT, "package.json")))
  const all = yield* packages()
  const published = Array.filter(all, (p) => p.json.private !== true)
  const found: Found = { failures: [], notes: [] }
  yield* Effect.scoped(Effect.gen(function*() {
    const packs = yield* scratch("ed-packs-", keep)
    yield* installs
    // 1. Every tarball first, since a package's consumer installs those of the packages it depends on.
    const tarballs = yield* tarballsOf(published, given, packs, found, built)
    const each = yield* Effect.forEach(published, (pkg) => {
      const tgz = tarballs.get(pkg.name)
      const own: Found = { failures: [], notes: [] }
      if (tgz === undefined) return Effect.succeed(own)
      return Effect.scoped(Effect.gen(function*() {
        const work = yield* scratch("ed-packed-", keep)
        yield* fileList(pkg, tgz, work, local, own)
        yield* consume(pkg, tgz, work, tarballs, closureOf(pkg, published), root.devDependencies, own)
        return own
      }))
    }, { concurrency: AT_ONCE })
    for (const own of each) {
      found.failures.push(...own.failures)
      found.notes.push(...own.notes)
    }
  }))
  yield* Effect.forEach(found.notes, (line) => Console.log(`  ${line}`), { concurrency: 1, discard: true })
  yield* finish("check-packed", found.failures, `${found.notes.length} checks`)
}))
