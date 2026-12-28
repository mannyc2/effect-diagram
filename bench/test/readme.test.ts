import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { pets } from "../fixtures/first-drawing.ts"
import { entries, type Entry, ROOT } from "../lib/workspace.ts"

/** A file of the workspace, as text. */
const read = (file: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* fs.readFileString(path.join(ROOT, file))
  })

/** The README's first drawing: the code block after its marker, trimmed. */
const block = (readme: string) =>
  Effect.map(read(readme), (text) =>
    Option.map(
      Option.flatMap(
        String.match(text, /<!-- first drawing: bench\/fixtures\/first-drawing\.ts -->\s*```ts\n([\s\S]*?)```/),
        (found) => Option.fromNullishOr(found[1])
      ),
      String.trim
    ))

// The READMEs' first drawing is bench/fixtures/first-drawing.ts, word for word, and it draws.
layer(Layer.mergeAll(BunFileSystem.layer, Path.layer))("the READMEs' first drawing", (it) => {
  Array.forEach(
    ["README.md", "packages/effect-diagram/README.md"],
    (readme) =>
      it.effect(`${readme} shows bench/fixtures/first-drawing.ts`, () =>
        Effect.gen(function*() {
          const fixture = String.trim(yield* read("bench/fixtures/first-drawing.ts"))
          expect(yield* block(readme)).toEqual(Option.some(fixture))
        }))
  )
  it.effect("draws a pie with no error", () =>
    Effect.gen(function*() {
      const { problems, svg } = yield* pets
      expect(Array.filter(problems, (p) => p.severity === "error")).toEqual([])
      expect(String.startsWith(svg, "<svg")).toBe(true)
      expect(svg).toContain("Dogs")
    }))
})

/** What a README says under `## Entries`. */
const listed = (readme: string): string =>
  Option.getOrElse(Array.findFirst(String.split(readme, "\n## "), String.startsWith("Entries\n")), () => "")

/** Whether a README's list names an entry: in full, or beside another by its path alone, as `/Film` and `kit/Chart`. */
const names = (list: string, { pkg, subpath }: Entry): boolean =>
  Array.some(
    [`${pkg.name}${String.slice(subpath, 1)}`, String.slice(subpath, 1), String.slice(subpath, 2)],
    (name) => String.includes(list, `\`${name}\``)
  )

/** The entries a README's list names one by one, in full or as `kit/Chart`; a path with a `*` or a `<` is many. */
const paths = (list: string): ReadonlyArray<string> =>
  Array.map(
    Array.fromIterable(String.matchAll(list, /`((?:@?effect-diagram|kit)\/[\w/-]+)`/g)),
    ([, name = ""]) => name
  )

// A package's README lists every entry its `exports` have, so none is forgotten there, and no other, so none stays that
// is gone; and the repository's README those of `effect-diagram`. The types are one entry of a list.
layer(Layer.mergeAll(BunFileSystem.layer, Path.layer))("the packages' READMEs", (it) => {
  it.effect("list every entry, and none that is gone", () =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const all = yield* entries()
      const there = Array.flatMap(all, ({ pkg, subpath }) => [
        `${pkg.name}${String.slice(subpath, 1)}`,
        String.slice(subpath, 2)
      ])
      const library = Array.filter(
        all,
        ({ pkg, subpath }) =>
          subpath !== "." && !String.startsWith(subpath, "./types/") &&
          path.basename(path.dirname(pkg.dir)) === "packages"
      )
      const own = Array.groupBy(library, ({ pkg }) => path.join(path.relative(ROOT, pkg.dir), "README.md"))
      const wrong = yield* Effect.forEach(
        Record.toEntries({ ...own, "README.md": own["packages/effect-diagram/README.md"] ?? [] }),
        ([file, of]) =>
          Effect.map(read(file), (readme) => [
            ...Array.map(
              Array.filter(of, (entry) => !names(listed(readme), entry)),
              ({ subpath }) => `${file}: no ${subpath}`
            ),
            ...Array.map(
              Array.filter(paths(listed(readme)), (name) => !Array.contains(there, name)),
              (name) => `${file}: ${name} is gone`
            )
          ]),
        { concurrency: 1 }
      )
      expect(Array.flatten(wrong)).toEqual([])
    }))

  // A release goes to npm's `latest`, and `beta` stays on the last prerelease: an install that names a tag gets an old one.
  it.effect("install the release, by no tag", () =>
    Effect.gen(function*() {
      const path = yield* Path.Path
      const own = Array.map(yield* entries(), ({ pkg }) => path.join(path.relative(ROOT, pkg.dir), "README.md"))
      const tagged = yield* Effect.forEach(
        ["README.md", ...Array.dedupe(own)],
        (file) =>
          Effect.map(read(file), (readme) =>
            Array.map(
              Array.fromIterable(String.matchAll(readme, /^bun add .*\w@[a-z].*$/gm)),
              ([line]) => `${file}: ${line}`
            )),
        { concurrency: 1 }
      )
      expect(Array.flatten(tagged)).toEqual([])
    }))
})
