/**
 * Every route's `.md` twin, and `/llms.txt`, which lists them: the same facts as the page, as Markdown for agents
 * and readers who want the text. A page document becomes Markdown block by block; a diagram block becomes its
 * source in a fenced block, since the source is what an agent can read and change.
 */
import type * as Problem from "effect-diagram/Problem"
import { custom, dataHead, ownTypeHref } from "./Example.ts"
import type { Example } from "./Example.ts"
import { guidePath } from "./guidesPage.ts"
import type { Page } from "./Page.ts"
import type { Entry } from "./search.ts"

const fence = (lang: string, text: string): string => {
  const ticks = text.includes("```") ? "````" : "```"
  return `${ticks}${lang}\n${text}\n${ticks}`
}

const langOf = (format: string): string => (format === "lines" ? "text" : format)

const problemLines = (rows: ReadonlyArray<{ readonly when: string; readonly problem: Problem.Problem }>): string =>
  rows.length === 0
    ? "Read, checked and drawn at 390 and 1440 px with no problems."
    : rows.map(({ problem: p, when }) => `- ${when}: \`${p.code}\` at \`${p.at === "" ? "/" : p.at}\`: ${p.message}`)
      .join("\n")

const dataMd = (files: NonNullable<Example["data"]>): ReadonlyArray<string> => [
  "## Its data",
  ...files.flatMap((data) => {
    const { head, more } = dataHead(data.text)
    return [
      more === 0
        ? `examples/data/${data.file}, served whole at [/data/${data.file}](/data/${data.file}):`
        : `examples/data/${data.file}, its first lines; ${more} more are in [the whole file](/data/${data.file}):`,
      fence(data.file.endsWith(".json") ? "json" : "", head)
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
  return [
    `# ${e.title}`,
    `> ${e.story}`,
    `A ${name.toLowerCase()} example, level ${e.level}. Its type: [${name}](${
      key === custom ? `${ownTypeHref}.md` : `/t/${key}.md`
    }). Its guide: [${guide.title}](${guidePath(guide.id)}.md).`,
    `## The text (${e.format})`,
    fence(langOf(e.format), e.text),
    ...(e.code === undefined ? [] : [`## The code (examples/code/${e.code.file})`, fence("ts", e.code.text)]),
    ...(e.data === undefined ? [] : dataMd(e.data)),
    "## Where it comes from",
    [
      `${s.url === undefined ? s.cite : `[${s.cite}](${s.url})`} (${s.from}).`,
      s.command === undefined ? "" : `\n\n${fence("sh", s.command)}`,
      s.at === undefined ? "" : `\n\nRead at ${s.at}.`,
      s.licence === undefined ? "" : `\n\nLicence: ${s.licence}.`
    ].join(""),
    "## What the library found",
    problemLines([
      ...found.map((problem) => ({ when: "reading", problem })),
      ...fit.flatMap((r) => r.problems.map((problem) => ({ when: `at ${r.width} px`, problem })))
    ])
  ].join("\n\n") + "\n"
}

/**
 * A guide or a type page, block by block. A block that shows an example of the catalog gives its title and story,
 * the text it draws and the code it runs, and links the example's own twin; `shown` finds the example.
 */
export const pageMd = (doc: Page, shown: (id: string) => Example | undefined = () => undefined): string =>
  [
    `# ${doc.title}`,
    `> ${doc.lede}`,
    ...doc.blocks.map((b) => {
      switch (b._tag) {
        case "heading":
          return `${"#".repeat(b.level)} ${b.text}`
        case "text":
          return b.text
        case "note":
          return b.text.split("\n").map((line) => `> ${line}`).join("\n")
        case "code":
          return fence(b.lang, b.code)
        case "diagram":
          return [b.caption ?? "", fence(langOf(b.diagram.format), b.diagram.text)].filter((s) => s !== "")
            .join("\n\n")
        case "example":
          return [fence(b.lang, b.code), b.ref === undefined ? "" : `Its sheet: [/e/${b.ref}](/e/${b.ref}.md)`]
            .filter((s) => s !== "").join("\n\n")
        case "blank":
          return `${b.prompt}${b.choices === undefined ? "" : ` (${b.choices.join(", ")})`}`
        case "shows": {
          const e = shown(b.example)
          if (e === undefined) return `[${b.example}](/e/${b.example}.md)`
          return [
            `**${e.title}.** ${e.story} Where it comes from: [/e/${e.id}.md](/e/${e.id}.md).`,
            fence(langOf(e.format), e.text),
            e.code === undefined || b.code === false
              ? ""
              : `The code, \`examples/code/${e.code.file}\`:\n\n${fence("ts", e.code.text)}`
          ].filter((s) => s !== "").join("\n\n")
        }
      }
    })
  ].join("\n\n") + "\n"

/** The gallery: drawn examples by type, then what is planned. */
export const galleryMd = (entries: ReadonlyArray<Entry>, names: Readonly<Record<string, string>>): string => {
  const drawn = entries.filter((e) => e.drawn)
  const planned = entries.filter((e) => !e.drawn)
  return [
    "# effect-diagram examples",
    `> ${drawn.length} drawn examples, each a test, and ${planned.length} planned, across the 33 diagram types.`,
    "## Drawn",
    drawn.map((e) =>
      `- [${e.title}](/e/${e.id}.md): ${e.story} (${e.types.map((t) => names[t] ?? t).join(", ")}, level ${e.level})`
    ).join("\n"),
    "## Not drawn yet",
    planned.map((e) => `- ${e.title}: ${e.story} (${e.cite}${e.needs === undefined ? "" : `; needs ${e.needs}`})`)
      .join("\n")
  ].join("\n\n") + "\n"
}

export const playMd = (formats: ReadonlyArray<string>): string =>
  [
    "# Playground",
    "> Text in, the drawing and its problems out, as you type.",
    `It reads ${formats.join(", ")}. Mermaid and the line form name their type in their first word; JSON names it ` +
    "as `{ \"type\": ..., \"model\": ... }`, or by the type picked beside the text.",
    "Its address holds the text: `/play?format=mermaid&text=...`. An example's sheet links here with its text, and " +
    "the examples page with its id (`/play?example=<id>`), whose text the playground fetches from `/e/<id>.mmd`."
  ].join("\n\n") + "\n"

export interface Listed {
  readonly path: string
  readonly title: string
  readonly about: string
}

/** `/llms.txt` (llmstxt.org): what the site is, then every `.md` twin by section. */
export const llms = (sections: ReadonlyArray<{ readonly name: string; readonly pages: ReadonlyArray<Listed> }>) =>
  [
    "# effect-diagram",
    "> Thirty-three kinds of diagram as Effect Schema models, read from Mermaid and data files and drawn as SVG " +
    "that re-forms to its width. Every page below has a Markdown twin.",
    ...sections.map((s) => `## ${s.name}\n\n${s.pages.map((p) => `- [${p.title}](${p.path}): ${p.about}`).join("\n")}`)
  ].join("\n\n") + "\n"
