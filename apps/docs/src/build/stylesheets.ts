/**
 * The stylesheets, minified: the site's (src/style.css), and the design system's, assets/ui.css (src/ui: the
 * foundations, the page's ground, then each component's own, in /design's order); and the fonts they name. Every
 * class a page on ui.css writes is one ui.css styles, or the library's (`ed-`).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Ref from "effect/Ref"
import * as String from "effect/String"
import { appDir } from "../files.ts"
import { specs } from "../ui/registry.ts"
import * as Tokens from "../ui/tokens.ts"
import { Pages, uiSheet } from "./pages.ts"
import { BuildError, Folders, write } from "./site.ts"

const minify = (css: string): string => {
  const bare = String.replace(css, /\/\*[\s\S]*?\*\//g, "")
  return String.trim(String.replace(String.replace(bare, /\s+/g, " "), /\s*([{};])\s*/g, "$1"))
}

/** The classes a page's HTML writes. */
const classesOf = (html: string): ReadonlyArray<string> =>
  Array.flatMap(Array.fromIterable(String.matchAll(html, /\bclass="([^"]*)"/g)), (m) => String.split(m[1]!, /\s+/))

/** The fonts: the library's faces, which the drawings use, and the design system's display face with its licence. */
const fonts = Effect.fnUntraced(function*(repo: string, dist: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const to = path.join(dist, "assets/fonts")
  yield* fs.makeDirectory(to, { recursive: true })
  for (const font of ["geist-sub.woff2", "geist-latin.woff2", "geist-mono-latin.woff2"]) {
    yield* fs.copyFile(path.join(repo, "packages/effect-diagram/fonts", font), path.join(to, font))
  }
  yield* fs.copyFile(path.join(appDir, "src/ui/fonts/fraunces-display.woff2"), path.join(to, "fraunces-display.woff2"))
  yield* fs.copyFile(path.join(appDir, "src/ui/fonts/OFL.txt"), path.join(to, "fraunces-OFL.txt"))
})

export const stylesheets = Effect.fn("docs/build/stylesheets/stylesheets")(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { dist, repo } = yield* Folders
  const read = (file: string) => fs.readFileString(path.join(appDir, file))
  yield* write("assets/site.css", minify(yield* read("src/style.css")))
  const base = yield* read("src/ui/base.css")
  const own = yield* Effect.forEach(specs, (s) => read(`src/ui/${s.name}.css`), { concurrency: 1 })
  const ui = minify(Array.join([Tokens.css(), base, ...own], "\n"))
  yield* write(uiSheet, ui)
  const styled: ReadonlySet<string> = new Set(
    Array.map(Array.fromIterable(String.matchAll(ui, /\.(-?[a-z_][\w-]*)/g)), (m) => m[1]!)
  )
  const written = Array.fromIterable(new Set(Array.flatMap(yield* Ref.get((yield* Pages).onUi), classesOf)))
  const stray = Array.filter(written, (c) => c !== "" && !styled.has(c) && !String.startsWith(c, "ed-"))
  if (stray.length > 0) {
    return yield* new BuildError({
      message: `pages on ui.css write classes it never styles: ${Array.join(stray, ", ")}`
    })
  }
  yield* fonts(repo, dist)
})
