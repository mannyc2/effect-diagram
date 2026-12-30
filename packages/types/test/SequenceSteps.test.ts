/**
 * What a sequence's steps may be, in their order: which block a step may stand in, which branch a block takes, and what
 * each participant's activations allow. Each mistake is given with its place and what its fix does.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import { Sequence } from "@effect-diagram/types/types/sequence"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"

const participants = [{ id: "a" }, { id: "b" }, { id: "c" }]
const problems = (steps: ReadonlyArray<object>) => Diagram.problems(Sequence, { participants, steps })
/** Each problem's code and place, then what its fix does: the operation, where, and the value it puts there. */
const found = (steps: ReadonlyArray<object>) =>
  Array.map(problems(steps), (p) => [
    p.code,
    p.at,
    ...Array.map(p.fix ?? [], (f) => ("value" in f ? [f.op, f.path, f.value] : [f.op, f.path]))
  ])

const say = (from: string, to: string, more: object = {}) => ({ type: "message", from, to, ...more })
const open = (type: string, id: string, more: object = {}) => ({ type, id, ...more })
const on = (participant: string, more: object = {}) => ({ type: "activate", participant, ...more })
const off = (participant: string, more: object = {}) => ({ type: "deactivate", participant, ...more })

describe("a step in a block", () => {
  const fine: ReadonlyArray<readonly [name: string, steps: ReadonlyArray<object>]> = [
    ["right after the block", [open("loop", "l"), say("a", "b", { in: "l" })]],
    ["after the end of a block inside it", [
      open("loop", "l"),
      open("opt", "o", { in: "l" }),
      say("a", "b", { in: "o" }),
      say("b", "a", { in: "l" })
    ]],
    ["after a branch of its block", [
      open("alt", "x"),
      { type: "else", in: "x" },
      say("a", "b", { in: "x" })
    ]],
    ["a branch after the end of a block inside", [
      open("par", "p"),
      open("loop", "l", { in: "p" }),
      say("a", "b", { in: "l" }),
      { type: "and", in: "p" }
    ]],
    ["in a second block of the same kind", [open("loop", "l"), open("loop", "m"), say("a", "b", { in: "m" })]]
  ]
  for (const [name, steps] of fine) {
    it(`is fine ${name}`, () => expect(found(steps)).toEqual([]))
  }

  it("that ended before it is split from it, and with no block open the fix takes it out", () => {
    expect(found([open("loop", "l"), say("a", "b", { in: "l" }), say("b", "c"), say("c", "a", { in: "l" })])).toEqual([
      ["sequence/split-block", "/steps/c->a/in", ["remove", "/steps/c->a/in"]]
    ])
  })

  it("that ended before it, with another open there, is put in the one open", () => {
    expect(found([open("loop", "l"), open("opt", "o"), say("a", "b", { in: "l" })])).toEqual([
      ["sequence/split-block", "/steps/a->b/in", ["replace", "/steps/a->b/in", "o"]]
    ])
  })

  it("that opens only after it, or is no block, is not a block there", () => {
    expect(found([say("a", "b", { in: "l" }), open("loop", "l")])).toEqual([
      ["sequence/not-a-block", "/steps/a->b/in", ["remove", "/steps/a->b/in"]]
    ])
    expect(found([say("a", "b", { id: "m" }), say("b", "c", { in: "m" })])).toEqual([
      ["sequence/not-a-block", "/steps/b->c/in", ["remove", "/steps/b->c/in"]]
    ])
  })

  it("a branch, whose block has ended, is put in the open one when that takes it, and has no fix when none does", () => {
    const other = (type: string) => [open("alt", "x"), open(type, "y"), { type: "else", in: "x" }]
    expect(found(other("alt"))).toEqual([["sequence/split-block", "/steps/#2/in", ["replace", "/steps/#2/in", "y"]]])
    expect(found(other("par"))).toEqual([["sequence/split-block", "/steps/#2/in"]])
  })

  it("says which block it is, and what a block holds", () => {
    const [split] = problems([open("loop", "l"), say("a", "b"), say("b", "a", { in: "l" })])
    expect(split?.message).toContain("the step is in l, which ended before it; a block holds the steps right after it")
    const [none] = problems([say("a", "b", { in: "l" }), open("loop", "l")])
    expect(none?.message).toContain("in names l, which is no block before this step")
  })
})

describe("a branch", () => {
  const takes = [["alt", "else"], ["par", "and"], ["critical", "option"]] as const
  for (const [block, branch] of takes) {
    it(`${branch} belongs in ${block}, and in no other that takes one: the fix makes it that one's`, () => {
      expect(found([open(block, "x"), { type: branch, in: "x" }])).toEqual([])
      for (const [other, own] of takes) {
        if (other === block) continue
        expect(found([open(other, "x"), { type: branch, in: "x" }]), other).toEqual([
          ["sequence/wrong-branch", "/steps/#1/type", ["replace", "/steps/#1/type", own]]
        ])
      }
    })
  }

  it("in a block that takes none has no fix, and the message names both blocks", () => {
    const [found] = problems([open("opt", "x"), { type: "and", in: "x" }])
    expect([found?.code, found?.fix]).toEqual(["sequence/wrong-branch", undefined])
    expect(found?.message).toContain("and belongs in a par block; this one is in an opt")
    const [loop] = problems([open("loop", "x"), { type: "option", in: "x" }])
    expect(loop?.message).toContain("option belongs in a critical block; this one is in a loop")
  })
})

describe("an activation", () => {
  const fine: ReadonlyArray<readonly [name: string, steps: ReadonlyArray<object>]> = [
    ["begun by a step", [on("a"), off("a")]],
    ["begun by a message", [say("a", "b", { activate: true }), off("b")]],
    ["begun by a message and ended by one", [say("a", "b", { activate: true }), say("b", "a", { deactivate: true })]],
    ["begun twice and ended twice", [on("a"), on("a"), off("a"), off("a")]],
    ["never ended", [on("a")]],
    ["ended in each branch of an alt, which it began before", [
      on("a"),
      open("alt", "x"),
      off("a", { in: "x" }),
      { type: "else", in: "x" },
      off("a", { in: "x" })
    ]],
    ["begun in one branch only, and ended after the block", [
      open("alt", "x"),
      on("a", { in: "x" }),
      { type: "else", in: "x" },
      say("a", "b", { in: "x" }),
      off("a")
    ]],
    ["begun in the last branch only, and ended after the block", [
      open("alt", "x"),
      say("a", "b", { in: "x" }),
      { type: "else", in: "x" },
      on("a", { in: "x" }),
      off("a")
    ]]
  ]
  for (const [name, steps] of fine) {
    it(`is fine ${name}`, () => expect(found(steps)).toEqual([]))
  }

  const wrong: ReadonlyArray<readonly [name: string, steps: ReadonlyArray<object>, at: string]> = [
    ["never begun", [off("a")], "/steps/#0/participant"],
    ["of another", [on("a"), off("b")], "/steps/#1/participant"],
    ["begun once and ended twice", [on("a"), off("a"), off("a")], "/steps/#2/participant"],
    ["begun after", [off("a"), on("a")], "/steps/#0/participant"],
    [
      "that its message begins for the receiver, ended by the sender",
      [say("a", "b", { activate: true }), off("a")],
      "/steps/#1/participant"
    ],
    [
      "that began in the branch before, ended in the next",
      [open("alt", "x"), on("a", { in: "x" }), { type: "else", in: "x" }, off("a", { in: "x" })],
      "/steps/#3/participant"
    ],
    [
      "ended in both branches, and once more after the block",
      [
        on("a"),
        open("alt", "x"),
        off("a", { in: "x" }),
        { type: "else", in: "x" },
        off("a", { in: "x" }),
        off("a")
      ],
      "/steps/#5/participant"
    ]
  ]
  for (const [name, steps, at] of wrong) {
    it(`cannot be ended when ${name}`, () => expect(found(steps)).toEqual([["sequence/inactive", at]]))
  }

  it("a message ends its sender's before it begins its receiver's, and the fix takes only the mark away", () => {
    expect(found([say("a", "a", { activate: true, deactivate: true })])).toEqual([
      ["sequence/inactive", "/steps/a->a/deactivate", ["remove", "/steps/a->a/deactivate"]]
    ])
    expect(found([on("a"), say("a", "a", { activate: true, deactivate: true }), off("a")])).toEqual([])
  })
})

describe("a participant that a message creates", () => {
  const made = (more: object = {}) => say("a", "b", { create: true, ...more })
  const fine: ReadonlyArray<readonly [name: string, steps: ReadonlyArray<object>]> = [
    ["before it does anything", [say("a", "c"), made(), say("b", "a")]],
    ["when only others took part", [say("c", "a"), { type: "note", side: "over", at: "a", text: "x" }, made()]]
  ]
  for (const [name, steps] of fine) {
    it(`is fine ${name}`, () => expect(found(steps)).toEqual([]))
  }

  const before: ReadonlyArray<readonly [name: string, step: object]> = [
    ["received a message", say("c", "b")],
    ["sent one", say("b", "c")],
    ["had a note over it", { type: "note", side: "over", at: "b", text: "x" }],
    ["was the second of a note", { type: "note", side: "over", at: "a", and: "b", text: "x" }],
    ["was activated", on("b")]
  ]
  for (const [name, step] of before) {
    it(`took part before when it ${name}`, () => {
      expect(found([step, made()])).toEqual([
        ["sequence/created-twice", "/steps/a->b/create", ["remove", "/steps/a->b/create"]]
      ])
    })
  }

  it("cannot be the one that sends the message", () => {
    const [found] = problems([say("a", "a", { create: true })])
    expect([found?.code, found?.at]).toEqual(["sequence/created-twice", "/steps/a->a/create"])
    expect(found?.message).toContain("a cannot create itself")
    expect(problems([made(), made({ id: "again" })])[0]?.message).toContain(
      "b took part before the message that creates it"
    )
  })
})

describe("a note", () => {
  it("beside a participant takes one, and the fix keeps the first; one over takes two", () => {
    const note = (side: string) => [{ type: "note", side, at: "a", and: "b", text: "x" }]
    for (const side of ["left", "right"]) {
      expect(found(note(side)), side).toEqual([["sequence/note-participants", "/steps/#0/and", [
        "remove",
        "/steps/#0/and"
      ]]])
      expect(problems(note(side))[0]?.message).toContain(`a note ${side} of a participant takes one`)
    }
    expect(found(note("over"))).toEqual([])
  })
})

describe("what a sequence is only warned of", () => {
  const warned = (steps: ReadonlyArray<object>) =>
    Array.map(problems(steps), (p) => [p.code, p.severity, p.at, p.fix?.[0]?.op])

  it("parts that run over each other in a block that is no par", () => {
    expect(warned([open("loop", "l", { over: true })])).toEqual([
      ["sequence/over-without-par", "warning", "/steps/l/over", "remove"]
    ])
    expect(warned([open("par", "p", { over: true }), open("loop", "l", { over: false })])).toEqual([])
  })

  it("one that ends its own life, but not one that another ends", () => {
    expect(warned([say("a", "a", { destroy: "sender" })])).toEqual([
      ["sequence/destroyed-by-itself", "warning", "/steps/a->a/destroy", undefined]
    ])
    expect(warned([say("a", "b", { destroy: "sender" }), say("c", "c")])).toEqual([])
  })

  it("nobody taking part", () => {
    const none = Diagram.problems(Sequence, { participants: [], steps: [] })
    expect(Array.map(none, (p) => [p.code, p.severity, p.at])).toEqual([
      ["sequence/no-participants", "warning", "/participants"]
    ])
  })
})
