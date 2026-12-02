/**
 * The API report gate: API Extractor over each package's built declarations, every export at once. The gate writes
 * dist/__api__.d.ts re-exporting each entry as a namespace (`export * as types_flowchart_draw from
 * "./types/flowchart/draw.js"`), so one run covers the whole public surface, and compares the report with the one
 * committed at packages/<name>/etc/<name>.api.md. A changed surface fails until the report is updated:
 *
 *   bun bench/gates/api.ts            check (CI and `ready`)
 *   bun bench/gates/api.ts --local    rewrite the committed reports after an intended API change
 */
import { Extractor, ExtractorConfig } from "@microsoft/api-extractor"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { entries, finish, packages, ROOT } from "../lib/workspace.ts"

const local = process.argv.includes("--local")
const failures: Array<string> = []
const done: Array<string> = []
const all = entries()
for (const pkg of packages()) {
  const own = all.filter((entry) => entry.pkg.name === pkg.name)
  if (own.length === 0) continue
  const build = Bun.spawnSync([process.execPath, path.join(ROOT, "bench/build.ts"), pkg.name], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe"
  })
  if (build.exitCode !== 0) {
    failures.push(`${pkg.name}: the build failed\n${build.stdout.toString()}${build.stderr.toString()}`)
    continue
  }
  const dist = path.join(pkg.dir, "dist")
  const name = (
    subpath: string
  ): string => (subpath === "." ? "index" : subpath.slice(2).replace(/[^A-Za-z0-9]+/g, "_"))
  const lines = own.map((entry) => {
    const rel = path.relative(path.join(pkg.dir, "src"), entry.file).replace(/\.tsx?$/, ".js")
    return `export * as ${name(entry.subpath)} from "./${rel}"`
  })
  const combined = path.join(dist, "__api__.d.ts")
  fs.writeFileSync(combined, `${lines.join("\n")}\n`)
  const etc = path.join(pkg.dir, "etc")
  fs.mkdirSync(etc, { recursive: true })
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ed-api-"))
  const config = ExtractorConfig.prepare({
    configObject: {
      projectFolder: pkg.dir,
      mainEntryPointFilePath: combined,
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
      apiReport: { enabled: true, reportFileName: `${pkg.name}.api.md`, reportFolder: etc, reportTempFolder: temp },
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
  })
  const result = Extractor.invoke(config, {
    localBuild: local,
    showVerboseMessages: false,
    messageCallback: (message) => {
      if (message.logLevel === "warning" || message.logLevel === "error") console.error(`  ${message.text}`)
      message.handled = message.logLevel !== "error" && message.logLevel !== "warning" ? message.handled : true
    }
  })
  fs.rmSync(combined, { force: true })
  fs.rmSync(temp, { recursive: true, force: true })
  const report = path.relative(ROOT, path.join(etc, `${pkg.name}.api.md`))
  if (!result.succeeded || result.errorCount > 0) {
    failures.push(`${pkg.name}: API Extractor failed (${result.errorCount} errors, ${result.warningCount} warnings)`)
  }
  if (result.apiReportChanged && !local) {
    failures.push(
      `${pkg.name}: the public API changed and ${report} was not updated (run \`bun run api --local\` and commit the report)`
    )
  }
  done.push(`${pkg.name} ${own.length} entries -> ${report}${local && result.apiReportChanged ? " (rewritten)" : ""}`)
}
for (const line of done) console.log(`  ${line}`)
finish("api", failures, `${done.length} packages`)
