/**
 * The API report gate: API Extractor over each package's built declarations, every export at once. The gate writes
 * dist/__api__.d.ts re-exporting each entry as a namespace (`export * as types_flowchart_draw from
 * "./types/flowchart/draw.js"`), so one run covers the whole public surface, and compares the report with the one
 * committed at packages/<folder>/etc/<name>.api.md, the name without its scope. A changed surface fails until the report
 * is updated. The umbrella's report follows its re-exports into the packages it depends on, so it is the whole public
 * surface at the paths users import, as before the split:
 *
 *   bun bench/gates/api.ts            check (CI and `ready`)
 *   bun bench/gates/api.ts --local    rewrite the committed reports after an intended API change
 */
import { Extractor, ExtractorConfig, type ExtractorMessage } from "@microsoft/api-extractor"
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { hasFlag } from "../lib/cli.ts"
import * as Host from "../lib/host.ts"
import * as Proc from "../lib/proc.ts"
import {
  dependenciesOf,
  entries,
  type Entry,
  finish,
  type Package,
  packages,
  ROOT,
  unscoped
} from "../lib/workspace.ts"

/** API Extractor threw before it could report. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
class ExtractorThrew extends Schema.TaggedError<ExtractorThrew>()("ExtractorThrew", {
  pkg: Schema.String,
  error: Schema.String
}) {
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
  etc: string,
  bundled: ReadonlyArray<string>,
  local: boolean
) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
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
              reportFolder: etc,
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
          localBuild: local,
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

/** A package's dist built, its entries combined, and API Extractor's report held to the committed one. */
const check = Effect.fnUntraced(function*(
  pkg: Package,
  own: ReadonlyArray<Entry>,
  bundled: ReadonlyArray<string>,
  local: boolean
) {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const build = yield* Proc.run([process.execPath, path.join(ROOT, "bench/build.ts"), pkg.name], { cwd: ROOT })
  if (build.code !== 0) {
    return { failures: [`${pkg.name}: the build failed\n${build.stdout}${build.stderr}`], done: [] } satisfies Checked
  }
  const dist = path.join(pkg.dir, "dist")
  const lines = Array.map(own, (entry) => {
    const rel = String.replace(path.relative(path.join(pkg.dir, "src"), entry.file), /\.tsx?$/, ".js")
    return `export * as ${name(entry.subpath)} from "./${rel}"`
  })
  const combined = path.join(dist, "__api__.d.ts")
  yield* fs.writeFileString(combined, `${Array.join(lines, "\n")}\n`)
  const etc = path.join(pkg.dir, "etc")
  yield* fs.makeDirectory(etc, { recursive: true })
  const result = yield* extract(pkg, combined, etc, bundled, local).pipe(
    Effect.ensuring(Effect.ignore(fs.remove(combined, { force: true })))
  )
  const report = path.relative(ROOT, path.join(etc, `${unscoped(pkg.name)}.api.md`))
  const failures = [
    ...(!result.succeeded || result.errorCount > 0
      ? [`${pkg.name}: API Extractor failed (${result.errorCount} errors, ${result.warningCount} warnings)`]
      : []),
    ...(result.apiReportChanged && !local
      ? [
        `${pkg.name}: the public API changed and ${report} was not updated (run \`bun run api --local\` and commit the report)`
      ]
      : [])
  ]
  const rewritten = local && result.apiReportChanged ? " (rewritten)" : ""
  return { failures, done: [`${pkg.name} ${own.length} entries -> ${report}${rewritten}`] } satisfies Checked
})

Host.main(Effect.gen(function*() {
  const local = hasFlag("--local")
  const all = yield* entries()
  const pkgs = yield* packages()
  const checked = yield* Effect.forEach(pkgs, (pkg) => {
    const own = Array.filter(all, (entry) => entry.pkg.name === pkg.name)
    // The umbrella only re-exports: its report follows them into the packages it depends on.
    const bundled = pkg.name === UMBRELLA ? Array.map(dependenciesOf(pkg, pkgs), (dep) => dep.name) : []
    return own.length === 0 ? Effect.succeed<Checked>({ failures: [], done: [] }) : check(pkg, own, bundled, local)
  }, { concurrency: 1 })
  const done = Array.flatMap(checked, (c) => c.done)
  yield* Effect.forEach(done, (line) => Console.log(`  ${line}`), { concurrency: 1, discard: true })
  yield* finish("api", Array.flatMap(checked, (c) => c.failures), `${done.length} packages`)
}))
