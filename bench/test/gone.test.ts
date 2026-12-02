import { describe, expect, it } from "@effect/vitest"
import * as fs from "node:fs"
import * as path from "node:path"

// The paths step 1 removed (bench/gone.json) stay removed: the hard cutover, held by a test.
const root = path.resolve(import.meta.dirname, "../..")
const gone = JSON.parse(fs.readFileSync(path.join(root, "bench/gone.json"), "utf8")) as {
  dirs: Array<string>
  files: Array<string>
}

describe("today's removed paths", () => {
  it("none comes back", () => {
    const back = [...gone.dirs, ...gone.files].filter((p) => fs.existsSync(path.join(root, p)))
    expect(back).toEqual([])
  })
})
