import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, Picture, Problem } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { TestStates } from "effect-diagram/testing"
import { State } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"

const reader = Mermaid.State

describe("Mermaid's state grammar, as the reader keeps what it gives", () => {
  it("gives what each line says, in the order written, a composite state holding its own lines: those before a `--` in one region, those after it in the next", () => {
    expect(reader.decode("stateDiagram-v2\n  [*] --> A : go\n  state A {\n    b : inner\n    --\n    note left of c : hello\n  }\n")).toEqual(Result.succeed({
      title: "",
      direction: "TB",
      states: [
        { id: "A", label: "A", details: [], kind: "composite", classes: [] },
        { id: "divider-id-1", label: "", details: [], kind: "region", parent: "A", classes: [] },
        { id: "b", label: "inner", details: [], kind: "state", parent: "divider-id-1", classes: [] },
        { id: "divider-id-2", label: "", details: [], kind: "region", parent: "A", classes: [] },
        { id: "c", label: "c", details: [], kind: "state", parent: "divider-id-2", note: { position: "left", text: "hello" }, classes: [] },
        { id: "root_start", label: "", details: [], kind: "start", classes: [] }
      ],
      transitions: [{ from: "root_start", to: "A", label: "go" }],
      classes: []
    }))
  })

  it("reads a text that starts with blank lines, and one whose last line doesn't end", () => {
    // A `click` ends at its line's end, which the end of the text is too.
    expect(Result.map(reader.decode("\n\nstateDiagram-v2\nA\nclick A \"u\" \"t\""), (model) => model.states)).toEqual(
      Result.succeed([{ id: "A", label: "A", details: [], kind: "state", classes: [], link: { href: "u", tooltip: "t" } }])
    )
  })
})

describe("state", () => {
  it.each([
    ["a transition to the composite state", "state Outer {\n  a --> Outer\n}", { Outer: undefined, a: "Outer" }],
    ["a transition from the composite state", "state Outer {\n  a --> b\n  Outer --> a\n}", { Outer: undefined, a: "Outer", b: "Outer" }],
    ["a transition to it from a composite state it holds", "state Outer {\n  state Inner {\n    b --> Outer\n  }\n}", { Outer: undefined, Inner: "Outer", b: "Inner" }],
    ["the same, the inner state opened a second time at the top", "state Outer {\n  state Inner {\n    b\n  }\n}\nstate Inner {\n  c --> Outer\n}", { Outer: undefined, Inner: "Outer", b: "Inner", c: "Inner" }],
    ["two composite states that each name the other", "state A {\n  x\n}\nstate B {\n  y\n}\nstate B {\n  A\n}\nstate A {\n  B\n}", { A: undefined, x: "A", B: "A", y: "B" }],
    ["a state named before the two composite states that hold each other", "b --> x\nstate Outer {\n  state Inner {\n    b --> Outer\n  }\n}", { b: "Inner", x: undefined, Outer: "Inner", Inner: undefined }],
    // A composite state named inside another's braces does move there, which the cases above must not undo.
    ["a composite state named in the braces of one that doesn't hold it", "state Outer {\n  a --> b\n}\nstate Other {\n  c --> Outer\n}", { Outer: "Other", a: "Outer", b: "Outer", Other: undefined, c: "Other" }]
  ])("breaks parent cycles cleanly for %s written inside braces", (_, lines, parents) => {
    const text = `stateDiagram-v2\n${lines}\n`
    const read = Result.getOrThrow(reader.decode(text))
    expect(Object.fromEntries(read.states.map((state) => [state.id, state.parent]))).toEqual(parents)
    expect(State.check(read).filter((problem) => problem.severity === "error")).toEqual([])
  })

  it("decodes without parent cycles across 100 generated texts ending with composite states named inside their own braces", () => {
    const next = TestStates.random(11)
    const pick = (from: ReadonlyArray<string>): string => from[Math.floor(next() * from.length)] ?? ""
    const NAMES = ["A", "B", "C", "D"]
    for (let i = 0; i < 100; i++) {
      const lines: Array<string> = []
      let depth = 0
      const open = (name: string): void => {
        lines.push(`${"  ".repeat(depth)}state ${name} {`)
        depth += 1
      }
      const close = (): void => {
        depth -= 1
        lines.push(`${"  ".repeat(depth)}}`)
      }
      Array.from({ length: Math.floor(next() * 9) }).forEach(() => {
        const roll = next()
        if (roll < 0.4) open(pick(NAMES))
        else if (roll < 0.6 && depth > 0) close()
        else if (roll < 0.8) lines.push(`${"  ".repeat(depth)}${pick([...NAMES, "x", "y"])} --> ${pick([...NAMES, "x", "y"])}`)
        else lines.push(`${"  ".repeat(depth)}${pick([...NAMES, "x", "y"])}`)
      })
      while (depth > 0) close()
      const from = Math.floor(next() * NAMES.length)
      const ring = NAMES.slice(from, from + 1 + Math.floor(next() * 3))
      ring.forEach(open)
      lines.push(`${"  ".repeat(depth)}${ring[0]}`)
      while (depth > 0) close()
      const text = `stateDiagram-v2\n${lines.join("\n")}\n`
      const ours = reader.decode(text)
      expect(Result.isSuccess(ours), text).toBe(true)
      if (Result.isSuccess(ours)) {
        expect(State.check(ours.success).filter((problem) => problem.code === "inside-itself"), text).toEqual([])
      }
    }
  })

  it("reads a long line once, whatever it holds", () => {
    const hostile = [
      // 25,000 words on a line, each of which Mermaid's `direction` rules look along the line from.
      "a ".repeat(25_000),
      // As many after `state`, each of which could be the first of two words before a `{`.
      `state ${"a ".repeat(25_000)}`,
      // A note that never ends, over 50,000 blank lines.
      `note left of A\n${"\n".repeat(50_000)}`,
      // A class given to one state 25,000 times.
      `class ${"a,".repeat(25_000)}`
    ]
    const start = performance.now()
    for (const text of hostile) reader.decode(`stateDiagram-v2\n${text}`)
    expect(performance.now() - start).toBeLessThan(3000)
  })

  it("writes each corpus model back as Mermaid that reads as the same model", () => {
    corpus("state").forEach((text, index) => {
      const read = reader.decode(text)
      if (Result.isFailure(read)) return
      const written = encoded(reader, read.success)
      const again = reader.decode(written)
      expect(Result.isSuccess(again), `example ${index} written as\n${written}`).toBe(true)
      if (Result.isSuccess(again)) expect(again.success, `example ${index} written as\n${written}`).toEqual(read.success)
    })
  })

  it("says of a text it can't read what Mermaid's grammar says, at the line and column the author wrote", () => {
    const problem = (text: string) =>
      Result.match(reader.decode(text), { onFailure: (error) => ({ code: error.problems[0]?.code, what: error.problems[0]?.what, at: error.problems[0]?.at }), onSuccess: () => undefined })
    // A token the grammar doesn't allow there, after front matter and a code Mermaid hides behind longer text.
    expect(problem("---\ntitle: T\n---\nstateDiagram-v2\n  [*] --> A\n  A --> B : #quot;x#quot;\n  A --> -->\n")).toEqual({
      code: "syntax",
      what: "Parse error on line 7: Expecting 'ID', 'EDGE_STATE', got '-->'",
      at: { line: 7, column: 9, source: "  A --> -->" }
    })
    // A character no rule reads: `scale` wants `width` after its number.
    expect(problem("stateDiagram-v2\n  A --> B\n  scale 20\n  A --> C\n")).toEqual({
      code: "syntax",
      what: "Lexical error on line 3. Unrecognized text.",
      at: { line: 3, column: 11, source: "  scale 20" }
    })
    // A click with neither a link nor a function's name after the state, as Pele 1.13.0 says of it.
    expect(problem("stateDiagram-v2\n  A --> B\n  click A B\n")).toEqual({
      code: "syntax",
      what: "Parse error on line 3: Expecting 'STRING', 'HREF', got 'ID'",
      at: { line: 3, column: 11, source: "  click A B" }
    })
    // What a rule of the grammar says is wrong.
    expect(problem("stateDiagram-v2\n  state A B {\n  }\n")).toEqual({
      code: "syntax",
      what: "Error: State name must be a single word. Found: \"A B {\"",
      at: { line: 2, column: 9, source: "  state A B {" }
    })
    // What holds together as text and not as a diagram: a composite state with a line under its name.
    expect(problem("stateDiagram-v2\n  A : one\n  A : two\n  state A {\n    b\n  }\n")).toMatchObject({
      code: "meaning",
      what: "Group nodes can only have label. Remove the additional description for node [A]"
    })
  })

  it("won't read another type's text", () => {
    expect(Result.isFailure(reader.decode("pie\n  \"a\": 1"))).toBe(true)
  })

  const model = State.make({
    title: "Door",
    states: {
      root_start: { kind: "start" },
      Closed: {},
      Open: { details: ["Light on"] },
      Locked: { note: { position: "right", text: "Needs a key" } }
    },
    transitions: [
      { from: "root_start", to: "Closed" },
      { from: "Closed", to: "Open", label: "open" },
      { from: "Open", to: "Closed", label: "close" },
      { from: "Closed", to: "Locked", label: "lock" },
      { from: "Locked", to: "Locked", label: "knock" }
    ]
  })

  it("has no problems for a sound model", () => {
    expect(State.check(model)).toEqual([])
  })

  it("says what is wrong with a transition to a state it doesn't have, and the fix", () => {
    const broken = { ...model, transitions: [...model.transitions, { from: "Closed", to: "Opn" }] }
    const found = State.check(broken)
    expect(found.map((problem) => problem.code)).toEqual(["missing-state"])
    expect(found[0]?.change).toEqual(Problem.set("transitions[5].to", "Open"))
  })

  it("says two classes with one id in the plural the type gives", () => {
    const lit = { id: "lit", style: {} }
    const found = State.check({ ...model, classes: [lit, lit] }).filter((problem) => problem.code === "duplicate-class")
    expect(found.map((problem) => problem.what)).toEqual(["Two classes have the id \"lit\""])
  })

  it("says a state inside a plain state is wrong, and a state inside itself", () => {
    const nested = State.make({ states: { A: {}, B: { parent: "A" }, C: { kind: "composite", parent: "D" }, D: { kind: "composite", parent: "C" } } })
    expect(State.check(nested).map((problem) => problem.code).sort()).toEqual(["inside-itself", "inside-itself", "parent-not-composite"])
  })

  it("draws every state, each transition, a loop and a note as marks that name where they are in the model", () => {
    const picture = State.type.draw(model)
    const ids = picture.marks.map((mark) => mark.id)
    expect(ids).toContain("node:Locked")
    expect(ids).toContain("edge:Closed>Open")
    // The loop is its transition's line, named as any line is, with its head and its words.
    expect(Picture.marksOf(picture, ["transitions", 4]).map((mark) => mark.id)).toEqual(["edge:Locked>Locked", "edge:Locked>Locked:arrow:0", "edge:Locked>Locked:label"])
    expect(ids).toContain("node:Locked-note")
    expect(picture.marks.find((mark) => mark.id === "node:Open")?.of).toEqual(["states", 2])
    expect(picture.marks.find((mark) => mark.id === "edge:Closed>Open")?.of).toEqual(["transitions", 1])
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws a line to a composite state ending at its frame", () => {
    const composite = State.make({
      states: { A: {}, C: { kind: "composite" }, x: { parent: "C" }, y: { parent: "C" } },
      transitions: [{ from: "A", to: "C" }, { from: "x", to: "y" }]
    })
    const picture = State.type.draw(composite)
    expect(Picture.problems(picture)).toEqual([])
    expect(picture.marks.some((mark) => mark.id === "edge:A>C")).toBe(true)
    expect(picture.marks.some((mark) => mark.id === "node:C")).toBe(false)
  })

  it("draws a composite state's inside its own way, top to bottom unless it says otherwise, with lines ending at its frame", () => {
    const read = Result.getOrThrow(reader.decode("stateDiagram-v2\n  direction LR\n  A --> B\n  state B {\n    x --> y\n    y --> z\n  }\n  B --> C\n  state D {\n    direction LR\n    p --> q\n  }\n  C --> D"))
    // Mermaid reads a composite top to bottom whatever holds it, so in a diagram read across, B says so and D needn't.
    expect(read.states.find((state) => state.id === "B")?.direction).toBe("TB")
    expect(read.states.find((state) => state.id === "D")?.direction).toBeUndefined()
    expect(Result.getOrThrow(reader.decode(encoded(reader, read))).states).toEqual(read.states)
    const picture = State.type.draw(read)
    const box = (id: string) => {
      const mark = picture.marks.find((item) => item.id === id)
      if (mark === undefined) throw new Error(`no mark ${id}`)
      return Mark.bounds(mark)
    }
    const [x, y, z, p, q] = ["x", "y", "z", "p", "q"].map((id) => box(`node:${id}`))
    expect(y!.x).toBeCloseTo(x!.x, 0)
    expect(y!.y).toBeGreaterThan(x!.y + x!.height)
    expect(z!.y).toBeGreaterThan(y!.y + y!.height)
    expect(q!.x).toBeGreaterThan(p!.x + p!.width)
    // The line into B ends at its frame, so it crosses none and B keeps its way.
    const frame = box("frame:B")
    const head = picture.marks.find((mark) => mark.id === "edge:A>B:arrow:0")
    expect(head === undefined ? undefined : Mark.bounds(head).x + Mark.bounds(head).width).toBeCloseTo(frame.x, 0)
    expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
  })

  it("draws a labelled line back to a state it left, in a composite state, beside its states on the label's side alone, so the label widens the state by its own room and no more", () => {
    // Active's states are in the middle of its name's room; the line back from On to Off, and its label, take room
    // beside them.
    const nearGap = (said: string) => {
      const picture = State.type.draw(Result.getOrThrow(reader.decode(`stateDiagram-v2\n  [*] --> Active\n  state Active {\n    [*] --> Off\n    Off --> On : EvNumLockPressed\n    On --> Off${said}\n  }`)))
      expect(Picture.problems(picture).filter((problem) => problem.severity === "error")).toEqual([])
      const box = (id: string) => Mark.bounds(picture.marks.find((mark) => mark.id === id)!)
      return Math.round(Math.min(box("node:Off").x, box("node:On").x) - box("frame:Active").x)
    }
    expect(nearGap(" : EvNumLockPressed")).toBe(nearGap(""))
  })

  it("rings an end in its dot's colour, as Pele does, where a start is one dot", () => {
    const read = Result.getOrThrow(Mermaid.State.decode("stateDiagram-v2\n  [*] --> A\n  A --> [*]"))
    const picture = State.type.draw(read)
    const end = read.states.find((state) => state.kind === "end")?.id
    const ring = picture.marks.find((mark) => mark.id === `node:${end}:shape`)
    const dot = picture.marks.find((mark) => mark.id === `node:${end}:detail:0`)
    expect(ring).toMatchObject({ fill: "bg", stroke: "fg" })
    expect(dot).toMatchObject({ fill: "fg", stroke: "fg" })
  })

  it("says the diagram in words", () => {
    const words = State.type.describe(model)
    expect(words).toContain("Closed goes to Open, when open.")
    expect(words).toContain("Note right of Locked: Needs a key")
  })
})

/** The words of a mark, its lines joined by a space. */
const textOf = (mark: Mark.Mark | undefined): string | undefined => mark?.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ")

describe("a state diagram in a narrow room", () => {
  const model = State.make({
    states: {
      root_start: { kind: "start" },
      paid: { label: "The shipper pays LabelsBank $2" },
      points: { label: "The label points to a pre-existing payment record" },
      matched: { kind: "choice" },
      shipping: { label: "they continue shipping the package" },
      caught: { label: "Caught by the match", details: ["multiple packages, and the weight, service class and zone don’t fit"] },
      root_end: { kind: "end" }
    },
    transitions: [
      { from: "root_start", to: "paid" },
      { from: "paid", to: "points" },
      { from: "points", to: "matched" },
      { from: "matched", to: "shipping", label: "not matched" },
      { from: "matched", to: "caught", label: "matched" },
      { from: "caught", to: "root_end" }
    ]
  })

  it("stacks its states in one column at their words' size, each transition an arrow down or said under its state", () => {
    const wide = State.type.draw(model)
    const phone = State.type.draw(model, { room: 326 })
    expect(wide.width).toBeGreaterThan(326)
    expect(phone.width).toBeLessThanOrEqual(326)
    expect(Picture.problems(phone)).toEqual([])
    // Every state's name at the size the wide drawing sets it, in one column, in order.
    const names = phone.marks.filter((mark) => mark.role === "node-label")
    expect(names.map(textOf)).toEqual(["The shipper pays LabelsBank $2", "The label points to a pre-existing payment record", "they continue shipping the package", "Caught by the match"])
    expect(names.every((mark) => mark.words?.size === wide.marks.find((other) => other.id === mark.id)?.words?.size)).toBe(true)
    const boxes = phone.marks.filter((mark) => mark.role === "node").map((mark) => Mark.shapeBox(mark.shape))
    expect(boxes.every((box, index) => index === 0 || box.y > (boxes[index - 1]?.y ?? 0) + (boxes[index - 1]?.height ?? 0))).toBe(true)
    // No start drawn, and the choice passed through: its ways said under the state before it, or an arrow down to the next.
    expect(phone.marks.some((mark) => mark.id === "node:root_start" || mark.id === "node:matched")).toBe(false)
    const said = phone.marks.filter((mark) => mark.role === "line" && mark.shape.type === "text").map(textOf)
    expect(said).toEqual(["Caught by the match, matched", "end"])
    const down = phone.marks.find((mark) => mark.id === "edge:points>shipping")
    expect(down?.shape.type).toBe("path")
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:points>shipping:label"))).toBe("not matched")
    expect(phone.marks.find((mark) => mark.id === "edge:paid>points")?.name).toBe("from The shipper pays LabelsBank $2 to The label points to a pre-existing payment record")
  })

  it("draws a line out of a frame that closes at the end of the one around it as an arrow down from that frame, not said", () => {
    // Inner closes where Outer does, so the line out of Inner leaves the stack where Outer ends.
    const nested = State.make({
      states: { Outer: { kind: "composite" }, Inner: { kind: "composite", parent: "Outer" }, x: { parent: "Inner" }, y: { parent: "Inner" }, B: {} },
      transitions: [{ from: "x", to: "y" }, { from: "x", to: "B", label: "done" }, { from: "y", to: "B", label: "done" }]
    })
    const phone = State.type.draw(nested, { room: 150 })
    expect(State.type.draw(nested).width).toBeGreaterThan(150)
    expect(phone.width).toBeLessThanOrEqual(150)
    expect(Picture.problems(phone)).toEqual([])
    const box = (id: string): Mark.Box => {
      const mark = phone.marks.find((each) => each.id === id)
      if (mark === undefined) throw new Error(`no mark ${id}`)
      return Mark.shapeBox(mark.shape)
    }
    const lines = phone.marks.filter((mark) => mark.role === "line")
    expect(lines.map((line) => [line.id, line.shape.type, line.name])).toEqual([["edge:x>y", "path", "from x to y"], ["edge:x>B", "path", "done"]])
    expect(textOf(phone.marks.find((mark) => mark.id === "edge:x>B:label"))).toBe("done")
    expect(box("edge:x>B").y).toBeCloseTo(box("frame:Outer").y + box("frame:Outer").height)
    expect(box("edge:x>B").y + box("edge:x>B").height).toBeCloseTo(box("node:B").y)
  })

  it("draws as it always did in a room wide enough", () => {
    expect(State.type.draw(model, { room: 2000 })).toEqual(State.type.draw(model))
  })
})
