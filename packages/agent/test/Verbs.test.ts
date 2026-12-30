/**
 * The verbs `check`, `edit`, `diff` and `moves` on a small type, each answer whole: what an agent sends, in any of the
 * forms a request takes, and what it is told.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Kernel from "@effect-diagram/doc/Kernel"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import { chain, example, host, LINES, type Model, named } from "./boxes.ts"

const REF = expect.stringMatching(/^\S+$/)
const boxes = (model: unknown) => ({ type: "boxes", model })
/** Two boxes and a line from the first to a box there is not. */
const LOST = boxes({ nodes: [{ id: "a" }, { id: "b" }], links: [{ from: "a", to: "b" }, { from: "a", to: "zz" }] })
const DANGLING = { code: "dangling-ref", severity: "error", at: "/links/a->zz/to" }
const ALONE = { code: "boxes/alone", severity: "warning", at: "/nodes/c", message: "no line touches c" }
const codes = (problems: ReadonlyArray<{ readonly code: string; readonly at: string }>) =>
  Array.map(problems, (p) => [p.code, p.at])
const withSource = (maxSource: number) =>
  Effect.provideService(Kernel.Budget, { ...Kernel.Budget.defaultValue(), maxSource })
const types = [chain, named("lanes")]

layer(host(types))("check", (it) => {
  it.effect("of a diagram with nothing wrong: its size, its lines and a ref to it", () =>
    Effect.gen(function*() {
      expect(yield* Agent.check({ diagram: boxes(example) })).toEqual({
        ok: true,
        type: "boxes",
        problems: [],
        diagram: LINES,
        summary: "boxes, 2 nodes, 1 links, 0 groups: no problems",
        ref: REF
      })
    }))

  const forms: ReadonlyArray<readonly [string, Agent.Input]> = [
    ["its type and model", boxes(example)],
    ["lines", LINES],
    ["lines after a comment and an empty line", `# boxes to read\n\n${LINES}`]
  ]
  for (const [name, diagram] of forms) {
    it.effect(`reads a diagram given as ${name}, and the ref to it after`, () =>
      Effect.gen(function*() {
        const first = yield* Agent.check({ diagram, reply: "json" })
        expect(first).toMatchObject({ ok: true, type: "boxes", diagram: example })
        if (!first.ok) return
        expect(yield* Agent.check({ diagram: { ref: first.ref }, reply: "json" })).toEqual(first)
      }))
  }

  it.effect("reads a text its lines' reader refuses as the type's own", () =>
    Effect.gen(function*() {
      expect(yield* Agent.check({ diagram: "boxes: a > b > c" })).toMatchObject({
        ok: true,
        diagram: "boxes\na\nb\nc\na -> b\nb -> c\n"
      })
    }))

  it.effect("carries the diagram back as JSON, or not at all, where asked", () =>
    Effect.gen(function*() {
      expect((yield* Agent.check({ diagram: LINES, reply: "json" })).diagram).toEqual(example)
      expect(yield* Agent.check({ diagram: LINES, reply: "none" })).not.toHaveProperty("diagram")
      expect((yield* Agent.check({ diagram: LINES, reply: "lines" })).diagram).toBe(LINES)
    }))

  it.effect("is ok where all it finds is warnings: the reader's first, then the type's", () =>
    Effect.gen(function*() {
      const warned = yield* Agent.check({ diagram: "boxes: odd" })
      expect(warned.ok).toBe(true)
      expect(codes(warned.problems)).toEqual([["syntax", "/nodes/odd"], ["boxes/alone", "/nodes/odd"]])
      expect(warned.summary).toBe(
        "boxes, 1 nodes, 0 links, 0 groups: 0 errors, 2 warnings (first: syntax at /nodes/odd: odd is odd)"
      )
    }))

  it.effect("is not ok where the diagram is wrong: it carries back what can be kept, and refs what was sent", () =>
    Effect.gen(function*() {
      const wrong = yield* Agent.check({ diagram: LOST })
      expect(wrong).toMatchObject({ ok: false, type: "boxes", problems: [DANGLING], diagram: "boxes\na\nb\na -> b\n" })
      expect(wrong.summary).toMatch(/^boxes, 2 nodes, 1 links, 0 groups: 1 error, 0 warnings \(first: dangling-ref at /)
      if (wrong.ref === undefined) throw new Error("no ref")
      expect((yield* Agent.check({ diagram: { ref: wrong.ref } })).problems).toEqual(wrong.problems)
    }))

  const refused: ReadonlyArray<readonly [string, Agent.Input, code: string, message: string]> = [
    [
      "a type that is none",
      { type: "rings", model: {} },
      "unsupported",
      "no type here is named rings; served: boxes, lanes"
    ],
    [
      "a ref to nothing",
      { ref: Agent.RefId.make("0") },
      "dangling-ref",
      "no recent diagram has that ref: send the diagram itself"
    ]
  ]
  for (const [name, diagram, code, message] of refused) {
    it.effect(`refuses ${name}, with no type, diagram or ref in its answer`, () =>
      Effect.gen(function*() {
        expect(yield* Agent.check({ diagram })).toEqual({
          ok: false,
          problems: [{ code, severity: "error", at: "", message }],
          summary: `1 error, 0 warnings (first: ${code} at /: ${message})`
        })
      }))
  }

  it.effect("refuses a text neither reader takes, with what the type's own says first", () =>
    Effect.gen(function*() {
      const { ok, problems } = yield* Agent.check({ diagram: "boxes\na > a" })
      expect(ok).toBe(false)
      expect(problems[0]?.message).toBe("a is there twice")
      expect(Array.drop(problems, 1)).toEqual([
        expect.objectContaining({ message: expect.stringMatching(/^the line form does not read/) })
      ])
    }))

  it.effect("refuses a text whose type has no reader of its own with what its lines say alone", () =>
    Effect.gen(function*() {
      const { problems } = yield* Agent.check({ diagram: "lanes\na ->" })
      expect(Array.map(problems, (p) => p.message)).toEqual([expect.stringMatching(/^the line form does not read/)])
    }))

  it.effect("reads a text as long as the budget allows, and refuses one a character longer", () =>
    Effect.gen(function*() {
      const read = (maxSource: number) => Agent.check({ diagram: LINES }).pipe(withSource(maxSource))
      expect((yield* read(LINES.length)).ok).toBe(true)
      const over = yield* read(LINES.length - 1)
      expect(over.ok).toBe(false)
      expect(over.problems).toMatchObject([{ code: "too-large", at: "" }])
      expect(over.problems[0]?.message).toContain(`${LINES.length}`)
    }))
})

layer(host(types))("classify", (it) => {
  const texts: ReadonlyArray<readonly [string, string, Agent.Classified]> = [
    ["lines a type served reads", LINES, { form: "lines", type: "boxes" }],
    ["lines of another type served", "lanes\na", { form: "lines", type: "lanes" }],
    ["a type's name over lines it does not read", "lanes\na ->", { form: "mermaid" }],
    ["lines of a type not served", "rings\na", { form: "mermaid" }],
    ["a type's own text", "boxes: a > b", { form: "mermaid" }]
  ]
  for (const [name, text, form] of texts) {
    it.effect(`tells ${name}`, () => Effect.map(Agent.classify(text), (found) => expect(found).toEqual(form)))
  }
})

layer(host(types))("edit", (it) => {
  it.effect("adds a part by its line: the new diagram, what changed, how to undo it and what is wrong now", () =>
    Effect.gen(function*() {
      const edited = yield* Agent.edit({ diagram: LINES, lines: "c \"Cy\"" })
      expect(edited).toEqual({
        ok: true,
        problems: [ALONE],
        diagram: "boxes\na \"Hi\"\nb\nc \"Cy\"\na -> b\n",
        changes: "added nodes/c",
        undo: [{ op: "remove", path: "/nodes/c" }],
        ref: REF
      })
      if (!edited.ok) return
      expect(yield* Agent.edit({ diagram: { ref: edited.ref }, ops: edited.undo })).toMatchObject({
        ok: true,
        problems: [],
        diagram: LINES,
        changes: "removed nodes/c"
      })
    }))

  it.effect("says each change in turn, by the part it changes, or in the change's own words", () =>
    Effect.gen(function*() {
      const edited = yield* Agent.edit({
        diagram: boxes(example),
        ops: [
          { op: "add", path: "/nodes/-", value: { id: "c" } },
          { op: "replace", path: "/nodes/a/label", value: "Ho" },
          { op: "remove", path: "/links/a->b", description: "cut the line" },
          { op: "add", path: "/links/-", value: { from: "b", to: "c" } }
        ],
        reply: "json"
      })
      expect(edited.changes).toBe("added nodes/c; changed nodes/a/label; cut the line; added links/b->c")
      expect(edited.diagram).toEqual({
        nodes: [{ id: "a", label: "Ho" }, { id: "b" }, { id: "c" }],
        links: [{ from: "b", to: "c" }]
      })
    }))

  it.effect("of nothing changes nothing", () =>
    Effect.gen(function*() {
      expect(yield* Agent.edit({ diagram: LINES })).toEqual({
        ok: true,
        problems: [],
        diagram: LINES,
        changes: "no change",
        undo: [],
        ref: REF
      })
    }))

  it.effect("is refused where it would break the diagram, which stays as it was and keeps its ref", () =>
    Effect.gen(function*() {
      const checked = yield* Agent.check({ diagram: LINES })
      const refused = yield* Agent.edit({ diagram: LINES, lines: "-b" })
      expect(refused).toEqual({
        ok: false,
        problems: [expect.objectContaining({ code: "dangling-ref", severity: "error", at: "/links/a->b/to" })],
        diagram: LINES,
        changes: expect.stringMatching(
          /^nothing changed: 1 error, 0 warnings \(first: dangling-ref at \/links\/a->b\/to: /
        ),
        undo: [],
        ref: checked.ref
      })
    }))

  it.effect("mends a diagram that was wrong, and its undo puts back what was there", () =>
    Effect.gen(function*() {
      const [problem] = (yield* Agent.check({ diagram: LOST })).problems
      expect(problem?.fix).toBeDefined()
      const mended = yield* Agent.edit({ diagram: LOST, ops: problem?.fix ?? [], reply: "json" })
      expect(mended).toMatchObject({ ok: true, problems: [], diagram: { links: [{ from: "a", to: "b" }] } })
      const back = yield* Agent.edit({ diagram: LOST, ops: [{ op: "remove", path: "/links/a->zz" }] })
      expect(back.undo).toEqual([expect.objectContaining({ op: "add", value: { from: "a", to: "zz" } })])
    }))

  const refused: ReadonlyArray<readonly [string, Agent.EditParams, code: string, message: RegExp]> = [
    [
      "ops and lines at once",
      { diagram: LINES, ops: [], lines: "c" },
      "wrong-value",
      /^pass either ops or lines, not both$/
    ],
    ["a line that does not read", { diagram: LINES, lines: "c \"unclosed" }, "syntax", /unclosed/]
  ]
  for (const [name, params, code, message] of refused) {
    it.effect(`refuses ${name}, and carries the diagram back`, () =>
      Effect.gen(function*() {
        const answer = yield* Agent.edit(params)
        expect(answer).toMatchObject({ ok: false, diagram: LINES, undo: [], problems: [{ code }] })
        expect(answer.problems[0]?.message).toMatch(message)
      }))
  }

  it.effect("refuses a diagram it cannot read, with no diagram and no ref", () =>
    Effect.gen(function*() {
      const answer = yield* Agent.edit({ diagram: { ref: Agent.RefId.make("0") }, lines: "c" })
      expect(answer).toEqual({
        ok: false,
        problems: [expect.objectContaining({ code: "dangling-ref", at: "" })],
        changes: expect.stringMatching(/^nothing changed: 1 error/),
        undo: []
      })
    }))

  it.effect("takes lines as long as the budget allows, and refuses one a character longer", () =>
    Effect.gen(function*() {
      const add = (maxSource: number) =>
        Agent.edit({ diagram: boxes(example), lines: "c \"Cy\"" }).pipe(withSource(maxSource))
      expect((yield* add(6)).ok).toBe(true)
      expect((yield* add(5)).problems).toMatchObject([{ code: "too-large" }])
    }))
})

layer(host(types))("diff", (it) => {
  const after: Model = { nodes: [{ id: "a", label: "Ho" }, { id: "b" }] }

  it.effect("says what changed from before to after, in words and as a patch that makes the one the other", () =>
    Effect.gen(function*() {
      const { patch, problems, words, ...more } = yield* Agent.diff({ before: LINES, after: boxes(after) })
      expect(more).toEqual({})
      expect(Array.sort(Array.map(patch, (op) => `${op.op} ${op.path}`), Order.String)).toEqual([
        "remove /links",
        "replace /nodes/a/label"
      ])
      expect(words).toContain("changed nodes/a/label")
      // Neither box has a line after: a type's own warnings are for `check`, `edit` and `draw` to say.
      expect(problems).toEqual([])
      expect((yield* Agent.edit({ diagram: LINES, ops: patch, reply: "json" })).diagram).toEqual(after)
    }))

  it.effect("of a diagram with itself is no change", () =>
    Effect.gen(function*() {
      expect(yield* Agent.diff({ before: LINES, after: LINES })).toEqual({
        problems: [],
        words: "no change",
        patch: []
      })
    }))

  it.effect("compares what can be kept of each, and says what is wrong with each, before's first", () =>
    Effect.gen(function*() {
      const other = boxes({
        nodes: [{ id: "a" }, { id: "b" }],
        links: [{ from: "a", to: "b" }, { from: "xx", to: "b" }]
      })
      const same = yield* Agent.diff({ before: LOST, after: other })
      expect([same.words, same.patch]).toEqual(["no change", []])
      expect(codes(same.problems)).toEqual([["dangling-ref", "/links/a->zz/to"], ["dangling-ref", "/links/xx->b/from"]])
    }))

  it.effect("says what reading each text found", () =>
    Effect.gen(function*() {
      const { problems } = yield* Agent.diff({ before: "boxes: odd", after: "boxes: a > odd" })
      expect(codes(problems)).toEqual([["syntax", "/nodes/odd"], ["syntax", "/nodes/odd"]])
    }))

  it.effect("takes two of one type alone", () =>
    Effect.gen(function*() {
      const words = "before is a boxes and after a lanes: diff takes one type"
      expect(yield* Agent.diff({ before: LINES, after: "lanes\na\n" })).toEqual({
        problems: [{ code: "wrong-value", severity: "error", at: "", message: words }],
        words,
        patch: []
      })
    }))

  it.effect("refuses what it cannot read, saying so of both", () =>
    Effect.gen(function*() {
      const gone = { ref: Agent.RefId.make("0") }
      const both = yield* Agent.diff({ before: gone, after: { type: "rings", model: {} } })
      expect(Array.map(both.problems, (p) => p.code)).toEqual(["dangling-ref", "unsupported"])
      expect(both.words).toMatch(/^2 errors, 0 warnings \(first: dangling-ref at \/: /)
      expect((yield* Agent.diff({ before: LINES, after: gone })).problems).toHaveLength(1)
      expect((yield* Agent.diff({ before: gone, after: LINES })).problems).toHaveLength(1)
    }))
})

layer(host(types))("moves", (it) => {
  const model: Model = {
    nodes: [{ id: "a", label: "Hi", in: "g" }, { id: "b" }, { id: "c" }],
    links: [{ from: "a", to: "b" }],
    groups: [{ id: "g" }, { id: "h" }]
  }
  const move = (part: string, of: unknown = model) => Agent.moves({ diagram: boxes(of), part })
  const INTO = [
    { key: "into:in:groups/h", label: "Move Hi into h", patch: [{ op: "replace", path: "/nodes/a/in", value: "h" }] },
    { key: "into:in:-", label: "Move Hi out of g", patch: [{ op: "remove", path: "/nodes/a/in" }] }
  ]

  for (const [name, part] of [["its pointer", "/nodes/a"], ["its key", "nodes/a"], ["its id", "a"]] as const) {
    it.effect(`gives each state a drag of a part reaches, the part named by ${name}`, () =>
      Effect.gen(function*() {
        const { choices, problems } = yield* move(part)
        expect(choices).toEqual(INTO)
        // No line touches c, which is for `check` to say.
        expect(problems).toEqual([])
      }))
  }

  it.effect("gives each part a line's two ends can go to, by the end", () =>
    Effect.gen(function*() {
      const { choices } = yield* move("/links/a->b")
      const to = (end: string, id: string, name: string) => ({
        key: `end:${end}:nodes/${id}`,
        label: `Connect a->b ${end} ${name}`,
        patch: [{ op: "replace", path: `/links/a->b/${end}`, value: id }]
      })
      expect(choices).toEqual([to("from", "b", "b"), to("from", "c", "c"), to("to", "a", "Hi"), to("to", "c", "c")])
    }))

  it.effect("moves a part of what can be kept of a diagram that is wrong, and says what is wrong", () =>
    Effect.gen(function*() {
      const links = [{ from: "a", to: "b" }, { from: "c", to: "zz" }]
      const { choices, problems } = yield* move("a", { ...model, links })
      expect(choices).toEqual(INTO)
      expect(codes(problems)).toEqual([["dangling-ref", "/links/c->zz/to"]])
    }))

  it.effect("says what reading a text found", () =>
    Effect.gen(function*() {
      const { problems } = yield* Agent.moves({ diagram: "boxes: a > odd", part: "a" })
      expect(codes(problems)).toEqual([["syntax", "/nodes/odd"]])
    }))

  for (const part of ["zz", "/nodes/zz", "nodes"]) {
    it.effect(`refuses ${part}, which is no part of it`, () =>
      Effect.gen(function*() {
        expect(yield* move(part)).toEqual({
          problems: [{ code: "dangling-ref", severity: "error", at: "", message: `no part here is ${part}` }],
          choices: []
        })
      }))
  }
})
