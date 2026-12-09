/**
 * The homepage: what the library does, shown by the library. Under the title, one example drawn on a plate beside
 * its text; then a drawing in a room the reader narrows, which changes form instead of shrinking; how to install the
 * library and draw a first diagram, in code the repository's tests run; and an example from each area, on cards that
 * open the playground, under a heading that leads to every example. Every drawing is the library's, drawn at build
 * time; the room's slider is plain DOM (islands/roomWidth.ts). Its `.md` twin says the same in Markdown.
 */
import { Responsive } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { type Card, cardItem, type Forms } from "./examplesPage.ts"
import { type Built, builtSentence, page } from "./shell.ts"
import { CodeBlock } from "./ui/CodeBlock.ts"
import type { H } from "./ui/Design.ts"
import { Hero } from "./ui/Hero.ts"
import { Masonry } from "./ui/Masonry.ts"
import { Page } from "./ui/Page.ts"
import { edgesOf, Room, widestOf } from "./ui/Room.ts"
import { Section } from "./ui/Section.ts"
import { Tabs } from "./ui/Tabs.ts"

/** The example on the plate under the title, beside its Mermaid. */
export const plateId = "sequence-oauth-pkce"

/** The example in the room: the library's own pipeline, which has a form for each of three widths. */
export const roomId = "flowchart-format-render"

/** What the homepage shows. */
export interface HomeContent {
  /** The example on the plate under the title: its card, its forms at the plate's widths, and its Mermaid. */
  readonly plate: { readonly card: Card; readonly forms: Forms; readonly text: string }
  /** The example in the room: its card, every form it has, and the forms' file a change of form plays between. */
  readonly room: { readonly card: Card; readonly forms: Forms; readonly file: string }
  /** The commands that install the library, as its README gives them. */
  readonly install: string
  /** A first drawing: its file's name and its code, the READMEs' own, which the repository's tests run. */
  readonly first: { readonly name: string; readonly code: string }
  /** An example from each area but the plate's, on cards. */
  readonly examples: ReadonlyArray<Card>
}

/** The commands under a README's `## Install`, its first `sh` block: the homepage's install, word for word. */
export const installOf = (readme: string): string | undefined => {
  const commands = /## Install\s+```sh\n([\s\S]*?)```/.exec(readme)?.[1]
  return commands === undefined ? undefined : String.trim(commands)
}

export const title = "Diagrams from text, drawn to fit"

export const lede =
  "effect-diagram reads 33 kinds of diagram from Mermaid text, tells you what is wrong with one and " +
  "how to fix it, and draws it as SVG that re-forms to the width it has."

const sections = {
  room: {
    title: "Drawings change form instead of shrinking",
    lede: "The library lays a drawing out for the width it has: at a phone's width it takes a narrower form, " +
      "so its words stay readable."
  },
  install: {
    title: "Install",
    lede: "Add the library and Effect. A diagram is a model: draw one, and write what it draws as SVG."
  },
  examples: {
    title: "Examples",
    lede: "Diagrams of protocols, releases, codebases and public data, each drawn by the library from its text."
  }
} as const

export const HomePage = (built: Built, c: HomeContent) =>
  page("HomePage", `effect-diagram: ${String.toLowerCase(title)}`, lede, (h: H) =>
    Page(h, {
      built: builtSentence(built),
      width: "page",
      children: [
        Hero(h, {
          size: "home",
          title,
          lede,
          actions: [
            { label: "Browse examples", href: "/examples", variant: "primary" },
            { label: "Open the playground", href: "/play" }
          ]
        }),
        Tabs(h, {
          name: "plate",
          label: "Show",
          caption: c.plate.card.title,
          size: "first",
          list: "below",
          frame: "plate",
          tabs: [
            {
              id: "drawing",
              label: "Drawing",
              pane: Responsive(h, c.plate.forms, { label: c.plate.card.alt, scheme: "auto" })
            },
            { id: "text", label: "Mermaid", pane: CodeBlock(h, { code: c.plate.text }) }
          ]
        }),
        Section(h, {
          id: "forms",
          ...sections.room,
          children: [
            Room(h, {
              id: "room",
              caption: c.room.card.title,
              widest: widestOf(c.room.forms),
              edges: edgesOf(c.room.forms),
              forms: c.room.file,
              children: Responsive(h, c.room.forms, { label: c.room.card.alt, scheme: "auto" })
            })
          ]
        }),
        Section(h, {
          id: "install",
          ...sections.install,
          children: [CodeBlock(h, { code: c.install }), CodeBlock(h, { code: c.first.code, title: c.first.name })]
        }),
        Section(h, {
          id: "examples",
          ...sections.examples,
          href: "/examples",
          children: [Masonry(h, { label: "Examples", items: Array.map(c.examples, (x) => cardItem(h, x)) })]
        })
      ]
    }))

const listed = (cards: ReadonlyArray<Card>): string =>
  Array.join(Array.map(cards, (card) => `- [${card.title}](/e/${card.id}.md): ${card.story}`), "\n")

/** The homepage's `.md` twin: the same parts, the drawings as the texts they are drawn from. */
export const homeMd = (c: HomeContent): string =>
  Array.join([
    "# effect-diagram",
    `> ${lede}`,
    `## ${c.plate.card.title}`,
    c.plate.card.story,
    "```mermaid\n" + c.plate.text + "\n```",
    `## ${sections.room.title}`,
    sections.room.lede,
    listed([c.room.card]),
    `## ${sections.install.title}`,
    sections.install.lede,
    "```sh\n" + c.install + "\n```",
    "```ts\n" + c.first.code + "\n```",
    `## ${sections.examples.title}`,
    sections.examples.lede,
    listed(c.examples),
    "Every example, by area and type: [/examples.md](/examples.md)."
  ], "\n\n") + "\n"
