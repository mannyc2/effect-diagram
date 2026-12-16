/**
 * The API reports, written on demand to review the public surface (a module's curation, a release): API Extractor over
 * each package's built declarations, every export at once. It writes dist/__api__.d.ts re-exporting each entry as a
 * namespace (`export * as types_flowchart_draw from "./types/flowchart/draw.js"`), so one run covers the whole public
 * surface, and a report per package, `<name>.api.md`, the name without its scope. The umbrella's report follows its
 * re-exports into the packages it depends on, so it is the whole public surface at the paths users import. Nothing is
 * committed and nothing is compared: while v2 is a clean break, every change to the API is meant, and the packed gate
 * already type-checks what each package ships as a consumer would. Diff two runs' folders to see what changed.
 *
 *   bun run api [--out <dir>] [--built]    the reports in <dir> (bench/runs/api unless given; bench/runs is not
 *                                          committed), after building every package unless --built says it is
 */
import { Extractor, ExtractorConfig, type ExtractorMessage } from "@microsoft/api-extractor"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { flag, hasFlag } from "./lib/cli.ts"
import * as Host from "./lib/host.ts"
import * as Proc from "./lib/proc.ts"
import { dependenciesOf, entries, type Entry, finish, type Package, packages, ROOT, unscoped } from "./lib/workspace.ts"

/** API Extractor threw before it could report. */
class ExtractorThrew
  extends Schema.TaggedError<ExtractorThrew, { readonly "~effect-diagram/bench/ExtractorThrew": unique symbol }>()(
    "ExtractorThrew",
    {
      pkg: Schema.String,
      error: Schema.String
    }
  )
{
  override get message(): string {
    return `${this.pkg}: API Extractor threw: ${this.error}`
  }
}

/** One package's verdict: its failures, and the line it adds to the summary once checked. */
interface Checked {
  readonly failures: ReadonlyArray<string>
  readonly done: ReadonlyArray<string>
}

/** The package that re-exports the others at the paths of the one-package layout. */
const UMBRELLA = "effect-diagram"

/** A namespace name for an entry: `./types/flowchart/draw` becomes `types_flowchart_draw`. */
const name = (subpath: string): string =>
  subpath === "." ? "index" : String.replace(String.slice(subpath, 2), /[^A-Za-z0-9]+/g, "_")

/** API Extractor's report of the combined declarations, with the warnings and errors it said. */
const extract = Effect.fnUntraced(function*(
  pkg: Package,
  combined: string,
  out: string,
  bundled: ReadonlyArray<string>
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const temp = yield* fs.makeTempDirectoryScoped({ prefix: "ed-api-" })
  const said: Array<string> = []
  const result = yield* Effect.try({
    try: () =>
      Extractor.invoke(
        ExtractorConfig.prepare({
          configObject: {
            projectFolder: pkg.dir,
            mainEntryPointFilePath: combined,
            bundledPackages: [...bundled],
            compiler: {
              overrideTsconfig: {
                compilerOptions: {
                  strict: true,
                  skipLibCheck: true,
                  module: "esnext",
                  moduleResolution: "bundler",
                  target: "es2022",
                  lib: ["es2023", "dom"]
                },
                include: [combined]
              }
            },
            apiReport: {
              enabled: true,
              reportFileName: `${unscoped(pkg.name)}.api.md`,
              reportFolder: out,
              reportTempFolder: temp
            },
            docModel: { enabled: false },
            dtsRollup: { enabled: false },
            tsdocMetadata: { enabled: false },
            messages: {
              extractorMessageReporting: { "ae-missing-release-tag": { logLevel: "none" as never } },
              tsdocMessageReporting: { default: { logLevel: "none" as never } }
            }
          },
          configObjectFullPath: path.join(pkg.dir, "api-extractor.json"),
          packageJsonFullPath: path.join(pkg.dir, "package.json")
        }),
        {
          localBuild: true,
          showVerboseMessages: false,
          messageCallback: (message: ExtractorMessage) => {
            if (message.logLevel === "warning" || message.logLevel === "error") said.push(`  ${message.text}`)
            message.handled = message.logLevel !== "error" && message.logLevel !== "warning" ? message.handled : true
          }
        }
      ),
    catch: (error) => new ExtractorThrew({ pkg: pkg.name, error: globalThis.String(error) })
  })
  yield* Effect.forEach(said, (line) => Console.error(line), { concurrency: 1, discard: true })
  return result
}, Effect.scoped)

/** A package's built dist, its entries combined, and API Extractor's report of them written in `out`. */
const report = Effect.fnUntraced(function*(
  pkg: Package,
  own: ReadonlyArray<Entry>,
  bundled: ReadonlyArray<string>,
  out: string
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dist = path.join(pkg.dir, "dist")
  if (!(yield* fs.exists(dist))) {
    return { failures: [`${pkg.name}: no dist/ to check (run \`bun run build\` first)`], done: [] } satisfies Checked
  }
  const lines = Array.map(own, (entry) => {
    const rel = String.replace(path.relative(path.join(pkg.dir, "src"), entry.file), /\.tsx?$/, ".js")
    return `export * as ${name(entry.subpath)} from "./${rel}"`
  })
  const combined = path.join(dist, "__api__.d.ts")
  yield* fs.writeFileString(combined, `${Array.join(lines, "\n")}\n`)
  const result = yield* extract(pkg, combined, out, bundled).pipe(
    Effect.ensuring(Effect.ignore(fs.remove(combined, { force: true })))
  )
  const written = path.relative(ROOT, path.join(out, `${unscoped(pkg.name)}.api.md`))
  const failures = !result.succeeded || result.errorCount > 0
    ? [`${pkg.name}: API Extractor failed (${result.errorCount} errors, ${result.warningCount} warnings)`]
    : []
  return { failures, done: [`${pkg.name} ${own.length} entries -> ${written}`] } satisfies Checked
})

Host.main(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const out = path.resolve(flag("--out") ?? path.join(ROOT, "bench/runs/api"))
  yield* fs.makeDirectory(out, { recursive: true })
  const all = yield* entries()
  const pkgs = yield* packages()
  // Every package built once, each level of the dependency order at once, unless --built says it is.
  if (!hasFlag("--built")) {
    const build = yield* Proc.run([process.execPath, path.join(ROOT, "bench/build.ts")], { cwd: ROOT })
    if (build.code !== 0) return yield* finish("api", [`the build failed\n${build.stdout}${build.stderr}`], "no build")
  }
  const checked = yield* Effect.forEach(pkgs, (pkg) => {
    const own = Array.filter(all, (entry) => entry.pkg.name === pkg.name)
    // The umbrella only re-exports: its report follows them into the packages it depends on.
    const bundled = pkg.name === UMBRELLA ? Array.map(dependenciesOf(pkg, pkgs), (dep) => dep.name) : []
    return own.length === 0 ? Effect.succeed<Checked>({ failures: [], done: [] }) : report(pkg, own, bundled, out)
  }, { concurrency: 1 })
  const done = Array.flatMap(checked, (c) => c.done)
  yield* Effect.forEach(done, (line) => Console.log(`  ${line}`), { concurrency: 1, discard: true })
  yield* finish("api", Array.flatMap(checked, (c) => c.failures), `${done.length} packages`)
}))
