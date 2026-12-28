import * as Diagram from "@effect-diagram/core/Diagram"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { Sequence } from "@effect-diagram/types/types/sequence"
import { mermaid } from "@effect-diagram/types/types/sequence/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/sequence-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Sequence, mermaid)
const reading = td.reading()
const readAll = reading.all
const read = (text: string): Sequence => reading.succeed(text).model
const write = td.writing().succeed
const draw = (model: Sequence, width?: number, layout?: Diagram.DrawOptions["layout"]) =>
  td.drawing().succeedEffect(model, { width, layout })
const laws = td.laws()
const mark = (scene: Scene.Scene, id: string) => Option.getOrUndefined(Array.findFirst(scene.marks, (m) => m.id === id))
const { box, codes } = TestDiagram.Asserts

layer(Testing.TestTextMetrics.layer())("Sequence", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 38 examples", () => laws.verifyCorpusEffect(docs, "sequence", 38))

  it.effect("a head with an empty label is as high as one with a word", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ participants: [{ id: "a", label: "" }, { id: "b", label: "b" }], steps: [] })
      expect(box(scene, "participants/a").height).toBe(box(scene, "participants/b").height)
    }))

  it.effect("the list form says a box twice where its participants stand apart, under two ids", () =>
    Effect.gen(function*() {
      const participants = [{ id: "a", box: "q" }, { id: "b" }, { id: "c", box: "q" }]
      const model = { participants, boxes: [{ id: "q", label: "Queue" }], steps: [] }
      const { scene } = yield* draw(model, undefined, { engine: "list" })
      const named = Array.filter(scene.marks, (m) => isText(m) && m.part === "boxes/q")
      expect(Array.map(named, (m) => m.id)).toEqual(["boxes/q#label", "boxes/q#run2#label"])
    }))

  it.effect("heads too wide for a phone give way to the list, not take the margin", () =>
    Effect.gen(function*() {
      const participants = Array.makeBy(4, (i) => ({ id: `Participant${i}` }))
      const model = { participants, steps: [{ type: "message" as const, from: "Participant0", to: "Participant3" }] }
      const { scene } = yield* draw(model, 390)
      expect(scene.width - Scene.bounds(scene.marks).x - Scene.bounds(scene.marks).width).toBeGreaterThanOrEqual(15)
    }))

  it.effect("gives each message's words room between its two lifelines: the columns' gaps are a longest path", () =>
    Effect.gen(function*() {
      // Wide, at its own width: every message from i to j is an item spanning lines i..j, so the gaps between them
      // sum to at least its words' width (Track.solve, a longest path over the lines).
      let checked = 0
      for (const [i, text] of docs.entries()) {
        const { scene } = yield* draw(read(text))
        const lines = Array.flatMap(
          scene.marks,
          (m) =>
            isPath(m) && m.role === "lane" && m.part !== undefined && String.endsWith(m.id, "#line")
              ? [m.outline.contours[0]?.points[0] ?? 0]
              : []
        )
        const nearest = (x: number) =>
          Array.reduce(lines, lines[0] ?? 0, (b, l) => (Math.abs(l - x) < Math.abs(b - x) ? l : b))
        for (const m of scene.marks) {
          if (!isText(m) || m.role !== "label" || m.part === undefined || !String.startsWith(m.part, "steps/")) {
            continue
          }
          const edge = mark(scene, m.part)
          const pts = isPath(edge) ? edge.outline.contours[0]?.points ?? [] : []
          const a = nearest(pts[0] ?? 0)
          const b = nearest(pts.at(-2) ?? 0)
          if (a === b) continue
          const words = Number.ReducerMax.combineAll(m.widths ?? [0])
          expect(Math.abs(b - a) + 0.5, `#${i} ${m.id}`).toBeGreaterThanOrEqual(words)
          checked++
        }
      }
      expect(checked).toBeGreaterThan(40)
    }))

  it.effect("draws every example at 390, 768 and 1440 with no error, inside the room, no text under 12 px", () =>
    Effect.gen(function*() {
      for (const [i, text] of docs.entries()) {
        for (const width of [390, 768, 1440]) {
          const { scene, problems } = yield* draw(read(text), width)
          const at = `#${i} at ${width}`
          expect(Array.filter(problems, (p) => p.severity === "error"), at).toEqual([])
          expect(scene.width * scene.fit.scale, at).toBeLessThanOrEqual(width + 0.5)
          const sizes = Array.flatMap(scene.marks, (m) => (isText(m) ? [m.font.size * scene.fit.scale] : []))
          expect(Number.ReducerMin.combineAll(sizes), at).toBeGreaterThanOrEqual(12)
          if (scene.fit.form !== "wide") expect(codes(problems), at).toContain("form-changed")
        }
      }
    }))

  it("reads and writes all 26 arrows", () => {
    const arrows = ["->", "-->", "->>", "-->>", "<<->>", "<<-->>", "-x", "--x", "-)", "--)", "-|\\", "-|/", "-\\\\"]
    const all = [...arrows, "-//", "--|\\", "--|/", "--\\\\", "--//", "/|-", "\\|-", "//-", "\\\\-", "/|--", "\\|--"]
    const text = `sequenceDiagram\n${
      Array.join(Array.map([...all, "//--", "\\\\--"], (a, i) => `  A${a}B: m${i}`), "\n")
    }`
    const { model, problems } = reading.succeed(text)
    expect(problems).toEqual([])
    expect(model.steps.slice(0, 2)).toEqual([
      { type: "message", from: "A", to: "B", text: "m0", head: "none" },
      { type: "message", from: "A", to: "B", text: "m1", line: "dotted", head: "none" }
    ])
    expect(model.steps[25]).toMatchObject({ line: "dotted", head: "stick", side: "bottom", ends: "sender" })
    expect(read(write(model).text)).toEqual(model)
  })

  it("reads blocks with the stack of open blocks, branches splitting them, and prints them nested", () => {
    const text = `sequenceDiagram
  participant A
  participant B
  alt ok
    A->>B: yes
    loop each
      B->>B: work
    end
  else not ok
    A-xB: no
  end
  par_over both
    A->>B: one
  and
    B->>A: two
  end
`
    const model = read(text)
    expect(Array.map(model.steps, (s) => [s.type, "id" in s ? s.id : undefined, s.in])).toEqual([
      ["alt", "alt1", undefined],
      ["message", undefined, "alt1"],
      ["loop", "loop1", "alt1"],
      ["message", undefined, "loop1"],
      ["else", undefined, "alt1"],
      ["message", undefined, "alt1"],
      ["par", "par1", undefined],
      ["message", undefined, "par1"],
      ["and", undefined, "par1"],
      ["message", undefined, "par1"]
    ])
    expect(write(model).text).toBe(text)
  })

  it("reads Mermaid's lexing: ; ends a statement, # a comment, codes, <br/>, wrap: and keywords in any case", () => {
    const model = read(
      "SEQUENCEDIAGRAM\n  PARTICIPANT A AS wrap:Alice<br/>Smith\n  A->>B: one; B->>A: nowrap:two #9829; # no\n  NOTE LEFT OF A: x #59; y"
    )
    expect(model.participants).toEqual([{ id: "A", label: "Alice\nSmith", wrap: true }, { id: "B" }])
    expect(model.steps).toEqual([
      { type: "message", from: "A", to: "B", text: "one" },
      { type: "message", from: "B", to: "A", text: "two ♥", wrap: false },
      { type: "note", side: "left", at: "A", text: "x ; y" }
    ])
    expect(write(model).text).toContain("A: x #59; y")
  })

  it("reads activation marks, the outside, create, destroy, boxes, links and config", () => {
    const model = read(`---
config:
  sequence:
    mirrorActors: true
    rightAngles: true
---
sequenceDiagram
  title Pay
  box Aqua Front
    actor U as User
  end
  U->>+Web app: hi
  Web app-->>-U: ok
  create participant DB@{ "type": "database" }
  Web app->>()DB: make
  destroy DB
  DB()-xWeb app: gone
  link U: Wiki @ https://wiki.example/u`)
    expect(model.participants).toEqual([
      { id: "U", kind: "actor", label: "User", box: "box1", links: { Wiki: "https://wiki.example/u" } },
      { id: "Web_app", label: "Web app" },
      { id: "DB", kind: "database" }
    ])
    expect(model.boxes).toEqual([{ id: "box1", label: "Front", color: "Aqua" }])
    expect(model).toMatchObject({ title: "Pay", options: { mirror: true }, layout: { routes: "orthogonal" } })
    expect(
      Array.map(
        model.steps,
        (s) => (s.type === "message" ? [s.activate, s.deactivate, s.connect, s.create, s.destroy] : [])
      )
    )
      .toEqual([
        [true, undefined, undefined, undefined, undefined],
        [undefined, true, undefined, undefined, undefined],
        [undefined, undefined, "receiver", true, undefined],
        [undefined, undefined, "sender", undefined, "sender"]
      ])
    expect(read(write(model).text)).toEqual(model)
  })
})

layer(Testing.TestTextMetrics.layer())("Sequence", (it) => {
  it("reports lines it cannot read with their span, and what Mermaid cannot hold as lossy", () => {
    const at = (text: string) => Array.map(readAll(text).problems, (p) => [p.message, p.span])
    expect(at("sequenceDiagram\n  A->>B: ok\n  A=>B: no")[0]).toEqual([
      "line 3: does not read: A=>B: no; expected a participant, a message such as Ann->>Bob: Hi, a note or a block",
      { line: 3, column: 3, endLine: 3, endColumn: 11 }
    ])
    expect(at("sequenceDiagram\n  else y")[0]?.[0]).toBe("line 2: else is outside the block that takes it")
    expect(at("sequenceDiagram\n  A->>B: one; create participant C")[0]?.[0]).toBe(
      "C is created, and no message goes to it after"
    )
    const { problems } = write({
      participants: [{ id: "a", box: "front" }, { id: "b" }, { id: "c", box: "front" }],
      boxes: [{ id: "front", label: "Front" }],
      steps: [{ type: "loop", id: "again" }, {
        type: "message",
        from: "a",
        to: "b",
        head: "cross",
        ends: "both",
        in: "again"
      }]
    })
    // The text has the box round a and c, with b after it, and an arrow with one head: ids come from order and kind.
    expect(Array.map(problems, (p) => p.message)).toEqual([
      "/participants/a/box reads back as \"box1\"",
      "/participants/b is not kept",
      "/participants/c/box reads back as \"box1\"",
      "the text adds {\"id\":\"b\"} at /participants",
      "/boxes/front is not kept",
      "the text adds {\"id\":\"box1\",\"label\":\"Front\"} at /boxes",
      "/steps/again is not kept",
      "the text adds {\"type\":\"loop\",\"id\":\"loop1\"} at /steps/a->b",
      "/steps/a->b/ends is not kept",
      "/steps/a->b/in reads back as \"loop1\""
    ])
  })

  it("names each check by its code at the step's id, and every error's fix clears it", () => {
    const two = [{ id: "alice" }, { id: "bob" }]
    const problems = (input: unknown) => Diagram.problems(Sequence, input)
    const cases: Array<readonly [unknown, string, string]> = [
      [
        { participants: two, steps: [{ type: "message", from: "bob", to: "alice", deactivate: true }] },
        "sequence/inactive",
        "/steps/bob->alice/deactivate"
      ],
      [
        { participants: two, steps: [{ type: "note", side: "left", at: "alice", and: "bob", text: "x" }] },
        "sequence/note-participants",
        "/steps/#0/and"
      ],
      [
        { participants: two, steps: [{ type: "loop", id: "l" }, { type: "else", in: "l" }] },
        "sequence/wrong-branch",
        "/steps/#1/type"
      ],
      [
        {
          participants: two,
          steps: [{ type: "loop", id: "l" }, { type: "message", from: "alice", to: "bob" }, {
            type: "message",
            from: "bob",
            to: "alice",
            in: "l"
          }]
        },
        "sequence/split-block",
        "/steps/bob->alice/in"
      ]
    ]
    for (const [input, code, at] of cases) {
      const found = Array.filter(problems(input), (p) => p.severity === "error")
      expect(Array.map(found, (p) => [p.code, p.at])).toEqual([[code, at]])
      const fix = found[0]?.fix
      if (fix !== undefined) expect(Patch.applyUnknown(Sequence)(input, fix)._tag, code).toBe("Success")
    }
    expect(codes(problems({ participants: [], steps: [] }))).toEqual(["sequence/no-participants"])
  })

  it.effect("draws each kind's figure, stacks bars, numbers messages and breaks lifelines under words", () =>
    Effect.gen(function*() {
      const kinds = [
        "participant",
        "actor",
        "boundary",
        "control",
        "entity",
        "database",
        "collections",
        "queue"
      ] as const
      const all = (yield* draw({ participants: Array.map(kinds, (kind) => ({ id: kind, kind })), steps: [] })).scene
      for (const k of kinds) expect(mark(all, `participants/${k}#label`), k).toBeDefined()
      const bottoms = Array.map(
        kinds,
        (k) => Math.round(box(all, `participants/${k}`).y + box(all, `participants/${k}`).height)
      )
      expect(new Set(bottoms).size).toBe(1)
      const bars = (yield* draw(
        read("sequenceDiagram\n  A->>+B: one\n  A->>+B: two\n  B-->>-A: back\n  B-->>-A: done")
      )).scene
      const one = box(bars, "participants/B#bar")
      const two = box(bars, "participants/B#bar2")
      expect(two.x).toBeGreaterThan(one.x)
      expect(one.y + one.height).toBeGreaterThan(two.y + two.height)
      const numbered = yield* draw(
        read("sequenceDiagram\n  autonumber 10 5\n  A->>B: one\n  B->>A: two\n  autonumber off\n  A->>B: x")
      )
      const labels = Array.flatMap(numbered.scene.marks, (
        m
      ) => (isText(m) && String.endsWith(m.id, "#number#label") ? m.lines : []))
      expect(labels).toEqual(["10", "15"])
      const crossing = yield* draw(
        read("sequenceDiagram\n  participant A\n  participant B\n  participant C\n  A->>C: from A to C over B")
      )
      const line = mark(crossing.scene, "participants/B#line")
      const words = box(crossing.scene, "steps/A->C#label")
      const runs = line !== undefined && isPath(line) ? Array.map(line.outline.contours, (run) => run.points) : []
      expect(runs).toHaveLength(2)
      expect(runs[0]?.at(-1)).toBeLessThanOrEqual(words.y + 1)
      expect(runs[1]?.[1]).toBeGreaterThanOrEqual(words.y + words.height - 1)
    }))

  it.effect("honours Order, Gap, Size and Nudge (in em) on tracks, and reports the rules it cannot", () =>
    Effect.gen(function*() {
      const four = read(
        "sequenceDiagram\n  participant A\n  participant B\n  participant C\n  participant D\n  A->>B: one\n  C->>D: two"
      )
      const x = (scene: Scene.Scene, id: string) => box(scene, `participants/${id}#line`).x
      const ruled = yield* draw({
        ...four,
        layout: {
          rules: [{ _tag: "Order", targets: ["D", "A"] }, { _tag: "Gap", from: "B", to: "C", axis: "x", min: 300 }, {
            _tag: "Size",
            targets: ["B"],
            width: 120
          }]
        }
      })
      expect(codes(ruled.problems)).toEqual([])
      expect(x(ruled.scene, "D")).toBeLessThan(x(ruled.scene, "B"))
      expect(x(ruled.scene, "C") - x(ruled.scene, "B")).toBeGreaterThanOrEqual(300 - 0.01)
      expect(box(ruled.scene, "participants/B").width).toBeCloseTo(120, 5)
      const before = (yield* draw(four)).scene
      const after = yield* draw({
        ...four,
        layout: { rules: [{ _tag: "Nudge", targets: ["D"], dx: 1 }, { _tag: "Nudge", targets: ["A->B"], dy: -1 }] }
      })
      expect(x(after.scene, "D") - x(before, "D")).toBeCloseTo(14, 5)
      expect(box(after.scene, "steps/A->B#label").y - box(before, "steps/A->B#label").y).toBeCloseTo(-14, 5)
      const refused = yield* draw({
        ...four,
        layout: { rules: [{ _tag: "Pin", part: "A", x: 0 }, { _tag: "Order", targets: ["nobody", "x"] }] }
      })
      expect(refused.problems).toMatchObject([
        { code: "unhonored", at: "/layout/rules/0", fix: [{ op: "remove", path: "/layout/rules/0" }] },
        { code: "unmet", at: "/layout/rules/1", fix: [{ op: "remove", path: "/layout/rules/1" }] }
      ])
    }))

  it.effect("closes the lifelines up on the tight rung before the form changes (L-secondary)", () =>
    Effect.gen(function*() {
      const model = read(docs[16] ?? "")
      const plain = (yield* draw(model)).scene
      const tight = (yield* draw(model, undefined, { spacing: { node: 16, rank: 24 } })).scene
      expect(tight.width).toBeLessThan(plain.width)
    }))
})

layer(Testing.TestTextMetrics.layer())("Sequence", (it) => {
  it.effect(
    "narrow: words cut a bar as they cut a lifeline (#32 at 260), and start at the sender where they fit (#16 at 390)",
    () =>
      Effect.gen(function*() {
        const at260 = (yield* draw(read(docs[32] ?? ""), 260)).scene
        const words = Array.filter(at260.marks, (m) =>
          isText(m) && String.startsWith(m.id, "steps/") && String.endsWith(m.id, "#label"))
        const bars = Array.filter(at260.marks, (m) =>
          isRect(m) && /#bar\d*(\.\d+)?$/.test(m.id))
        for (const w of words) {
          for (const b of bars) {
            const p = Scene.bounds([w])
            const q = Scene.bounds([b])
            // Bounds take in the bar's border: a hit is more than its width deep.
            const hits = p.x < q.x + q.width - 1 && q.x + 1 < p.x + p.width && p.y < q.y + q.height - 1 &&
              q.y + 1 < p.y + p.height
            expect(hits, `${w.id} on ${b.id}`).toBe(false)
          }
        }
        const at390 = (yield* draw(read(docs[16] ?? ""), 390)).scene
        expect(at390.fit.form).toBe("narrow")
        const toC = box(at390, "steps/B->C#label")
        expect(toC.x).toBeGreaterThanOrEqual(box(at390, "participants/B#line").x)
      })
  )

  it.effect("narrow fits 390 where its parts can: a box round the outer heads reaches as far as they do (cli-describe)", () =>
    Effect.gen(function*() {
      // cli-describe's and effect-devtools-spans' model: its box took the last head as centred on its line, which narrow
      // sets to the line's left, and drew 414 px wide, scaled 0.94 (lane fixes-e).
      const model = read(`sequenceDiagram
  participant client as Client
  box Authorization server
    participant authz as Authorization endpoint
    participant token as Token endpoint
  end
  Note over client: makes a code_verifier, a high-entropy random string
  client->>authz: (A) Authorization Request + t(code_verifier), t_m
  Note over authz: records t(code_verifier) and t_m
  authz-->>client: (B) Authorization Code
  client->>token: (C) Access Token Request + code_verifier
  Note over token: transforms code_verifier with t_m, compares it with t(code_verifier)
  token-->>client: (D) Access Token`)
      const { scene } = yield* draw(model, 390)
      expect([scene.fit.form, scene.fit.scale]).toEqual(["narrow", 1])
      expect(scene.width).toBeLessThanOrEqual(390)
      const head = box(scene, "participants/token")
      const around = box(scene, "boxes/box1")
      expect(around.x + around.width - (head.x + head.width)).toBeCloseTo(12, 0)
    }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)))

  it.effect("draws the list on request, reports an arrangement it does not have, and leaves out unused participants", () =>
    Effect.gen(function*() {
      const four = read("sequenceDiagram\n  participant A\n  participant B\n  participant C\n  A->>B: one")
      expect((yield* draw(four, undefined, { engine: "list" })).scene.engine).toBe("list")
      const elk = yield* draw({ ...four, layout: { engine: "elk" } })
      expect(elk.scene.engine).toBe("lanes")
      expect(codes(elk.problems)).toContain("unknown-engine")
      const hidden = yield* draw({ ...four, options: { hideUnused: true } })
      expect(mark(hidden.scene, "participants/C")).toBeUndefined()
      expect(Array.map(Array.filter(hidden.problems, (p) => p.code === "omitted"), (p) => [p.severity, p.at])).toEqual([
        ["warning", "/participants/C"]
      ])
    }))

  it.effect(
    "paints by the look's rules: a head and its figure, a message and its arrowhead, a note hidden; a head is unhonored",
    () =>
      Effect.gen(function*() {
        const m = read(
          "sequenceDiagram\n  actor a as Alice\n  participant b as Bob\n  a->>b: Hi\n  Note over a: thinks"
        )
        const steps = Array.map(m.steps, (s, i) => (i === 0 ? { ...s, id: "m1" } : s))
        const { scene, problems } = yield* draw({
          ...m,
          steps,
          look: {
            rules: [
              { when: { collection: "participants" }, set: { fill: "dangerTint", stroke: "danger" } },
              { when: { ids: ["m1"] }, set: { stroke: "danger", dash: [3, 3], head: "cross" } },
              { when: { collection: "steps", where: { type: { is: "note" } } }, set: { hidden: true } }
            ]
          }
        }, 1440)
        const paint = (id: string) => mark(scene, id)?.paint
        expect([paint("participants/a#face")?.fill, paint("participants/b")?.stroke, paint("steps/m1")?.dash]).toEqual([
          "dangerTint",
          "danger",
          [3, 3]
        ])
        expect(paint("steps/m1#head")?.fill).toBe("danger")
        expect(Array.filter(scene.marks, (k) => k.part === "steps/#1")).toEqual([])
        expect(Array.map(Array.filter(problems, (p) => p.code === "unhonored"), (p) => p.at)).toEqual([
          "/look/rules/1/set/head"
        ])
      })
  )

  it("keeps Branch.in required, avoids duplicate fixes on dangling in, tracks alt/else activations, rejects self create/deactivate, and keys duplicate steps by index", () => {
    const two = [{ id: "a" }, { id: "b" }]
    const errors = (steps: ReadonlyArray<unknown>) =>
      Array.filter(Diagram.problems(Sequence, { participants: two, steps }), (p) => p.severity === "error")

    // Split Branch with no open block must NOT emit a remove fix on required `in`.
    const splitBranch = errors([
      { type: "alt", id: "alt1" },
      { type: "message", from: "a", to: "b" },
      { type: "else", in: "alt1" }
    ])
    expect(Array.map(splitBranch, (p) => [p.code, p.fix])).toEqual([["sequence/split-block", undefined]])

    // Split Branch inside an incompatible open block (`loop`) gets no incompatible replace fix and no wrong-branch duplicate.
    const badRetarget = errors([
      { type: "alt", id: "alt1" },
      { type: "loop", id: "l1" },
      { type: "else", in: "alt1" }
    ])
    expect(Array.map(badRetarget, (p) => [p.code, p.fix])).toEqual([["sequence/split-block", undefined]])

    // Split Branch inside a compatible open block (`alt2`) retargets cleanly.
    const goodRetarget = errors([
      { type: "alt", id: "alt1" },
      { type: "alt", id: "alt2" },
      { type: "else", in: "alt1" }
    ])
    expect(goodRetarget[0]?.fix?.[0]).toMatchObject({ op: "replace", path: "/steps/#2/in", value: "alt2" })

    // Dangling `in` emits only one fix on the pointer (from `dangling-ref`, not a conflicting `sequence/not-a-block` fix).
    const dangling = errors([
      { type: "alt", id: "alt1" },
      { type: "message", from: "a", to: "b", in: "alt2" }
    ])
    expect(Array.map(Array.filter(dangling, (p) => p.at === "/steps/a->b/in" && p.fix !== undefined), (p) => p.code))
      .toEqual([
        "dangling-ref"
      ])
    // Existing non-block step in `in` emits `sequence/not-a-block` WITH its safe fix and no `dangling-ref`.
    const nonBlock = errors([
      { type: "message", id: "m1", from: "a", to: "b" },
      { type: "message", from: "b", to: "a", in: "m1" }
    ])
    expect(Array.map(nonBlock, (p) => [p.code, p.fix !== undefined])).toEqual([["sequence/not-a-block", true]])

    // Branch-aware activation: deactivating in both `alt` and `else` is valid; deactivating again after is invalid.
    const branchedOk = errors([
      { type: "message", from: "a", to: "b", activate: true },
      { type: "alt", id: "alt1" },
      { type: "message", from: "b", to: "a", deactivate: true, in: "alt1" },
      { type: "else", in: "alt1" },
      { type: "message", from: "b", to: "a", deactivate: true, in: "alt1" }
    ])
    expect(branchedOk).toEqual([])
    const branchedOver = errors([
      { type: "message", from: "a", to: "b", activate: true },
      { type: "alt", id: "alt1" },
      { type: "message", from: "b", to: "a", deactivate: true, in: "alt1" },
      { type: "else", in: "alt1" },
      { type: "message", from: "b", to: "a", deactivate: true, in: "alt1" },
      { type: "message", from: "b", to: "a", deactivate: true }
    ])
    expect(Array.map(branchedOver, (p) => p.code)).toEqual(["sequence/inactive"])

    // Self-message with create + activate + deactivate fails both self-create and inactive deactivate.
    const self = errors([{ type: "message", from: "a", to: "a", create: true, activate: true, deactivate: true }])
    expect(Array.map(self, (p) => [p.code, p.at])).toEqual([
      ["sequence/created-twice", "/steps/a->a/create"],
      ["sequence/inactive", "/steps/a->a/deactivate"]
    ])

    // Duplicate step id: fix on the second step targets index `1`, not step `0`.
    const dup = errors([
      { type: "message", id: "s1", from: "a", to: "b" },
      { type: "message", id: "s1", from: "b", to: "a", deactivate: true }
    ])
    const inactive = Option.getOrUndefined(Array.findFirst(dup, (p) => p.code === "sequence/inactive"))
    expect(inactive?.fix?.[0]?.path).toBe("/steps/1/deactivate")
  })
})
