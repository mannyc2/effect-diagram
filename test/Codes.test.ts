/**
 * Mermaid's character codes. Where a character would end a label or start a comment, an author writes its
 * code: `#quot;` for a double quote, `#35;` for a `#`, `#9829;` for a heart. Mermaid draws the character in
 * every type of diagram. This holds each type to that: a small diagram with the three codes in a label, drawn.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { readdirSync } from "node:fs"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart, State, Timeline } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { labelled, wordsOf } from "./labelled.ts"
import { grammarOf, readMermaid, renderMermaid } from "./reading.ts"

const CODES = "#quot;#35;#9829;"
const DRAWN = "\"#♥"

/** The code for a `#`, then the rest of another code. Mermaid reads a code once, so this says `#quot;`. */
const TWICE = "#35;quot#59;"

/** A flowchart of one node. Its Mermaid reader reads a code itself, so a label is given in its model. */
const FLOWCHART = Result.getOrThrow(Mermaid.Flowchart.decode("flowchart LR\n  a[x]"))

/** The runs of each line the drawing of that node shows of the label given. */
const runsOfNode = (label: string) =>
  Flowchart.type.draw({ ...FLOWCHART, nodes: [{ id: "a", label }] }).marks.flatMap((mark) => (mark.words === undefined ? [] : mark.words.lines.map((line) => line.runs)))

/** The words the drawing shows of the label, one line after another. */
const shownOfNode = (label: string): string => runsOfNode(label).map((runs) => runs.map((run) => run.text).join("")).join(" ")

describe("a character code in a label", () => {
  it.each(labelled(CODES))("%s draws the characters", (_, text) => {
    const named = wordsOf(Result.getOrThrow(renderMermaid(text)).picture).filter((words) => words.includes("Name"))
    expect(named.length).toBeGreaterThan(0)
    for (const words of named) expect(words).toContain(`Name ${DRAWN}`)
  })

  it.each(labelled(TWICE))("%s reads a code once", (_, text) => {
    const named = wordsOf(Result.getOrThrow(renderMermaid(text)).picture).filter((words) => words.includes("Name"))
    expect(named.length).toBeGreaterThan(0)
    for (const words of named) expect(words).toContain("Name #quot;")
  })

  // Each label below is a flowchart node's, as its drawing shows it.
  it("is read whichever way it is written: by number, by name, and as HTML writes it", () => {
    expect(shownOfNode("#35; &#35; &#x23; #quot; &quot; #amp; &amp; #hearts; &hellip;")).toBe("# # # \" \" & & ♥ …")
  })

  it("is left as written where it names no character", () => {
    const written = "#1 in sales; #nosuch; &nosuch; #0; #1114112; #x23; AT&T; a colour, #fff;"
    expect(shownOfNode(written)).toBe(written)
  })

  it("gives a character that isn't read again as markup", () => {
    expect(runsOfNode("#42;#42;not bold#42;#42; #60;b#62;")).toEqual([[{ text: "**not bold** <b>" }]])
  })

  it("is read in a label taken as plain text too", () => {
    // A timeline's period is such a label, given in its model, as its drawing shows it.
    const timeline = Result.getOrThrow(Mermaid.Timeline.decode("timeline\n  2020"))
    const label = `Name ${CODES}<br>**next**`
    const picture = Timeline.type.draw({ ...timeline, groups: timeline.groups.map((group) => ({ ...group, periods: group.periods.map((period) => ({ ...period, label })) })) })
    const lines = picture.marks.flatMap((mark) => (mark.words === undefined ? [] : [mark.words.lines.map((line) => line.runs.map((run) => run.text).join(""))]))
    expect(lines).toEqual([[`Name ${DRAWN}`, "**next**"]])
  })
})

/** Pieces that make and break codes, so that a text of a few of them often holds one, or half of one. */
const Piece = Schema.Literals(["#", "&", ";", "\"", ":", " ", "x", "1", "35", "quot", "amp", "#x23", "é"])

describe("a character written as its code", () => {
  it("is each character the place can't hold, and a # or & that would start a code", () => {
    // A composite state's name between quotes can't hold a quote, and a note can't hold a `;` or a `:`. Each is given
    // as a model holds the words its drawing shows: what would read as a code is written as one.
    const { decode, encode } = Mermaid.State
    if (encode === undefined) throw new Error("no writer for a state diagram")
    const read = Result.getOrThrow(decode("stateDiagram-v2\n  state \"x\" as A {\n    b\n  }\n  note right of A : y\n"))
    const note = { position: "right" as const, text: "say \"hi\"; then #35;quot; & #38;amp; #1" }
    const text = Result.getOrThrow(encode({ ...read, states: read.states.map((state) => (state.id === "A" ? { ...state, label: "say \"hi\"", note } : state)) }))
    expect(text).toContain("state \"say #quot;hi#quot;\" as A {")
    expect(text).toContain("note right of A : say \"hi\"#59; then #35;quot#59; & #38;amp#59; #1")
  })

  it("reads back a label holding two colons or three, or one at its end, as it was", () => {
    // State's grammar reads a colon after a state or a transition only before another character, which isn't a colon.
    const { decode, encode } = Mermaid.State
    if (encode === undefined) throw new Error("no writer for a state diagram")
    for (const text of ["x::y", "x:::y", "say ::: then :: done", "x:", "x::"]) {
      const model = {
        ...STATES,
        states: STATES.states.map((state) => (state.id === "A" ? { ...state, label: text } : state)),
        transitions: STATES.transitions.map((transition) => ({ ...transition, label: text }))
      }
      const written = Result.getOrThrow(encode(model))
      const back = Result.getOrThrow(decode(written))
      expect([back.states.find((state) => state.id === "A")?.label, back.transitions[0]?.label], written).toEqual([text, text])
    }
  })

  it.prop("reads back as the words it was, in each place a writer puts it", { pieces: Schema.Array(Piece) }, ({ pieces }) => {
    // A composite's name is between quotes, a state's description and a transition's label run to the end of the
    // line, and a note on one line ends at a second colon. Each is the same text of pieces, after a word so that
    // it says something, written by State's writer, read back by its reader and drawn.
    const { decode, encode } = Mermaid.State
    if (encode === undefined) throw new Error("no writer for a state diagram")
    const text = `x${pieces.join("")}`
    const model = {
      ...STATES,
      states: STATES.states.map((state) => (state.id === "C" || state.id === "A" ? { ...state, label: text } : state.id === "B" ? { ...state, note: { position: "right" as const, text } } : state)),
      transitions: STATES.transitions.map((transition) => ({ ...transition, label: text }))
    }
    const written = Result.getOrThrow(encode(model))
    expect(wordsOfStates(Result.getOrThrow(decode(written))), written).toEqual(wordsOfStates(model))
  }, { arbitrary: { runs: 500 } })
})

/** A state diagram with a composite state, a state with a description, a transition with a label and a note. */
const STATES = Result.getOrThrow(Mermaid.State.decode("stateDiagram-v2\n  state \"c\" as C {\n    i\n  }\n  A : a\n  A --> B : t\n  note right of B : n\n"))

/** The words each mark of a state diagram's drawing shows, by the mark's id. */
const wordsOfStates = (model: State.Model): Readonly<Record<string, string>> =>
  Object.fromEntries(State.type.draw(model).marks.flatMap((mark) => (mark.words === undefined ? [] : [[mark.id, mark.words.lines.map((line) => line.runs.map((run) => run.text).join("")).join("\n")]])))

/** Every text a value holds, with where it is: a model's labels and ids, and its keys. */
const textsOf = (value: unknown, path = ""): ReadonlyArray<readonly [path: string, text: string]> =>
  typeof value === "string"
    ? [[path, value]]
    : Array.isArray(value)
    ? value.flatMap((item, index) => textsOf(item, `${path}.${index}`))
    : typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, item]) => [[`${path}.(key)`, key] as const, ...textsOf(item, `${path}.${key}`)])
    : []

const ENDING = "-docs.json"

describe("a code where a reader doesn't read it", () => {
  /**
   * Mermaid hides each code behind characters of its own before it parses, and six readers do as it does. What
   * they read as a label they turn into the character. What they don't, an id or a class's name, has to come
   * out as the author wrote it. So each documented example is read again with a code added to one of its
   * texts, wherever the author wrote that text, for every text its model holds.
   */
  const names = readdirSync(new URL("./corpus/", import.meta.url)).filter((name) => name.endsWith(ENDING)).map((name) => name.slice(0, -ENDING.length))

  it.each(names)("%s keeps no hidden code in a model", (name) => {
    const held = new Set<string>()
    for (const example of corpus(name)) {
      const [entry] = readMermaid(example).entries
      if (entry === undefined) continue
      const reader = grammarOf(entry.type.name)
      const { model } = entry
      for (const text of new Set(textsOf(model).map(([, text]) => text).filter((text) => text.length > 1))) {
        const again = Result.getOrUndefined(reader.decode(example.split(text).join(`${text}#35;x`)))
        for (const [path, now] of textsOf(again)) if (/ﬂ°|¶ß/.test(now)) held.add(`${path.replace(/\.\d+/g, "")}: ${now}`)
      }
    }
    expect([...held]).toEqual([])
  })
})

/**
 * Texts the documented examples don't have: a colour after a blank, one with no colon, one on a line after the
 * keyword's, a line that ends at a carriage return or at a line or paragraph separator, a keyword inside a word,
 * a semicolon before the colour, two semicolons, two styled lines, a code after a style, a code that a code
 * starts, and a number with a sign.
 */
const HIDDEN = [
  "flowchart LR\nstyle A fill: #f00;",
  "flowchart LR\nstyle A #f00;",
  "flowchart LR\nstyle A\nB:#f00;",
  "flowchart LR\nstyle A fill:#f00\rB;",
  "flowchart LR\nstyle A fill:#f00\u2028B;",
  "flowchart LR\nclassDef c fill:#f00\u2029B;",
  "flowchart LR\nA[xstyle fill:#f00;]",
  "flowchart LR\nstyle A; fill:#f00",
  "flowchart LR\nstyle A fill:#f00;stroke:#0f0;",
  "flowchart LR\nstyle A fill:#f00;\nclassDef c fill:#0f0;\nstyle B fill:#00f;\nA-->B",
  "flowchart LR\nstyle A fill:#f00;\nA[#quot;#35;#9829;]",
  "flowchart LR\nA[#35;quot;]",
  "flowchart LR\nA[#+5;]"
]

/** Texts of nine kinds with a code, then a line or a place that their grammar can't read. */
const BROKEN = [
  "flowchart LR\n  A[#quot;#9829;] --> B[x]]",
  "flowchart LR\n  A[\"#quot;#9829;\"] --> B[x]]",
  "flowchart LR\n  A[#quot;#9829;] --> B\n  C --> ]",
  "sequenceDiagram\n  A->>B: #quot;#9829; hi\n  A-> ]",
  "classDiagram\n  class A[\"#quot;#9829;\"] ]]",
  "classDiagram\n  class A[\"#quot;#9829;\"]\n  A <|-- ]",
  "erDiagram\n  A ||--o{ B : \"#quot;#9829;\"\n  A }}}",
  "gitGraph\n  commit id: \"#quot;#9829;\"\n  merge ]",
  "pie\n  \"#quot;#9829;\" : 3\n  ] : x",
  "mindmap\n  root((#quot;#9829;))\n    a)))(",
  "journey\n  section #quot;#9829; :",
  "stateDiagram-v2\n  A : #quot;#9829;\n  A --> B --> ]",
  "timeline\n  title #quot;#9829;\n  : x : ]"
]

/**
 * What a flowchart's text reads as: each node's id, its label and its style, then each warning the read gives, by its
 * code and the part it's about; or, where it reads as nothing, each problem's code and place.
 */
const saidOf = (text: string): string => {
  const found = readMermaid(text)
  const said = found.problems.map((problem) => `${problem.code} at ${problem.at === undefined ? problem.path : `${problem.at.line}:${problem.at.column}`}`)
  const model = found.entries[0]?.model as Flowchart.Model | undefined
  if (model === undefined) return said.join("; ")
  const nodes = model.nodes.map((node) => {
    const style = Object.entries(node.style ?? {}).map(([key, value]) => `${key}:${value}`).join(";")
    return `${node.id} ${JSON.stringify(node.label)}${style === "" ? "" : ` ${style}`}`
  }).join(", ")
  return [nodes, ...said].join("; ")
}

/** Each problem a text reads with, by its code and its place. */
const placesOf = (text: string): ReadonlyArray<string> => readMermaid(text).problems.map((problem) => `${problem.code} at ${problem.at?.line}:${problem.at?.column}`)

describe("a code hidden before a grammar reads the text", () => {
  // Mermaid hides each code behind characters of its own before its grammars read the text, once the semicolon
  // after a style's colour is gone (packages/mermaid/src/mermaidAPI.ts, encodeEntities), and reads a hidden code
  // back in a label. The readers here do the same.
  it("is read where Mermaid reads one, and a colour's semicolon is gone where Mermaid takes it", () => {
    expect(HIDDEN.map(saidOf)).toEqual([
      // A colour after a blank keeps its semicolon, and Mermaid hides `#f00;` as a code, which a style can't hold.
      "syntax at 2:15",
      "syntax at 2:9",
      "syntax at 2:8",
      "A \"A\" fill:#f00, B \"B\"",
      // At a line separator the style runs on, `fill:#f00 B`, which a style can't hold: the reader leaves it out, and
      // the read says so, at the `style`.
      "A \"A\"; left-out at 2:1",
      "",
      // The keyword inside a word takes the label's semicolon, as Mermaid's own rule does.
      "A \"xstyle fill:#f00\"",
      "syntax at 2:8",
      // Of two semicolons the last goes, and the first `#f00;` is a code.
      "syntax at 2:14",
      "A \"A\" fill:#f00, B \"B\" fill:#00f",
      "A \"\\\"#♥\" fill:#f00",
      // A code that a code starts is read once: `#35;` is the `#`, and `quot;` is left, written with a backslash so that
      // the label's `#quot;` isn't read as a code again.
      "A \"\\\\#quot;\"",
      "A \"#+5;\""
    ])
  })

  it("places a problem after a code where it is in the author's text", () => {
    // A hidden code is longer than the code, so a place counted in the hidden text falls further on. Each text is read
    // beside its twin, with each code written as as many x's as its characters: the problems fall at the same places.
    for (const text of BROKEN) {
      const places = placesOf(text)
      expect(places.length, text).toBeGreaterThan(0)
      expect(places, text).toEqual(placesOf(text.replace(/#\w+;/g, (code) => "x".repeat(code.length))))
    }
  })
})

describe("an HTML code a node's data writes with YAML's escapes", () => {
  /**
   * Mermaid hides its codes before YAML reads a node's data, so `\x26\x23` there gives an `&#` that nothing
   * hid: in hexadecimal with a capital or a small x, in decimal, nought, half of a pair, past the last
   * character, and a character past the first plane.
   */
  it.each([
    ["X41", "aAb"],
    ["x41", "aAb"],
    ["65", "aAb"],
    ["0", "a&#0;b"],
    ["x0", "a&#x0;b"],
    ["55296", "a&#55296;b"],
    ["xD800", "a&#xD800;b"],
    ["1114112", "a&#1114112;b"],
    ["x110000", "a&#x110000;b"],
    ["x1F600", "a😀b"]
  ] as const)("&#%s; reads as %s", (code, expected) => {
    const text = `flowchart LR\nA@{ label: "a\\x26\\x23${code};b" }`
    expect(Mermaid.Flowchart.read(text).pipe(Result.map(({ model }) => model.nodes[0]?.label), Result.getOrUndefined)).toBe(expected)
  })
})

describe("a code an author writes with the characters Mermaid hides one behind", () => {
  /**
   * Mermaid reads what lies between `ﬂ°` and the next `¶` as a code where `ß` follows that `¶`, whatever it holds,
   * and leaves the text as written where it doesn't: blanks, a number with a blank, and a lone `¶`.
   */
  it.each([
    ["ﬂ°a b¶ß", "&a b;"],
    ["ﬂ°°1 2¶ß", "&#1 2;"],
    ["ﬂ°a¶b¶ß", "ﬂ°a¶b¶ß"]
  ] as const)("%s reads as %s in a state's line and a sequence's message", (label, expected) => {
    const state = `stateDiagram-v2\nA --> B: ${label}`
    const sequence = `sequenceDiagram\nA->>B: ${label}`
    expect(Result.getOrThrow(Mermaid.State.decode(state)).transitions[0]?.label).toBe(expected)
    const message = Result.getOrThrow(Mermaid.Sequence.decode(sequence)).items[0]
    expect(message?.type === "message" ? message.text : undefined).toBe(expected)
  })
})
