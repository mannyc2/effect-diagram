/**
 * What the package ships holds every file its entry points and its commands name, so an entry that works in the
 * repo, which reads the package as source, works once the package is published. `./examples` and `./lint` named
 * files outside `files` once (the effect-pass audit's DG-11): in the repo they resolved, and a published copy would
 * have had neither.
 */
import { describe, expect, it } from "@effect/vitest"
import manifest from "../package.json" with { type: "json" }

/**
 * Each file an entry point or a command names, from the package's folder, under the conditions a consumer resolves.
 * `@effect-diagram/source` is this repo's, which reads the package as source; the package ships what it's built to.
 */
const named = [
  ...Object.values(manifest.exports).flatMap((target) =>
    typeof target === "string" ? [target] : Object.entries(target).flatMap(([condition, file]) => (condition === "@effect-diagram/source" ? [] : [file]))
  ),
  ...Object.values(manifest.bin)
].map((file) => file.replace(/^\.\//, ""))

describe("what the package ships", () => {
  it("holds every file its entry points and its commands name", () => {
    expect(named.filter((file) => !manifest.files.some((folder) => file === folder || file.startsWith(`${folder}/`)))).toEqual([])
  })

  it("names each of its optional dependencies as an optional peer, with Effect the one it needs", () => {
    const optional = Object.keys(manifest.peerDependenciesMeta)
    expect(Object.keys(manifest.peerDependencies).filter((name) => !optional.includes(name))).toEqual(["effect"])
    expect(optional.filter((name) => !(name in manifest.peerDependencies))).toEqual([])
    expect("dependencies" in manifest).toBe(false)
  })
})
