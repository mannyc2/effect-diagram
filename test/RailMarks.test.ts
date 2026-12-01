/**
 * The flowchart's rail form, as a picture (decision 4): what the old board's HTML rail drew, read from
 * the marks alone, so an SVG, a PNG or a second framework shows the same. Each case is one the old board's rail
 * held (test/Board.test.ts, "a flow's rail"), at the picture's level.
 */
import { describe, expect, it, vi } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture as Pictures, type Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"
import { counterfeit, lanes, ship } from "./guide.ts"

const read = (text: string): Flowchart.Model => Result.getOrThrow(Mermaid.Flowchart.decode(text))

/** The flowchart's rail, as its type draws it in that form for a board or a still. */
const narrow = (diagram: Flowchart.Model, options?: Type.At): Mark.Picture => Flowchart.type.draw(diagram, { ...options, form: "rail" })

/** The rail as a reader who can pick ways sees it, at a phone's width, with the ways, the pin and the step given. */
const rail = (diagram: Flowchart.Model, options: Readonly<{ ways?: Readonly<Record<string, string>>; pinned?: string; step?: number; room?: number }> = {}): Mark.Picture => {
  return narrow(diagram, {
    room: options.room ?? 360,
    ways: options.ways ?? {},
    ...(options.pinned === undefined ? {} : { pinned: options.pinned }),
    ...(options.step === undefined ? {} : { step: options.step })
  })
}

const textOf = (mark: Mark.Mark | undefined): string => mark?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? ""

const byRole = (picture: Mark.Picture, role: string): ReadonlyArray<Mark.Mark> => picture.marks.filter((mark) => mark.role === role)

const stops = (picture: Mark.Picture): ReadonlyArray<string> => byRole(picture, "stop").map((mark) => mark.id)

const ways = (picture: Mark.Picture): ReadonlyArray<string> => byRole(picture, "way").map(textOf)

const at = (picture: Mark.Picture, id: string): Mark.Mark | undefined => picture.marks.find((mark) => mark.id === id)

const way = (picture: Mark.Picture, to: string): Mark.Mark | undefined => byRole(picture, "way").find((mark) => Mark.wayOf(mark)?.[1] === to)

describe("a flow's rail, as a picture", () => {
  it("draws a fork whose ways run on as a choice, and the rail under it is the way taken", () => {
    const first = rail(ship)
    expect(stops(first)).toHaveLength(5)
    expect(ways(first)).toEqual(["in a manifest", "in none"])
    // The way taken is the raised one, and the rail under the choice is its way.
    expect(way(first, "compared")?.fill).toBe("bg")
    expect(way(first, "warning")?.fill).toBe("none")
    // And it's the one pressed, so a screen reader says which way the rail goes on.
    expect(way(first, "compared")?.pressed).toBe(true)
    expect(way(first, "warning")?.pressed).toBeUndefined()
    expect(Mark.wayOf(way(first, "warning") ?? { id: "", role: "", of: [], shape: { type: "box", x: 0, y: 0, width: 0, height: 0 } })).toEqual(["scanned", "warning"])
    expect(stops(first)).toContain("node:adjusted")
    expect(stops(first)).not.toContain("node:collected")
    expect(byRole(first, "rail-words")).toEqual([])
    expect(byRole(first, "jump")).toEqual([])
    const taken = rail(ship, { ways: { scanned: "warning" } })
    expect(way(taken, "warning")?.fill).toBe("bg")
    expect(stops(taken)).toHaveLength(6)
    expect(stops(taken)).toContain("node:collected")
    expect(stops(taken)).not.toContain("node:adjusted")
  })

  it("shows the way a pinned stop is on where the reader picked another, and a pinned line's ends", () => {
    expect(stops(rail(ship, { pinned: "node:collected" }))).toContain("node:collected")
    expect(way(rail(ship, { pinned: "node:collected" }), "warning")?.fill).toBe("bg")
    // A pin on a stop above the fork leaves the way the reader picked.
    expect(stops(rail(ship, { pinned: "node:manifest", ways: { scanned: "warning" } }))).toContain("node:collected")
    expect(stops(rail(ship, { pinned: "edge:error>collected" }))).toContain("node:collected")
  })

  it("shows the way that holds a pinned stop, and none for the stop the ways meet at, which no way holds", () => {
    const met: Flowchart.Model = { ...read("flowchart LR\n  a --> b --> b2 --> d\n  a --> c --> c2 -->|no| d\n  d --> e"), steps: [{ nodes: ["c2"], note: "C2 is read." }] }
    expect(stops(rail(met))).toEqual(["node:a", "node:b", "node:b2", "node:d", "node:e"])
    // c2 is on the way to c, so a pin there shows that way.
    expect(stops(rail(met, { pinned: "node:c2" }))).toEqual(["node:a", "node:c", "node:c2", "node:d", "node:e"])
    // d, where the ways meet, is on neither: a pin there leaves the first way, and at a step leaves the step's way.
    expect(stops(rail(met, { pinned: "node:d" }))).toEqual(["node:a", "node:b", "node:b2", "node:d", "node:e"])
    expect(stops(rail(met, { pinned: "node:d", step: 0 }))).toEqual(["node:a", "node:c", "node:c2", "node:d", "node:e"])
  })

  it("draws a stop the flow ends at beside the rail under its edge's words, and names a stop drawn further on", () => {
    const drawn = rail(counterfeit)
    expect(stops(drawn)).toHaveLength(counterfeit.nodes.length)
    expect(ways(drawn)).toEqual([])
    expect(byRole(drawn, "rail-words").map(textOf)).toEqual(["missed", "intercepted"])
    // A caption sits over the stop beside the rail it leads to.
    const missed = at(drawn, "node:missed")
    const said = byRole(drawn, "rail-words")[0]
    expect(said !== undefined && missed !== undefined && Mark.bounds(said).y < Mark.bounds(missed).y).toBe(true)
    const [jump, ...more] = byRole(drawn, "jump")
    expect(more).toEqual([])
    expect(textOf(jump)).toBe("sampled ↓ Counterfeit postage found")
    // Pressed, a jump pins its line, which lights its two ends.
    expect(jump?.press).toBe(true)
    expect(jump?.joins).toEqual([["nodes", 0], ["nodes", 3]])
  })

  it("draws ways of one stop each beside the rail by their lanes, and says where they meet", () => {
    const drawn = rail(lanes, { room: 200 })
    expect(byRole(drawn, "rail-words").map(textOf)).toEqual(["Retail", "BMEU", "The ways meet here"])
    expect(ways(drawn)).toEqual([])
    expect(byRole(drawn, "jump")).toEqual([])
    // The stop where they meet is on the rail, not beside it.
    expect(at(drawn, "node:paid")?.shape).toMatchObject({ x: 24 })
    expect(at(drawn, "node:counter")?.shape).toMatchObject({ x: 40 })
  })

  it("writes an edge's words between its two stops, and dashes a dashed edge's stretch", () => {
    const joined = read("flowchart LR\n  a -->|first| b --> c\n  d -.->|late| c")
    const drawn = rail(joined, { room: 200 })
    expect(byRole(drawn, "rail-words").map(textOf)).toEqual(["first", "The ways meet here"])
    const [late] = byRole(drawn, "jump")
    expect(textOf(late)).toBe("late ↓ c")
    expect(late?.dash).toBe("dashed")
    // A start beside the rail that joins it: its tick runs from its dot down into the line, dashed for a dashed edge.
    expect(byRole(drawn, "rail").some((mark) => mark.dash === "dashed")).toBe(true)
  })

  it("takes ways the diagram gives no name as the rail and, at the fork, each other way's first stop to press", () => {
    const asked = read("flowchart LR\n  a --> b --> b2\n  a --> c --> c2\n  b2 -->|yes| d\n  c2 -.-> d")
    const first = rail(asked, { room: 200 })
    expect(ways(first)).toEqual(["or c"])
    expect(stops(first)).toContain("node:b")
    expect(byRole(first, "rail-words").map(textOf)).toContain("yes")
    const other = rail(asked, { room: 200, ways: { a: "c" } })
    expect(ways(other)).toEqual(["or b"])
    expect(stops(other)).not.toContain("node:b")
    expect(byRole(other, "rail").some((mark) => mark.dash === "dashed")).toBe(true)
    const apart = read("flowchart LR\n  a --> b\n  c -.->|slow| d --> e")
    expect(ways(rail(apart, { room: 200 }))).toEqual(["or c"])
    const started = rail(apart, { room: 200, ways: { "": "c" } })
    expect(byRole(started, "rail-words").map(textOf)).toEqual(["slow"])
    expect(stops(started)).toHaveLength(3)
  })

  it("takes two ways into one lane as ways with no name, since one name can't tell them apart", () => {
    const twins: Flowchart.Model = {
      title: "Twins",
      lanes: [{ id: "mailer", label: "Mailer" }, { id: "usps", label: "USPS" }],
      nodes: [
        { id: "a", label: "A", lane: "mailer" },
        { id: "b", label: "B", lane: "usps" },
        { id: "b2", label: "B2", lane: "usps" },
        { id: "c", label: "C", lane: "usps" },
        { id: "c2", label: "C2", lane: "usps" }
      ],
      edges: [{ from: "a", to: "b" }, { from: "b", to: "b2" }, { from: "a", to: "c" }, { from: "c", to: "c2" }]
    }
    expect(ways(rail(twins, { room: 200 }))).toEqual(["or C"])
  })

  it("marks a stop the flow ends at with a ring, and names the stop an edge leads back to with an arrow up", () => {
    const looped = read("flowchart LR\n  a --> b --> c\n  b -->|again| a")
    const drawn = rail(looped, { room: 200 })
    const rings = byRole(drawn, "rail-dot").filter((mark) => mark.fill === "bg")
    expect(rings.map((mark) => mark.id)).toEqual(["node:c:dot"])
    expect(byRole(drawn, "jump").map(textOf)).toEqual(["again ↑ a"])
  })

  it("names a group over its first stop, and rules off where the rail leaves it", () => {
    const leaving = read("flowchart LR\n  subgraph usps[USPS]\n    a --> b\n  end\n  b --> c")
    const drawn = rail(leaving, { room: 200 })
    expect(byRole(drawn, "rail-part").map(textOf)).toEqual(["USPS"])
    expect(byRole(drawn, "divider")).toHaveLength(1)
  })

  it("draws every way, one under another, for a reader who can't pick one", () => {
    const drawn = narrow(ship, { room: 360 })
    expect(stops(drawn)).toHaveLength(ship.nodes.length)
    expect(ways(drawn)).toEqual([])
    expect(byRole(drawn, "rail-way-name").map(textOf)).toEqual(["in a manifest", "in none"])
  })

  it("is a picture the scene's checks pass: every control a press's least size, inside its room", () => {
    for (const diagram of [ship, counterfeit, lanes]) {
      const drawn = rail(diagram)
      expect(Pictures.problems(drawn).filter((problem) => problem.severity === "error")).toEqual([])
      for (const mark of drawn.marks) {
        const box = Mark.bounds(mark)
        expect(box.x + box.width).toBeLessThanOrEqual(drawn.width + 0.5)
        if (mark.press === true) expect([mark.id, box.width >= 24 && box.height >= 24]).toEqual([mark.id, true])
      }
    }
  })

  it("keeps a flow's drawing where it fits and its rail leaps, since a line there joins the stop it names", () => {
    const formAt = (diagram: Flowchart.Model, room: number): string | undefined => Flowchart.type.draw(diagram, { room }).form?.name
    expect([Flowchart.leaps(Flowchart.rail(counterfeit)), Flowchart.leaps(Flowchart.rail(ship))]).toEqual([true, false])
    // Down with narrow boxes fits the counterfeit flow from 280 pixels, so it's drawn so there, and its rail below.
    expect([formAt(counterfeit, 360), formAt(counterfeit, 280), formAt(counterfeit, 250)]).toEqual(["narrow", "narrow", "rail"])
    expect(formAt(ship, 360)).toBe("rail")
  })
})

describe("the rail kept for each diagram drawn in its rail", () => {
  /** The rail as the library draws it loaded afresh, having drawn nothing before: with a rail made for the call. */
  const afresh = async (diagram: Flowchart.Model, options: Type.At): Promise<Mark.Picture> => {
    vi.resetModules()
    const loaded: typeof import("effect-diagram/types") = await import("effect-diagram/types")
    return loaded.Flowchart.type.draw(diagram, { ...options, form: "rail" })
  }

  it("draws a diagram's rail as its picture with a rail made for the call, whichever was drawn before", async () => {
    // The ship flow under the same title, with the fork's other way starting a flow of its own: a rail kept by the
    // title would give it the ship's.
    const straight: Flowchart.Model = { ...ship, edges: ship.edges.filter((edge) => edge.to !== "warning") }
    for (let round = 0; round < 2; round++) {
      for (const diagram of [ship, straight, counterfeit]) {
        for (const ways of [{}, { scanned: "warning" }]) {
          expect(rail(diagram, { ways })).toEqual(await afresh(diagram, { room: 360, ways }))
        }
      }
    }
    expect(ways(rail(ship))).not.toEqual(ways(rail(straight)))
  })
})
