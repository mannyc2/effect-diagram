/**
 * A mark's id names its part, by the part's own id or label, never by its place (REDESIGN.md at f57f40e5a, "Drag and motion for
 * every type", rule 1). After a reorder each id names the part it named before, so a drag follows the part it holds,
 * and motion moves a part that moved where it would otherwise crossfade it into another part's place.
 *
 * Each of Mermaid's documented examples is drawn, and in each list of its model that the marks' `of` paths reach,
 * two parts swap places: the first two that differ whose swap the type's own check accepts, as a reader's drag or a
 * script's edit would leave them. Drawn again, each mark of a part of that list keeps its id, and a mark in both
 * drawings under one id draws the same part: the one its `of` named, at its new place, or a value the same as before,
 * as a sankey's node is drawn from whichever link names it first.
 *
 * Two parts that say the same still draw under ids of their own, or the type's check refuses the second. In each list
 * of each example, the first part is copied in after it, under an id of its own where it has one, and where the
 * check accepts the copy, no id is drawn twice.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readdirSync } from "node:fs"
import { type Mark, Motion, Picture, Problem, type Type } from "effect-diagram"
import { Drag } from "effect-diagram/drag"
import { Packet } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { renderMermaid } from "./reading.ts"

type Path = ReadonlyArray<string | number>

type Drawn = Readonly<{ model: unknown; picture: Mark.Picture }>

/** A drawing with the type that drew it. */
type Typed = Drawn & Readonly<{ type: Type.Any }>

/** Each list of the model that a mark's `of` passes through, by its path, with the places in it the marks name. */
const listsOf = ({ model, picture }: Drawn): ReadonlyArray<Readonly<{ path: Path; places: ReadonlyArray<number> }>> => {
  const lists = new Map<string, Readonly<{ path: Path; places: Set<number> }>>()
  for (const mark of picture.marks) {
    mark.of.forEach((key, at) => {
      const path = mark.of.slice(0, at)
      if (typeof key !== "number" || !Array.isArray(Drag.getAt(model, path))) return
      const list = lists.get(JSON.stringify(path)) ?? { path, places: new Set<number>() }
      lists.set(JSON.stringify(path), { path, places: list.places.add(key) })
    })
  }
  return [...lists.values()].map(({ path, places }) => ({ path, places: [...places].sort((a, b) => a - b) }))
}

/** Whether the model holds a list anywhere. */
const holdsList = (value: unknown): boolean =>
  Array.isArray(value) || (typeof value === "object" && value !== null && Object.values(value).some(holdsList))

const through = (path: Path, of: Mark.Of): boolean => of.length > path.length && path.every((key, at) => of[at] === key)

/** Where a path leads once the parts at places `i` and `j` of the list at `path` have swapped. */
const swappedPath = (path: Path, i: number, j: number) => (of: Mark.Of): Mark.Of => {
  const at = through(path, of) ? of[path.length] : undefined
  return at === i ? [...path, j, ...of.slice(path.length + 1)] : at === j ? [...path, i, ...of.slice(path.length + 1)] : of
}

/** The marks of a drawing, by id. */
const byId = (picture: Mark.Picture) => new Map(picture.marks.map((mark) => [mark.id, mark] as const))

/**
 * The roles of the marks whose ids didn't follow their parts when the parts at `i` and `j` of the list at `path`
 * swapped: a mark of a part of the list whose id is gone from the second drawing, and a mark in both under one id
 * that draws another part.
 */
const strays = (before: Drawn, after: Drawn, path: Path, i: number, j: number): ReadonlyArray<string> => {
  const moved = swappedPath(path, i, j)
  const now = byId(after.picture)
  const gone = before.picture.marks.filter((mark) => through(path, mark.of) && !now.has(mark.id))
  const other = before.picture.marks.filter((mark) => {
    const there = now.get(mark.id)
    if (there === undefined || Motion.same(there.of, moved(mark.of))) return false
    const value = Drag.getAt(before.model, mark.of)
    return value === undefined || !Motion.same(Drag.getAt(after.model, there.of), value)
  })
  return [...gone, ...other].map((mark) => mark.role)
}

/** A list's path as the table below names it, each place in it written `#`. */
const named = (path: Path): string => path.map((key) => (typeof key === "number" ? "#" : key)).join(".")

type Found = Readonly<{ swaps: number; listless: boolean; strays: Readonly<Record<string, string>> }>

/** A documented example drawn, with its type and its model, or nothing where it doesn't read or check. */
const drawnOf = (text: string): Typed | undefined => {
  const rendered = renderMermaid(text)
  return Result.isFailure(rendered) ? undefined : { type: rendered.success.type, model: rendered.success.model, picture: rendered.success.picture }
}

/** Every documented example of every type, drawn, by the type's name. */
const DRAWN: ReadonlyMap<string, ReadonlyArray<Typed>> = (() => {
  const all = new Map<string, Array<Typed>>()
  for (const file of readdirSync(new URL("./corpus/", import.meta.url)).filter((each) => each.endsWith("-docs.json"))) {
    for (const drawn of corpus(file.slice(0, -"-docs.json".length)).flatMap((text) => drawnOf(text) ?? [])) {
      all.set(drawn.type.name, [...(all.get(drawn.type.name) ?? []), drawn])
    }
  }
  return all
})()

/**
 * Lists whose places are their parts' names, as the model says them: an xy chart's values and labels are one for each
 * place along the axis across, so swapping two gives two places each other's value and moves no part.
 */
const NAMED_BY_PLACE: Readonly<Record<string, ReadonlyArray<string>>> = { xychart: ["series.#.labels", "series.#.values"] }

/** What swapping two parts of each list found in a type's drawings. */
const found = (name: string): Found => {
  let swaps = 0
  const roles = new Map<string, Set<string>>()
  const drawings = DRAWN.get(name) ?? []
  for (const drawn of drawings) {
    for (const { path, places } of listsOf(drawn)) {
      if (NAMED_BY_PLACE[name]?.includes(named(path)) === true) continue
      const list = Drag.getAt(drawn.model, path) as ReadonlyArray<unknown>
      const pairs = places.flatMap((i, at) => places.slice(at + 1).map((j) => [i, j] as const))
      for (const [i, j] of pairs) {
        if (Motion.same(list[i], list[j])) continue
        const model = Drag.setAt(drawn.model, path, list.map((part, at) => (at === i ? list[j] : at === j ? list[i] : part)))
        if (Problem.errors(drawn.type.check(model)).length > 0) continue
        swaps += 1
        const missed = strays(drawn, { model, picture: drawn.type.draw(model) }, path, i, j)
        if (missed.length > 0) roles.set(named(path), new Set([...(roles.get(named(path)) ?? []), ...missed]))
        break
      }
    }
  }
  return {
    swaps,
    listless: drawings.every((drawn) => !holdsList(drawn.model)),
    strays: Object.fromEntries([...roles].sort(([a], [b]) => a.localeCompare(b)).map(([list, set]) => [list, [...set].sort().join(", ")]))
  }
}

const NAMES = [...DRAWN.keys()].sort()

/** The one type whose model holds no list, so nothing in it can swap: an info diagram is a title and a flag. */
const LISTLESS = ["info"]

/** What a type whose marks reach no list of its model, though it holds one, is found to have. */
const UNREACHED = { "": "no list of the model that the marks' of paths reach" }

/**
 * Where ids name places today, by type: each list whose swap left a mark's id on another part, with the roles of the
 * marks that didn't follow, or that the marks reach no list of the model at all. A row goes when its type names its
 * parts, and its case fails until the row is gone. Nothing is added here to make a change pass: a new row is a
 * defect in the change that made it.
 */
const BY_PLACE: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  gitGraph: {
    // A commit with no id is named by the id Mermaid makes for it from how many commits came before, which is its place.
    // The row stays, on the user's "go with recommendations" for the redesign: that id is the one the commit's label
    // shows and the one Mermaid gives it, where a name made from the commit's message or branch could be two commits'.
    "ops": "commit, commit-label, commit-label-back"
  }
}

describe("a mark's id when two parts of its model swap places", () => {
  it("draws each of the 33 types", () => {
    expect(NAMES).toHaveLength(33)
  })

  it.each(NAMES)("%s keeps each part's marks under their ids", (name) => {
    const { swaps, listless, strays } = found(name)
    expect(listless).toBe(LISTLESS.includes(name))
    expect(swaps === 0 && !listless ? { ...UNREACHED, ...strays } : strays).toEqual(BY_PLACE[name] ?? {})
  })
})

/** Each list the value holds with a part in it, by its path. */
const listsIn = (value: unknown, path: Path = []): ReadonlyArray<Path> => {
  if (Array.isArray(value)) return [...(value.length > 0 ? [path] : []), ...value.flatMap((part, at) => listsIn(part, [...path, at]))]
  if (typeof value !== "object" || value === null) return []
  return Object.entries(value).flatMap(([key, part]) => listsIn(part, [...path, key]))
}

/** The part again, saying all it says, as a board's second card can say what its first does: under an id of its own where it has one. */
const copied = (part: unknown): unknown =>
  typeof part === "object" && part !== null && "id" in part && typeof part.id === "string" ? { ...part, id: `${part.id}_2` } : part

/**
 * The roles of the marks drawn under an id another mark has, by the list as the table above names it, once the first
 * part of each list in each documented example has a copy after it that the type's check accepts.
 */
const doubled = (name: string): Readonly<Record<string, string>> => {
  const roles = new Map<string, Set<string>>()
  for (const drawn of DRAWN.get(name) ?? []) {
    for (const path of listsIn(drawn.model)) {
      const [first, ...rest] = Drag.getAt(drawn.model, path) as ReadonlyArray<unknown>
      const model = Drag.setAt(drawn.model, path, [first, copied(first), ...rest])
      if (Problem.errors(drawn.type.check(model)).length > 0) continue
      const seen = new Set<string>()
      for (const mark of drawn.type.draw(model).marks) {
        if (seen.has(mark.id)) roles.set(named(path), new Set([...(roles.get(named(path)) ?? []), mark.role]))
        seen.add(mark.id)
      }
    }
  }
  return Object.fromEntries([...roles].sort(([a], [b]) => a.localeCompare(b)).map(([list, set]) => [list, [...set].sort().join(", ")]))
}

describe("a part's id from its name", () => {
  /** The names a packet's fields are drawn under, each field named by its label, in the order the model lists the fields. */
  const named = (labels: ReadonlyArray<string>): ReadonlyArray<string> =>
    [...Picture.withRole(Packet.type.draw(Packet.make({ fields: labels.map((label) => ({ label, bits: 4 })) })), "field")]
      .sort((a, b) => Number(a.of[1]) - Number(b.of[1]))
      .map((mark) => mark.id.slice("field:".length))

  it("is the name, and the second and later of one name have #2, #3 and on, in the order the model lists them", () => {
    expect(named(["todo", "done", "todo", "todo"])).toEqual(["todo", "done", "todo#2", "todo#3"])
    expect(named(["done", "todo", "todo"])).toEqual(["done", "todo", "todo#2"])
  })

  it("writes a %, : or # in a name as %25, %3A or %23, so no name reads as another's with a count or as two pieces of an id", () => {
    expect(named(["a#2", "a", "a", "x:label", "50%3A"])).toEqual(["a%232", "a", "a#2", "x%3Alabel", "50%253A"])
  })
})

describe("a mark's id when a part says what another part says", () => {
  it.each(NAMES)("%s draws each under ids of its own", (name) => {
    expect(doubled(name)).toEqual({})
  })
})

describe("a row's marks, or a category's, when two swap", () => {
  /** What each mark of a role says, by its id. */
  const saidBy = (picture: Mark.Picture, role: string): ReadonlyMap<string, string> =>
    new Map(Picture.withRole(picture, role).map((mark) => [mark.id, mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? ""]))

  it.each<readonly [what: string, text: string, list: Path, role: string]>([
    ["an entity's attributes", "erDiagram\n  CUSTOMER {\n    string name PK\n    int age\n  }\n", ["entities", 0, "attributes"], "node-row"],
    ["a class's members", "classDiagram\n  class Order {\n    +int id\n    +String name\n  }\n", ["classes", 0, "attributes"], "node-row"],
    ["a state's details", "stateDiagram-v2\n  direction LR\n  a : Paid\n  a : holds the card\n  a : signs the slip\n  a --> b\n  b --> c\n", ["states", 0, "details"], "node-row"],
    ["an xy chart's categories", "xychart-beta\n  x-axis [jan, feb]\n  bar [1, 2]\n", ["xAxis", "categories"], "axis-label"]
  ])("keeps each of %s under its id, wide and stacked, as a row is named by its words", (_, text, list, role) => {
    const { type, model } = Result.getOrThrow(renderMermaid(text))
    const swapped = Drag.setAt(model, list, [...(Drag.getAt(model, list) as ReadonlyArray<unknown>)].reverse())
    for (const options of [undefined, { room: 150 }]) {
      const before = saidBy(type.draw(model, options), role)
      expect(before.size).toBeGreaterThanOrEqual(2)
      expect(saidBy(type.draw(swapped, options), role)).toEqual(before)
    }
  })
})
