/**
 * s2's Grammar tests, ported onto a grammar of their own: sequence-style steps, so blocks nest, dividers split them
 * (`else`, `and`, `option`) and printing nests them back. The cases are s2's (test/sequence-mermaid.test.ts).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Grammar from "effect-diagram/Grammar"

interface Step {
  readonly type: string
  readonly id?: string
  readonly label?: string
  readonly over?: true
  readonly from?: string
  readonly arrow?: string
  readonly to?: string
  readonly text?: string
  readonly in?: string
}
interface Steps {
  readonly steps: ReadonlyArray<Step>
}
type P = Grammar.Pattern<Steps>
type Row = Grammar.Row<Steps>

const word = (...of: Array<string>): Grammar.Slot => ({ _tag: "Word", of })
const REST: Grammar.Slot = { _tag: "Rest" }
const push = (m: Steps, step: Step): Steps => ({ steps: [...m.steps, step] })
const label = (v: unknown) => (typeof v === "string" && v !== "" ? { label: v } : {})
/** The id of the block around a line; a block's own open line sees itself last, so it looks one further out. */
const within = (cx: Grammar.Context<Steps>, own: boolean) => {
  const id = cx.blocks.at(own ? -2 : -1)?.state["id"]
  return typeof id === "string" ? { in: id } : {}
}

const header: P = { pattern: "{kw}", slots: { kw: word("steps") }, read: (m) => m }
const message: P = {
  pattern: "{from:Id}{arrow}{to:Id}: {text:Rest}",
  slots: { arrow: word("->>", "-x") },
  read: (m, v, cx) =>
    push(m, {
      type: "message",
      from: String(v["from"]),
      arrow: String(v["arrow"]),
      to: String(v["to"]),
      text: String(v["text"]),
      ...within(cx, false)
    })
}
const blockLine: P = {
  pattern: "{kind}{label}",
  slots: { kind: word("loop", "alt", "opt", "par", "par_over", "critical", "break"), label: REST },
  read: (m, v, cx) => {
    const kind = String(v["kind"])
    const type = kind === "par_over" ? "par" : kind
    const id = `${type}${m.steps.filter((s) => s.type === type).length + 1}`
    const own = cx.blocks.at(-1)
    if (own !== undefined) own.state["id"] = id
    return push(m, {
      type,
      id,
      ...label(v["label"]),
      ...(kind === "par_over" ? { over: true } : {}),
      ...within(cx, true)
    })
  }
}
const branch: P = {
  pattern: "{kind}{label}",
  slots: { kind: word("else", "and", "option"), label: REST },
  read: (m, v, cx) => push(m, { type: String(v["kind"]), ...label(v["label"]), ...within(cx, false) })
}
const DIVIDERS = ["else", "and", "option"]

/** The steps in order, each block's body and each divider's part as children, under the header. */
const rows = (m: Steps): Array<Row> => {
  const top: Array<Row> = []
  const body = new Map<string, Array<Row>>()
  const part = new Map<string, Array<Row>>()
  for (const s of m.steps) {
    const into = (s.in === undefined ? undefined : part.get(s.in)) ?? top
    const children: Array<Row> = []
    const values = { kind: s.over === true ? "par_over" : s.type, label: s.label === undefined ? "" : ` ${s.label}` }
    if (s.type === "message") into.push({ pattern: message, values: { ...s } })
    else if (DIVIDERS.includes(s.type)) {
      ;(s.in === undefined ? top : body.get(s.in) ?? top).push({ pattern: branch, values, children })
      if (s.in !== undefined) part.set(s.in, children)
    } else {
      into.push({ pattern: blockLine, values, children })
      if (s.id !== undefined) [body, part].forEach((map) => map.set(s.id ?? "", children))
    }
  }
  return [{ pattern: header, values: { kw: "steps" }, children: top }]
}

const steps = Grammar.make<Steps>({
  keyword: "steps",
  empty: () => ({ steps: [] }),
  patterns: [header, message],
  blocks: [{ open: blockLine, close: "end", dividers: [branch] }],
  rows
})
const read = Grammar.read(steps)
const print = (m: Steps) => Grammar.print(steps)(m).text

describe("Grammar", () => {
  it("reads blocks with the stack of open blocks, branches split them, and prints them nested", () => {
    const text =
      "steps\n  alt ok\n    A->>B: yes\n    loop each\n      B->>B: work\n    end\n  else not ok\n    A-xB: no\n  end\n  par_over both\n    A->>B: one\n  and\n    B->>A: two\n  end\n  critical db\n    A->>B: connect\n  option timeout\n    A->>A: log\n  end\n  break gone\n    A->>B: bye\n  end\n  opt maybe\n  end"
    const { model, problems } = read(text)
    expect(problems).toEqual([])
    expect(model.steps.map((s) => [s.type, s.id, s.in])).toEqual([
      ["alt", "alt1", undefined],
      ["message", undefined, "alt1"],
      ["loop", "loop1", "alt1"],
      ["message", undefined, "loop1"],
      ["else", undefined, "alt1"],
      ["message", undefined, "alt1"],
      ["par", "par1", undefined],
      ["message", undefined, "par1"],
      ["and", undefined, "par1"],
      ["message", undefined, "par1"],
      ["critical", "critical1", undefined],
      ["message", undefined, "critical1"],
      ["option", undefined, "critical1"],
      ["message", undefined, "critical1"],
      ["break", "break1", undefined],
      ["message", undefined, "break1"],
      ["opt", "opt1", undefined]
    ])
    expect(model.steps[6]).toEqual({ type: "par", id: "par1", label: "both", over: true })
    expect(print(model)).toBe(text)
    expect(read(print(model)).model).toEqual(model)
  })

  it("matches whole words only: opt is not option, alt is not alternative", () => {
    const { model, problems } = read("steps\n  critical x\n  option y\n  end\n  alternative z")
    expect(model.steps.map((s) => s.type)).toEqual(["critical", "option"])
    expect(problems.map((p) => p.message)).toEqual(["line 5: does not read: alternative z"])
  })

  it("reports lines it cannot read with their span: unreadable, unclosed, a stray end, a branch outside its block", () => {
    const at = (text: string) => read(text).problems.map((p) => [p.code, p.message, p.span])
    expect(at("steps\n  A->>B: ok\n  A=>B: no")).toEqual([
      ["syntax", "line 3: does not read: A=>B: no", { line: 3, column: 3, endLine: 3, endColumn: 11 }]
    ])
    expect(at("steps\n  loop x\n    A->>B: hi")).toEqual([
      ["syntax", "the block opened on line 2 has no end", { line: 2, column: 1, endLine: 2, endColumn: 1 }]
    ])
    expect(at("steps\n  end")[0]?.[1]).toBe("line 2: end closes no block")
    expect(at("steps\n  else y")[0]?.[1]).toBe("line 2: else is outside the block that takes it")
    expect(read("steps\n  loop x\n  else y\n  end").model.steps.map((s) => [s.type, s.in])).toEqual([
      ["loop", undefined],
      ["else", "loop1"]
    ])
  })

  it("takes a grammar's own lines and case: ; ends a statement, # starts a comment, keywords in any case", () => {
    const semis = (text: string): Array<Grammar.Line> =>
      text.split("\n").flatMap((raw, i) => {
        let column = 1
        return raw.replace(/#.*$/, "").split(";").map((piece) => {
          const line = { line: i + 1, column, endLine: i + 1, text: piece }
          column += piece.length + 1
          return line
        })
      })
    const lexed = Grammar.make({ ...steps, lines: semis, ignoreCase: true })
    const { model, problems } = Grammar.read(lexed)(
      "STEPS\n  A->>B: one; B->>A: two # not this\n  ALT x; A-xB: no;\n  END"
    )
    expect(problems).toEqual([])
    expect(model.steps).toEqual([
      { type: "message", from: "A", arrow: "->>", to: "B", text: "one" },
      { type: "message", from: "B", arrow: "->>", to: "A", text: "two" },
      { type: "alt", id: "alt1", label: "x" },
      { type: "message", from: "A", arrow: "-x", to: "B", text: "no", in: "alt1" }
    ])
    expect(Grammar.read(lexed)("steps\n  A->>B: one; B=>A: two").problems.map((p) => p.span)).toEqual([
      { line: 2, column: 15, endLine: 2, endColumn: 24 }
    ])
  })

  it("reads typed slots: quoted labels with escapes, numbers, dates, and rich statements from a Rest slot", () => {
    interface Rows {
      readonly rows: ReadonlyArray<Readonly<Record<string, unknown>>>
    }
    const g = Grammar.make<Rows>({
      keyword: "rows",
      empty: () => ({ rows: [] }),
      patterns: [
        { pattern: "rows", slots: {}, read: (m) => m },
        {
          pattern: "task {name:Label} {start:Date} {days:Number}",
          slots: {},
          read: (m, v) => ({ rows: [...m.rows, { ...v }] })
        },
        {
          pattern: "on {when:Date} {name:Id}",
          slots: { when: { _tag: "Date", format: "D/M/YYYY" } },
          read: (m, v) => ({ rows: [...m.rows, { ...v }] })
        },
        {
          pattern: "all {list:Rest}",
          slots: {},
          read: (m, v, cx) => {
            const ids = String(v["list"]).split("&").map((s) => s.trim())
            if (ids.some((id) => id === "")) {
              cx.report({ code: "syntax", severity: "error", at: "", message: "an empty name" })
            }
            return { rows: [...m.rows, { ids: ids.filter((id) => id !== "") }] }
          }
        },
        {
          pattern: "throw {x:Rest}",
          slots: {},
          read: () => {
            throw new Error("no such thing")
          }
        }
      ]
    })
    const { model, problems } = Grammar.read(g)(
      "rows\ntask \"Say \\\"hi\\\"\" 2026-12-02 3.5\ntask plain words 2026-01-01 -2\non 2/12/2026 x.y\nall a & b &\nthrow up"
    )
    expect(model.rows).toEqual([
      { name: "Say \"hi\"", start: "2026-12-02", days: 3.5 },
      { name: "plain words", start: "2026-01-01", days: -2 },
      { when: "2/12/2026", name: "x.y" },
      { ids: ["a", "b"] }
    ])
    expect(problems.map((p) => [p.message, p.span?.line])).toEqual([["an empty name", 5], ["line 6: no such thing", 6]])
  })

  it("runs closed when a block closes or is left open, and finish once at the end", () => {
    const closes: Array<number> = []
    const g = Grammar.make<Steps>({
      ...steps,
      blocks: [{
        open: blockLine,
        close: "end",
        dividers: [branch],
        closed: (m, cx) => (closes.push(cx.span.line), m)
      }],
      finish: (m, cx) => push(m, { type: "finished", label: String(cx.blocks.length) })
    })
    const { model } = Grammar.read(g)("steps\n  loop a\n  end\n  loop b\n    A->>B: x")
    expect(closes).toEqual([3, 4])
    expect(model.steps.at(-1)).toEqual({ type: "finished", label: "0" })
  })

  it("prints each pattern's lines in table order when the grammar has no rows, with what they report", () => {
    const g = Grammar.make<Steps>({
      keyword: "steps",
      empty: () => ({ steps: [] }),
      patterns: [
        { ...header, print: () => [{ kw: "steps" }] },
        {
          ...message,
          print: (m, report) => {
            report({ code: "lossy", severity: "info", at: "", message: "no labels" })
            return m.steps.map((s) => ({ ...s }))
          }
        }
      ],
      blocks: [{ open: { ...blockLine, print: () => [{ kind: "loop", label: " again" }] }, close: "end" }]
    })
    const out = Grammar.print(g)({ steps: [{ type: "message", from: "a", arrow: "->>", to: "b", text: "hi" }] })
    expect(out.text).toBe("steps\na->>b: hi\nloop again\nend")
    expect(out.problems.map((p) => p.code)).toEqual(["lossy"])
  })
})
