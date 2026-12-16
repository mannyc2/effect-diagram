/**
 * Grammar v2 tests: nested blocks, dividers vs scoped `body`, line-1 `header` precedence, typed mutable state
 * `init`/`finish`, zero-throw `cx.fail`, `cx.track`, escaped quotes & `%%` inside quotes, declarative `front`,
 * direct indented `Writer`, and legacy `pattern.print`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Grammar from "effect-diagram/Grammar"
import * as Array from "effect/Array"
import * as String from "effect/String"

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
/** An open block's scope: the step it opened. */
type Scope = { readonly id: string }
type P = Grammar.Pattern<Steps, Scope>

const word = (...of: Array<string>): Grammar.Slot => ({ _tag: "Word", of })
const REST: Grammar.Slot = { _tag: "Rest" }
const push = (m: Steps, step: Step): Steps => ({ steps: [...m.steps, step] })
const label = (v: unknown) => (typeof v === "string" && v !== "" ? { label: v } : {})
const within = (cx: Grammar.Context<Steps, Scope>, own: boolean) => {
  const id = cx.enclosing("id", own ? 1 : 0)
  return id === undefined ? {} : { in: id }
}

const header: P = { pattern: "{kw}", slots: { kw: word("steps") }, read: () => {} }
const message: P = {
  pattern: "{from:Id}{arrow}{to:Id}: {text:Rest}",
  slots: { arrow: word("->>", "-x") },
  read: (m, v, cx) =>
    push(m, {
      type: "message",
      from: globalThis.String(v["from"]),
      arrow: globalThis.String(v["arrow"]),
      to: globalThis.String(v["to"]),
      text: globalThis.String(v["text"]),
      ...within(cx, false)
    })
}
const blockLine: P = {
  pattern: "{kind}{label}",
  slots: { kind: word("loop", "alt", "opt", "par", "par_over", "critical", "break"), label: REST },
  read: (m, v, cx) => {
    const kind = globalThis.String(v["kind"])
    const type = kind === "par_over" ? "par" : kind
    const id = `${type}${Array.filter(m.steps, (s) => s.type === type).length + 1}`
    cx.scope.id = id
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
  read: (m, v, cx) => push(m, { type: globalThis.String(v["kind"]), ...label(v["label"]), ...within(cx, false) })
}
const DIVIDERS = ["else", "and", "option"]

type Node =
  | { readonly k: "line"; readonly text: string }
  | { readonly k: "div"; readonly text: string }
  | { readonly k: "block"; readonly open: string; readonly items: Array<Node> }

const flush = (nodes: ReadonlyArray<Node>, w: Grammar.Writer): void => {
  for (const n of nodes) {
    if (n.k === "line") w.line(n.text)
    else if (n.k === "div") w.divider(n.text)
    else w.block(n.open, () => flush(n.items, w), "end")
  }
}

const write = (m: Steps, w: Grammar.Writer): void =>
  w.block("steps", () => {
    const top: Array<Node> = []
    const byId = new Map<string, Array<Node>>()
    for (const s of m.steps) {
      const into = (s.in === undefined ? undefined : byId.get(s.in)) ?? top
      const head = `${s.over === true ? "par_over" : s.type}${s.label === undefined ? "" : ` ${s.label}`}`
      if (s.type === "message") into.push({ k: "line", text: `${s.from}${s.arrow}${s.to}: ${s.text}` })
      else if (DIVIDERS.includes(s.type)) into.push({ k: "div", text: head })
      else {
        const items: Array<Node> = []
        into.push({ k: "block", open: head, items })
        if (s.id !== undefined) byId.set(s.id, items)
      }
    }
    flush(top, w)
  })

const stepsSpec: Grammar.ModelSpec<Steps, Scope> = {
  keyword: "steps",
  empty: () => ({ steps: [] }),
  header,
  patterns: [message],
  blocks: [{ open: blockLine, close: "end", dividers: [branch] }],
  write
}
const steps = Grammar.make(stepsSpec)
const read = Grammar.read(steps)
const print = (m: Steps) => Grammar.print(steps)(m).text

describe("Grammar", () => {
  it("reads blocks with the stack of open blocks, branches split them, and prints them nested", () => {
    const text =
      "steps\n  alt ok\n    A->>B: yes\n    loop each\n      B->>B: work\n    end\n  else not ok\n    A-xB: no\n  end\n  par_over both\n    A->>B: one\n  and\n    B->>A: two\n  end\n  critical db\n    A->>B: connect\n  option timeout\n    A->>A: log\n  end\n  break gone\n    A->>B: bye\n  end\n  opt maybe\n  end"
    const { model, problems } = read(text)
    expect(problems).toEqual([])
    expect(Array.map(model.steps, (s) => [s.type, s.id, s.in])).toEqual([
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
    expect(Array.map(model.steps, (s) => s.type)).toEqual(["critical", "option"])
    expect(Array.map(problems, (p) => p.message)).toEqual(["line 5: does not read: alternative z"])
  })

  it("reports lines it cannot read with their span: unreadable, unclosed, a stray end, a branch outside its block", () => {
    const at = (text: string) => Array.map(read(text).problems, (p) => [p.code, p.message, p.span])
    expect(at("steps\n  A->>B: ok\n  A=>B: no")).toEqual([
      ["syntax", "line 3: does not read: A=>B: no", { line: 3, column: 3, endLine: 3, endColumn: 11 }]
    ])
    expect(at("steps\n  loop x\n    A->>B: hi")).toEqual([
      ["syntax", "the block opened on line 2 has no end", { line: 2, column: 1, endLine: 2, endColumn: 1 }]
    ])
    expect(at("steps\n  end")[0]?.[1]).toBe("line 2: end closes no block")
    expect(at("steps\n  else y")[0]?.[1]).toBe("line 2: else is outside the block that takes it")
    expect(Array.map(read("steps\n  loop x\n  else y\n  end").model.steps, (s) => [s.type, s.in])).toEqual([
      ["loop", undefined],
      ["else", "loop1"]
    ])
  })

  it("takes a grammar's own lines and case: ; ends a statement, # starts a comment, keywords in any case", () => {
    const semis = (text: string): Array<Grammar.Line> =>
      Array.flatMap(String.split(text, "\n"), (raw, i) => {
        let column = 1
        return Array.map(String.split(String.replace(raw, /#.*$/, ""), ";"), (piece) => {
          const line = { line: i + 1, column, endLine: i + 1, text: piece }
          column += piece.length + 1
          return line
        })
      })
    const lexed = Grammar.make({ ...stepsSpec, lines: semis, ignoreCase: true })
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
    expect(Array.map(Grammar.read(lexed)("steps\n  A->>B: one; B=>A: two").problems, (p) => p.span)).toEqual([
      { line: 2, column: 15, endLine: 2, endColumn: 24 }
    ])
  })

  it("reads typed slots (incl. Date format) and reports zero-throw errors via cx.fail", () => {
    interface Rows {
      readonly rows: ReadonlyArray<Readonly<Record<string, unknown>>>
    }
    const g = Grammar.make<Rows>({
      keyword: "rows",
      empty: () => ({ rows: [] }),
      header: { pattern: "rows", read: () => {} },
      patterns: [
        { pattern: "task {name:Label} {start:Date} {days:Number}", read: (m, v) => ({ rows: [...m.rows, { ...v }] }) },
        {
          pattern: "on {when:Date} {name:Id}",
          slots: { when: { _tag: "Date", format: "D/M/YYYY" } },
          read: (m, v) => ({ rows: [...m.rows, { ...v }] })
        },
        {
          pattern: "all {list:Rest}",
          read: (m, v, cx) => {
            const ids = Array.map(String.split(globalThis.String(v["list"]), "&"), (s) => String.trim(s))
            if (Array.some(ids, (id) => id === "")) {
              cx.report({ code: "syntax", severity: "error", at: "", message: "an empty name" })
            }
            return { rows: [...m.rows, { ids: Array.filter(ids, (id) => id !== "") }] }
          }
        },
        { pattern: "bad {x:Rest}", read: (_, __, cx) => cx.fail("no such thing") }
      ]
    })
    const { model, problems } = Grammar.read(g)(
      "rows\ntask \"Say \\\"hi\\\"\" 2026-12-02 3.5\ntask plain words 2026-01-01 -2\non 2/12/2026 x.y\nall a & b &\nbad up"
    )
    expect(model.rows).toEqual([
      { name: "Say \"hi\"", start: "2026-12-02", days: 3.5 },
      { name: "plain words", start: "2026-01-01", days: -2 },
      { when: "2/12/2026", name: "x.y" },
      { ids: ["a", "b"] }
    ])
    expect(Array.map(problems, (p) => [p.message, p.span?.line])).toEqual([["an empty name", 5], [
      "line 6: no such thing",
      6
    ]])
  })
})

describe("Grammar", () => {
  it("handles escaped quotes and %% inside quoted strings without merging lines (#4)", () => {
    interface Items {
      readonly items: ReadonlyArray<string>
    }
    const g = Grammar.make<Items>({
      keyword: "items",
      empty: () => ({ items: [] }),
      header: { pattern: "items", read: () => {} },
      patterns: [{ pattern: "item {s:Label}", read: (m, v) => ({ items: [...m.items, globalThis.String(v["s"])] }) }]
    })
    const { model, problems } = Grammar.read(g)(
      "items\nitem \"say \\\"hi\\\"\"\nitem \"100%% ok\"\nitem \"path\\\\\"\nitem \"multi\nline\""
    )
    expect(problems).toEqual([])
    expect(model.items).toEqual(["say \"hi\"", "100%% ok", "path\\", "multi\nline"])
  })

  it("supports typed mutable state S, Block.body scoping, and line-1 header precedence over blocks", () => {
    interface Doc {
      readonly notes: ReadonlyArray<string>
      readonly nested: number
    }
    interface State {
      readonly notes: Array<string>
      nested: number
    }
    const g = Grammar.make<Doc, State>({
      keyword: "box",
      init: () => ({ notes: [], nested: 0 }),
      header: { pattern: "box", read: () => {} },
      patterns: [],
      blocks: [
        {
          open: {
            pattern: "box",
            read: (s) => {
              s.nested++
            }
          },
          close: "end"
        },
        {
          open: { pattern: "note", read: () => {} },
          close: "end note",
          body: [{ pattern: "{t:Rest}", read: (s, v) => void s.notes.push(globalThis.String(v["t"])) }]
        }
      ],
      finish: (s) => ({ notes: s.notes, nested: s.nested })
    })
    const ok = Grammar.read(g)("box\n  box\n  end\n  note\n    hello\n    world\n  end note")
    expect(ok.problems).toEqual([])
    expect(ok.model).toEqual({ notes: ["hello", "world"], nested: 1 })
    const outside = Grammar.read(g)("box\n  stray")
    expect(Array.map(outside.problems, (p) => p.message)).toEqual(["line 2: does not read: stray"])
  })

  it("runs closed when a block closes or is left open, and finish once at the end", () => {
    const closes: Array<number> = []
    const g = Grammar.make<Steps>({
      ...stepsSpec,
      blocks: [{
        open: blockLine,
        close: "end",
        dividers: [branch],
        closed: (m, cx) => (closes.push(cx.span.line), m)
      }],
      finish: (m, cx) => push(m, { type: "finished", label: globalThis.String(cx.blocks.length) })
    })
    const { model } = Grammar.read(g)("steps\n  loop a\n  end\n  loop b\n    A->>B: x")
    expect(closes).toEqual([3, 4])
    expect(model.steps.at(-1)).toEqual({ type: "finished", label: "0" })
  })

  it("prints each pattern's lines in table order when the grammar has no write, with what they report", () => {
    const g = Grammar.make<Steps>({
      keyword: "steps",
      empty: () => ({ steps: [] }),
      header: { ...header, print: () => [{ kw: "steps" }] },
      patterns: [{
        ...message,
        print: (m, report) => {
          report({ code: "lossy", severity: "info", at: "", message: "no labels" })
          return Array.map(m.steps, (s) => ({ ...s }))
        }
      }],
      blocks: [{ open: { ...blockLine, print: () => [{ kind: "loop", label: " again" }] }, close: "end" }]
    })
    const out = Grammar.print(g)({ steps: [{ type: "message", from: "a", arrow: "->>", to: "b", text: "hi" }] })
    expect(out.text).toBe("steps\na->>b: hi\nloop again\nend")
    expect(Array.map(out.problems, (p) => p.code)).toEqual(["lossy"])
  })
})

describe("Grammar slots and scopes", () => {
  type Row = { readonly values: Grammar.Values }
  type Rows = { readonly rows: ReadonlyArray<Row> }
  const rowsOf = (pattern: string, slots?: Readonly<Record<string, Grammar.Slot>>) =>
    Grammar.make<Rows>({
      keyword: "rows",
      empty: () => ({ rows: [] }),
      header: { pattern: "rows", read: () => {} },
      patterns: [{ pattern, slots, read: (m, values) => ({ rows: [...m.rows, { values }] }) }]
    })
  const valuesOf = (g: Grammar.Grammar<Rows>, line: string) => {
    const out = Grammar.read(g)(`rows\n${line}`)
    expect(out.problems).toEqual([])
    return out.model.rows[0]?.values ?? {}
  }

  it("Quoted: a double-quoted string, its escapes undone as the slot's table says", () => {
    const v = valuesOf(rowsOf("say {q:Quoted} to {who:Id}"), "say \"a \\\"b\\\" c\" to bob")
    expect(v).toEqual({ q: "a \"b\" c", who: "bob" })
    const n = valuesOf(rowsOf("say {q}", { q: { _tag: "Quoted", escapes: { n: "\n" } } }), "say \"a\\nb\"")
    expect(Grammar.text(n, "q")).toBe("a\nb")
  })

  it("Meta: @{ … } as its pairs, quoted values unquoted, '' a quote in single ones", () => {
    const v = valuesOf(rowsOf("{id:Id}{m:Meta}"), "a@{ shape: rect, label: \"x, }y\", note: 'it''s' }")
    expect(Grammar.meta(v, "m")).toEqual({ shape: "rect", label: "x, }y", note: "it's" })
    expect(Grammar.meta(v, "id")).toEqual({})
  })

  it("Shape: the brackets as the shape they name, the longest opening first, and the text inside", () => {
    const of = { box: ["[", "]"], sub: ["[[", "]]"], round: ["(", ")"] } as const
    const g = rowsOf("{id:Id}{s}", { s: { _tag: "Shape", of } })
    expect(Grammar.shaped(valuesOf(g, "a[[x]]"), "s")).toEqual({ shape: "sub", text: "x" })
    expect(Grammar.shaped(valuesOf(g, "a(x y)"), "s")).toEqual({ shape: "round", text: "x y" })
    expect(Grammar.shaped(valuesOf(g, "a[x]"), "id")).toBeUndefined()
  })

  it("List: cut at its separator outside quotes, each piece trimmed; Arrow: a token as what it stands for", () => {
    expect(Grammar.list(valuesOf(rowsOf("x {l:List}"), "x a, \"b, c\" ,d"), "l")).toEqual(["a", "\"b, c\"", "d"])
    expect(Grammar.list(valuesOf(rowsOf("x {l}", { l: { _tag: "List", sep: ";" } }), "x a;b"), "l")).toEqual(["a", "b"])
    const arrows = rowsOf("{a:Id} {arrow} {b:Id}", {
      arrow: { _tag: "Arrow", of: { "-->": "solid", "-.->": "dotted" } }
    })
    expect(Grammar.text(valuesOf(arrows, "a -.-> b"), "arrow")).toBe("dotted")
    expect(Grammar.text(valuesOf(arrows, "a --> b"), "arrow")).toBe("solid")
  })

  it("a slot tag no inline slot has throws where the grammar is made, naming the pattern", () => {
    expect(() => rowsOf("{n:Nmber}")).toThrow(/no inline slot is \{n:Nmber\} in "\{n:Nmber\}"/)
    expect(() => rowsOf("{kw:Word}")).toThrow(/\{kw:Word\}/)
    expect(Grammar.text(valuesOf(rowsOf("{kw:Word}", { kw: { _tag: "Word", of: ["go"] } }), "go"), "kw")).toBe("go")
  })

  it("each open block keeps its own scope; enclosing looks outward past the innermost blocks it skips", () => {
    type Seen = { readonly at: ReadonlyArray<string> }
    type Scope = { readonly name: string; readonly tag: string }
    const seen: Array<string> = []
    const g = Grammar.make<Seen, Seen, Scope>({
      keyword: "nest",
      init: () => ({ at: [] }),
      finish: (s) => s,
      header: { pattern: "nest", read: () => {} },
      patterns: [{
        pattern: "{x:Id}",
        read: (s, v, cx) => ({
          at: [...s.at, `${Grammar.text(v, "x")}:${cx.scope.name ?? "-"}:${cx.enclosing("tag") ?? "-"}`]
        })
      }],
      blocks: [{
        open: {
          pattern: "open {name:Id}",
          read: (_, v, cx) => {
            seen.push(cx.enclosing("name", 1) ?? "-")
            cx.scope.name = Grammar.text(v, "name")
            if (cx.blocks.length === 1) cx.scope.tag = "top"
          }
        },
        close: "end"
      }]
    })
    const { model } = Grammar.read(g)("nest\na\nopen o\nb\nopen i\nc\nend\nd\nend\ne")
    expect(model.at).toEqual(["a:-:-", "b:o:top", "c:i:top", "d:o:top", "e:-:-"])
    expect(seen).toEqual(["-", "o"])
  })
})
