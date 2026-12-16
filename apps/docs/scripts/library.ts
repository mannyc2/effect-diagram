/**
 * The library's source as one tree, as it read before the package was split: the `src/` folders of `effect-diagram`
 * and of every workspace package it depends on (the groups of docs/layout.md), each file by its path from its `src/`
 * (`internal/svg/writer.ts`). The umbrella re-exports each group's entry at the entry's own path (its `src/Svg.ts` is
 * `export * from "@effect-diagram/render/Svg"`), so a path it shares with a group is the group's file, and the
 * re-export is left out. Before the split the tree is packages/effect-diagram/src alone.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { walk } from "../../../bench/lib/files.ts"
import { dependenciesOf, entries, type Package, packages, ROOT } from "../../../bench/lib/workspace.ts"

/** The package users import, which re-exports the others. */
export const UMBRELLA = "effect-diagram"

/** A file of the library's source. */
export interface SourceFile {
  /** Its path from its package's `src/`: `internal/svg/writer.ts`. */
  readonly path: string
  /** The file, absolute. */
  readonly file: string
  /** The package that holds it. */
  readonly pkg: Package
}

/** Two packages hold a file at one path, neither of them the umbrella: the tree would hide one of the two. */
export class SharedPath
  extends Schema.TaggedError<SharedPath, { readonly "~effect-diagram/docs/SharedPath": unique symbol }>()(
    "SharedPath",
    {
      path: Schema.String,
      packages: Schema.String
    }
  )
{
  override get message(): string {
    return `${this.packages} both hold src/${this.path}`
  }
}

const isUmbrella = (pkg: Package): boolean => pkg.name === UMBRELLA

/** The library's packages: the umbrella and every workspace package it depends on, near or far, in dependency order. */
export const libraryPackages = Effect.fn("docs/scripts/library/libraryPackages")(function*(root: string = ROOT) {
  const all = yield* packages(root)
  const reach = (from: ReadonlyArray<Package>): ReadonlyArray<Package> => {
    const next = Array.dedupeWith(
      Array.flatMap(from, (pkg) => [pkg, ...dependenciesOf(pkg, all)]),
      (a: Package, b: Package) => a.name === b.name
    )
    return next.length === from.length ? from : reach(next)
  }
  const library = reach(Array.filter(all, isUmbrella))
  return Array.filter(all, (pkg) => Array.some(library, (held) => held.name === pkg.name))
})

/** Every file of the library's source, in path order; the umbrella's re-exports left out. */
export const sourceFiles = Effect.fn("docs/scripts/library/sourceFiles")(function*(root: string = ROOT) {
  const path = yield* Path.Path
  const library = yield* libraryPackages(root)
  const listed = yield* Effect.forEach(library, (pkg) => {
    const src = path.join(pkg.dir, "src")
    return Effect.map(
      walk(src, () => true),
      (files) => Array.map(files, (file): SourceFile => ({ path: path.relative(src, file), file, pkg }))
    )
  }, { concurrency: 1 })
  const held = yield* Effect.forEach(
    Record.values(Array.groupBy(Array.flatten(listed), (f) => f.path)),
    (same) => {
      const own = Array.filter(same, (f) => !isUmbrella(f.pkg))
      if (own.length > 1) {
        return Effect.fail(
          new SharedPath({ path: same[0].path, packages: Array.join(Array.map(own, (f) => f.pkg.name), " and ") })
        )
      }
      return Effect.succeed(Option.getOrElse(Array.head(own), () => same[0]))
    },
    { concurrency: 1 }
  )
  return Array.sort(held, Order.mapInput(String.Order, (f: SourceFile) => f.path))
})

/**
 * A file's path from the `src/` of the library package that holds it (an umbrella's re-export too), or none for a file
 * outside them: the reader of a bundle's inputs.
 */
export const pathOf = Effect.fn("docs/scripts/library/pathOf")(function*(root: string = ROOT) {
  const path = yield* Path.Path
  const dirs = Array.map(yield* libraryPackages(root), (pkg) => path.join(pkg.dir, "src"))
  return (file: string): Option.Option<string> =>
    Option.map(
      Array.findFirst(dirs, (dir) => String.startsWith(file, `${dir}${path.sep}`)),
      (dir) => path.relative(dir, file)
    )
})

/**
 * Each entry of the library's packages by the specifier that imports it (`@effect-diagram/render/Svg`,
 * `effect-diagram/Svg`), as its file's path from its package's `src/` (`Svg.ts`).
 */
export const specifiers = Effect.fn("docs/scripts/library/specifiers")(function*(root: string = ROOT) {
  const path = yield* Path.Path
  const library = Array.map(yield* libraryPackages(root), (pkg) => pkg.name)
  return Record.fromEntries(
    Array.flatMap(yield* entries(root), (entry) =>
      Array.contains(library, entry.pkg.name)
        ? [
          [
            entry.subpath === "." ? entry.pkg.name : `${entry.pkg.name}/${String.slice(entry.subpath, 2)}`,
            path.relative(path.join(entry.pkg.dir, "src"), entry.file)
          ] as const
        ]
        : [])
  )
})
