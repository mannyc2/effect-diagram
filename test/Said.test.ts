/**
 * The words a type says for a diagram read a label's character codes as its drawing reads them. A type says a
 * diagram in its `describe` and its `title`, in the picture's title and description, and in the title and the
 * name a mark carries for a pointer's tooltip and a screen reader. Mermaid reads a code once, wherever a label
 * is shown: `#9731;` stands for a snowman, and `#35;9731;` for the text `#9731;`. So where a drawing shows the
 * snowman the said words don't spell the code out, and where it shows the code they hold no snowman.
 * `test/Codes.test.ts` holds the drawing itself to Mermaid.
 *
 * Every text a documented example's model holds is tried, so a field is a label by what its drawing does with
 * it and not by a list kept here. A text that several places of a model hold is also tried in all of them at
 * once, so an id drawn as a label is tried where a relation names it. `MORE` holds small diagrams for the
 * words no example's first texts reach.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { readdirSync } from "node:fs"
import { type Mark, Problem, type Type } from "effect-diagram"
import { Board } from "effect-diagram/board"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart, type Name, Swimlane, Timeline } from "effect-diagram/types"
import { corpus } from "./harness.ts"
import { wordsOf } from "./labelled.ts"
import { grammarOf, NAMES as TYPE_NAMES, readMermaid, renderMermaid, typeOf } from "./reading.ts"

const SNOWMAN = "☃"
const CODE = "#9731;"

/**
 * What a text is given after its own words: the code, the code spelled so that reading it once gives the code
 * back, and the code after a backslash, which keeps a `#` as written in a label that reads marks and is only
 * a backslash in one that doesn't.
 */
const ENDINGS = [` ${CODE}`, " #35;9731;", ` \\${CODE}`]

/** What the first two endings read as where a code is read once. Nothing says what the third reads as but a drawing. */
const ONCE = [SNOWMAN, CODE]

/** How many texts of one field are tried in a type's documented examples. Trying every one takes four times as long as the rest of the library's tests together. */
const TRIED = 3

/** The rooms each model is drawn in: the default, a phone's, and a narrow column's, where some types draw a stack of cards with its own names. */
const ROOMS = [undefined, 360, 160]

/**
 * Small diagrams whose every text is tried, each for words the documented examples' first texts don't reach:
 * a line's title and the stack of an architecture diagram, a block's link, a relation to a C4 boundary, a
 * merge, a state inside another and one with a note, a component that evolves, a line a stack draws once for
 * a group, and what a diagram written as data says of a note, a sentence, a step, a route, a lane and a band,
 * and of each box's source where it is boxes alone.
 * The Mermaid reader of a flowchart reads a code itself, so those are models and not Mermaid.
 */
const MORE: ReadonlyArray<readonly [type: Name, source: unknown]> = [
  ["architecture", "architecture-beta\n  title Shop\n  group api(cloud)[API]\n  service db(database)[Database] in api\n  service server(server)[Server] in api\n  service disk(disk)[Storage]\n  db:R -[writes]- L:server\n  disk:T -- B:db\n"],
  ["block", 'block-beta\n  columns 2\n  a["Start"] b["End"]\n  a -- "goes" --> b\n'],
  ["c4", 'C4Context\n  Boundary(b, "Bank") {\n    System(s, "Ledger")\n  }\n  Person(p, "Customer")\n  Rel(p, b, "visits")\n  Rel(p, s, "reads")\n'],
  ["c4", 'C4Context\n  Person(p, "Customer")\n  System(s, "Ledger")\n  System(t, "Till")\n  Rel(p, t, "")\n'],
  ["gitGraph", "gitGraph\n  commit\n  branch develop\n  commit\n  checkout main\n  merge develop\n"],
  ["state", 'stateDiagram-v2\n  state "Standing still" as Still\n  state "Moving on" as Moving {\n    state "Going fast" as Fast\n    state "Going slow" as Slow\n    Fast --> Slow\n  }\n  [*] --> Still\n  Still --> Moving: go\n  Still --> Fast\n  note right of Still: a note\n'],
  ["wardley", "wardley-beta\ntitle Tea\ncomponent Kettle [0.43, 0.35]\nevolve Kettle 0.62\n"],
  ["swimlane", "swimlane-beta LR\n  subgraph One\n    a[Start]\n  end\n  subgraph Two\n    b[Left]\n    c[Right]\n  end\n  a -->|sends| b\n  a -->|sends| c\n"],
  ["flowchart", {
    title: "Mail",
    nodes: [{ id: "a", label: "Posts", note: "at a counter" }, { id: "b", label: "Sorts" }],
    edges: [{ from: "a", to: "b", label: "by truck", source: "a manual" }, { from: "b", to: "a", sentence: "What can't be sorted goes back." }],
    steps: [{ nodes: ["a"], note: "It is posted.", source: "a notice" }]
  }],
  ["flowchart", { title: "Mail", nodes: [{ id: "a", label: "Posts", note: "at a counter", source: "a manual" }, { id: "b", label: "Sorts" }], edges: [] }],
  ["swimlane", {
    title: "Mail",
    lanes: [{ id: "one", label: "Sender" }, { id: "two", label: "Carrier" }],
    bands: [{ id: "paper", label: "Paper" }],
    nodes: [{ id: "a", label: "Posts", lane: "one", band: "paper" }, { id: "b", label: "Sorts", lane: "two", band: "paper" }],
    edges: [],
    steps: [{ nodes: ["a"], note: "It is posted." }, { nodes: ["b"], note: "It is sorted." }],
    route: true
  }],
  ["swimlane", {
    title: "Mail",
    lanes: [{ id: "one", label: "Sender" }, { id: "two", label: "Carrier" }],
    bands: [{ id: "paper", label: "Paper" }],
    nodes: [{ id: "a", label: "Posts", lane: "one", band: "paper", note: "at a counter" }, { id: "b", label: "Sorts", lane: "two", band: "paper" }],
    edges: []
  }]
]

/**
 * The texts a type says and never draws that are said as written. Most name a thing and are no label: an
 * icon's name, a colour, a link's address, the days a chart leaves out, the task a date follows, a card's
 * priority, which is one of four words, and the way a treemap writes its numbers. A railroad diagram reads no
 * code in any text, so a grammar of HTML can show `&amp;`, and its accessible title and description are said as
 * its drawn title is.
 */
const NAMES: Readonly<Record<string, RegExp>> = {
  architecture: /\.icon$/,
  gantt: /^excludes$|\.ids$/,
  kanban: /\.priority$|^ticketBaseUrl$/,
  railroad: /^acc/,
  sequence: /\.color$|\.links\./,
  treemap: /^valueFormat$/,
  treeView: /\.icon$/,
  usecase: /\.icon$/
}

/** A text given a code and the room it is drawn in, as a row of what is wrong starts. */
const given = (text: string, room: number | undefined): string => `${text}${room === undefined ? "" : ` in a room of ${room}`}`

/** What names a whole diagram. A type's first example is also tried with each of these its schema knows and no example holds, alone and beside its title. */
const NAMED = ["title", "accTitle", "accDescr", "accDescription"]

type Path = ReadonlyArray<string | number>

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The kind of thing a part of a model is, where it says one. Other code says a sequence's note than says its message. */
const kindOf = (value: unknown): string => {
  if (!isRecord(value)) return ""
  const kind = typeof value["type"] === "string" ? value["type"] : value["kind"]
  return typeof kind === "string" ? `(${kind})` : ""
}

/** Every text a model holds, with the path to it and the field it is: the names on the path, each list's with the kind of thing in it. */
const texts = (value: unknown, path: Path = [], field = ""): ReadonlyArray<readonly [Path, string, string]> =>
  typeof value === "string"
    ? [[path, value, field]]
    : Array.isArray(value)
    ? value.flatMap((item: unknown, index) => texts(item, [...path, index], `${field}${kindOf(item)}`))
    : isRecord(value)
    ? Object.entries(value).flatMap(([key, item]) => texts(item, [...path, key], field === "" ? key : `${field}.${key}`))
    : []

/** The model with the text at the path changed. */
const withText = (value: unknown, path: Path, text: string): unknown => {
  const [head, ...rest] = path
  if (head === undefined) return text
  if (Array.isArray(value)) return value.map((item: unknown, index) => (index === head ? withText(item, rest, text) : item))
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === head ? withText(item, rest, text) : item]))
  return value
}

/** Each documented example's model, read as a page reads it, by the name of its type. */
const models = new Map<string, Array<unknown>>()
for (const file of readdirSync(new URL("./corpus/", import.meta.url)).filter((name) => name.endsWith("-docs.json")).sort()) {
  for (const text of corpus(file.slice(0, -"-docs.json".length))) {
    const [entry] = readMermaid(text).entries
    if (entry !== undefined) models.set(entry.type.name, [...(models.get(entry.type.name) ?? []), entry.model])
  }
}

/** Each of `MORE` as a model, by the name of its type. One that doesn't read is left out, and the first test counts them. */
const more = new Map<string, Array<unknown>>()
for (const [name, source] of MORE) {
  const read = typeof source === "string" ? grammarOf(name).decode(source) : Result.succeed(source)
  const { Model } = typeOf(name)
  if (Result.isSuccess(read) && Schema.is(Model)(read.success)) more.set(name, [...(more.get(name) ?? []), read.success])
}

/** A type's first example with each of `NAMED` that no example of the type holds. */
const named = (name: string): ReadonlyArray<unknown> => {
  const all = models.get(name) ?? []
  const [first] = all
  const { Model: schema } = typeOf(name)
  if (!isRecord(first)) return []
  const { title: _, ...untitled } = first
  return NAMED.filter((key) => !all.some((model) => isRecord(model) && typeof model[key] === "string"))
    .flatMap((key) => [{ ...first, [key]: "Named" }, { ...untitled, [key]: "Named" }])
    .filter((model) => Result.isSuccess(Schema.decodeUnknownResult(schema)(model, { onExcessProperty: "error" })))
}

/** A change to try: the places of a model that hold one text, the text, and the field it is. */
type Change = readonly [paths: ReadonlyArray<Path>, text: string, field: string]

/**
 * The changes to try on a model: each text alone, and each text that several places hold in all of them at
 * once. An id is such a text: a requirement's name and the relation that names it, a branch and the merge of
 * it. Changed in one place it names nothing, so its drawing is only drawn when every place changes. The places
 * `NAMES` lists keep their text.
 */
const changes = (name: string, model: unknown): ReadonlyArray<Change> => {
  const all = texts(model)
  const together = [...new Set(all.map(([, text]) => text))].flatMap((text): ReadonlyArray<Change> => {
    const same = all.filter(([, other, field]) => other === text && NAMES[name]?.test(field) !== true)
    const [first] = same
    return first === undefined || same.length < 2 ? [] : [[same.map(([path]) => path), text, `every ${first[2]}`]]
  })
  return [...all.map(([path, text, field]): Change => [[path], text, field]), ...together]
}

/** Everything a type says for a model and its drawing, each with where it is said. */
const said = (type: Type.Any, model: unknown, picture: Mark.Picture): ReadonlyArray<readonly [where: string, words: string]> => {
  const all: Array<readonly [string, string]> = [["describe", type.describe(model)], ["title", type.title(model)]]
  if (picture.title !== undefined) all.push(["the picture's title", picture.title])
  if (picture.description !== undefined) all.push(["the picture's description", picture.description])
  for (const mark of picture.marks) {
    if (mark.title !== undefined) all.push(["a mark's title", mark.title])
    if (mark.name !== undefined) all.push(["a mark's name", mark.name])
    if (mark.link?.title !== undefined) all.push(["a link's title", mark.link.title])
  }
  return all
}

/** What a type says wrongly of its examples' labels, and how many of its fields are labels. */
const heard = (name: string): Readonly<{ labels: number; wrong: ReadonlyArray<string> }> => {
  const { type, Model: schema } = typeOf(name)
  const wrong = new Set<string>()
  const tried = new Map<string, number>()
  const labels = new Set<string>()
  const every = new Set(more.get(name) ?? [])
  for (const model of [...every, ...(models.get(name) ?? []), ...named(name)]) {
    for (const [paths, text, field] of changes(name, model)) {
      if (!every.has(model) && (tried.get(field) ?? 0) >= TRIED) continue
      ENDINGS.forEach((ending, index) => {
        // The places that hold one text may read it two ways, with marks and as plain text, and only the backslash tells the two apart.
        if (paths.length > 1 && index === 2) return
        const changed = paths.reduce((value: unknown, path) => withText(value, path, `${text}${ending}`), model)
        // A field that holds one of a few words, such as an arrow's head, is no label, and its schema refuses the text.
        if (!Schema.is(schema)(changed) || Problem.errors(type.check(changed)).length > 0) return
        if (index === 0 && !every.has(model)) tried.set(field, (tried.get(field) ?? 0) + 1)
        const pictures = ROOMS.map((room) => type.draw(changed, { room }))
        const drawn = pictures.map((picture) => wordsOf(picture).join("\n"))
        // A text no drawing shows, such as a tooltip, is read once where it is said. An id no drawing shows names a thing, and nothing says how it is read.
        const once = drawn.some((words) => words.includes(SNOWMAN) || words.includes(CODE)) || NAMES[name]?.test(field) === true || paths.length > 1 ? undefined : ONCE[index]
        pictures.forEach((picture, at) => {
          const words = drawn[at] ?? ""
          const shown = words.includes(SNOWMAN) ? SNOWMAN : words.includes(CODE) ? CODE : once
          if (shown === undefined) return
          const where = given(`${field} given "${ending.trim()}"`, ROOMS[at])
          const other = shown === SNOWMAN ? CODE : SNOWMAN
          if (words.includes(shown)) labels.add(field)
          if (words.includes(other)) wrong.add(`${where}: the drawing shows both ${SNOWMAN} and ${CODE}`)
          for (const [place, heardAs] of said(type, changed, picture)) {
            if (heardAs.includes(shown)) labels.add(field)
            if (heardAs.includes(other)) wrong.add(`${where}: ${place} says ${other} where ${words.includes(shown) ? "the drawing shows" : "reading it once gives"} ${shown}`)
          }
        })
      })
    }
  }
  return { labels: labels.size, wrong: [...wrong].sort() }
}

/** A flowchart of one node. Its Mermaid reader reads a code itself, so a label is given in its model. */
const FLOWCHART = Result.getOrThrow(Mermaid.Flowchart.decode("flowchart LR\n  a[x]"))

/** What a flowchart's type says of its one node with the label given. */
const saidOfNode = (label: string): string => {
  const words = Flowchart.type.describe({ ...FLOWCHART, nodes: [{ id: "a", label }] })
  return words.slice(words.indexOf("\n- ") + 3)
}

/** The lines its drawing shows of that node's label. */
const shownOfNode = (label: string): ReadonlyArray<string> =>
  Flowchart.type.draw({ ...FLOWCHART, nodes: [{ id: "a", label }] }).marks.flatMap((mark) =>
    mark.words === undefined ? [] : mark.words.lines.map((line) => line.runs.map((run) => run.text).join(""))
  )

/** An icon a page gives no drawing for, as no resolver gives one. */
const ICON = "fa:fa-box"

/**
 * What a type says of an icon no drawing of it shows: each text of its examples with the icon before its words,
 * and each place that still says the icon, then each text that is the icon alone, and each place that says it
 * otherwise than it says the text left empty. A text no drawing shows, such as an accessible description, has no
 * drawing for an icon either, so no place says one. Where a type draws the icon's name as written, in any of the
 * rooms, as a timeline does, its words may say it so too. An id no drawing shows names a thing, and nothing says
 * how it is read.
 */
const iconsHeard = (name: string): ReadonlyArray<string> => {
  const { type, Model: schema } = typeOf(name)
  const wrong = new Set<string>()
  const tried = new Map<string, number>()
  const every = new Set(more.get(name) ?? [])
  const passes = (model: unknown): boolean => Schema.is(schema)(model) && Problem.errors(type.check(model)).length === 0
  for (const model of [...every, ...(models.get(name) ?? []), ...named(name)]) {
    for (const [paths, text, field] of changes(name, model)) {
      if (NAMES[name]?.test(field) === true || (!every.has(model) && (tried.get(field) ?? 0) >= TRIED)) continue
      const changed = paths.reduce((value: unknown, path) => withText(value, path, `${ICON} ${text}`), model)
      if (!passes(changed)) continue
      if (!every.has(model)) tried.set(field, (tried.get(field) ?? 0) + 1)
      const pictures = ROOMS.map((room) => type.draw(changed, { room }))
      const drawn = pictures.flatMap(wordsOf)
      if (drawn.some((words) => words.includes(ICON)) || (paths.length > 1 && !drawn.some((words) => words.includes(text)))) continue
      pictures.forEach((picture, at) => {
        for (const [place, heardAs] of said(type, changed, picture)) {
          if (heardAs.includes(ICON)) wrong.add(`${given(`${field} given "${ICON}"`, ROOMS[at])}: ${place} says it`)
        }
      })
      // The icon alone is said as the text left empty, where the model can leave it empty, but for the spaces an
      // empty text leaves between the words around it.
      const [alone, empty] = [ICON, ""].map((given) => paths.reduce((value: unknown, path) => withText(value, path, given), model))
      if (!passes(alone) || !passes(empty)) continue
      const spaced = (words: string | undefined): string | undefined => words?.split("\n").map((line) => line.replace(/[ \t]+/g, " ").trim()).join("\n")
      ROOMS.forEach((room) => {
        const [heard, left] = [alone, empty].map((one) => said(type, one, type.draw(one, { room })))
        heard?.forEach(([place, words], index) => {
          if (spaced(words) !== spaced(left?.[index]?.[1])) wrong.add(`${given(`${field} given "${ICON}" alone`, room)}: ${place} says it otherwise than an empty one`)
        })
      })
    }
  }
  return [...wrong].sort()
}

describe("the words a type says", () => {
  it("has a documented example of every type to try, none of which holds the snowman or the icon", () => {
    expect(TYPE_NAMES.filter((name) => (models.get(name) ?? []).length === 0)).toEqual([])
    const held = [...models].flatMap(([name, all]) => (all.some((model) => texts(model).some(([, text]) => text.includes(SNOWMAN) || text.includes("9731") || text.includes(ICON))) ? [name] : []))
    expect(held).toEqual([])
    expect([...more.values()].flat()).toHaveLength(MORE.length)
  })

  it("reads a label's codes for words that keep its marks, where a backslash keeps a # or an & as its drawing does", () => {
    // The last three are the backslash: before a code, before another backslash, and before an &. Each is a
    // flowchart node's label, said by its type and shown by its drawing.
    const cases = [
      { text: "Tea #9731; and **cake**", said: `Tea ${SNOWMAN} and **cake**` },
      { text: "#35;9731;", said: CODE },
      { text: `\\${CODE}`, said: `\\${CODE}` },
      { text: `\\\\${CODE}`, said: `\\\\${SNOWMAN}` },
      { text: "AT\\&amp;T &amp; co", said: "AT\\&amp;T & co" }
    ]
    for (const { text, said } of cases) {
      expect(saidOfNode(text), text).toBe(said)
      // A drawing drops the stars of a mark and the backslash that keeps a character, and shows the rest.
      expect(said.replace(/\*\*/g, "").replace(/\\([\\#&])/g, "$1"), text).toBe(shownOfNode(text).join("\n"))
    }
  })

  it("reads a plain label's codes and breaks, and keeps a star and a backslash as the characters they are", () => {
    // A timeline's period is such a label, given in its model, as its type says it.
    const timeline = Result.getOrThrow(Mermaid.Timeline.decode("timeline\n  2020"))
    const label = `one<br>**two** \\${CODE}`
    const periods = timeline.groups.map((group) => ({ ...group, periods: group.periods.map((period) => ({ ...period, label })) }))
    expect(Timeline.type.describe({ ...timeline, groups: periods })).toContain(`\n- one\n**two** \\${SNOWMAN}\n`)
  })

  it("names a line a narrow stack draws once for a whole group by the cards it reaches, their codes read", () => {
    const read = Mermaid.Swimlane.decode("swimlane-beta LR\n  subgraph One\n    a[Start]\n  end\n  subgraph Two\n    b[Left]\n    c[Right]\n  end\n  a --> b\n  a --> c\n")
    const model = Result.isSuccess(read) ? read.success : undefined
    const left = texts(model).find(([, text]) => text === "Left")
    const { type } = typeOf("swimlane")
    const picture = type.draw(withText(model, left?.[0] ?? [], `Left ${CODE}`), { room: 200 })
    expect(picture.marks.flatMap((mark) => (mark.name?.startsWith("to ") === true ? [mark.name] : []))).toEqual([`to Left ${SNOWMAN}, Right`])
  })

  it("says each step's note on the rail of a narrow swimlane that is walked, its codes read", () => {
    const picture = Swimlane.stacked(
      {
        title: "Mail",
        lanes: [{ id: "one", label: "Sender" }, { id: "two", label: "Carrier" }],
        nodes: [{ id: "a", label: "Posts", lane: "one" }, { id: "b", label: "Sorts", lane: "two" }],
        edges: [{ from: "a", to: "b" }],
        steps: [{ nodes: ["a"], note: `It is posted ${CODE}` }, { nodes: ["b"], note: `It is sorted ${CODE}` }]
      },
      { room: 200, step: 1 }
    )
    expect(picture.marks.flatMap((mark) => (mark.of[0] === "steps" && mark.title !== undefined ? [mark.title] : []))).toEqual([
      `It is posted ${SNOWMAN}`,
      `It is sorted ${SNOWMAN}`,
      `Step 2: It is sorted ${SNOWMAN}`
    ])
  })

  it("says a venn set's id one way wherever it says it, beside the set's label too", () => {
    const { type } = typeOf("venn")
    const model = { sets: [{ id: `A ${CODE}`, label: "Alpha" }, { id: "B" }], overlaps: [{ sets: [`A ${CODE}`, "B"] }], texts: [{ id: "t", label: "Both", in: [`A ${CODE}`, "B"] }] }
    const rows = type.describe(model).split("\n").filter((line) => line.startsWith("|") && line.includes("A "))
    // The set's own row, the overlap's and the text's, as a table's cells.
    expect(rows).toEqual([`| Alpha (A ${SNOWMAN}) | 10 |`, `| A ${SNOWMAN}, B |  | 2.5 |`, `| Both | A ${SNOWMAN}, B |`])
    expect(type.draw(model).marks.flatMap((mark) => (mark.role === "circle" && mark.title !== undefined ? [mark.title] : []))).toEqual([`A ${SNOWMAN}: 10`, "B: 10"])
  })

  // A type's case draws a thousand pictures or more. A C4 diagram is laid out up to five times for one, so its
  // case takes 20 seconds of a processor where the others take one or two, and longer beside other work.
  it.each(TYPE_NAMES)("%s says a label's codes as its drawing shows them", (name) => {
    const { labels, wrong } = heard(name)
    expect(wrong).toEqual([])
    expect(labels).toBeGreaterThan(0)
  }, 300_000)

  it.each(TYPE_NAMES)("%s says no icon its drawing leaves out", (name) => {
    expect(iconsHeard(name)).toEqual([])
  }, 300_000)
})

/** A `<br>` as Mermaid writes one, in any of its spellings. */
const BREAK = /<br\s*\/?>/i

/** A diagram's type, model and drawing from its Mermaid text, which the test fails on where it doesn't read. */
const drawnOf = (text: string) => {
  const read = renderMermaid(text)
  if (Result.isFailure(read)) throw new Error(`unread: ${text}`)
  return read.success
}

describe("a line break in the words a type says", () => {
  it("is each `<br>` of a label, wherever its codes are read, as its drawing breaks the line there, and a `<br/>` its codes write is said as written", () => {
    // A flowchart node's label, said by its type and shown by its drawing.
    expect(saidOfNode("one<br>two<br/>three<BR />four")).toBe("one\ntwo\nthree\nfour")
    expect(shownOfNode("one<br>two<br/>three<BR />four")).toEqual(["one", "two", "three", "four"])
    expect(saidOfNode("one#lt;br/#gt;two")).toBe("one<br/>two")
    expect(shownOfNode("one#lt;br/#gt;two")).toEqual(["one<br/>two"])
  })

  it("is said in a sequence's participant, message and note, as Mermaid's documented example writes them", () => {
    const { type, model, picture } = drawnOf(corpus("sequence")[24] ?? "")
    const words = type.describe(model)
    expect(words).toContain("- Alice\nJohnson, a participant.")
    // A quote says its text in one line, a break as a space.
    expect(words).toContain(`1. Alice\nJohnson sends John "Hello John, how are you?" (solid line, no head).`)
    expect(words).toContain(`2. A note over Alice\nJohnson and John: "A typical interaction But now in two lines".`)
    expect(said(type, model, picture).filter(([, each]) => BREAK.test(each))).toEqual([])
  })

  it("is said in a C4 diagram's title, by its type, its SVG's `<title>` and its board's name, and in its words", () => {
    const { svg, type, model, picture } = drawnOf(`C4Context\n  title System<br/>Context\n  Person(p, "Customer<br/>of the bank")\n  System(s, "Ledger")\n  Rel(p, s, "reads<br/>daily")\n`)
    expect(type.title(model)).toBe("System\nContext")
    expect(svg).toMatch(/<title id="[^"]+">System\nContext<\/title>/)
    expect(Board.elements(Board.init({ id: "c4" }), { type, state: model }).attrs["aria-label"]).toBe("System\nContext")
    expect(said(type, model, picture).filter(([, each]) => BREAK.test(each))).toEqual([])
  })

  it("is said in a class's note, and a `<br>` its codes write as written, in a model written as data, whose codes no reader read", () => {
    const { type, model } = drawnOf(`classDiagram\n  class Duck\n  note for Duck "a note"\n`)
    const noted = withText(model, ["notes", 0, "text"], "can fly<br>can #lt;br#gt; swim")
    expect(type.describe(noted)).toContain("- For Duck: can fly\ncan <br> swim")
  })

  it("is said wherever a documented example writes one that its drawing breaks the line at", () => {
    const kinds = readdirSync(new URL("./corpus/", import.meta.url)).filter((file) => file.endsWith("-docs.json")).map((file) => file.slice(0, -"-docs.json".length)).sort()
    let tried = 0
    const wrong = kinds.flatMap((name) =>
      corpus(name).flatMap((text, at) => {
        if (!BREAK.test(text)) return []
        const read = renderMermaid(text)
        if (Result.isFailure(read)) return []
        const { type, model, picture } = read.success
        if (wordsOf(picture).some((each) => BREAK.test(each))) return []
        tried++
        return said(type, model, picture).flatMap(([where, each]) => (BREAK.test(each) ? [`${name} ${at}: ${where}`] : []))
      })
    )
    expect(wrong).toEqual([])
    expect(tried).toBeGreaterThan(5)
  })
})
