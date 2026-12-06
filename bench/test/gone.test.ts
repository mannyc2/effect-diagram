import { describe, expect, it } from "@effect/vitest"
import * as fs from "node:fs"
import * as path from "node:path"
import { ROOT } from "../lib/workspace.ts"

// The paths step 1 removed (bench/gone.json) stay removed: the hard cutover, held by a test.
const gone = JSON.parse(fs.readFileSync(path.join(ROOT, "bench/gone.json"), "utf8")) as {
  dirs: Array<string>
  files: Array<string>
}

describe("today's removed paths", () => {
  it("none comes back", () => {
    const back = [...gone.dirs, ...gone.files].filter((p) => fs.existsSync(path.join(ROOT, p)))
    expect(back).toEqual([])
  })
})
