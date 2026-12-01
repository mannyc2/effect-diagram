/**
 * Every entry point of the package says what it is, and so does every name it exports, and every name a namespace
 * it exports holds. An entry says it in its module's header comment, a stylesheet in its first comment. A name says
 * it in the first sentence of its doc comment, read where the name is declared, through its re-exports, or of its
 * module's header where it is a namespace. It's the rule the docs page reads them by
 * (apps/sketches/diagram-docs/exported.ts), which lists a namespace's names one level down, so an entry or a name
 * the page would list with no sentence fails here first. TypeScript parses the source, through its API.
 */
import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Path } from "effect"
import { isExportDeclaration } from "typescript/ast"
import { API } from "typescript/sync"
import { docBefore, entriesOf, type Entry, reader, type Row } from "../scripts/exported.ts"

const Platform = Layer.mergeAll(BunFileSystem.layer, BunPath.layer)
const PACKAGE = new URL("..", import.meta.url).pathname

/** Each entry that says nothing of itself. */
const unsaidEntries = (entries: ReadonlyArray<Entry>): ReadonlyArray<string> => entries.filter(({ says }) => says === "").map(({ entry }) => entry)

/** Each name an entry exports that says nothing, as `<entry> <name>`. */
const unsaidNames = (entries: ReadonlyArray<Entry>): ReadonlyArray<string> =>
  entries.flatMap(({ entry, rows }) => rows.filter((row) => row.says === "").map((row) => `${entry} ${row.name}`))

/** Each namespace an entry exports, as `<entry> <namespace>`, with the names it holds. */
const namespacesOf = (entries: ReadonlyArray<Entry>): ReadonlyArray<Readonly<{ at: string; members: ReadonlyArray<Row> }>> =>
  entries.flatMap(({ entry, rows }) => rows.flatMap(({ name, members }) => (members === undefined ? [] : [{ at: `${entry} ${name}`, members }])))

/** Each name a namespace an entry exports holds that says nothing, as `<entry> <namespace>.<name>`. */
const unsaidMembers = (entries: ReadonlyArray<Entry>): ReadonlyArray<string> =>
  namespacesOf(entries).flatMap(({ at, members }) => members.filter((member) => member.says === "").map((member) => `${at}.${member.name}`))

describe("the entry points", () => {
  it.effect("each say what they are, in the header the docs page reads", () =>
    Effect.gen(function*() {
      expect(unsaidEntries(yield* entriesOf(PACKAGE))).toEqual([])
    }).pipe(Effect.provide(Platform)))

  it.effect("export names that each say what they are, as the docs page reads them", () =>
    Effect.gen(function*() {
      const entries = yield* entriesOf(PACKAGE)
      // Every entry but the stylesheet exports names, so a reader that finds none can't pass.
      expect(entries.filter(({ entry, rows }) => !entry.endsWith(".css") && rows.length === 0).map(({ entry }) => entry)).toEqual([])
      expect(unsaidNames(entries)).toEqual([])
    }).pipe(Effect.provide(Platform)))

  it.effect("re-export names with no doc comment on the statement, which the page passes by for the declaration's", () =>
    Effect.scoped(Effect.gen(function*() {
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const api = yield* Effect.acquireRelease(
        Effect.sync(() => new API({ cwd: PACKAGE })),
        (owned) => Effect.sync(() => owned.close())
      )
      const read = reader(api)
      const files = (yield* fs.readDirectory(path.join(PACKAGE, "src"), { recursive: true })).filter((file) => file.endsWith(".ts")).sort()
      // A doc comment before a module's first statement is its header, which a namespace's sentence is read from.
      const carried = (yield* Effect.forEach(
        files,
        Effect.fnUntraced(function*(file) {
          const module = yield* read(path.join(PACKAGE, "src", file))
          return module.statements
            .slice(1)
            .filter(({ node, start }) => isExportDeclaration(node) && docBefore(module, start).some((comment) => !comment.line))
            .map(({ start }) => `src/${file}:${module.text.slice(0, start).split("\n").length}`)
        })
      )).flat()
      expect(carried).toEqual([])
    })).pipe(Effect.provide(Platform)))

  it.effect("export namespaces whose names each say what they are, as the docs page lists them", () =>
    Effect.gen(function*() {
      const entries = yield* entriesOf(PACKAGE)
      // A namespace the reader finds no names in is one it failed to read.
      expect(namespacesOf(entries).filter(({ members }) => members.length === 0).map(({ at }) => at)).toEqual([])
      expect(unsaidMembers(entries)).toEqual([])
    }).pipe(Effect.provide(Platform)))

  it.effect("are read by the page's rule: an entry and a namespace by its module's header, a re-export by its declaration's comment, a namespace's names one level down", () =>
    Effect.scoped(Effect.gen(function*() {
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "effect-diagram-exports-" })
      const files: Readonly<Record<string, string>> = {
        "package.json": JSON.stringify({
          name: "pkg",
          exports: { ".": { "@effect-diagram/source": "./src/index.ts", default: "./dist/index.js" }, "./parts/*": "./src/parts/*.ts", "./bare": "./src/Bare.ts", "./look.css": "./src/look.css" }
        }),
        "src/index.ts": [
          "// The root entry.",
          "",
          'export * as Shape from "./Shape.ts"',
          'export * as Bare from "./Bare.ts"',
          'export { area as size, grow } from "./Shape.ts"',
          "",
          "/** Twice a number, e.g. two for one. And more. */",
          "export const twice = (n: number): number => n * 2",
          "",
          "export const thrice = (n: number): number => n * 3"
        ].join("\n"),
        "src/Shape.ts": [
          "/** Shapes: the outlines a node takes. */",
          'import type { Unit } from "./Unit.ts"',
          "",
          "/** The area of a box. */",
          "export const area = (width: Unit, height: Unit): Unit => width * height",
          "",
          "/** A note on the file, with a blank line after it, which says nothing of grow. */",
          "",
          "export const grow = (by: Unit): Unit => by"
        ].join("\n"),
        "src/Bare.ts": "export const bare = 1\n",
        "src/parts/a.ts": ["/** Part a, the first of the parts. */", 'import type { Unit } from "../Unit.ts"', "", "/** The part called a. */", "export const a: Unit = 1"].join("\n"),
        "src/parts/b.ts": "export const b = 2\n",
        "src/look.css": ["/* The look's tones. In light", "   and dark. */", ":root {}"].join("\n")
      }
      yield* Effect.forEach(
        Object.entries(files),
        Effect.fnUntraced(function*([rel, text]) {
          const target = path.join(folder, rel)
          yield* fs.makeDirectory(path.dirname(target), { recursive: true })
          yield* fs.writeFileString(target, text)
        }),
        { discard: true }
      )
      const entries = yield* entriesOf(folder)
      expect(
        entries.map(({ entry, says, rows }) => [entry, says, rows.map(({ name, says, members }) => (members === undefined ? [name, says] : [name, says, members.map((member) => [member.name, member.says])]))])
      ).toEqual([
        [
          "pkg",
          "The root entry.",
          [
            ["Shape", "Shapes: the outlines a node takes.", [["area", "The area of a box."], ["grow", ""]]],
            ["Bare", "", [["bare", ""]]],
            ["size", "The area of a box."],
            ["grow", ""],
            ["twice", "Twice a number, e.g. two for one."],
            ["thrice", ""]
          ]
        ],
        ["pkg/parts/*", "Part a, the first of the parts.", [["a", "The part called a."]]],
        ["pkg/bare", "", [["bare", ""]]],
        ["pkg/look.css", "The look's tones.", []]
      ])
      expect(unsaidEntries(entries)).toEqual(["pkg/bare"])
      expect(unsaidNames(entries)).toEqual(["pkg Bare", "pkg grow", "pkg thrice", "pkg/bare bare"])
      expect(unsaidMembers(entries)).toEqual(["pkg Shape.grow", "pkg Bare.bare"])
    })).pipe(Effect.provide(Platform)))
})

/** The entries whose names expose another package, Effect UI's and resvg's, each with the folder its own code is in. */
const PRESENTERS = {
  "effect-diagram/ui": "src/ui",
  "effect-diagram/png": "src/png",
  "effect-diagram/png/service": "src/png"
}

/** Each name a presenter's entry gives that its own folder declares, and each such name a namespace it exports holds. */
const ownNames = Effect.fnUntraced(function*() {
  const path = yield* Path.Path
  const entries = yield* entriesOf(PACKAGE)
  return Object.entries(PRESENTERS).flatMap(([entry, folder]) => {
    const dir = path.join(PACKAGE, folder)
    const own = (row: Row): boolean => row.at !== undefined && /:\d+$/.test(row.at) && row.at.startsWith(`${dir}/`)
    return entries
      .filter((each) => each.entry === entry)
      .flatMap(({ rows }) => rows.flatMap((row) => [row, ...(row.members ?? [])]).filter(own).map((row) => ({ entry, row })))
  })
})

describe("the presenters' entry points", () => {
  it.effect("tag each name of their own unstable, as Effect tags an API that exposes another package", () =>
    Effect.gen(function*() {
      const own = yield* ownNames()
      // Each presenter declares names of its own, so a reader that finds none can't pass.
      expect(Object.keys(PRESENTERS).filter((entry) => !own.some((each) => each.entry === entry))).toEqual([])
      expect(own.filter(({ row }) => !row.doc.join("\n").includes("@stability unstable")).map(({ entry, row }) => `${entry} ${row.name}`)).toEqual([])
    }).pipe(Effect.provide(Platform)))

  it.effect("say so in each entry's header, and why", () =>
    Effect.gen(function*() {
      const [fs, path] = yield* Effect.zip(FileSystem.FileSystem, Path.Path)
      const folders = [...new Set(Object.values(PRESENTERS))]
      const headers = yield* Effect.forEach(
        folders,
        (folder) => Effect.map(fs.readFileString(path.join(PACKAGE, folder, "index.ts")), (text) => text.split("*/")[0] ?? "")
      )
      expect(headers.map((header) => header.replace(/\n \* ?/g, " ").includes("unstable, by Effect's rule"))).toEqual(folders.map(() => true))
    }).pipe(Effect.provide(Platform)))
})
