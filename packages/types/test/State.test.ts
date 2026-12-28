import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Testing from "@effect-diagram/testing/testing/text"
import * as Text from "@effect-diagram/text/Text"
import { StateDiagram } from "@effect-diagram/types/types/state"
import { mermaid } from "@effect-diagram/types/types/state/mermaid"
import { expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/state-docs.json" with { type: "json" }
import { isPath, isRect, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(StateDiagram, mermaid)
const reading = td.reading()
const read = (text: string, budget?: { readonly maxParts: number }): StateDiagram => {
  if (budget === undefined) return reading.succeed(text).model
  const r = Mermaid.read([mermaid])(text, { budget })
  if (Result.isFailure(r) || !td.isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return r.success.model
}
const write = td.writing().succeed
const draw = (model: StateDiagram, width = 1440) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()

layer(Testing.TestTextMetrics.layer())("StateDiagram", (it) => {
  it.effect("passes every law", () => laws.verifyEffect())

  it.effect("the corpus law holds on Mermaid's 22 examples", () => laws.verifyCorpusEffect(docs, "state", 22))

  it("reads composites, starts and ends by scope, kinds, labels and details", () => {
    const m = read(`stateDiagram-v2
  [*] --> Idle
  state "Waiting a while" as Idle
  Idle : one detail
  state Busy {
    [*] --> working
    working --> [*] : done %% a comment
    state Inner {
      x --> y
    }
  }
  state pick <<choice>>
  Idle --> Busy
  Busy --> pick
  pick --> [*]
  class Idle, nobody warm`)
    expect(m.states).toEqual([
      { id: "Idle", label: "Waiting a while", details: ["one detail"], class: "warm" },
      { id: "Busy" },
      { id: "working", parent: "Busy" },
      { id: "Inner", parent: "Busy" },
      { id: "x", parent: "Inner" },
      { id: "y", parent: "Inner" },
      { id: "Busy_start", kind: "start", parent: "Busy" },
      { id: "Busy_end", kind: "end", parent: "Busy" },
      { id: "pick", kind: "choice" },
      { id: "root_start", kind: "start" },
      { id: "root_end", kind: "end" }
    ])
    expect(m.transitions).toEqual([
      { from: "root_start", to: "Idle" },
      { from: "Idle", to: "Busy" },
      { from: "Busy", to: "pick" },
      { from: "pick", to: "root_end" },
      { from: "Busy_start", to: "working" },
      { from: "working", to: "Busy_end", label: "done" },
      { from: "x", to: "y" }
    ])
  })

  it("numbers regions as Mermaid does, and keeps a composite's direction only where Mermaid reads another way", () => {
    const m = read(`stateDiagram-v2
  direction LR
  state A {
    state B {
      x
      --
      direction LR
      y
    }
    --
    z
  }
  state C {
    p --> q
  }`)
    const regions = Array.map(Array.filter(m.states, (s) => s.kind === "region"), (s) => [s.id, s.parent])
    expect(regions).toEqual([
      ["divider-id-2", "A"],
      ["divider-id-1", "B"],
      ["divider-id-4", "B"],
      ["divider-id-3", "A"]
    ])
    expect(m.layout).toEqual({
      direction: "LR",
      rules: [
        { _tag: "Group", group: "A", direction: "TB" },
        { _tag: "Group", group: "divider-id-4", direction: "LR" },
        { _tag: "Group", group: "C", direction: "TB" }
      ]
    })
  })

  it("reads notes on one line, to `end note`, and on no state", () => {
    const m = read(`stateDiagram-v2
  a --> b
  note left of a : one line
  note right of b
    two
    lines
  end note
  note "free" as N1`)
    expect(m.notes).toEqual([
      { id: "note0", text: "one line", for: "a", side: "left" },
      { id: "note1", text: "two\nlines", for: "b", side: "right" },
      { id: "N1", text: "free" }
    ])
  })

  it("reads 1,903 transitions in linear time (today's reader took 45.5 s)", () => {
    const chain = (n: number) =>
      Array.join([
        "stateDiagram-v2",
        "  [*] --> S0",
        ...globalThis.Array.from({ length: n - 1 }, (_, i) => `  S${i} --> S${i + 1}`)
      ], "\n")
    const t0 = performance.now()
    expect(read(chain(1903), { maxParts: 10_000 }).transitions).toHaveLength(1903)
    expect(performance.now() - t0).toBeLessThan(2000)
  })

  it.effect("draws starts, ends, choices, forks and composites, and reports nothing on the docs' examples", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(read(docs[14] ?? ""))
      expect(Array.filter(problems, (p) => p.code !== "lossy")).toEqual([])
      expect(Array.some(scene.marks, (k) => k.id === "states/fork_state")).toBe(true)
      // At 390 px every drawing fits: the three concurrent regions of #16, which stayed side by side and scrolled
      // (today's draws 1,044 px), stack one under another in the stacked form.
      const told = ["lossy", "form-changed", "wrapped", "moved-label", "text-floor", "low-contrast"]
      const found: Array<string> = []
      for (const width of [390, 768, 1440]) {
        for (const [i, text] of docs.entries()) {
          const { problems: ps } = yield* draw(read(text), width)
          found.push(...Array.map(Array.filter(ps, (p) => !told.includes(p.code)), (p) => `#${i}@${width} ${p.code}`))
        }
      }
      expect(found).toEqual([])
      // The authors' text colours under 4.5:1 on their own fills are kept and said, with the part and the ratio.
      const low: Array<string> = []
      for (const [k, text] of docs.entries()) {
        const { problems: ps } = yield* draw(read(text), 390)
        low.push(...Array.flatMap(ps, (p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : [])))
      }
      expect(low).toEqual([
        "#19 states/Crash#label (white) on #f00 in light is 4.00:1, under 4.5:1",
        "#20 states/Crash#label (white) on #f00 in light is 4.00:1, under 4.5:1"
      ])
    }))
})

layer(Testing.TestTextMetrics.layer())("StateDiagram", (it) => {
  it("writes what it reads", () => {
    const text = `stateDiagram-v2
  direction LR
  state "Long label" as L
  L : a detail
  state Busy {
    [*] --> a
    a --> b : go
    --
    c --> [*]
  }
  state f <<fork>>
  L --> Busy
  Busy --> f
  note right of L : a note
  click L href "https://example.org"
  classDef warm fill:#f96
  class L warm
  style f fill:#000`
    const m = read(text)
    const written = write(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
  })

  it.effect("stacks a rank too wide for 390 px in one column, its lines beside it, every word kept", () =>
    Effect.gen(function*() {
      const { scene, problems } = yield* draw(
        read(`stateDiagram-v2
  [*] --> Waiting
  Waiting --> Downloading : fetch
  Downloading --> Verifying : got bytes
  Verifying --> Installing : checked
  Waiting --> Configuring : edit settings
  Waiting --> Uninstalling : remove
  Waiting --> Exporting : export
  Waiting --> Reporting : report`),
        390
      )
      expect(scene.fit.form).toBe("stacked")
      expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(390)
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
      const boxes = Array.filter(scene.marks, (m) => isRect(m) && m.role === "node")
      const middles = Array.map(boxes, (m) => (isRect(m) ? m.x + m.width / 2 : 0))
      expect(Number.ReducerMax.combineAll(middles) - Number.ReducerMin.combineAll(middles)).toBeLessThan(2)
      const right = Number.ReducerMax.combineAll(Array.map(boxes, (m) => (isRect(m) ? m.x + m.width : 0)))
      const xs = Array.flatMap(
        scene.marks,
        (m) =>
          isPath(m) && m.role === "edge"
            ? Array.filter(m.outline.contours[0]?.points ?? [], (_, i) => i % 2 === 0)
            : []
      )
      expect(Number.ReducerMax.combineAll(xs)).toBeGreaterThan(right)
      const drawn = Array.flatMap(
        scene.marks,
        (m) => (isText(m) ? String.split(Array.join(m.lines, " "), /\s+/) : [])
      )
      for (
        const word of String.split(
          "Waiting Downloading Verifying Installing Configuring Uninstalling Exporting Reporting fetch got bytes checked edit settings remove export report",
          " "
        )
      ) expect(drawn).toContain(word)
    }))

  it.effect("narrow fits 390 at full size where its parts can: motion-scroll-score's TCP states draw under 390, scale 1", () =>
    Effect.gen(function*() {
      // motion-scroll-score's and state-tcp-connection's model: at 12 px side padding its narrow form drew 414 px wide,
      // scaled 0.94 (lane fixes-e). With narrow's 6 px side padding it fits 390 at scale 1 without tightening.
      const model = read(`stateDiagram-v2
  CLOSED
  LISTEN
  state "SYN-SENT" as SYN_SENT
  state "SYN-RECEIVED" as SYN_RCVD
  state "ESTABLISHED" as ESTAB
  state "FIN-WAIT-1" as FIN_WAIT_1
  state "FIN-WAIT-2" as FIN_WAIT_2
  state "CLOSE-WAIT" as CLOSE_WAIT
  CLOSING
  state "LAST-ACK" as LAST_ACK
  state "TIME-WAIT" as TIME_WAIT
  CLOSED --> LISTEN : passive OPEN / create TCB
  CLOSED --> SYN_SENT : active OPEN / create TCB, snd SYN
  LISTEN --> CLOSED : CLOSE / delete TCB
  LISTEN --> SYN_RCVD : rcv SYN / snd SYN,ACK
  LISTEN --> SYN_SENT : SEND / snd SYN
  SYN_RCVD --> LISTEN : rcv RST (note 1)
  SYN_SENT --> SYN_RCVD : rcv SYN / snd SYN,ACK
  SYN_SENT --> CLOSED : CLOSE / delete TCB
  SYN_RCVD --> ESTAB : rcv ACK of SYN
  SYN_SENT --> ESTAB : rcv SYN,ACK / snd ACK
  SYN_RCVD --> FIN_WAIT_1 : CLOSE / snd FIN
  ESTAB --> FIN_WAIT_1 : CLOSE / snd FIN
  ESTAB --> CLOSE_WAIT : rcv FIN / snd ACK
  FIN_WAIT_1 --> FIN_WAIT_2 : rcv ACK of FIN
  FIN_WAIT_1 --> CLOSING : rcv FIN / snd ACK
  CLOSE_WAIT --> LAST_ACK : CLOSE / snd FIN
  FIN_WAIT_2 --> TIME_WAIT : rcv FIN / snd ACK
  CLOSING --> TIME_WAIT : rcv ACK of FIN
  LAST_ACK --> CLOSED : rcv ACK of FIN
  TIME_WAIT --> CLOSED : Timeout=2MSL / delete TCB`)
      const { problems, scene } = yield* draw(model, 390)
      expect([scene.fit.form, scene.fit.scale]).toEqual(["narrow", 1])
      expect(scene.width).toBeLessThanOrEqual(390)
      expect(Array.filter(problems, (p) => p.severity !== "info")).toEqual([])
    }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)))

  it("writes a state of nothing but its id as the id, which Mermaid does not run into the line after it", () => {
    const text = "stateDiagram-v2\n" +
      "  Submitted\n" +
      "  state Review {\n" +
      "    A\n" +
      "    B\n" +
      "    A --> B\n" +
      "  }\n" +
      "  Submitted --> Review\n"
    expect(write(read(text)).text).toBe(text)
  })

  it("indents every styling line alike", () => {
    const text = "stateDiagram-v2\n" +
      "  A\n" +
      "  B\n" +
      "  class A x\n" +
      "  class B y\n" +
      "  classDef x fill:red\n" +
      "  classDef y fill:blue\n" +
      "  classDef z fill:green\n"
    expect(write(read(text)).text).toBe(text)
  })

  it("leaves an empty label out, and says Mermaid reads no empty note", () => {
    const { problems, text } = write({
      states: [{ id: "A", label: "" }],
      transitions: [],
      notes: [{ id: "note0", for: "A", side: "right", text: "" }]
    })
    expect(text).toBe("stateDiagram-v2\n  note right of A :\n  A\n")
    expect(Array.map(problems, (p) => [p.severity, p.message])).toEqual([
      ["error", "Mermaid reads no note with no text, as A's is"],
      ["info", "/states/A/label is not kept"]
    ])
  })
})
