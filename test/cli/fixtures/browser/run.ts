/**
 * `page.ts` built as a page's bundler builds it for a browser, minified, with everything it imports inside the
 * bundle, then loaded and asked to check, fix and look at the text given: the files the bundle holds, the imports the
 * bundler left out of it, the imports its code still makes, which a page can't load, the MCP server's modules it
 * still holds, its size, and the answers, as JSON, or the bundler's words where it didn't build.
 * `bun test/fixtures/browser/run.ts <text>`.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path } from "effect"
import { Argument, Command } from "effect/cli"

const failed = (cause: unknown): string => (cause instanceof AggregateError ? cause.errors.map(String).join("\n") : String(cause))

const command = Command.make(
  "browser-fixture",
  { text: Argument.String("text").pipe(Argument.withDefault("")) },
  Effect.fnUntraced(function*({ text }) {
    const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
    // The page imports the package by its name, as an app does, and an app in this repo builds it from its source condition.
    const built = yield* Effect.promise(() =>
      Bun.build({ entrypoints: [path.join(import.meta.dirname, "page.ts")], target: "browser", minify: true, metafile: true, conditions: ["@effect-diagram/source"] }).then(
        (output) => (output.success ? output : failed(output.logs.join("\n"))),
        failed
      )
    )
    if (typeof built === "string") {
      yield* Console.log(JSON.stringify({ failed: built }))
      return
    }
    const inputs = built.metafile?.inputs ?? {}
    // What the bundler left out: a Node module it puts an empty object in place of, such as node:fs, and an import
    // whose names are only types, which it drops.
    const left = [...new Set(Object.values(inputs).flatMap((input) => input.imports.filter((each) => each.external === true).map((each) => each.path)))]
    const code = yield* Effect.promise(async () => (await built.outputs[0]?.text()) ?? "")
    // What the bundle itself still imports, by name, statically or when it runs. Minified, a statement can follow
    // another on its line.
    const outside = [
      ...code.matchAll(/(?:^|[;}\n])\s*(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']/g),
      ...code.matchAll(/(?:^|[;}\n])\s*import\s*["']([^"']+)["']/g),
      ...code.matchAll(/\b(?:import|require)\(\s*["'`]([^"'`]+)["'`]\s*\)/g)
    ].map((found) => found[1])
    // effect/ai's modules the bundle still holds, by the names each gives what it defines, such as
    // "effect/ai/McpServer", which minifying keeps: the MCP server's code, which a page that serves no tool needs none of.
    const served = [...new Set(code.match(/effect\/ai\/[A-Za-z]+/g) ?? [])].sort()
    // The page is loaded from a file of its own, and the folder goes once the scope closes, so a run leaves nothing behind.
    const result = yield* Effect.scoped(Effect.gen(function*() {
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-page-" })
      const file = path.join(folder, "page.js")
      yield* fs.writeFileString(file, code)
      const page: typeof import("./page.ts") = yield* Effect.promise(() => import(file))
      const answers = yield* Effect.promise(() => page.checkAndFix(text))
      return { folder, inputs: Object.keys(inputs), left, outside, served, bytes: code.length, answers }
    }))
    yield* Console.log(JSON.stringify(result))
  })
)

Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
