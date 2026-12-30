/**
 * A sequence diagram's statements: what each Mermaid line leaves in the model (who takes part, in which box, and the
 * steps between them), what is said of one that cannot be kept, and how each is written back.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Sequence } from "@effect-diagram/types/types/sequence"
import { mermaid } from "@effect-diagram/types/types/sequence/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as String from "effect/String"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Sequence, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

type Participant = Sequence["participants"][number]
type Step = Sequence["steps"][number]
const ab = [{ id: "a" }, { id: "b" }]
const model = (text: string) => read(`sequenceDiagram\n${text}`).model
const said = (text: string) => Array.map(read(`sequenceDiagram\n${text}`).problems, (p) => [p.code, p.message])

describe("a participant in Mermaid's sequenceDiagram", () => {
  const cases: ReadonlyArray<readonly [line: string, participant: Participant, written?: string]> = [
    ["participant a", { id: "a" }],
    ["actor a", { id: "a", kind: "actor" }],
    ["participant a as Ann", { id: "a", label: "Ann" }],
    ["actor a as Ann Lee", { id: "a", kind: "actor", label: "Ann Lee" }],
    ["participant a as a", { id: "a" }, "participant a"],
    ["participant a as wrap:Ann", { id: "a", label: "Ann", wrap: true }],
    ["participant a as nowrap:Ann", { id: "a", label: "Ann", wrap: false }],
    ["participant a as Ann<br/>Lee", { id: "a", label: "Ann\nLee" }],
    ["participant a as Ann <BR> Lee", { id: "a", label: "Ann\nLee" }, "participant a as Ann<br/>Lee"],
    ["participant a@{ \"type\": \"database\" }", { id: "a", kind: "database" }],
    ["participant a@{ \"type\": \"queue\" } as Jobs", { id: "a", kind: "queue", label: "Jobs" }],
    [
      "participant a@{ \"type\": \"entity\", \"alias\": \"Order\" }",
      { id: "a", kind: "entity", label: "Order" },
      "participant a@{ \"type\": \"entity\" } as Order"
    ]
  ]
  for (const [line, participant, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      const one: Sequence = { participants: [participant], steps: [] }
      expect(read(`sequenceDiagram\n${line}`)).toEqual({ model: one, problems: [] })
      const { problems, text } = write(one)
      expect([lines(text), problems]).toEqual([["sequenceDiagram", written], []])
    })
  }

  it("named with what no id holds has an id made from the name, and the name as its label", () => {
    expect(model("Web app->>Ann!: hi\nWeb app->>Bob: ho")?.participants).toEqual([
      { id: "Web_app", label: "Web app" },
      { id: "Ann_", label: "Ann!" },
      { id: "Bob" }
    ])
    expect(model("participant !!!")?.participants).toEqual([{ id: "_", label: "!!!" }])
  })

  it("keeps the line that declared it when a later message names it", () => {
    expect(model("participant b as Bob\na->>b: hi")?.participants).toEqual([{ id: "b", label: "Bob" }, { id: "a" }])
  })

  it("loses what its configuration says besides a type and an alias, and each is said", () => {
    const text = "participant a@{ \"type\": \"queue\", \"colour\": \"red\", \"size\": 3 }"
    expect(model(text)?.participants).toEqual([{ id: "a", kind: "queue" }])
    expect(said(text)).toEqual([["lossy", "colour on a is not kept"], ["lossy", "size on a is not kept"]])
  })

  it("of a type Mermaid does not have is a plain one", () => {
    expect(model("participant a@{ \"type\": \"robot\" }")?.participants).toEqual([{ id: "a" }])
  })
})

describe("a participant's addresses", () => {
  const cases: ReadonlyArray<readonly [name: string, line: string, more: Partial<Participant>]> = [
    ["one link", "link a: Wiki @ https://w.example/a", { links: { Wiki: "https://w.example/a" } }],
    ["a link whose label has an @", "link a: me@home @ https://w.example", {
      links: { "me@home": "https://w.example" }
    }],
    [
      "links",
      "links a: {\"Wiki\": \"https://w.example\", \"Runs\": \"https://r.example\"}",
      { links: { Wiki: "https://w.example", Runs: "https://r.example" } }
    ],
    ["properties, a number as text", "properties a: {\"class\": \"big\", \"level\": 3}", {
      properties: { class: "big", level: "3" }
    }]
  ]
  for (const [name, line, more] of cases) {
    it(`${name}: read onto the participant, and back again from what is written`, () => {
      const one: Sequence = { participants: [{ id: "a", ...more }], steps: [] }
      expect(read(`sequenceDiagram\nparticipant a\n${line}`)).toEqual({ model: one, problems: [] })
      expect(read(write(one).text)).toEqual({ model: one, problems: [] })
    })
  }

  it("two links on two lines are both kept", () => {
    expect(model("participant a\nlink a: One @ https://1.example\nlink a: Two @ https://2.example")?.participants)
      .toEqual([
        { id: "a", links: { One: "https://1.example", Two: "https://2.example" } }
      ])
  })

  it("that are no object are an error at their line", () => {
    const { model, problems } = read("sequenceDiagram\nparticipant a\nlinks a: {\"Wiki\": ")
    expect(model).toBe(undefined)
    expect(Array.map(problems, (p) => [p.code, p.span?.line])).toEqual([["syntax", 3]])
    expect(problems[0]?.message).toContain("{\"Wiki\": is no object")
  })

  it("details, which name an element of a page, are said to be left out", () => {
    expect(said("participant a\ndetails a: box")).toEqual([["lossy", "the details of a: box is not kept"]])
  })
})

describe("a box in Mermaid's sequenceDiagram", () => {
  const cases: ReadonlyArray<readonly [line: string, box: Omit<NonNullable<Sequence["boxes"]>[number], "id">]> = [
    ["box", {}],
    ["box Front", { label: "Front" }],
    ["box Aqua Front", { color: "Aqua", label: "Front" }],
    ["box aqua Front end", { color: "aqua", label: "Front end" }],
    ["box transparent Front", { color: "transparent", label: "Front" }],
    ["box rgb(33,66,99) Front", { color: "rgb(33,66,99)", label: "Front" }],
    ["box hsla(33, 66%, 9%, 0.5) Front", { color: "hsla(33, 66%, 9%, 0.5)", label: "Front" }],
    ["box Purple", { color: "Purple" }],
    ["box Purple wrap:Front", { color: "Purple", label: "Front", wrap: true }]
  ]
  for (const [line, box] of cases) {
    it(`${line} is read as it says, and written the same`, () => {
      const one: Sequence = { participants: [{ id: "a", box: "box1" }], boxes: [{ id: "box1", ...box }], steps: [] }
      expect(read(`sequenceDiagram\n${line}\nparticipant a\nend`).model).toEqual(one)
      const { problems, text } = write(one)
      expect([lines(text), problems]).toEqual([["sequenceDiagram", line, "participant a", "end"], []])
    })
  }

  it("cannot say a colour by its number: a # starts a comment, and what is lost is said", () => {
    expect(read("sequenceDiagram\nbox #abc Front\nparticipant a\nend").model?.boxes).toEqual([{ id: "box1" }])
    const { problems } = write({
      participants: [{ id: "a", box: "box1" }],
      boxes: [{ id: "box1", color: "#abc", label: "Front" }],
      steps: []
    })
    expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
      ["lossy", "/boxes/box1/label"],
      ["lossy", "/boxes/box1/color"]
    ])
  })

  it("holds those declared in it, the next box being box2, and none after its end", () => {
    const text = "box One\nparticipant a\nactor b\nend\nbox Two\nparticipant c\nend\nparticipant d"
    expect(Array.map(model(text)?.participants ?? [], (p) => [p.id, p.box])).toEqual([
      ["a", "box1"],
      ["b", "box1"],
      ["c", "box2"],
      ["d", undefined]
    ])
  })

  it("may not hold one that another box holds: an error, by its code", () => {
    const { problems } = read("sequenceDiagram\nbox One\nparticipant a\nend\nbox Two\nparticipant a\nend")
    expect(Array.map(problems, (p) => [p.code, p.severity, p.span?.line, p.message])).toEqual([[
      "sequence/participant-in-two-boxes",
      "error",
      6,
      "a is in a box already and can't be in another; declare each participant inside one box only"
    ]])
  })

  it("may hold one twice, and one that stood in no box before", () => {
    expect(said("participant a\nbox One\nparticipant a\nparticipant a\nend")).toEqual([])
  })
})

describe("a message in Mermaid's sequenceDiagram", () => {
  const cases: ReadonlyArray<readonly [line: string, message: object, written?: string]> = [
    ["a->>b: hi", { text: "hi" }],
    ["a->>b:", {}, "a->>b:"],
    ["a ->> b : hi", { text: "hi" }, "a->>b: hi"],
    ["a->>+b: hi", { activate: true, text: "hi" }],
    ["a->>-b: hi", { deactivate: true, text: "hi" }],
    ["a()->>b: hi", { connect: "sender", text: "hi" }],
    ["a->>()b: hi", { connect: "receiver", text: "hi" }],
    ["a()->>()b: hi", { connect: "both", text: "hi" }],
    ["a->>b: wrap:a long one", { text: "a long one", wrap: true }],
    ["a->>b: nowrap: a long one", { text: "a long one", wrap: false }, "a->>b: nowrap:a long one"],
    ["a->>b: one<br/>two", { text: "one\ntwo" }],
    ["a->>b: #35;1 #59; two", { text: "#1 ; two" }],
    ["a->>b: #9829; you: me", { text: "♥ you: me" }, "a->>b: ♥ you: me"],
    ["a-->>+b: hi", { line: "dotted", activate: true, text: "hi" }],
    ["a<<-->>b: hi", { line: "dotted", ends: "both", text: "hi" }],
    ["a\\|-b: hi", { head: "half", side: "bottom", ends: "sender", text: "hi" }],
    ["a-//b: hi", { head: "stick", side: "bottom", text: "hi" }]
  ]
  for (const [line, more, written = line] of cases) {
    it(`${line} is read as it says, and written so that it reads the same`, () => {
      // A message can end only what began.
      const before = "deactivate" in more ? ["activate a"] : []
      const steps = [...(before.length > 0 ? [{ type: "activate", participant: "a" }] : []), {
        type: "message",
        from: "a",
        to: "b",
        ...more
      }]
      const got = read(`sequenceDiagram\nparticipant a\nparticipant b\n${Array.join([...before, line], "\n")}`)
      expect(got).toEqual({ model: { participants: ab, steps }, problems: [] })
      if (got.model === undefined) return
      const { problems, text } = write(got.model)
      const heads = ["sequenceDiagram", "participant a", "participant b"]
      expect([lines(text), problems]).toEqual([[...heads, ...before, written], []])
    })
  }

  it("with an arrow Mermaid has no token for is written with the nearest: its line and its head", () => {
    const at = (more: object) => {
      const { text } = write({ participants: ab, steps: [{ type: "message", from: "a", to: "b", ...more }] })
      return lines(text).at(-1)
    }
    // Mermaid has no cross and no open head at both ends.
    expect(at({ head: "cross", ends: "both" })).toBe("a-xb:")
    expect(at({ head: "async", line: "dotted", ends: "sender" })).toBe("a--)b:")
  })

  it("that says <br> in so many words is written so that it is no line's end", () => {
    const one: Sequence = { participants: ab, steps: [{ type: "message", from: "a", to: "b", text: "a <br> tag" }] }
    const { problems, text } = write(one)
    expect(lines(text).at(-1)).toBe("a->>b: a #lt;br> tag")
    expect(problems).toEqual([])
  })
})

describe("a participant a message makes or ends", () => {
  const steps = (text: string) =>
    Array.map(model(text)?.steps ?? [], (s) => s.type === "message" ? [s.from, s.to, s.create, s.destroy] : [])

  it("is made by the first message after its create line, and by no later one", () => {
    expect(steps("create participant b\na->>b: hi\na->>b: again")).toEqual([
      ["a", "b", true, undefined],
      ["a", "b", undefined, undefined]
    ])
  })

  const ended: ReadonlyArray<readonly [name: string, before: string, destroy: string]> = [
    ["its sender", "destroy a", "sender"],
    ["its receiver", "destroy b", "receiver"],
    ["both, by two lines", "destroy a\ndestroy b", "both"]
  ]
  for (const [name, before, destroy] of ended) {
    it(`is ended by the first message after its destroy line: ${name}, written again before it`, () => {
      const text = `participant a\nparticipant b\n${before}\na->>b: bye\nb->>a: late`
      expect(steps(text)).toEqual([["a", "b", undefined, destroy], ["b", "a", undefined, undefined]])
      const got = model(text)
      expect(got && lines(write(got).text)).toEqual(["sequenceDiagram", ...String.split(text, "\n")])
    })
  }

  it("is written where its message is, not with the others", () => {
    const text = "sequenceDiagram\nparticipant a\na->>a: think\ncreate actor b as Bob\na->>b: hi"
    const got = read(text).model
    expect(got && lines(write(got).text)).toEqual(lines(text))
  })

  const wrong: ReadonlyArray<readonly [name: string, text: string, line: number, says: string]> = [
    [
      "made, and the next message goes to another",
      "create participant c\na->>b: x\na->>c: y",
      3,
      "c is created, so a message must go to it"
    ],
    [
      "ended, and the next message is between others",
      "participant c\ndestroy c\na->>b: x\na->>c: y",
      4,
      "c is destroyed, so a message must come from or go to it"
    ]
  ]
  for (const [name, text, line, says] of wrong) {
    it(`${name}: an error at that message`, () => {
      const { problems } = read(`sequenceDiagram\n${text}`)
      expect(Array.map(problems, (p) => [p.code, p.span?.line, p.message])).toEqual([[
        "syntax",
        line,
        `line ${line}: ${says}`
      ]])
    })
  }

  it("and named by no message after is an error for each kind", () => {
    expect(said("a->>b: x\ncreate participant c")).toEqual([
      ["syntax", "c is created, and no message goes to it after"]
    ])
    expect(said("a->>b: x\ndestroy a\ndestroy b")).toEqual([
      ["syntax", "a, b is destroyed, and no message comes from or goes to it after"]
    ])
  })
})

describe("a sequence diagram's other steps", () => {
  const cases: ReadonlyArray<readonly [line: string, step: Step]> = [
    ["activate a", { type: "activate", participant: "a" }],
    ["Note left of a: hm", { type: "note", side: "left", at: "a", text: "hm" }],
    ["Note right of a: hm", { type: "note", side: "right", at: "a", text: "hm" }],
    ["Note over a: hm", { type: "note", side: "over", at: "a", text: "hm" }],
    ["Note over a,b: hm", { type: "note", side: "over", at: "a", and: "b", text: "hm" }],
    ["Note over a: wrap:hm", { type: "note", side: "over", at: "a", text: "hm", wrap: true }],
    ["Note over a:", { type: "note", side: "over", at: "a", text: "" }],
    ["autonumber", { type: "autonumber" }],
    ["autonumber 10", { type: "autonumber", start: 10 }],
    ["autonumber 10 5", { type: "autonumber", start: 10, step: 5 }],
    ["autonumber 1.5 0.5", { type: "autonumber", start: 1.5, step: 0.5 }],
    ["autonumber off", { type: "autonumber", off: true }]
  ]
  for (const [line, step] of cases) {
    it(`${line} is read as it says, and written the same`, () => {
      const one: Sequence = { participants: ab, steps: [step] }
      expect(read(`sequenceDiagram\nparticipant a\nparticipant b\n${line}`)).toEqual({ model: one, problems: [] })
      expect(lines(write(one).text)).toEqual(["sequenceDiagram", "participant a", "participant b", line])
    })
  }

  const blocks: ReadonlyArray<readonly [line: string, block: object]> = [
    ["loop", { type: "loop", id: "loop1" }],
    ["loop each day", { type: "loop", id: "loop1", label: "each day" }],
    ["alt is it", { type: "alt", id: "alt1", label: "is it" }],
    ["opt maybe", { type: "opt", id: "opt1", label: "maybe" }],
    ["par one", { type: "par", id: "par1", label: "one" }],
    ["par_over one", { type: "par", id: "par1", label: "one", over: true }],
    ["critical now", { type: "critical", id: "critical1", label: "now" }],
    ["break out", { type: "break", id: "break1", label: "out" }],
    ["rect rgb(200, 220, 240)", { type: "rect", id: "rect1", color: "rgb(200, 220, 240)" }]
  ]
  for (const [line, block] of blocks) {
    it(`${line} opens a block that holds the steps to its end, and is written the same`, () => {
      const text = `sequenceDiagram\nparticipant a\n${line}\nactivate a\nend\ndeactivate a`
      const got = read(text)
      expect(got).toEqual({
        model: {
          participants: [{ id: "a" }],
          steps: [block, { type: "activate", participant: "a", in: `${String.split(line, /[ _]/)[0]}1` }, {
            type: "deactivate",
            participant: "a"
          }]
        },
        problems: []
      })
      expect(got.model && lines(write(got.model).text)).toEqual(lines(text))
    })
  }

  it("blocks are numbered by kind, in the order they open", () => {
    const text = "loop\nopt\nend\nloop\nend\nend\nopt\nend\nloop\nend"
    expect(Array.map(model(text)?.steps ?? [], (s) => ["id" in s ? s.id : undefined, s.in])).toEqual([
      ["loop1", undefined],
      ["opt1", "loop1"],
      ["loop2", "loop1"],
      ["opt2", undefined],
      ["loop3", undefined]
    ])
  })
})

describe("where a statement ends", () => {
  it("is at a semicolon too, and a second one's mistake has its own column", () => {
    const { problems } = read("sequenceDiagram\n  a->>b: hi; nope")
    expect(Array.map(problems, (p) => p.span)).toEqual([{ line: 2, column: 14, endLine: 2, endColumn: 18 }])
  })

  it("is not at the semicolon of an entity, by number or by name, nor in a comment", () => {
    const text = "a->>b: x#59;y#quot;z#x41;; a->>b: two # three; four\n%% a->>b: no; a->>b: nor this"
    expect(Array.map(model(text)?.steps ?? [], (s) => (s.type === "message" ? s.text : s.type))).toEqual([
      "x;y\"zA",
      "two"
    ])
  })
})

describe("a sequence diagram's config", () => {
  const cases: ReadonlyArray<readonly [name: string, key: string, more: object]> = [
    ["the feet", "mirrorActors: true", { options: { mirror: true } }],
    ["no feet, which is what there is without", "mirrorActors: false", {}],
    ["numbers", "showSequenceNumbers: true", { options: { numbered: true } }],
    ["nobody unused", "hideUnusedParticipants: true", { options: { hideUnused: true } }],
    ["words at the right", "messageAlign: right", { options: { align: "right" } }],
    ["square corners", "rightAngles: true", { layout: { routes: "orthogonal" } }]
  ]
  for (const [name, key, more] of cases) {
    it(`${name}: ${key}`, () => {
      const front = `---\nconfig:\n  sequence:\n    ${key}\n---\nsequenceDiagram\nparticipant a`
      const one = { participants: [{ id: "a" }], steps: [], ...more }
      const got = read(front)
      expect(got).toEqual({ model: one, problems: [] })
      expect(got.model && read(write(got.model).text)).toEqual({ model: one, problems: [] })
    })
  }

  const steps = "a->>b: one\na->>b: nowrap:two\nNote over a: three\nactivate a"
  const wraps = (value: string) => {
    const got = read(`---\nconfig:\n  wrap: ${value}\n---\nsequenceDiagram\n${steps}`)
    return [
      Array.map(got.model?.steps ?? [], (s) => ("wrap" in s ? s.wrap : undefined)),
      Array.map(got.problems, (p) => p.code)
    ]
  }

  it("wrap wraps every message and note that does not say itself, and no other step", () => {
    expect(wraps("true")).toEqual([[true, false, true, undefined], []])
    expect(wraps("false")).toEqual([[undefined, false, undefined, undefined], []])
  })
})

describe("a sequence diagram's alt text", () => {
  const people = [{ id: "a", label: "Ann" }, { id: "b" }]
  const hi = { type: "message" as const, from: "a", to: "b" }
  const cases: ReadonlyArray<readonly [name: string, model: Sequence, text: string]> = [
    ["nobody", { participants: [], steps: [] }, "A sequence of 0 participants and 0 messages."],
    [
      "one message with no words, by the names of its ends",
      { title: "Hello", participants: people, steps: [hi] },
      "Hello: a sequence of 2 participants and 1 message, between Ann and b: Ann to b."
    ],
    [
      "blocks, and the first three messages",
      {
        participants: people,
        steps: [{ type: "loop", id: "l" }, { ...hi, text: "1", in: "l" }, { ...hi, text: "2" }, { ...hi, text: "3" }, {
          ...hi,
          text: "4"
        }]
      },
      "A sequence of 2 participants and 4 messages in 1 block, between Ann and b: Ann to b: 1; Ann to b: 2; Ann to b: 3 and 1 more."
    ]
  ]
  for (const [name, model, text] of cases) {
    it(name, () => expect(Diagram.describe(Sequence, model)).toBe(text))
  }
})
