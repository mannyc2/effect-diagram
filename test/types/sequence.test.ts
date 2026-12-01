import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mark, Picture, Problem, Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Sequence } from "effect-diagram/types"
import { corpus, encoded } from "../harness.ts"
import { decodeEntities } from "../mermaid-codes.ts"

/** A sequence's model, read from its Mermaid text by the grammar the mermaid entry gives. */
const decode = (text: string) => Mermaid.Sequence.decode(text)

/** A sequence's Mermaid text, as the grammar writes it. */
const encode = (model: Sequence.Sequence): string => encoded(Mermaid.Sequence, model)

const read = (text: string): Sequence.Sequence => Result.getOrThrow(decode(text))

/** The word Mermaid writes for an arrow, as the grammar writes a message from a to b with it. */
const arrowKey = (arrow: Sequence.Arrow | undefined): string => {
  const text = encode({ participants: [{ id: "a" }, { id: "b" }], items: [{ type: "message", from: "a", to: "b", text: "x", ...(arrow === undefined ? {} : { arrow }) }] })
  const word = /\n {2}a(.+)b: x\n/.exec(text)?.[1]
  if (word === undefined) throw new Error(`no message from a to b in ${text}`)
  return word
}

const parOver = (model: Sequence.Sequence, path: ReadonlyArray<string | number>): boolean => {
  let item: any = model
  for (const step of path) item = item?.[step]
  return item?.over === true
}

const projectOurs = (model: Sequence.Sequence): unknown => {
  const known = new Set(model.participants.map((participant) => participant.id))
  const steps: Array<unknown> = []
  const creates: Array<unknown> = []
  let lines = 0
  const go = (items: ReadonlyArray<Sequence.Item>, path: ReadonlyArray<string | number>): void =>
    items.forEach((item, index) => {
      const here = [...path, index]
      switch (item.type) {
        case "message":
          steps.push(["line", item.from, item.to, item.text ?? "", arrowKey(item.arrow), item.wrap === true, item.connect ?? null])
          if (item.creates === true) creates.push(["create", lines, item.to])
          if (item.destroys === "sender" || item.destroys === "both") creates.push(["destroy", lines, item.from])
          if (item.destroys === "receiver" || item.destroys === "both") creates.push(["destroy", lines, item.to])
          lines++
          if (item.activates === true && known.has(item.to)) steps.push(["activate", item.to])
          if (item.deactivates === true && known.has(item.from)) steps.push(["deactivate", item.from])
          break
        case "note":
          steps.push(["note", item.at[0], item.at[item.at.length - 1], item.text, item.side])
          break
        case "activate":
        case "deactivate":
          if (known.has(item.participant)) steps.push([item.type, item.participant])
          break
        case "numbering":
          steps.push(["numbering", item.start ?? null, item.step ?? null, item.off !== true])
          break
        case "highlight":
          steps.push(["open", "highlight", decodeEntities(item.color ?? ""), parOver(model, here)])
          go(item.items, [...here, "items"])
          steps.push(["close"])
          break
        case "block":
          steps.push(["open", item.kind, item.label ?? "", parOver(model, here)])
          go(item.items, [...here, "items"])
          item.branches?.forEach((branch, at) => {
            steps.push(["divider", branch.label ?? ""])
            go(branch.items, [...here, "branches", at, "items"])
          })
          steps.push(["close"])
          break
      }
    })
  go(model.items, ["items"])
  return {
    participants: model.participants.map((participant) => [participant.id, participant.label ?? participant.id, participant.kind ?? "participant", participant.wrap === true]),
    boxes: (model.boxes ?? []).map((box) => [box.label ?? null, box.color ?? "transparent", box.wrap === true, [...box.members].sort()]),
    steps,
    creates
  }
}

const sortedOurs = (model: Sequence.Sequence): unknown => {
  const ours = projectOurs(model) as { creates: Array<unknown> }
  return { ...ours, creates: [...ours.creates].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)) }
}

// ---------------------------------------------------------------------------------------------- round trip

describe("sequence round trip", () => {
  corpus("sequence").forEach((text, index) => {
    it(`decodes what it encodes, example ${index}`, () => {
      const model = read(text)
      const again = Result.getOrThrow(decode(encode(model)))
      expect(again).toEqual(model)
    })
  })
})

/**
 * A diagram that names two participants in every place the text has for a name: a line of its own with a kind
 * and a label, links and properties, a box, both ends of a message, a note over two and beside one, an
 * activation, and the lines that make and end a participant.
 */
const namedEverywhere = (one: string, two: string): Sequence.Sequence => ({
  participants: [
    { id: one, label: "A label", kind: "database", links: { docs: "https://example.com" }, properties: { class: "store" } },
    { id: "b" },
    { id: two }
  ],
  boxes: [{ label: "Group one", members: [one] }],
  items: [
    { type: "message", from: "b", to: one, text: "wake", activates: true },
    { type: "message", from: one, to: "b", text: "done", deactivates: true },
    { type: "note", side: "over", at: [one, "b"], text: "both" },
    { type: "note", side: "left", at: [one], text: "one" },
    { type: "activate", participant: one },
    { type: "deactivate", participant: one },
    { type: "message", from: one, to: two, text: "make", creates: true },
    { type: "message", from: two, to: one, text: "stop", destroys: "both" }
  ]
})

/** Two messages whose activations the text can only say as lines of their own, since a circle takes the place of `+` and `-`. */
const activatedByLine = (id: string): Sequence.Sequence => ({
  participants: [{ id: "b" }, { id }],
  items: [
    { type: "message", from: "b", to: id, text: "in", connect: "both", activates: true },
    { type: "message", from: id, to: "b", text: "out", connect: "both", deactivates: true }
  ]
})

describe("a sequence id with a character a name's place can't hold", () => {
  // Mermaid's lexer ends a name on a `participant` line at each of `<>:,;@` and a line's end, and a name in a
  // message at `+` too. `#` starts a comment or a code. An author writes each as its code, `#58;` for a colon.
  it.each([
    ["a colon", ":"],
    ["a less-than sign", "<"],
    ["a greater-than sign", ">"],
    ["a comma", ","],
    ["a semicolon", ";"],
    ["an at sign", "@"],
    ["a plus sign", "+"],
    ["a number sign", "#"],
    ["a line break", "\n"]
  ])("is written so that %s comes back, inside an id and at its start", (_, character) => {
    const model = namedEverywhere(`a${character}z`, `${character}y`)
    expect(read(encode(model))).toEqual(model)
    const byLine = activatedByLine(`a${character}z`)
    expect(sortedOurs(read(encode(byLine)))).toEqual(sortedOurs(byLine))
  })

  it("is no name at all for a note beside nobody, whose text doesn't read", () => {
    const text = encode({ participants: [{ id: "b" }], items: [{ type: "note", side: "left", at: [], text: "one" }] })
    expect(Result.isFailure(decode(text))).toBe(true)
  })

  it("is written so that an id that spells a code spells it again", () => {
    // `#35;` is a number sign and `#59;` a semicolon, so the first name holds `#35;quot;` and no quote.
    const model = read("sequenceDiagram\n  a#35;quot#59;z->>b: hi\n")
    expect(read(encode(model))).toEqual(model)
    expect(model.participants.map((p) => p.id)).toEqual(["a#35;quot;z", "b"])
  })
})

describe("a line with a colour after a colon, on which Mermaid takes a style's semicolon before it reads", () => {
  // Mermaid takes the last semicolon from any line with `style` or `classDef` and a colour after a colon, before
  // it reads a sequence diagram as before it reads a flowchart, so `#fff;` is no code there and the text ends at `#`.
  it("drops the comment after a stripped semicolon", () => {
    const text = "sequenceDiagram\n  Alice->>Bob: style:#fff; done\n"
    expect(read(text).items).toEqual([{ type: "message", from: "Alice", to: "Bob", text: "style:" }])
  })

  it.each(["style a:#fff;", "classDef q:#1; and style b:#2;", "style:#"])("is written so that %s comes back", (text) => {
    // Its `#` is written `#35;`, whose semicolon Mermaid would take but for the one the writer puts after the line.
    const model: Sequence.Sequence = { participants: [{ id: "a" }, { id: "b" }], items: [{ type: "message", from: "a", to: "b", text }] }
    expect(read(encode(model))).toEqual(model)
  })
})

describe("a highlight's colour", () => {
  it("comes back as its author wrote it, a code in it still a code", () => {
    // `#` starts a comment in a sequence diagram, so a hex colour's `#` is written `#35;`.
    const model = read("sequenceDiagram\n  rect #35;def\n    a->>b: hi\n  end\n")
    expect(read(encode(model))).toEqual(model)
    expect(model.items[0]).toMatchObject({ type: "highlight", color: "#35;def" })
  })

  it.each([
    ["#def", "#35;def"],
    ["red; blue; green", "red#59; blue#59; green"]
  ])("is written with a code for a # or a ; that is no part of one: %s", (color, writtenColor) => {
    const model: Sequence.Sequence = { participants: [{ id: "a" }, { id: "b" }], items: [{ type: "highlight", color, items: [{ type: "message", from: "a", to: "b", text: "hi" }] }] }
    expect(read(encode(model)).items[0]).toMatchObject({ type: "highlight", color: writtenColor })
  })
})

describe("a sequence title", () => {
  // A `title` line with nothing but spaces after the word names no title, so front matter has to say this one.
  it("that is spaces alone comes back from the written text", () => {
    const model = read("---\ntitle: \"   \"\n---\nsequenceDiagram\n  a->>b: hi\n")
    expect(model.title).toBe("   ")
    const out = encode(model)
    expect(read(out)).toEqual(model)
  })
})

// ---------------------------------------------------------------------------------------------- drawing

type Box = { x: number; y: number; width: number; height: number }

/** The box each mark's words take, so two marks' words can be tested for lying on each other. */
const wordBoxes = (picture: Mark.Picture): ReadonlyArray<Readonly<{ id: string; box: Box }>> =>
  picture.marks.flatMap((mark) => {
    const words = mark.words
    if (words === undefined || words.width === 0) return []
    const outer = Mark.bounds(mark)
    const width = Math.min(outer.width, words.width)
    const height = Math.min(outer.height, words.height)
    const x = words.align === "start" ? outer.x : outer.x + (outer.width - width) / 2
    return [{ id: mark.id, box: { x, y: outer.y + (outer.height - height) / 2, width, height } }]
  })

const overlapping = (picture: Mark.Picture): ReadonlyArray<string> => {
  const boxes = wordBoxes(picture)
  const found: Array<string> = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      if (a === undefined || b === undefined) continue
      const clash = a.box.x + 0.5 < b.box.x + b.box.width && b.box.x + 0.5 < a.box.x + a.box.width && a.box.y + 0.5 < b.box.y + b.box.height && b.box.y + 0.5 < a.box.y + a.box.height
      if (clash) found.push(`${a.id} on ${b.id}`)
    }
  }
  return found
}

describe("sequence drawing", () => {
  corpus("sequence").forEach((text, index) => {
    it(`puts no words on other words, and keeps every mark inside, example ${index}`, () => {
      const picture = Sequence.type.draw(read(text))
      expect(overlapping(picture)).toEqual([])
      expect(Picture.problems(picture)).toEqual([])
      const ids = picture.marks.map((mark) => mark.id)
      expect(new Set(ids).size).toBe(ids.length)
    })
  })

  const ORDER = `sequenceDiagram
  autonumber
  actor Customer
  participant Web as Web app
  Customer->>+Web: Place order
  Web-->>-Customer: Order confirmed
  Note over Customer,Web: One order
  loop Every minute
    Web->>Web: Check
  end`

  it("names its marks by what they are, never by their places, so two drawings of a reordered diagram blend", () => {
    const picture = Sequence.type.draw(read(ORDER))
    const ids = new Set(picture.marks.map((mark) => mark.id))
    for (const id of [
      "participant:Customer",
      "participant:Customer:foot",
      "participant:Web",
      "lifeline:Web",
      "message:Customer>Web:Place order",
      "message:Customer>Web:Place order:label",
      "message:Web>Customer:Order confirmed:label",
      "message:Web>Web:Check",
      "number:Customer>Web:Place order",
      "note:One order",
      "block:loop Every minute",
      "block:loop Every minute:tab",
      "activation:Web:Customer>Web:Place order"
    ]) expect(ids.has(id)).toBe(true)
    const moved = Sequence.type.draw(read(ORDER.replace("  Note over Customer,Web: One order\n", "").replace("    Web->>Web: Check\n  end", "    Web->>Web: Check\n  end\n  Note over Customer,Web: One order")))
    expect(new Set(moved.marks.map((mark) => mark.id))).toEqual(ids)
    expect(Picture.blend([picture, moved], [0.5, 0.5]).marks.length).toBe(picture.marks.length)
    const twice = Sequence.type.draw(read(`${ORDER}\n  Web->>Web: Check`)).marks.filter((mark) => mark.role === "message").map((mark) => mark.id)
    expect(twice).toEqual(["message:Customer>Web:Place order", "message:Web>Customer:Order confirmed", "message:Web>Web:Check", "message:Web>Web:Check#2"])
  })

  it("makes a message's label a press target of at least 24 by 24 pixels", () => {
    const picture = Sequence.type.draw(read("sequenceDiagram\n  A->>B: Hi\n  B->>B: ok"))
    const labels = Picture.withRole(picture, "message-label")
    expect(labels.length).toBe(2)
    for (const label of labels) {
      const box = Mark.bounds(label)
      expect(label.press).toBe(true)
      expect(box.width).toBeGreaterThanOrEqual(24)
      expect(box.height).toBeGreaterThanOrEqual(24)
    }
    expect(Picture.problems(picture).filter((problem) => problem.code === "target-size")).toEqual([])
  })

  it("hit-tests a message label by point", () => {
    const picture = Sequence.type.draw(read("sequenceDiagram\n  A->>B: Hello there"))
    const label = Picture.find(picture, "message:A>B:Hello there:label")
    if (label === undefined) throw new Error("no label")
    const middle = Mark.middle(label)
    expect(Picture.hit(picture, middle)?.id).toBe("message:A>B:Hello there:label")
  })

  it("draws every kind of participant and every arrow without a problem", () => {
    const kinds = Sequence.KINDS.map((kind, index) => `  participant P${index}@{ "type": "${kind}" } as ${kind}`).join("\n")
    const arrows = ["->", "-->", "->>", "-->>", "<<->>", "<<-->>", "-x", "--x", "-)", "--)", "-|\\", "-|/", "-\\\\", "-//", "--|\\", "--|/", "--\\\\", "--//", "/|-", "\\|-", "//-", "\\\\-", "/|--", "\\|--", "//--", "\\\\--"]
    const messages = arrows.map((arrow) => `  P0${arrow}P1: ${arrow}`).join("\n")
    const model = read(`sequenceDiagram\n${kinds}\n${messages}\n  P1${"->>"}P1: self\n  P2()->>()P3: out`)
    expect(Type.problems(Sequence.type, model)).toEqual([])
    expect(overlapping(Sequence.type.draw(model))).toEqual([])
  })

  it("draws light and dark from tones, never colours", () => {
    const svg = Svg.render(Sequence.type.draw(read(ORDER)), { theme: "light" })
    expect(svg).toContain("data-mark=\"ed-message:Customer&gt;Web:Place order\"")
    const picture = Sequence.type.draw(read(ORDER))
    for (const mark of picture.marks) {
      for (const tone of [mark.fill, mark.stroke, mark.ink]) if (tone !== undefined) expect(tone).not.toMatch(/^#|^rgb/)
    }
  })

  it("makes room for a long message and wraps a wrapped one", () => {
    const narrow = Sequence.type.draw(read("sequenceDiagram\n  A->>B: wrap: a long message that wraps onto several lines because it was asked to\n  B->>A: ok"))
    const label = Picture.find(narrow, "message:A>B:a long message that wraps onto several lines because it was asked to:label")
    expect((label?.words?.lines.length ?? 0) > 1).toBe(true)
  })

  it("draws narrower when the room is less than the natural width", () => {
    const model = read(
      "sequenceDiagram\n  participant A as Customer\n  participant B as Web application\n  participant C as Payment provider\n  A->>B: Please place this very long order for me today\n  B->>C: Authorise the payment of the whole order\n  Note over A,C: A note that says something long enough to matter"
    )
    const natural = Sequence.type.draw(model)
    const narrow = Sequence.type.draw(model, { room: 360 })
    expect(narrow.width).toBeLessThan(natural.width)
    expect(Picture.problems(narrow)).toEqual([])
    expect(overlapping(narrow)).toEqual([])
    expect(Sequence.type.draw(model, { room: 5000 })).toEqual(natural)
  })

  it("draws in rows on a phone: its lifelines spaced by their heads, each message's words across the room at their size", () => {
    const model = read(
      "sequenceDiagram\n  actor S as Shipper\n  participant L as LabelsBank.com\n  participant U as USPS\n  actor R as Recipient\n  S->>L: pays $2 a label\n  S->>U: the package, with the label\n  U->>R: delivers\n  L-->>U: ? pays USPS how much, and how\n  Note over S,L: A note long enough to want more than the gap between two lifelines"
    )
    const natural = Sequence.type.draw(model)
    const phone = Sequence.type.draw(model, { room: 360 })
    expect(phone.width).toBeLessThanOrEqual(360)
    expect(Picture.problems(phone)).toEqual([])
    expect(overlapping(phone)).toEqual([])
    // Each message keeps its words' size and is set on one line, where tight spacing wrapped it three or four words to a line.
    for (const id of ["S>L:pays $2 a label", "S>U:the package, with the label", "U>R:delivers", "L>U:? pays USPS how much, and how"]) {
      const said = Picture.find(phone, `message:${id}:label`)?.words
      const was = Picture.find(natural, `message:${id}:label`)?.words
      expect(said?.size).toBe(was?.size)
      expect(said?.lines.length).toBe(1)
    }
    for (const mark of phone.marks) {
      const box = Mark.shapeBox(mark.shape)
      expect(box.x).toBeGreaterThanOrEqual(-0.5)
      expect(box.x + box.width).toBeLessThanOrEqual(phone.width + 0.5)
    }
  })

  it("shows the creation and destruction of a participant", () => {
    const picture = Sequence.type.draw(
      read("sequenceDiagram\n  A->>B: hi\n  create participant C\n  A->>C: hello\n  destroy C\n  C-->>A: bye")
    )
    expect(Picture.find(picture, "participant:C:destroy")).toBeDefined()
    const head = Picture.find(picture, "participant:C")
    const first = Picture.find(picture, "message:A>B:hi")
    expect(first).toBeDefined()
    expect((head === undefined ? 0 : Mark.bounds(head).y) > (first === undefined ? 0 : Mark.bounds(first).y)).toBe(true)
    expect(Picture.find(picture, "participant:C:foot")).toBeUndefined()
  })

  it("draws a model with no items, and one with no participants", () => {
    expect(Picture.problems(Sequence.type.draw({ participants: [{ id: "A" }, { id: "B" }], items: [] }))).toEqual([])
    expect(Sequence.type.draw({ participants: [], items: [] }).marks).toEqual([])
  })

  it("draws a title and honours mirror, align and numbering options", () => {
    const model = read(`%%{init: {"sequence": {"mirrorActors": false, "messageAlign": "left", "showSequenceNumbers": true}}}%%\nsequenceDiagram\n  title Plan\n  A->>B: hi`)
    expect(model.options).toEqual({ mirror: false, align: "left", numbered: true })
    const picture = Sequence.type.draw(model)
    expect(Picture.find(picture, "title")).toBeDefined()
    expect(Picture.find(picture, "participant:A:foot")).toBeUndefined()
    expect(Picture.find(picture, "number:A>B:hi")).toBeDefined()
  })
})

// ---------------------------------------------------------------------------------------------- check

describe("sequence check", () => {
  const codes = (model: Sequence.Sequence): ReadonlyArray<string> => Sequence.check(model).map((problem) => problem.code)

  it("finds a participant that isn't there, and suggests the nearest", () => {
    const model = Sequence.make({ participants: { Alice: {}, Bob: {} }, items: [{ type: "message", from: "Alice", to: "Bobb" as "Bob" }] })
    const found = Sequence.check(model)
    expect(found.map((problem) => problem.code)).toEqual(["unknown-participant"])
    expect(found[0]?.path).toBe("items[0].to")
    expect(found[0]?.fix).toContain("Bob")
    expect(found[0]?.change).toEqual(Problem.set("items[0].to", "Bob"))
  })

  it("finds two participants with one id, an empty id, and none at all", () => {
    expect(codes({ participants: [{ id: "A" }, { id: "A" }], items: [] })).toEqual(["duplicate-participant"])
    expect(codes({ participants: [{ id: "" }], items: [] })).toEqual(["empty-id"])
    expect(codes({ participants: [], items: [] })).toEqual(["no-participants"])
  })

  it("finds an activation that was never started", () => {
    expect(codes({ participants: [{ id: "A" }, { id: "B" }], items: [{ type: "deactivate", participant: "A" }] })).toEqual(["inactive-participant"])
    expect(codes({ participants: [{ id: "A" }, { id: "B" }], items: [{ type: "message", from: "A", to: "B", deactivates: true }] })).toEqual(["inactive-participant"])
    expect(
      codes({ participants: [{ id: "A" }, { id: "B" }], items: [{ type: "message", from: "A", to: "B", activates: true }, { type: "message", from: "B", to: "A", deactivates: true }] })
    ).toEqual([])
  })

  it("finds a note over three, a note left of two, a block with branches that can't have them", () => {
    const model: Sequence.Sequence = {
      participants: [{ id: "A" }, { id: "B" }, { id: "C" }],
      items: [
        { type: "note", side: "over", at: ["A", "B", "C"], text: "x" },
        { type: "note", side: "left", at: ["A", "B"], text: "y" },
        { type: "block", kind: "loop", items: [], branches: [{ items: [] }] }
      ]
    }
    expect(codes(model)).toEqual(["note-participants", "note-participants", "block-branches"])
  })

  it("finds a participant created after it was used, and one in two boxes", () => {
    const used: Sequence.Sequence = {
      participants: [{ id: "A" }, { id: "B" }],
      items: [{ type: "message", from: "A", to: "B" }, { type: "message", from: "A", to: "B", creates: true }]
    }
    expect(codes(used)).toEqual(["created-twice"])
    const boxed: Sequence.Sequence = {
      participants: [{ id: "A" }],
      boxes: [{ members: ["A"] }, { members: ["A"] }],
      items: []
    }
    expect(codes(boxed)).toEqual(["participant-in-two-boxes"])
  })

  it("refuses to render a model with an error, and renders one without", () => {
    const bad: Sequence.Sequence = { participants: [{ id: "A" }], items: [{ type: "message", from: "A", to: "Z" }] }
    expect(Result.isFailure(Type.render(Sequence.type, bad))).toBe(true)
    expect(Result.isSuccess(Type.render(Sequence.type, { participants: [{ id: "A" }, { id: "B" }], items: [{ type: "message", from: "A", to: "B" }] }))).toBe(true)
  })
})

// ---------------------------------------------------------------------------------------------- make and describe

describe("sequence make and describe", () => {
  it("builds a model from its participants by id", () => {
    const model = Sequence.make({
      title: "Hello",
      participants: { alice: { label: "Alice", kind: "actor" }, bob: { label: "Bob" } },
      items: [
        { type: "message", from: "alice", to: "bob", text: "Hi" },
        { type: "block", kind: "alt", label: "ok", items: [{ type: "message", from: "bob", to: "alice", text: "Hi back" }], branches: [{ label: "not", items: [] }] }
      ]
    })
    expect(model.participants.map((participant) => participant.id)).toEqual(["alice", "bob"])
    expect(Type.problems(Sequence.type, model)).toEqual([])
  })

  it("doesn't compile a message to an id nothing holds", () => {
    // @ts-expect-error "carol" is not one of the participants
    Sequence.make({ participants: { alice: {}, bob: {} }, items: [{ type: "message", from: "alice", to: "carol" }] })
    expect(true).toBe(true)
  })

  it("says the diagram in words", () => {
    const words = Sequence.type.describe(read(ORDER_TEXT))
    expect(words).toContain("# Orders")
    expect(words).toContain("Customer sends Web app \"Place order\"")
    expect(words).toContain("starting an activation of Web app")
    expect(words).toContain("A note over Customer and Web app")
    expect(words).toContain("loop \"Every minute\"")
    expect(Sequence.type.title(read(ORDER_TEXT))).toBe("Orders")
  })
})

const ORDER_TEXT = `sequenceDiagram
  title Orders
  actor Customer
  participant Web as Web app
  Customer->>+Web: Place order
  Web-->>-Customer: Order confirmed
  Note over Customer,Web: One order
  loop Every minute
    Web->>Web: Check
  end`

// ---------------------------------------------------------------------------------------------- reading

describe("sequence reading", () => {
  const failure = (text: string): { line: number | undefined; code: string } => {
    const result = decode(text)
    if (Result.isSuccess(result)) throw new Error("read")
    return { line: result.failure.problems[0]?.at?.line, code: result.failure.problems[0]?.code ?? "" }
  }

  it("says which line it can't read", () => {
    expect(failure("sequenceDiagram\n  Alice->>Bob Hello")).toEqual({ line: 2, code: "unexpected-text" })
    expect(failure("flowchart LR\n  A-->B").line).toBe(1)
    expect(failure("sequenceDiagram\n  A->>B: hi\n  end").line).toBe(3)
  })

  it("counts lines from the top when there is front matter", () => {
    expect(failure("---\ntitle: x\n---\nsequenceDiagram\n  A->>B hi\n").line).toBe(5)
  })

  it("explains an activation that never started, and a participant created too late", () => {
    expect(failure("sequenceDiagram\n  A->>B: hi\n  deactivate A")).toEqual({ line: 3, code: "inactive-participant" })
    expect(failure("sequenceDiagram\n  A->>B: hi\n  create participant B\n")).toEqual({ line: 3, code: "created-twice" })
    expect(failure("sequenceDiagram\n  create participant C\n  A->>B: hi")).toEqual({ line: 3, code: "create-without-message" })
  })

  /**
   * Each thing the reader refuses once it has read every statement: the lines that hold it, which of them it is
   * about, and the text on that line it points at.
   */
  const REFUSED: ReadonlyArray<readonly [code: string, lines: ReadonlyArray<string>, line: number, at: string]> = [
    ["bad-participant-settings", ["  participant C@{ \"type\": [ }"], 0, "C"],
    ["participant-in-two-boxes", ["  box One", "    participant C", "  end", "  box Two", "    participant C", "  end"], 4, "C"],
    ["created-twice", ["  create participant B"], 0, "B"],
    ["create-without-message", ["  create participant C", "  A->>B: hi"], 1, "->>"],
    ["destroy-without-message", ["  destroy C", "  A->>B: hi"], 1, "->>"],
    ["inactive-participant", ["  A->>-B: hi"], 0, "->>"],
    ["inactive-participant", ["  deactivate A"], 0, "A"],
    // A code on a later line, and a name that ends with one and that starts with one.
    ["inactive-participant", ["  deactivate A", "  A->>B: say #quot;hi#quot;"], 0, "A"],
    ["inactive-participant", ["  deactivate B#quot;"], 0, "B#quot;"],
    ["inactive-participant", ["  deactivate #quot;B"], 0, "#quot;B"]
  ]

  it.each(REFUSED)("points %s at what it is about, whatever codes the lines before it hold", (code, lines, line, at) => {
    // Mermaid parses `#quot;` as eight characters of its own, two more than are written, so ten of them are a line's worth.
    for (const codes of [0, 1, 10]) {
      const result = decode(["sequenceDiagram", `  A->>B: say ${"#quot;".repeat(codes)}`, ...lines].join("\n"))
      const problem = Result.isFailure(result) ? result.failure.problems[0] : undefined
      // The two lines above come first, and a column counts from 1.
      expect({ code: problem?.code, line: problem?.at?.line, column: problem?.at?.column }, `${codes} codes`).toEqual({ code, line: line + 3, column: (lines[line] ?? "").indexOf(at) + 1 })
    }
  })

  it("decodes entities, and writes them back", () => {
    const model = read("sequenceDiagram\n  A->>B: I #9829; you & more #infin;")
    const text = model.items[0]
    expect(text?.type === "message" ? text.text : "").toBe("I ♥ you & more ∞")
    const again = read(encode({ participants: [{ id: "A" }, { id: "B" }], items: [{ type: "message", from: "A", to: "B", text: "a; b # c" }] }))
    expect(again.items[0]?.type === "message" ? again.items[0].text : "").toBe("a; b # c")
  })

  it("reads wrapping from config and from a prefix", () => {
    const model = read("%%{init: {\"sequence\": {\"wrap\": true}}}%%\nsequenceDiagram\n  A->>B: one\n  B->>A: nowrap: two")
    expect(model.items.map((item) => (item.type === "message" ? item.wrap === true : null))).toEqual([true, false])
  })

  it("keeps the participant kinds, aliases and settings", () => {
    const model = read('sequenceDiagram\n  participant D@{ "type": "database", "alias": "Users" }\n  actor U as User')
    expect(model.participants).toEqual([{ id: "D", label: "Users", kind: "database" }, { id: "U", label: "User", kind: "actor" }])
  })

  it("reads links and properties of a participant", () => {
    const model = read('sequenceDiagram\n  participant A\n  link A: Docs @ https://example.com/a#35;top\n  properties A: {"class": "x"}')
    expect(model.participants[0]?.links).toEqual({ Docs: "https://example.com/a#top" })
    expect(model.participants[0]?.properties).toEqual({ class: "x" })
    const again = read(encode(model))
    expect(again.participants[0]).toEqual(model.participants[0])
  })
})

// ---------------------------------------------------------------------------------------------- round trip, more

describe("sequence writing", () => {
  const trip = (model: Sequence.Sequence): void => {
    expect(Result.getOrThrow(decode(encode(model)))).toEqual(model)
  }

  it("writes every arrow, activation and connection back", () => {
    trip(read("sequenceDiagram\n  A-)B: x\n  A--xB: y\n  A/|--B: z\n  A\\\\-B: w\n  A->>+B: up\n  B-->>-A: down\n  A()->>()B: out\n  A->>()B: in"))
  })

  it("writes blocks, highlights, numbering and notes back", () => {
    trip(read("sequenceDiagram\n  autonumber 10 5\n  A->>B: x\n  rect rgb(1, 2, 3)\n  Note left of A: l\n  par_over a\n  A->>B: p\n  and b\n  B->>A: q\n  end\n  end\n  autonumber off\n  opt o\n  Note right of B: r\n  end"))
  })

  it("writes created and destroyed participants, boxes and options back", () => {
    trip(read("%%{init: {\"sequence\": {\"mirrorActors\": false, \"rightAngles\": true}}}%%\nsequenceDiagram\n  box Aqua Group\n  participant A\n  participant B\n  end\n  A->>B: hi\n  create participant C\n  A->>C: hello\n  destroy C\n  C-->>A: bye"))
  })

  it("writes a message that both starts and ends an activation as a message and a statement, which draw alike", () => {
    const model: Sequence.Sequence = {
      participants: [{ id: "A" }, { id: "B" }],
      items: [
        { type: "message", from: "A", to: "B", activates: true },
        { type: "message", from: "B", to: "A", activates: true, deactivates: true },
        { type: "deactivate", participant: "A" }
      ]
    }
    const again = Result.getOrThrow(decode(encode(model)))
    expect(Sequence.type.draw(again)).toEqual(Sequence.type.draw(model))
    expect(Result.getOrThrow(decode(encode(again)))).toEqual(again)
  })
})

// ---------------------------------------------------------------------------------------------- schema

describe("sequence schema", () => {
  it("decodes a model from JSON and says what is wrong with one that isn't", () => {
    const model = read(ORDER_TEXT)
    const json = JSON.parse(JSON.stringify(model)) as unknown
    const decoded = Schema.decodeUnknownResult(Sequence.Model)(json)
    expect(Result.isSuccess(decoded)).toBe(true)
    expect(Result.isFailure(Schema.decodeUnknownResult(Sequence.Model)({ participants: "x", items: [] }))).toBe(true)
  })
})
