/**
 * The plain guide's code runs, and what its prose says is what that code returns: Schema's functions on a type, a
 * drawing with no `Part` in it, the four calls on a text with a mistake (the problem's path and fix, what salvage
 * removed), and the custom type's checks, which come from its two marks.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Problem from "effect-diagram/Problem"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { describe, expect, it } from "vitest"
import { files, plain } from "../guides/plain.ts"
import { Line } from "../guides/plain/custom.ts"
import * as draw from "../guides/plain/draw.ts"
import * as mistakes from "../guides/plain/mistakes.ts"
import * as schema from "../guides/plain/schema.ts"
import { drawBlocks, partsOf, scenesOf } from "../src/draw.ts"
import { read } from "../src/files.ts"

const doc = plain(read)
const prose = doc.blocks.flatMap((b) => (b._tag === "text" || b._tag === "note" ? [b.text] : [])).join("\n")

describe("the plain guide", () => {
  it("shows each of its files whole, and runs each here", () => {
    const shown = doc.blocks.flatMap((b) => (b._tag === "code" && b.runs !== undefined ? [b] : []))
    expect(shown.map((b) => b.runs).sort()).toEqual(Object.values(files).sort())
    for (const b of shown) expect(b.code).toBe(read(b.runs ?? ""))
  })

  it("a type is a Schema: Schema's own functions work on Flowchart", () => {
    expect(schema.isFlowchart).toBe(true)
    expect(schema.name).toBe("flowchart")
    expect(schema.forAgents).toHaveProperty("schema")
  })

  it("draws a type the library has with no Part anywhere", async () => {
    expect(read(files.draw)).not.toMatch(/effect-diagram\/Part"/)
    expect(await Effect.runPromise(draw.svg)).toMatch(/^<svg /)
  })

  it("asks four questions of a text with a mistake, and the prose gives their answers", async () => {
    expect(Result.isFailure(mistakes.checked)).toBe(true)

    expect(mistakes.problems).toHaveLength(1)
    const [problem] = mistakes.problems
    expect(problem?.code).toBe("dangling-ref")
    expect(problem?.at).toBe("/edges/write->chek/to")
    expect(prose).toContain("`dangling-ref` at `/edges/write->chek/to`")
    const fix = problem?.fix?.[0]?.description ?? ""
    expect(fix).toBe("retargets chek to check, the nearest id")
    expect(prose).toContain(`"${fix}"`)

    const drawn = await Effect.runPromise(mistakes.drawn)
    expect(drawn.problems.map((p) => p.code)).toEqual(["dangling-ref"])
    expect(partsOf(drawn.scene)).toEqual(["nodes/write", "nodes/check"])

    // Salvage removed the edge; it did not retarget it, which is the problem's fix, for a person or an agent.
    expect(mistakes.repaired.applied).toEqual([{ op: "remove", path: "/edges/write->chek" }])
    expect(mistakes.repaired.model).toMatchObject({ edges: [] })
    expect(prose).toContain("it removed the edge to `chek`")
  })

  it("the custom type's two marks give its checks: a dangling hop, the nearest stop, the hop dropped", () => {
    const stops = [{ id: "check", name: "check" }, { id: "measure", name: "measure" }]
    const input = { stops, hops: [{ from: "check", to: "measur" }] }
    const [problem] = Diagram.problems(Line)(input)
    expect(problem?.code).toBe("dangling-ref")
    expect(problem?.at).toBe("/hops/check->measur/to")
    expect(problem?.fix?.[0]).toMatchObject({ op: "replace", value: "measure" })
    expect(Diagram.salvage(Line)(input).model).toEqual({ stops, hops: [] })
    expect(prose).toContain("offers the nearest stop as the fix, and can drop the hop")
  })

  it("draws the custom type's example as the spans of one drawUnknown, each hop known by its ends", () => {
    const drawings = drawBlocks(doc, { line: Line })
    const line = drawings.get("custom-drawn")
    if (line === undefined) throw new Error("the custom type's drawing is missing")
    for (const scene of scenesOf(line)) {
      expect(partsOf(scene)).toEqual(expect.arrayContaining(["stops/check", "hops/check->measure", "stops/paint"]))
    }
  })

  it("counts the codes it lists, and lists every one", () => {
    expect(prose).toContain(`the library's own ${Problem.codes.length} codes`)
    expect(prose).toContain(`${Problem.codes.filter((c) => c.fix !== undefined).length} of these codes also come`)
    for (const c of Problem.codes) expect(prose).toContain(`- \`${c.code}\`: ${c.summary}`)
  })
})
