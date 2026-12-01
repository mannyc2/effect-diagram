import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Problem } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Usecase } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"

const reader = Mermaid.Usecase
const read = (text: string): Usecase.Model => Result.getOrThrow(reader.decode(text))

/** JSON objects that aren't JSON, each failing at a place of its own, one with a code as the author wrote it. */
const JSON_FAILURES = [
  "usecase-beta\njson J @{\"a\":\"\\uZZZZ\"}\n",
  "usecase-beta\njson J @{\"a\":\"\\u00G1\"}\n",
  "usecase-beta\njson J @{\"a\":\"x\ty\"}\n",
  "usecase-beta\njson J @{\"a\":01}\n",
  "usecase-beta\njson J @{\"a\":\"#35;\" #35; }\n",
  "usecase-beta\njson J @{\"a\":\n\"x\ty\"}\n",
  "usecase-beta\njson J @{\"a\":tru}\n"
]

describe("usecase", () => {
  it("refuses malformed JSON objects regardless of the engine's SyntaxError wording", () => {
    const engines: ReadonlyArray<(words: string) => string> = [
      (words) => words.replace(/ \(line \d+ column \d+\)/, ""),
      (words) => words.replace(/ in JSON at position \d+/, ""),
      (words) => words.replace(/ in JSON at position .*/, "")
    ]
    const parse = JSON.parse
    engines.forEach((engine) => {
      JSON.parse = (text, reviver) => {
        try {
          return parse(text, reviver)
        } catch (error) {
          throw new SyntaxError(engine(error instanceof Error ? error.message : String(error)))
        }
      }
      try {
        JSON_FAILURES.forEach((text) => {
          const ours = reader.decode(text)
          expect(Result.isFailure(ours), text).toBe(true)
          if (Result.isFailure(ours)) expect(ours.failure.problems[0]?.what, text).not.toBe("")
        })
      } finally {
        JSON.parse = parse
      }
    })
  })

  it("reads tabs, line ends, quotes, keyword case, accessible lines, percent signs and JSON", () => {
    const texts = [
      "usecase-beta\nactor\tA\n",
      "usecase-beta\nactor A@{ icon: \"x\"\r\n\r\n}\n",
      "usecase-beta\n'A b' --> B\n",
      "usecase-beta\nA ..> : INCLUDE B\nB ..> : Extend C\n",
      "usecase-beta\naccDescr : x\nA\nnote for A accTitle: x\nnote for A 50%% off\n",
      "usecase-beta\njson J @{\"a\":\"\\\"}\", \"b\":1e-5}\n",
      "usecase-beta\nA\nclassDef c stroke-dasharray:5\\,5\nclass A c\n",
      "usecase-beta\ndirection TD\nA\n"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    expect(read("usecase-beta\nA ..> : INCLUDE B\nB ..> : Extend C\n").relationships.map((item) => item.type)).toEqual(["include", "extend"])
    expect(read("usecase-beta\ndirection TD\nA\n").direction).toBe("TB")
    expect(read("usecase-beta\naccDescr : x\nA\nnote for A accTitle: x\nnote for A 50%% off\n").notes.map((note) => note.label)).toEqual(["accTitle: x", "50%% off"])
  })

  it("reads each arrow's length and the label between its parts", () => {
    const parsed = read("usecase-beta\nA <--- B\nA --- B\nA -- x --- B\nA <-- x --- B\nA o-- x --- B\nA -- x --o B\nC -- y --x D\n")
    expect(parsed.relationships.map((item) => [item.arrow, item.label ?? "", item.length])).toEqual([
      ["back", "", 2],
      ["line", "", 2],
      ["line", "x", 2],
      ["back", "x", 2],
      ["circle-back", "x", 1],
      ["circle", "x", 1],
      ["cross", "y", 1]
    ])
  })

  it("reads actor lists, multiline metadata, stereotypes, and declaration/metadata merging", () => {
    const texts = [
      "usecase-beta\nactor A, B, C\nactor D@{\n type: hollow }\nactor E@{ type: hollow\n, business: true }\nactor F << x >>\n",
      "usecase-beta\nA --> B[x]\nA --> C@{ business: true }\nA --> D <<s>>\nE[x] --> A\n",
      "usecase-beta\n\"a b\"\n\"a b\"@{ business: true }\n",
      "---\ntitle: Shop\n---\nusecase-beta\ndirection TB\ndirection RL\nA:::default\nclass A default\nD:::c\nD:::d\n",
      "usecase-beta\nactor A@{ type: hollow }\nA@{ type: awesome }\nactor B@{ business: false }\nactor C@{ icon: \"\", type: hollow }\nactor D@{ icon: x, type: normal }\n",
      "usecase-beta\nA --> B <<s>>\nB[B]\nA --> C[C]\nA --> C <<t>>\nA --> E[x]:::c\n",
      "usecase-beta\nsystemBoundary S:::c\nend\nsystemBoundary S:::d\nend\nS@{ type: rect }\nA e@--> B\ne@{ animation: slow }\nA f@--> C\nf@{ animate: true }\n",
      "usecase-beta\nsystemBoundary \"\"\nA\nend\nsystemBoundary S\nA\nend\n",
      "usecase-beta\nA\nsystemBoundary \"\"\nA\nend\nsystemBoundary S\nA\nend\n",
      "usecase-beta\nactor A(\"a#35;b\") <<c#35;d>>\nnote for A \"e#35;f\"\nsystemBoundary S[\"g#35;h\"]\nend\nA -- \"\" --> B\nstyle A fill:red\nactor I@{ icon: \"a#35;b\" }\n"
    ]
    for (const text of texts) expect(Result.isSuccess(reader.decode(text)), text).toBe(true)
    const merged = read("usecase-beta\nactor A@{ type: hollow }\nA@{ type: awesome }\n")
    expect(merged.actors[0]?.kind).toBe("awesome")
    const codes = read("usecase-beta\nactor A(\"a#35;b\") <<c#35;d>>\nnote for A \"e#35;f\"\nsystemBoundary S[\"g#35;h\"]\nend\nA -- \"\" --> B\nstyle A fill:red\nactor I@{ icon: \"a#35;b\" }\n")
    expect(codes.actors[0]).toMatchObject({ id: "A", label: "a#b", stereotype: "c#d", style: { fill: "red" } })
    expect(codes.actors[1]?.icon).toBe("a#35;b")
    expect(codes.notes[0]?.label).toBe("e#f")
    expect(codes.boundaries[0]?.label).toBe("g#h")
    expect(codes.relationships[0]?.label).toBeUndefined()
  })

  it("keeps its parts in the order the text first mentions them where no boundary holds them", () => {
    const first = read("usecase-beta\nA --> C\nB\nactor D\nD --> B\n")
    expect([first.actors, first.useCases, first.jsons].map((parts) => parts.map((part) => part.id))).toEqual([["D"], ["A", "C", "B"], []])
    const second = read("usecase-beta\njson K @{\"a\":1}\nA --> J\njson J @{\"b\":1}\n")
    expect([second.actors, second.useCases, second.jsons].map((parts) => parts.map((part) => part.id))).toEqual([[], ["A"], ["K", "J"]])
  })

  it("writes each corpus model back as Mermaid that reads as the same model", () => {
    corpus("usecase").forEach((text, index) => {
      const read = reader.decode(text)
      if (Result.isFailure(read)) return
      const written = encoded(reader, read.success)
      const again = reader.decode(written)
      expect(Result.isSuccess(again), `example ${index} written as\n${written}`).toBe(true)
      if (Result.isSuccess(again)) expect(again.success, `example ${index} written as\n${written}`).toEqual(read.success)
    })
  })

  it("names the line a text can't be read at", () => {
    const read = reader.decode("usecase-beta\nactor A\nA --> \n")
    expect(Result.isFailure(read)).toBe(true)
    if (Result.isFailure(read)) expect(read.failure.problems[0]?.at?.line).toBeGreaterThan(1)
  })

  const model = Usecase.make({
    title: "Shop",
    actors: { Customer: { label: "Customer" }, Clerk: { label: "Payment clerk", kind: "hollow", stereotype: "Employee", parent: "shop" } },
    useCases: { Browse: { label: "Browse catalogue", parent: "shop" }, Pay: { label: "Pay", parent: "shop" }, Receipt: { label: "Create receipt", shape: "rect" } },
    boundaries: { shop: { label: "Shop" } },
    jsons: { Order: { json: "{\"id\":1,\"lines\":[\"a\",\"b\"]}" } },
    notes: [{ target: "Pay", label: "Cards only" }],
    relationships: [
      { from: "Customer", to: "Browse" },
      { from: "Pay", to: "Browse", type: "include" },
      { from: "Clerk", to: "Pay", arrow: "line", label: "takes" },
      { from: "Receipt", to: "Pay", type: "generalization" },
      { from: "Browse", to: "Order", arrow: "circle" }
    ]
  })

  it("has no problems for a sound model", () => {
    expect(Usecase.check(model)).toEqual([])
  })

  it("names a relationship to a part it doesn't have, with the nearest id as the fix", () => {
    const broken = { ...model, relationships: [...model.relationships, { ...model.relationships[0]!, to: "Brows" }] }
    const found = Usecase.check(broken)
    expect(found.map((problem) => problem.code)).toEqual(["missing-part"])
    expect(found[0]?.change).toEqual(Problem.set("relationships[5].to", "Browse"))
  })

  it("names a use case whose id another has by a code of one word", () => {
    const first = model.useCases[0]!
    const doubled = { ...model, useCases: [...model.useCases, first] }
    const found = Usecase.check(doubled).filter((problem) => problem.path === `useCases[${model.useCases.length}].id`)
    expect(found.map((problem) => [problem.code, problem.what])).toEqual([["duplicate-use-case", `Two use cases have the id "${first.id}"`]])
  })

  it("says two boundaries with one id in the plural the type gives", () => {
    const first = model.boundaries[0]!
    const found = Usecase.check({ ...model, boundaries: [...model.boundaries, first] }).filter((problem) => problem.code === "duplicate-boundary")
    expect(found.map((problem) => problem.what)).toEqual([`Two boundaries have the id "${first.id}"`])
  })

  it("draws a figure over each actor's name, a table of JSON, and a boundary frame, each mark naming its place", () => {
    const picture = Usecase.type.draw(model)
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids).toContain("node:Customer:figure:head")
    expect(ids).toContain("node:Customer:figure:legs")
    expect(ids).toContain("node:Order:row:0:id 1:0")
    expect(ids).toContain("node:Order:row:0:lines a:1")
    expect(ids).toContain("frame:shop")
    expect(picture.marks.find((mark) => mark.id === "node:Clerk")?.of).toEqual(["actors", 1])
    expect(picture.marks.find((mark) => mark.id === "node:Pay")?.of).toEqual(["useCases", 2])
    expect(Picture.problems(picture)).toEqual([])
  })

  // A plain, a hollow and an awesome actor, each reaching one use case.
  const kinds = Usecase.make({
    actors: { A: { label: "Plain" }, H: { label: "Hollow", kind: "hollow" }, W: { label: "Awesome", kind: "awesome" } },
    useCases: { U: { label: "Order" } },
    relationships: [{ from: "A", to: "U" }, { from: "H", to: "U" }, { from: "W", to: "U" }]
  })
  /** An actor's figure: each part's name, its fill, and whether it is a closed outline. */
  const figureOf = (picture: Picture.Picture, id: string) =>
    picture.marks.filter((mark) => mark.id.startsWith(`node:${id}:figure:`)).map((mark) => [mark.id.split(":").at(-1), mark.fill ?? "none", mark.shape.type === "path" && mark.shape.segments.at(-1)?.[0] === "Z"])

  it("draws a hollow actor as Mermaid does, its head and its body each an outline with nothing filled, in the room a plain actor's figure takes", () => {
    const picture = Usecase.type.draw(kinds)
    expect(figureOf(picture, "A")).toEqual([["head", "bg", false], ["body", "none", false], ["arms", "none", false], ["legs", "none", false]])
    expect(figureOf(picture, "H")).toEqual([["head", "none", false], ["body", "none", true]])
    expect(figureOf(picture, "W")[0]).toEqual(["head", "line", false])
    // Over the name, and no wider than the plain figure.
    const room = (id: string) => {
      const parts = picture.marks.filter((mark) => mark.id.startsWith(`node:${id}:figure:`)).map(Mark.bounds)
      const name = Mark.bounds(picture.marks.find((mark) => mark.id === `node:${id}:label`)!)
      return { width: Math.max(...parts.map((part) => part.x + part.width)) - Math.min(...parts.map((part) => part.x)), isOver: parts.every((part) => part.y + part.height <= name.y) }
    }
    expect(room("H").isOver).toBe(true)
    expect(room("H").width).toBeLessThanOrEqual(room("A").width + 10)
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws an icon actor as Mermaid does, its icon in a square frame over its name, the page's drawing of it by Mermaid's name for it, or a question mark where the page has none", () => {
    // The page draws one icon, a user, and is asked for each by name.
    const asked: Array<string> = []
    const icons = (name: string) => {
      asked.push(name)
      return name === "fa:user" ? { path: "M4 4h16v16H4z" } : undefined
    }
    const picture = Usecase.type.draw(Usecase.make({
      actors: { P: { label: "Packed", kind: "icon", icon: "fa:user" }, B: { label: "Bare", kind: "icon", icon: "user" }, M: { label: "Missing", kind: "icon", icon: "logos:none" }, N: { label: "None", kind: "icon" } },
      useCases: { U: { label: "Order" } },
      relationships: [{ from: "P", to: "U" }, { from: "B", to: "U" }, { from: "M", to: "U" }, { from: "N", to: "U" }]
    }), { icons })
    expect([...new Set(asked)].sort()).toEqual(["fa:user", "logos:none"])
    for (const [id, index, isDrawn] of [["P", 0, true], ["B", 1, true], ["M", 2, false], ["N", 3, false]] as const) {
      expect(figureOf(picture, id).map(([part]) => part)).toEqual(["frame"])
      const frame = picture.marks.find((mark) => mark.id === `node:${id}:figure:frame`)!
      const icon = picture.marks.find((mark) => mark.id === `node:${id}:icon`)!
      const [outer, inner, name] = [Mark.bounds(frame), Mark.bounds(icon), Mark.bounds(picture.marks.find((mark) => mark.id === `node:${id}:label`)!)]
      const run = icon.words?.lines[0]?.runs[0]
      expect([id, outer.width, icon.role, icon.of, run?.inline !== undefined, run?.inline === undefined ? run?.text : undefined]).toEqual([id, outer.height, "node-icon", id === "N" ? ["actors", index] : ["actors", index, "icon"], isDrawn, isDrawn ? undefined : "?"])
      // The icon in the middle of the frame, the frame over the name.
      expect([Math.abs(inner.x + inner.width / 2 - (outer.x + outer.width / 2)) < 0.5, Math.abs(inner.y + inner.height / 2 - (outer.y + outer.height / 2)) < 0.5, outer.y + outer.height <= name.y]).toEqual([true, true, true])
    }
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws a business actor and a business use case with Mermaid's slash, across an actor's head or into its icon's corner and across the oval's end past its words, and none on a box", () => {
    const picture = Usecase.type.draw(Usecase.make({
      actors: { A: { label: "Plain", business: true }, H: { label: "Hollow", kind: "hollow", business: true }, W: { label: "Awesome", kind: "awesome", business: true }, I: { label: "Icon", kind: "icon", icon: "fa:user", business: true }, C: { label: "Clerk" } },
      useCases: { U: { label: "Prepare the quote", business: true }, R: { label: "Archive", shape: "rect", business: true }, V: { label: "Void" } },
      relationships: [{ from: "A", to: "U" }, { from: "H", to: "U" }, { from: "W", to: "U" }, { from: "I", to: "U" }, { from: "C", to: "V" }, { from: "U", to: "R" }]
    }))
    const at = (id: string) => picture.marks.find((mark) => mark.id === id)!
    const ends = (id: string) => {
      const shape = at(id).shape
      return shape.type === "path" ? shape.segments.map((segment) => ({ x: Number(segment[1]), y: Number(segment[2]) })) : []
    }
    expect(picture.marks.filter((mark) => mark.id.endsWith(":business")).map((mark) => [mark.id, mark.of])).toEqual([
      ["node:A:figure:business", ["actors", 0, "business"]],
      ["node:H:figure:business", ["actors", 1, "business"]],
      ["node:W:figure:business", ["actors", 2, "business"]],
      ["node:I:figure:business", ["actors", 3, "business"]],
      ["node:U:business", ["useCases", 0, "business"]]
    ])
    // A chord of the head, rising to the right, its middle below and right of the head's.
    for (const id of ["A", "H", "W"]) {
      const head = at(`node:${id}:figure:head`).shape
      if (head.type !== "ellipse") throw new Error(`${id}'s head is no circle`)
      const [low, high] = ends(`node:${id}:figure:business`)
      expect([id, ...[low!, high!].map((end) => Math.abs(Math.hypot(end.x - head.cx, end.y - head.cy) - head.rx) < 0.01), low!.x < high!.x && low!.y > high!.y, (low!.x + high!.x) / 2 > head.cx]).toEqual([id, true, true, true, true])
    }
    // From inside the icon's frame up to its corner at the top right.
    const frame = Mark.bounds(at("node:I:figure:frame"))
    const [inside, corner] = ends("node:I:figure:business")
    expect([inside!.x < frame.x + frame.width && inside!.y > frame.y, Math.hypot(corner!.x - frame.x - frame.width, corner!.y - frame.y) < 4]).toEqual([true, true])
    // Both ends on the oval, right of its words, rising to the right.
    const [oval, words] = [Mark.bounds(at("node:U")), Mark.bounds(at("node:U:label"))]
    const onOval = (end: { x: number; y: number }) => ((end.x - oval.x - oval.width / 2) / (oval.width / 2)) ** 2 + ((end.y - oval.y - oval.height / 2) / (oval.height / 2)) ** 2
    const [from, to] = ends("node:U:business")
    expect([Math.abs(onOval(from!) - 1) < 0.01, Math.abs(onOval(to!) - 1) < 0.01, from!.x > words.x + words.width, from!.x < to!.x && from!.y > to!.y]).toEqual([true, true, true, true])
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws an animated relationship's line marching as Mermaid moves it, fast where it is on, and no other line, nor the heads of its own, a line from a part back to itself too", () => {
    const picture = Usecase.type.draw(Usecase.make({
      actors: { A: { label: "Customer" } },
      useCases: { U: { label: "Order" }, P: { label: "Pay" }, S: { label: "Ship" }, R: { label: "Return" } },
      relationships: [
        { id: "again", from: "P", to: "P", animation: "slow" },
        { id: "on", from: "A", to: "U", animation: "on" },
        { id: "slow", from: "U", to: "P", type: "include", animation: "slow" },
        { id: "fast", from: "U", to: "S", animation: "fast" },
        { from: "A", to: "R" }
      ]
    }))
    expect(picture.marks.filter((mark) => mark.march !== undefined).map((mark) => [mark.id, mark.role, mark.march])).toEqual([
      ["edge:A>U", "line", "fast"],
      ["edge:U>P", "line", "slow"],
      ["edge:U>S", "line", "fast"],
      ["edge:P>P", "line", "slow"]
    ])
  })

  it("names a note and its line by the note's words, which a reorder keeps, and two notes that say the same apart", () => {
    const noted = (notes: Usecase.Model["notes"]): ReadonlyArray<string> =>
      Usecase.type.draw({ ...model, notes }).marks.filter((mark) => mark.of[0] === "notes").map((mark) => mark.id).sort()
    const cards = { target: "Pay", label: "Cards only" }
    const open = { target: "Browse", label: "Open to all" }
    expect(noted([cards, open])).toEqual(["edge:note-Cards only>Pay", "node:note-Cards only", "node:note-Cards only:label", "edge:note-Open to all>Browse", "node:note-Open to all", "node:note-Open to all:label"].sort())
    expect(noted([open, cards])).toEqual(noted([cards, open]))
    expect(noted([cards, { ...cards, target: "Browse" }])).toEqual(["edge:note-Cards only#2>Browse", "edge:note-Cards only>Pay", "node:note-Cards only", "node:note-Cards only#2", "node:note-Cards only#2:label", "node:note-Cards only:label"])
  })

  it("reads a table of JSON in the order its keys were written", () => {
    expect(Usecase.jsonRows("{\"2\":\"b\",\"1\":\"a\",\"x\":{\"y\":[1,2]}}")).toEqual([["2", "b"], ["1", "a"], ["x.y", "1"], ["", "2"]])
  })

  it("gives no rows for a table whose text isn't JSON, however it falls short, and throws nothing", () => {
    const broken = ["{", "[1,]", "{\"a\" 1}", "{1: 2}", "[1 2]", "01", "\"\\x\"", "\"tab\there\"", "[1] x", "", "[".repeat(100_000)]
    for (const text of broken) expect(Usecase.jsonRows(text), text.slice(0, 12)).toEqual([])
    expect(Usecase.jsonRows("[0, -1.5e3, \"\\u00e9\", true, null]")).toEqual([["", "0"], ["", "-1500"], ["", "é"], ["", "true"], ["", "null"]])
  })

  it("says each relationship by what it means", () => {
    const words = Usecase.type.describe(model)
    expect(words).toContain("Pay includes Browse catalogue.")
    expect(words).toContain("Payment clerk is connected to Pay (takes).")
    expect(words).toContain("Create receipt is a kind of Pay.")
  })
})
