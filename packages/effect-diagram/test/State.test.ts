import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Model as StateModel, StateDiagram } from "effect-diagram/types/state"
import type { Model_ as Model } from "effect-diagram/types/state"
import { mermaid } from "effect-diagram/types/state/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import docs from "./corpus/state-docs.json" with { type: "json" }

const isModel = Schema.is(StateModel)
const read = (text: string, budget?: { readonly maxParts: number }): Model => {
  const r = Mermaid.read([mermaid])(text, { budget })
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  if (!isModel(r.success.model)) throw new Error("reads to a model the type refuses")
  return r.success.model
}
const draw = (model: Model, width = 1440) =>
  Effect.runSync(Diagram.draw(StateDiagram)(model, { width }).pipe(Effect.provide(Testing.fixedText())))

describe("StateDiagram", () => {
  it.effect("passes every law", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(StateDiagram)
      expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's 22 examples", () =>
    Effect.gen(function*() {
      const result = yield* Testing.corpus(mermaid, docs.map((text, i) => ({ name: `state #${i}`, text })))
      expect(result).toEqual({ law: "corpus", ok: true, held: 22, total: 22 })
    }))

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
    const regions = m.states.filter((s) => s.kind === "region").map((s) => [s.id, s.parent])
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
      ["stateDiagram-v2", "  [*] --> S0", ...Array.from({ length: n - 1 }, (_, i) => `  S${i} --> S${i + 1}`)].join(
        "\n"
      )
    const t0 = performance.now()
    expect(read(chain(1903), { maxParts: 10_000 }).transitions).toHaveLength(1903)
    expect(performance.now() - t0).toBeLessThan(2000)
  })

  it("draws starts, ends, choices, forks and composites, and reports nothing on the docs' examples", () => {
    const { scene, problems } = draw(read(docs[14] ?? ""))
    expect(problems.filter((p) => p.code !== "lossy")).toEqual([])
    expect(scene.marks.some((k) => k.id === "states/fork_state")).toBe(true)
    // At 390 px every drawing fits: the three concurrent regions of #16, which stayed side by side and scrolled
    // (today's draws 1,044 px), stack one under another in the stacked form.
    const told = ["lossy", "form-changed", "wrapped", "moved-label", "text-floor", "low-contrast"]
    const found = [390, 768, 1440].flatMap((width) =>
      docs.flatMap((text, i) =>
        draw(read(text), width).problems.filter((p) => !told.includes(p.code)).map((p) => `#${i}@${width} ${p.code}`)
      )
    )
    expect(found).toEqual([])
    // The authors' text colours under 4.5:1 on their own fills are kept and said, with the part and the ratio.
    const low = docs.flatMap((text, k) =>
      draw(read(text), 390).problems.flatMap((p) => (p.code === "low-contrast" ? [`#${k} ${p.message}`] : []))
    )
    expect(low).toEqual([
      "#19 states/Crash#label (white) on #f00 in light is 4.00:1, under 4.5:1",
      "#20 states/Crash#label (white) on #f00 in light is 4.00:1, under 4.5:1"
    ])
  })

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
    const written = Mermaid.write(mermaid)(m)
    expect(written.problems).toEqual([])
    expect(read(written.text)).toEqual(m)
  })

  it("stacks a rank too wide for 390 px in one column, its lines beside it, every word kept", () => {
    const { scene, problems } = draw(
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
    expect(problems.filter((p) => p.severity !== "info")).toEqual([])
    const boxes = scene.marks.filter((m) => m._tag === "Rect" && m.role === "node")
    const middles = boxes.map((m) => (m._tag === "Rect" ? m.x + m.width / 2 : 0))
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(2)
    const right = Math.max(...boxes.map((m) => (m._tag === "Rect" ? m.x + m.width : 0)))
    const xs = scene.marks.flatMap((m) =>
      m._tag === "Path" && m.role === "edge" ? m.outline.points.filter((_, i) => i % 2 === 0) : []
    )
    expect(Math.max(...xs)).toBeGreaterThan(right)
    const drawn = scene.marks.flatMap((m) => (m._tag === "Text" ? m.lines.join(" ").split(/\s+/) : []))
    for (
      const word
        of "Waiting Downloading Verifying Installing Configuring Uninstalling Exporting Reporting fetch got bytes checked edit settings remove export report"
          .split(" ")
    ) expect(drawn).toContain(word)
  })

  it("narrow fits 390 at full size where its parts can: motion-scroll-score's TCP states draw under 390, scale 1", () => {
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
    const drawn = Diagram.draw(StateDiagram)(model, { width: 390 })
    const { problems, scene } = Effect.runSync(Effect.provideService(drawn, Text.TextMetrics, Text.metricsBuiltin))
    expect([scene.fit.form, scene.fit.scale]).toEqual(["narrow", 1])
    expect(scene.width).toBeLessThanOrEqual(390)
    expect(problems.filter((p) => p.severity !== "info")).toEqual([])
  })
})
