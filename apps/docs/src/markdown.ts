/**
 * Every route's `.md` twin, and `/llms.txt`, which lists them: the same facts as the page, as Markdown for agents
 * and readers who want the text. A page document becomes Markdown block by block; a diagram block becomes its
 * source in a fenced block, since the source is what an agent can read and change.
 */
import type * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { custom, dataHead, ownTypeHref } from "./Example.ts"
import type { Example } from "./Example.ts"
import { guidePath } from "./guidesPage.ts"
import type { Page } from "./Page.ts"
import type { Entry } from "./search.ts"

const fence = (lang: string, text: string): string => {
  const ticks = String.includes(text, "```") ? "````" : "```"
  return `${ticks}${lang}\n${text}\n${ticks}`
}

const langOf = (format: string): string => (format === "lines" ? "text" : format)

const problemLines = (rows: ReadonlyArray<{ readonly when: string; readonly problem: Problem.Problem }>): string =>
  rows.length === 0
    ? "Read, checked and drawn at 390 and 1440 px with no problems."
    : Array.join(
      Array.map(
        rows,
        ({ problem: p, when }) => `- ${when}: \`${p.code}\` at \`${p.at === "" ? "/" : p.at}\`: ${p.message}`
      ),
      "\n"
    )

const dataMd = (files: NonNullable<Example["data"]>): ReadonlyArray<string> => [
  "## Its data",
  ...Array.flatMap(files, (data) => {
    const { head, more } = dataHead(data.text)
    return [
      more === 0
        ? `examples/data/${data.file}, served whole at [/data/${data.file}](/data/${data.file}):`
        : `examples/data/${data.file}, its first lines; ${more} more are in [the whole file](/data/${data.file}):`,
      fence(String.endsWith(data.file, ".json") ? "json" : "", head)
    ]
  })
]

export interface ExampleFacts {
  readonly example: Example
  /** The type's display name. */
  readonly name: string
  readonly key: string
  /** The guide it links to: the one that shows it, else the first. */
  readonly guide: { readonly id: string; readonly title: string }
  readonly found: ReadonlyArray<Problem.Problem>
  readonly fit: ReadonlyArray<{ readonly width: number; readonly problems: ReadonlyArray<Problem.Problem> }>
}

export const exampleMd = ({ example: e, fit, found, guide, key, name }: ExampleFacts): string => {
  const s = e.source
  return Array.join([
    `# ${e.title}`,
    `> ${e.story}`,
    `A ${String.toLowerCase(name)} example, level ${e.level}. Its type: [${name}](${
      key === custom ? `${ownTypeHref}.md` : `/t/${key}.md`
    }). Its guide: [${guide.title}](${guidePath(guide.id)}.md).`,
    `## The text (${e.format})`,
    fence(langOf(e.format), e.text),
    ...(e.code === undefined ? [] : [`## The code (examples/code/${e.code.file})`, fence("ts", e.code.text)]),
    ...(e.data === undefined ? [] : dataMd(e.data)),
    "## Where it comes from",
    Array.join([
      `${s.url === undefined ? s.cite : `[${s.cite}](${s.url})`} (${s.from}).`,
      s.command === undefined ? "" : `\n\n${fence("sh", s.command)}`,
      s.at === undefined ? "" : `\n\nRead at ${s.at}.`,
      s.licence === undefined ? "" : `\n\nLicence: ${s.licence}.`
    ], ""),
    "## What the library found",
    problemLines([
      ...Array.map(found, (problem) => ({ when: "reading", problem })),
      ...Array.flatMap(fit, (r) => Array.map(r.problems, (problem) => ({ when: `at ${r.width} px`, problem })))
    ])
  ], "\n\n") + "\n"
}

/**
 * A guide or a type page, block by block. A block that shows an example of the catalog gives its title and story,
 * the text it draws and the code it runs, and links the example's own twin; `shown` finds the example.
 */
export const pageMd = (doc: Page, shown: (id: string) => Example | undefined = () => undefined): string =>
  Array.join([
    `# ${doc.title}`,
    `> ${doc.lede}`,
    ...Array.map(doc.blocks, (b) => {
      switch (b._tag) {
        case "heading":
          return `${String.repeat("#", b.level)} ${b.text}`
        case "text":
          return b.text
        case "note":
          return Array.join(Array.map(String.split(b.text, "\n"), (line) => `> ${line}`), "\n")
        case "code":
          return fence(b.lang, b.code)
        case "diagram":
          return Array.join(
            Array.filter([b.caption ?? "", fence(langOf(b.diagram.format), b.diagram.text)], (s) => s !== ""),
            "\n\n"
          )
        case "example":
          return Array.join(
            Array.filter(
              [fence(b.lang, b.code), b.ref === undefined ? "" : `Its sheet: [/e/${b.ref}](/e/${b.ref}.md)`],
              (s) => s !== ""
            ),
            "\n\n"
          )
        case "blank":
          return `${b.prompt}${b.choices === undefined ? "" : ` (${Array.join(b.choices, ", ")})`}`
        case "shows": {
          const e = shown(b.example)
          if (e === undefined) return `[${b.example}](/e/${b.example}.md)`
          return Array.join(
            Array.filter([
              `**${e.title}.** ${e.story} Where it comes from: [/e/${e.id}.md](/e/${e.id}.md).`,
              fence(langOf(e.format), e.text),
              e.code === undefined || b.code === false
                ? ""
                : `The code, \`examples/code/${e.code.file}\`:\n\n${fence("ts", e.code.text)}`
            ], (s) => s !== ""),
            "\n\n"
          )
        }
      }
    })
  ], "\n\n") + "\n"

/** The gallery: drawn examples by type, then what is planned. */
export const galleryMd = (entries: ReadonlyArray<Entry>, names: Readonly<Record<string, string>>): string => {
  const drawn = Array.filter(entries, (e) => e.drawn)
  const planned = Array.filter(entries, (e) => !e.drawn)
  return Array.join([
    "# effect-diagram examples",
    `> ${drawn.length} drawn examples, each a test, and ${planned.length} planned, across the 33 diagram types.`,
    "## Drawn",
    Array.join(
      Array.map(drawn, (e) => {
        const types = Array.join(Array.map(e.types, (t) => names[t] ?? t), ", ")
        return `- [${e.title}](/e/${e.id}.md): ${e.story} (${types}, level ${e.level})`
      }),
      "\n"
    ),
    "## Not drawn yet",
    Array.join(
      Array.map(
        planned,
        (e) => `- ${e.title}: ${e.story} (${e.cite}${e.needs === undefined ? "" : `; needs ${e.needs}`})`
      ),
      "\n"
    )
  ], "\n\n") + "\n"
}

export const playMd = (formats: ReadonlyArray<string>): string =>
  Array.join([
    "# Playground",
    "> Text in, the drawing and its problems out, as you type.",
    `It reads ${Array.join(formats, ", ")}. Mermaid and the line form name their type in their first word; ` +
    "JSON names it as `{ \"type\": ..., \"model\": ... }`, or by the type picked beside the text.",
    "Its address holds the text: `/play?format=mermaid&text=...`. An example's sheet links here with its text, and " +
    "the examples page with its id (`/play?example=<id>`), whose text the playground fetches from `/e/<id>.mmd`."
  ], "\n\n") + "\n"

export interface Listed {
  readonly path: string
  readonly title: string
  readonly about: string
}

/** `/llms.txt` (llmstxt.org): what the site is, then every `.md` twin by section. */
export const llms = (sections: ReadonlyArray<{ readonly name: string; readonly pages: ReadonlyArray<Listed> }>) =>
  Array.join([
    "# effect-diagram",
    "> Thirty-three kinds of diagram as Effect Schema models, read from Mermaid and data files and drawn as SVG " +
    "that re-forms to its width. Every page below has a Markdown twin.",
    ...Array.map(
      sections,
      (s) => `## ${s.name}\n\n${Array.join(Array.map(s.pages, (p) => `- [${p.title}](${p.path}): ${p.about}`), "\n")}`
    )
  ], "\n\n") + "\n"
