/**
 * The turned types' forms: the git graph's LR and TB, the mind map's two-sided and down, the event model's wide and
 * tall, the ishikawa diagram's fish and list, the Gantt chart's wide and stacked, and the railroad diagram's loose and
 * tight. Each type took the narrower of its two ways inside its draw before; now a room takes the first form that
 * fits it, and where none does the narrowest (`Form.choose`), but the Gantt chart's stack, taken in any room the wide
 * chart doesn't fit across, as it was. Each size here is the one the type drew in that room before it had forms,
 * which commit 1's holds keep for every example and drill block in every room they draw. And video idea 7: one git
 * graph fitted to a frame of 16:9 and one of 9:16, its commits picked by one selector in both.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Part, Selector, Type } from "effect-diagram"
import { GitGraph } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"

/** Mermaid text read and drawn, or a failure naming it. */
const read = (text: string, name: string) => {
  const rendered = renderMermaid(text)
  if (Result.isFailure(rendered)) throw new Error(`${name} isn't read`)
  return rendered.success
}

/** The form a still of a documented example takes in each room, and its size. */
const takes = (file: string, index: number, rooms: ReadonlyArray<number | undefined>) => {
  const { type, model } = read(corpus(file)[index] ?? "", `${file} ${index}`)
  return rooms.map((room) => {
    const picture = Type.still(type, model, room === undefined ? {} : { room })
    return [room ?? "none", picture.form?.name, picture.width, picture.height]
  })
}

/** Each turned type's corpus file, with its forms' names in order. */
const TURNED = [
  ["mindmap", ["two-sided", "down"]],
  ["eventmodeling", ["wide", "tall"]],
  ["ishikawa", ["fish", "list"]],
  ["gantt", ["wide", "stacked"]],
  ["railroad", ["loose", "tight"]]
] as const

describe("the turned types' forms", () => {
  it.each(TURNED)("%s's are %j", (file, names) => {
    corpus(file).forEach((text, at) => {
      const { type, model } = read(text, `${file} ${at}`)
      expect(type.forms?.(model).map((form) => form.name), `${file} ${at}`).toEqual(names)
    })
  })

  it("are the git graph's LR and TB for one written left to right, and its own direction alone for one written TB or BT", () => {
    const seen = new Map<string, ReadonlyArray<string> | undefined>()
    corpus("git").forEach((text, at) => {
      const { type, model } = read(text, `git ${at}`)
      const direction = (model as GitGraph.Model).direction
      const names = type.forms?.(model).map((form) => form.name)
      expect(names, `git ${at}`).toEqual(direction === "LR" ? ["LR", "TB"] : [direction])
      seen.set(direction, names)
    })
    expect([...seen.keys()].sort()).toEqual(["BT", "LR", "TB"])
  })

  it("hold in every room but the railroad diagram's tight, which holds from a room a pixel wide, and set nothing; the Gantt chart's stack fits any room with no height", () => {
    const whens = TURNED.map(([file]) => {
      const { type, model } = read(corpus(file)[0] ?? "", file)
      return [file, type.forms?.(model).map((form) => [form.when, form.set, form.reader])]
    })
    expect(whens).toEqual([
      ["mindmap", [[undefined, {}, undefined], [undefined, {}, undefined]]],
      ["eventmodeling", [[undefined, {}, undefined], [undefined, {}, undefined]]],
      ["ishikawa", [[undefined, {}, undefined], [undefined, {}, undefined]]],
      ["gantt", [[undefined, {}, undefined], [undefined, {}, undefined]]],
      ["railroad", [[undefined, {}, undefined], [{ from: 1 }, {}, undefined]]]
    ])
    const { type, model } = read(corpus("gantt")[0] ?? "", "gantt")
    const stacked = type.forms?.(model)[1]
    expect([stacked?.fits?.({ width: 9999, height: 1, marks: [] }, { width: 1 }, () => undefined), stacked?.fits?.({ width: 1, height: 1, marks: [] }, { width: 1, height: 1 }, () => undefined)]).toEqual([true, false])
  })

  it("take the git graph TB where LR doesn't fit, and where neither does, the narrower", () => {
    expect(takes("git", 1, [undefined, 190, 189, 99, 60])).toEqual([["none", "LR", 190, 87], [190, "LR", 190, 87], [189, "TB", 99, 188], [99, "TB", 99, 188], [60, "TB", 99, 188]])
  })

  it("take the mind map spread where it fits, and where neither fits, the spread its outline is no narrower than", () => {
    expect(takes("mindmap", 2, [undefined, 134, 133, 101])).toEqual([["none", "two-sided", 134, 53], [134, "two-sided", 134, 53], [133, "two-sided", 134, 53], [101, "down", 92, 69]])
  })

  it("take the event model tall where wide doesn't fit, its column as wide as the room or its least", () => {
    expect(takes("eventmodeling", 0, [undefined, 377, 376, 150])).toEqual([["none", "wide", 377, 215], [377, "wide", 377, 215], [376, "tall", 376, 270], [150, "tall", 176, 287]])
  })

  it("take the ishikawa diagram's list where the fish doesn't fit, and the list, the narrower, where neither does", () => {
    expect(takes("ishikawa", 0, [undefined, 664, 663, 100])).toEqual([["none", "fish", 664, 351], [664, "fish", 664, 351], [663, "list", 240, 788], [100, "list", 142, 889]])
  })

  it("take the Gantt chart wide where it fits its room, and stacked where it doesn't, though wider than the room", () => {
    expect(takes("gantt", 0, [undefined, 800, 799, 300, 100])).toEqual([["none", "wide", 800, 188], [800, "wide", 800, 188], [799, "wide", 799, 188], [300, "stacked", 300, 325], [100, "stacked", 280, 325]])
  })

  it("take the railroad diagram tight where loose doesn't fit, and loose in a room of none", () => {
    expect(takes("railroad", 2, [undefined, 254, 253, 100, 0])).toEqual([["none", "loose", 254, 76], [254, "loose", 254, 76], [253, "tight", 246, 76], [100, "tight", 158, 160], [0, "loose", 254, 76]])
  })
})

describe("video idea 7: one git graph fitted to 16:9 and to 9:16", () => {
  // Twenty-two commits on main and two on a branch merged back: LR 1171 pixels across, between a 9:16 frame's width
  // and a 16:9 one's.
  const text = ["gitGraph", ...Array.from({ length: 22 }, (_, at) => [
    `  commit id: "c${at}"`,
    ...(at === 2 ? ["  branch feature", "  checkout feature", "  commit id: \"f1\"", "  commit id: \"f2\"", "  checkout main"] : []),
    ...(at === 20 ? ["  merge feature"] : [])
  ]).flat()].join("\n")

  it("draws LR in a frame of 1920 by 1080 and TB in one of 1080 by 1920, and one selector picks the same commits in both", () => {
    const { type, model } = read(text, "the git graph")
    const across = Type.still(type, model, { room: 1920, height: 1080 })
    const down = Type.still(type, model, { room: 1080, height: 1920 })
    expect([across.form?.name, Math.round(across.width), Math.round(across.height)]).toEqual(["LR", 1171, 108])
    expect([down.form?.name, Math.round(down.width), Math.round(down.height)]).toEqual(["TB", 140, 1133])
    const instances = Part.instances(GitGraph.Model, model as GitGraph.Model)
    const commits = (picture: typeof across) => Selector.marks(picture, "commit", instances).map((mark) => mark.id).sort()
    expect(commits(across).filter((id) => /^commit:[cf]\d+$/.test(id)).length).toBe(24)
    expect(commits(down)).toEqual(commits(across))
  })
})
