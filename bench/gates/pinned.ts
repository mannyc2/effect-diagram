/**
 * The pinned-error gate. Every `// @ts-expect-error` in a type test names the TypeScript codes it expects, before its
 * reason (`// @ts-expect-error TS2345 a millisecond is not a pixel`), and the line under it must fail with exactly
 * those codes. A bare directive passes on any error at all, a misspelt name included, so it proves nothing.
 *
 * Each type test is copied to bench/runs/pinned with its directives blanked (every line stays where it was), the
 * copies are compiled with the Effect-patched tsc, and each directive's line is held to its codes. An error on a line
 * no directive names fails too.
 *
 *   bun bench/gates/pinned.ts            check
 *   bun bench/gates/pinned.ts --codes    print each directive with the codes tsc gives its line, to pin them
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as HashSet from "effect/HashSet"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { hasFlag } from "../lib/cli.ts"
import { walk } from "../lib/files.ts"
import * as Host from "../lib/host.ts"
import * as Json from "../lib/json.ts"
import { run } from "../lib/proc.ts"
import { finish, folders, ROOT } from "../lib/workspace.ts"

/**
 * A directive: where it is and the line it holds (1-based: the first line after it that is code, as tsc reads it), the
 * codes it names, and the words after them.
 */
interface Directive {
  readonly file: string
  readonly line: number
  readonly target: number
  readonly codes: ReadonlyArray<string>
  readonly reason: string
}

const DIRECTIVE = /^\s*\/\/\s*@ts-expect-error\b(.*)$/
const CODES = /^\s*((?:TS\d+[\s,]*)*)(.*)$/
const ERROR = /^(.+?)\((\d+),\d+\): error (TS\d+): /

const isTypeTest = (name: string): boolean => String.endsWith(name, ".type.test.ts")

const isCode = (line: string): boolean => {
  const t = String.trim(line)
  return String.isNonEmpty(t) && !String.startsWith("//")(t)
}

/** The 1-based line a directive at index `at` holds: the next line that is code. */
const targetOf = (lines: ReadonlyArray<string>, at: number): number =>
  Option.match(Array.findFirstIndex(Array.drop(lines, at + 1), isCode), {
    onNone: () => at + 2,
    onSome: (i) => at + 2 + i
  })

/** The directives of one file, from its text. */
const directivesOf = (file: string, text: string): ReadonlyArray<Directive> => {
  const lines = String.split(text, "\n")
  return Array.filterMap(lines, (line, at) => {
    const m = DIRECTIVE.exec(line)
    if (m === null) return Result.failVoid
    const rest = CODES.exec(m[1] ?? "")
    const codes = Array.filter(String.split(rest?.[1] ?? "", /[\s,]+/), String.isNonEmpty)
    return Result.succeed({
      file,
      line: at + 1,
      target: targetOf(lines, at),
      codes,
      reason: String.trim(rest?.[2] ?? "")
    })
  })
}

const RELATIVE = /(from\s+|import\s*\(\s*)"(\.{1,2}\/[^"]+)"/g

/**
 * The text as the copy holds it: each directive line blanked to a plain comment (so every other line keeps its
 * number), and each relative import made absolute, so the copy reads the files beside the original.
 */
const copied = (text: string, dir: string, path: Path.Path): string =>
  Array.join(
    Array.map(String.split(text, "\n"), (line) =>
      DIRECTIVE.test(line)
        ? "// (pinned)"
        : Array.reduce(
          Array.fromIterable(String.matchAll(RELATIVE)(line)),
          line,
          (out, m) => String.replace(`"${m[2] ?? ""}"`, `"${path.resolve(dir, m[2] ?? "")}"`)(out)
        )),
    "\n"
  )

/** Errors tsc printed, keyed `file:line`, each line's codes in order. */
const errorsOf = (out: string, copies: string, path: Path.Path): HashMap.HashMap<string, ReadonlyArray<string>> =>
  Array.reduce(String.split(out, "\n"), HashMap.empty<string, ReadonlyArray<string>>(), (acc, line) => {
    const m = ERROR.exec(line)
    if (m === null) return acc
    const key = `${path.relative(copies, path.resolve(ROOT, m[1] ?? ""))}:${m[2]}`
    return HashMap.set(acc, key, [...Option.getOrElse(HashMap.get(acc, key), () => []), m[3] ?? ""])
  })

const ExportTarget = Schema.Union([
  Schema.Null,
  Schema.String,
  Schema.Struct({ "@effect-diagram/source": Schema.optionalKey(Schema.String) })
])
const PackageManifest = Schema.fromJsonString(Schema.Struct({
  name: Schema.String,
  exports: Schema.optionalKey(Schema.Record(Schema.String, ExportTarget))
}))
const decodeManifest = Schema.decodeUnknownEffect(PackageManifest)

/** Map every workspace package's `@effect-diagram/source` export so copied type tests resolve `@effect-diagram/*`. */
const workspacePaths = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const map: Record<string, ReadonlyArray<string>> = {}
  const pkgsRoot = path.join(ROOT, "packages")
  for (const name of yield* folders(pkgsRoot)) {
    const dir = path.join(pkgsRoot, name)
    const manifest = path.join(dir, "package.json")
    if (!(yield* fs.exists(manifest))) continue
    const pkg = yield* decodeManifest(yield* fs.readFileString(manifest))
    for (const [sub, target] of Record.toEntries(pkg.exports ?? {})) {
      const src = target === null
        ? undefined
        : typeof target === "string"
        ? target
        : target["@effect-diagram/source"]
      if (src === undefined) continue
      const spec = sub === "." ? pkg.name : `${pkg.name}/${String.slice(sub, 2)}`
      map[spec] = [path.resolve(dir, src)]
    }
  }
  return map
})

const same = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  Array.join(Array.sort(Array.dedupe(a), String.Order), " ") ===
    Array.join(Array.sort(Array.dedupe(b), String.Order), " ")

Host.main(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const roots = [path.join(ROOT, "packages"), path.join(ROOT, "apps"), path.join(ROOT, "examples")]
  const found = yield* Effect.forEach(roots, (dir) => walk(dir, isTypeTest), { concurrency: 1 })
  const files = Array.sort(
    Array.filter(Array.flatten(found), (f) => !String.includes("/node_modules/")(f)),
    String.Order
  )
  const copies = path.join(ROOT, "bench/runs/pinned")
  yield* fs.makeDirectory(copies, { recursive: true })
  const directives = Array.flatten(
    yield* Effect.forEach(files, (file) =>
      Effect.gen(function*() {
        const text = yield* fs.readFileString(file)
        const rel = path.relative(ROOT, file)
        const target = path.join(copies, rel)
        yield* fs.makeDirectory(path.dirname(target), { recursive: true })
        yield* fs.writeFileString(target, copied(text, path.dirname(file), path))
        return directivesOf(rel, text)
      }), { concurrency: 1 })
  )
  yield* Json.write(path.join(copies, "tsconfig.json"), {
    extends: path.join(ROOT, "tsconfig.base.json"),
    compilerOptions: { types: ["node"], noEmit: true, paths: yield* workspacePaths },
    include: Array.map(files, (f) => path.relative(ROOT, f))
  })
  const tsc = path.join(ROOT, "node_modules/.bin", "tsc")
  const ran = yield* run([
    process.execPath,
    "--bun",
    tsc,
    "-p",
    path.join(copies, "tsconfig.json"),
    "--pretty",
    "false"
  ], { cwd: ROOT })
  const errors = errorsOf(`${ran.stdout}\n${ran.stderr}`, copies, path)
  const codesAt = (d: Directive): ReadonlyArray<string> =>
    Option.getOrElse(HashMap.get(errors, `${d.file}:${d.target}`), () => [])

  if (hasFlag("--codes")) {
    yield* Effect.forEach(
      directives,
      (d) => Console.log(`${d.file}:${d.line}: ${Array.join(codesAt(d), " ") || "(compiles)"}  ${d.reason}`),
      {
        concurrency: 1,
        discard: true
      }
    )
    return
  }

  const named = HashSet.fromIterable(Array.map(directives, (d) => `${d.file}:${d.target}`))
  const failures = [
    ...Array.filterMap(directives, (d) => {
      const got = codesAt(d)
      if (d.codes.length === 0) {
        return Result.succeed(`${d.file}:${d.line}: names no code (tsc gives ${Array.join(got, " ") || "none"})`)
      }
      if (got.length === 0) return Result.succeed(`${d.file}:${d.line}: expects ${Array.join(d.codes, " ")}, compiles`)
      return same(d.codes, got)
        ? Result.failVoid
        : Result.succeed(`${d.file}:${d.line}: expects ${Array.join(d.codes, " ")}, tsc gives ${Array.join(got, " ")}`)
    }),
    ...Array.filterMap(
      Array.fromIterable(HashMap.toEntries(errors)),
      ([at, codes]) =>
        HashSet.has(named, at) ? Result.failVoid : Result.succeed(`${at}: ${Array.join(codes, " ")} under no directive`)
    )
  ]
  yield* finish("pinned", failures, `${directives.length} directives in ${files.length} type tests`)
}))
