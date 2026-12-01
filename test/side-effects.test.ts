/**
 * A bundler leaves out a module the package says does nothing when it's imported, unless something it exports is
 * used. `import "effect-diagram/board.css"` uses nothing, so the stylesheet arrives only if `sideEffects` in
 * package.json names it. Each name there is a file the package has, so a file that moves can't leave its old path
 * behind, and every stylesheet an entry gives is named.
 */
import { describe, expect, it } from "@effect/vitest"
import { existsSync } from "node:fs"
import { join } from "node:path"
import manifest from "../package.json" with { type: "json" }

const PACKAGE = new URL("..", import.meta.url).pathname

/** The file a path is read from in this repo: a built file in `dist`, which isn't kept, by the source it's built from. */
const sourceOf = (path: string): string => path.replace(/^\.\/dist\/(.*)\.js$/, "./$1.ts")

describe("the files a bundler keeps whole", () => {
  it("are files the package has", () => {
    expect(manifest.sideEffects.length).toBeGreaterThan(0)
    expect(manifest.sideEffects.filter((path) => !existsSync(join(PACKAGE, sourceOf(path))))).toEqual([])
  })

  it("hold every stylesheet an entry gives", () => {
    const stylesheets = Object.values(manifest.exports).flatMap((target) => (typeof target === "string" && target.endsWith(".css") ? [target] : []))
    expect(stylesheets.length).toBeGreaterThan(0)
    expect(stylesheets.filter((path) => !manifest.sideEffects.includes(path))).toEqual([])
  })
})
