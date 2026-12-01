/**
 * Mermaid written back. `fix` reads a file, mends its model and writes the file again, and the MCP server
 * answers with the same writers. So a text that reads has to come back from its writer as a text that reads to
 * the same model. Each type's own test holds that for Mermaid's documented examples. This holds it for what
 * those examples don't have: a character that means something to YAML or to Mermaid, in a place where an author
 * can write it.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { readdirSync } from "node:fs"
import { corpus } from "./harness.ts"
import { grammarOf, readMermaid } from "./reading.ts"

const ENDING = "-docs.json"

/** Each type with a Mermaid writer, and its first documented example that has no front matter of its own. */
const TYPES = readdirSync(new URL("./corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .flatMap((name) => {
    const example = corpus(name.slice(0, -ENDING.length)).find((text) => !/^\s*(---|%%\{)/.test(text))
    const type = example === undefined ? undefined : readMermaid(example).entries[0]?.type.name
    const reader = type === undefined ? undefined : grammarOf(type)
    return example === undefined || type === undefined || reader?.encode === undefined ? [] : [{ type, corpus: name.slice(0, -ENDING.length), example, decode: reader.decode, encode: reader.encode }]
  })
  .sort((a, b) => a.type.localeCompare(b.type))

/** The model a text reads to, and the model that model's own text reads to. */
const thereAndBack = (item: (typeof TYPES)[number], text: string): Readonly<{ first: unknown; again: unknown }> => {
  const first: unknown = Result.getOrThrow(item.decode(text))
  return { first, again: Result.getOrThrow(item.decode(Result.getOrThrow(item.encode(first)))) }
}

/**
 * Titles that YAML reads as something else when they aren't quoted: the first loses its end to a comment, then
 * a number, nothing, a truth value, a map, two lists, and three that hold a character YAML quotes with. The
 * last holds a code, which front matter keeps as it is written.
 */
const TITLES = ["Stack #1", "1.0", "null", "true", "a: b", "- a", "[a]", "50% done", "say \"hi\"", "it's", "a #quot; b"]

describe("a title in front matter", () => {
  it("is read by every type's example, so the cases below try each writer", () => {
    expect(TYPES.map((item) => item.type)).toHaveLength(33)
  })

  for (const item of TYPES) {
    it.each(TITLES)(`${item.type} writes %s so that it reads back`, (title) => {
      const { first, again } = thereAndBack(item, ["---", `title: ${JSON.stringify(title)}`, "---", item.example].join("\n"))
      expect(again).toEqual(first)
    })
  }
})

/**
 * A small diagram of each type that has a line of its own for a title, with that line as Mermaid writes it for
 * the title `Net sales`. The diagram has no title, so front matter's title is its title.
 */
const OWN_LINE: ReadonlyArray<readonly [type: string, text: string, line: string]> = [
  ["agentflow", "agentflow-beta TB\n  a[\"A\"] --> b[\"B\"]\n", "accTitle: Net sales"],
  ["c4", "C4Context\n  Person(a, \"A\")\n", "title Net sales"],
  ["cynefin", "cynefin-beta\n  complex\n  clear\n", "title Net sales"],
  ["flowchart", "flowchart TD\n  a --> b\n", "accTitle: Net sales"],
  ["gantt", "gantt\n  section A\n  t :a1, 2014-01-01, 30d\n", "title Net sales"],
  ["gitGraph", "gitGraph\n  commit\n", "title Net sales"],
  ["info", "info\n", "title Net sales"],
  ["journey", "journey\n  section s\n    t: 5: Me\n", "title Net sales"],
  ["packet", "packet\n0-15: \"a\"\n", "title Net sales"],
  ["pie", "pie\n  \"a\": 1\n", "title Net sales"],
  ["quadrantChart", "quadrantChart\n  x-axis a --> b\n", "title Net sales"],
  ["radar", "radar-beta\n  axis a, b, c\n  curve x{1, 2, 3}\n", "title Net sales"],
  ["railroad", "railroad-ebnf-beta\nsign = \"+\" | \"-\" ;\n", "title Net sales"],
  ["sequence", "sequenceDiagram\n  a->>b: hi\n", "title Net sales"],
  ["swimlane", "swimlane-beta\n  subgraph Sales\n    lead[Qualify lead]\n  end\n", "accTitle: Net sales"],
  ["timeline", "timeline\n  2002 : LinkedIn\n", "title Net sales"],
  ["treemap", "treemap-beta\n\"a\"\n  \"b\": 1\n", "title Net sales"],
  ["treeView", "treeView-beta\n    \"packages\"\n", "title Net sales"],
  ["venn", "venn-beta\n  set A[\"Alpha\"]\n  set B[\"Beta\"]\n", "title Net sales"],
  ["wardley", "wardley-beta\nsize [800, 1000]\n", "title Net sales"],
  ["xychart", "xychart-beta\n  x-axis [a, b]\n  bar [1, 2]\n", "title \"Net sales\""]
]

/**
 * Titles front matter says, and Pele reads from it as they are, that a line of some type doesn't say: two
 * spaces together, a tab, a space and a tab together, a space at either end, a line break of each kind, and a `#`, a `;`, a quote and a
 * backslash. Three hold `%%`: alone it starts a comment for some types, with a brace after it it starts a
 * directive wherever it stands, and after a line separator it starts a comment as it does at a line's start.
 */
const FRONT_ONLY = [
  "Net  sales", "Net\tsales", "Net \tsales", " Net sales", "Net sales ", "Net\nsales", "Net\rsales", "Net\r\nsales", "Net\n\n  sales", "Net %% sales", "Net %%{sales}%% up", "Net\u2028%% sales",
  "Net # sales", "Net; sales", "the \"net\" sales", "Net\\sales"
]

/**
 * A title one of those types' own lines does say, as Pele reads it there, though another type's doesn't: a code
 * in a C4 title, whose line ends at a `#` or a `;` otherwise, two spaces together where a line keeps both, and
 * a space at each end of a sequence's title, which its line keeps, and a backslash between an xychart's quotes.
 */
const OWN_LINE_SAYS: ReadonlyArray<readonly [type: string, line: string, title: string]> = [
  ["c4", "title Order #35;42", "Order #35;42"],
  ["c4", "title say #quot;hi#quot;", "say #quot;hi#quot;"],
  ["flowchart", "accTitle: Net  sales; #1", "Net  sales; #1"],
  ["gantt", "title Net  sales", "Net  sales"],
  ["journey", "title Net  sales", "Net  sales"],
  ["quadrantChart", "title Net  sales", "Net  sales"],
  ["sequence", "title Net  sales", "Net  sales"],
  ["sequence", "title  Net sales ", " Net sales "],
  ["timeline", "title Net  sales # 1", "Net  sales # 1"],
  ["venn", "title Net  sales", "Net  sales"],
  ["xychart", "title \"C:\\sales\"", "C:\\sales"]
]

/** The model's title. */
const titleOf = (model: unknown): string => leaves(model).find((leaf) => leaf.path === ".title")?.text ?? ""

const typed = (type: string): (typeof TYPES)[number] => {
  const item = TYPES.find((each) => each.type === type)
  if (item === undefined) throw new Error(`no writer for ${type}`)
  return item
}

/** The text with a line put under its first. */
const withLine = (text: string, line: string): string => text.replace("\n", `\n  ${line}\n`)

describe("a title, for a type with a line of its own for one", () => {
  it.each(OWN_LINE)("%s takes its title from front matter when it has no such line", (type, text) => {
    expect(titleOf(Result.getOrThrow(typed(type).decode(["---", "title: Net sales", "---", text].join("\n"))))).toBe("Net sales")
  })

  for (const [type, text] of OWN_LINE) {
    it.each(TITLES)(`${type} writes %s from front matter so that it reads back`, (title) => {
      const { first, again } = thereAndBack(typed(type), ["---", `title: ${JSON.stringify(title)}`, "---", text].join("\n"))
      expect(again).toEqual(first)
    })

    it.each(FRONT_ONLY)(`${type} writes %j from front matter so that it reads back`, (title) => {
      const item = typed(type)
      const { first, again } = thereAndBack(item, ["---", `title: ${JSON.stringify(title)}`, "---", text].join("\n"))
      expect(again).toEqual(first)
      expect(titleOf(again)).toBe(titleOf(first))
    })
  }

  it.each([...OWN_LINE.map(([type, , line]): readonly [string, string, string] => [type, line, "Net sales"]), ...OWN_LINE_SAYS])("%s keeps `%s` on that line", (type, line, title) => {
    const item = typed(type)
    const text = withLine(OWN_LINE.find(([each]) => each === type)?.[1] ?? "", line)
    const decoded = Result.getOrThrow(item.decode(text))
    expect(titleOf(decoded)).toBe(title)
    const out = Result.getOrThrow(item.encode(decoded))
    expect(out).toContain(`${line}\n`)
    expect(out.startsWith("---")).toBe(false)
  })
})

/**
 * Labels with a character their place in the text can't hold as itself. The author wrote its code, the reader
 * read the character into the model, and the writer has to write a code again.
 */
/** `#35;quot#59;` says `#quot;`. Read into a model as those characters, it has to be written so that it says them again. */
const TWICE: ReadonlyArray<readonly [type: string, text: string]> = [
  ["class", "classDiagram\n  class A[\"say #quot;hi#quot; and #35;quot#59;\"]\n"],
  ["er", "erDiagram\n  A[\"say #quot;hi#quot; and #35;quot#59;\"] {\n    string id \"the #35;quot#59;\"\n  }\n"],
  ["requirement", "requirementDiagram\n  requirement r {\n    id: 1\n    text: \"say #quot;hi#quot; and #35;quot#59;\"\n  }\n"],
  ["sequence", "sequenceDiagram\n  A->>B: say #quot;hi#quot; and #35;quot#59;\n"],
  ["state", "stateDiagram-v2\n  state \"say #quot;hi#quot; and #35;quot#59;\" as A {\n    b --> c\n  }\n  a : and #35;quot#59;\n"],
  ["usecase", "usecase-beta\nactor User\nLogin\nUser -- \"say #quot;hi#quot; and #35;quot#59;\" --> Login\n"]
]

const LABELS: ReadonlyArray<readonly [type: string, what: string, text: string]> = [
  [
    "requirement",
    "a quote in a requirement's number and text and an element's type and reference",
    "requirementDiagram\n  requirement r {\n    id: \"1 #quot;a#quot;\"\n    text: \"say #quot;hi#quot;\"\n  }\n  element e {\n    type: \"a #quot;b#quot;\"\n    docref: \"c #quot;d#quot;\"\n  }\n"
  ],
  [
    "class",
    "a quote in a class's label, a note, a namespace's label and a relation's two ends",
    "classDiagram\n  namespace N[\"the #quot;N#quot;\"] {\n    class A[\"say #quot;hi#quot;\"]\n  }\n  class B\n  A \"1 #quot;a#quot;\" --> \"2 #quot;b#quot;\" B\n  note for A \"say #quot;hi#quot;\"\n"
  ],
  ["er", "a quote in an entity's name and an attribute's comment", "erDiagram\n  A[\"say #quot;hi#quot;\"] {\n    string id \"the #quot;key#quot;\"\n  }\n"],
  ["state", "a quote in a composite state's name", "stateDiagram-v2\n  state \"say #quot;hi#quot;\" as A {\n    b --> c\n  }\n"],
  ["state", "a semicolon in a state's label and a transition's", "stateDiagram-v2\n  a : say #quot;hi#quot;#59; then go\n  a --> b : first#59; second\n"],
  ["state", "a semicolon and a colon in a note", "stateDiagram-v2\n  a : say #quot;hi#quot;\n  note right of a : see#58; this#59; that\n"],
  ["class", "a semicolon and a colon in a relation's label", "classDiagram\n  class A[\"say #quot;hi#quot;\"]\n  class B\n  A --> B : places#59; and#58; more\n"],
  ["er", "a percent sign in an entity's name, with and without a name of its own to show", "erDiagram\n  A[\"say #quot;hi#quot; 50#37; off\"]\n  \"n#37;m\" ||--o{ A : has\n"],
  ["class", "braces in a member", "classDiagram\n  class A[\"say #quot;hi#quot;\"] {\n    +int size#123;y#125;\n    +run(a#123;b#125;) c#123;d#125;\n  }\n"],
  ...TWICE.map(([type, text]) => [type, "#35;quot#59;, which says #quot;,", text] as const)
]

describe("a label with a character its place can't hold", () => {
  it.each(LABELS)("%s writes %s so that it reads back", (type, _, text) => {
    const item = TYPES.find((each) => each.type === type)
    if (item === undefined) throw new Error(`no writer for ${type}`)
    const { first, again } = thereAndBack(item, text)
    expect(JSON.stringify(first)).toContain("\\\"hi\\\"")
    expect(again).toEqual(first)
  })
})

/**
 * What an author can put in a label: each character that ends a label somewhere in Mermaid, as its code and as
 * itself. In a case it stands between an `x` and a `y`, which show that it landed in the label.
 */
const ADDED: ReadonlyArray<string> = [
  "#quot;", "#35;", "#59;", "#58;", "#37;", "#60;", "&amp;", "\"", "#", ";", ":", "%", "<>", "&", "'", ",", "()", "[]", "{}", "|", "\\", "-->", "$", "`", "@", "é", "=", "*", "/", "~", "!", "?", "+", "  "
]

/** Every text a model holds, with its key and where it is. */
const leaves = (value: unknown, path = "", key = ""): ReadonlyArray<Readonly<{ path: string; key: string; text: string }>> =>
  typeof value === "string"
    ? [{ path, key, text: value }]
    : Array.isArray(value)
    ? value.flatMap((item, index) => leaves(item, `${path}.${index}`, key))
    : typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([name, item]) => leaves(item, `${path}.${name}`, name))
    : []

/** A model as text that is the same for the same model, whatever order its keys were set in. */
const canon = (value: unknown): string =>
  JSON.stringify(value, (_, item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item)

/**
 * For each field of a type, what doesn't come back. Each documented example that comes back as it is has one
 * of its texts changed where the author wrote it, for the first three texts under each key. A case counts when
 * the changed text reads and the field holds what was added.
 */
const lostBy = (item: (typeof TYPES)[number]): Readonly<Record<string, string>> => {
  const lost = new Map<string, Map<string, Array<string>>>()
  const seen = new Map<string, number>()
  for (const example of corpus(item.corpus)) {
    const read = Result.getOrUndefined(item.decode(example))
    if (read === undefined || canon(Result.getOrUndefined(Result.flatMap(item.encode(read), item.decode))) !== canon(read)) continue
    for (const leaf of leaves(read)) {
      if (leaf.text.length < 3 || /^\d+$/.test(leaf.text) || example.split(leaf.text).length !== 2) continue
      seen.set(leaf.key, (seen.get(leaf.key) ?? 0) + 1)
      if ((seen.get(leaf.key) ?? 0) > 3) continue
      for (const added of ADDED) {
        const first = Result.getOrUndefined(item.decode(example.replace(leaf.text, () => `${leaf.text}x${added}y`)))
        const landed = leaves(first).find((each) => each.path === leaf.path)?.text ?? ""
        if (first === undefined || landed === leaf.text || !landed.includes("x") || !landed.includes("y")) continue
        const again = Result.getOrUndefined(Result.flatMap(item.encode(first), item.decode))
        if (again !== undefined && canon(again) === canon(first)) continue
        const how = again === undefined ? "unread" : "differs"
        const byHow = lost.get(leaf.key) ?? new Map<string, Array<string>>()
        lost.set(leaf.key, byHow.set(how, [...new Set([...(byHow.get(how) ?? []), added])]))
      }
    }
  }
  const named = (added: ReadonlyArray<string>): string => (added.length === ADDED.length ? "all of them" : added.map((each) => (each === "  " ? "two spaces" : each)).join(" "))
  return Object.fromEntries([...lost].map(([key, byHow]) => [key, [...byHow].map(([how, added]) => `${how}: ${named(added)}`).join(", ")]))
}

/**
 * What is lost today, by type and field. A row goes when its loss is mended, and its case fails until the row
 * is gone. Nothing is added here to make a change pass: a new loss is a defect in the change that made it.
 */
const LOST: Readonly<Record<string, Readonly<Record<string, string>>>> = {}

describe("a hard character wherever an author can write a label", () => {
  it.each(TYPES)("$type writes each of its fields so that it reads back", (item) => {
    expect(lostBy(item)).toEqual(LOST[item.type] ?? {})
  })
})
