/**
 * The examples' pages, each under the same title and the tabs that lead to the others: /examples, every area's
 * examples (areas.ts) by type, and a page for each area. An area's page draws one of its examples large, re-forming
 * to the width it has, then each of its types in turn. A type's heading is its name, linking to the type's page, and
 * what it is for; under it, its examples on cards in columns with no holes (ui/Masonry.ts). A card opens its example
 * in the playground, which fetches its text (islands/playExample.ts); an example of a type of its own, which the
 * playground does not draw, goes nowhere.
 *
 * Each area's `.md` twin lists its examples by type, each linking to the example's own twin; /examples.md lists
 * every area's, as the index of them all.
 */
import type * as Scene from "effect-diagram/Scene"
import { Responsive } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { allPath, type Area, areaPath, tabsId, type TypeKey } from "./areas.ts"
import { type Built, builtSentence, page } from "./shell.ts"
import { Button } from "./ui/Button.ts"
import type { Content, H } from "./ui/Design.ts"
import { ExampleCard } from "./ui/ExampleCard.ts"
import { Figure } from "./ui/Figure.ts"
import { Hero } from "./ui/Hero.ts"
import { Masonry } from "./ui/Masonry.ts"
import { Page } from "./ui/Page.ts"
import { tallest } from "./ui/samples.ts"
import { Section } from "./ui/Section.ts"
import { areaTabs, TabNav } from "./ui/TabNav.ts"
import { TypeIcon } from "./ui/TypeIcon.ts"

export { playHref } from "./playLink.ts"

/** An example as its card draws it. */
export interface Card {
  readonly id: string
  readonly title: string
  /** Its first sentence or two, for the `.md` twin. */
  readonly story: string
  readonly type: TypeKey
  /** The playground with its text, or nothing for a type of its own. */
  readonly href?: string | undefined
  /** Its drawing at a phone's width, as a file (`/e/<id>.svg`), and that drawing's size. */
  readonly src: string
  readonly width: number
  readonly height: number
  /** The drawing's description, cut to a sentence: the image's alt text. */
  readonly alt: string
}

/** A type as the examples' pages head its examples: its name, what it is for, and its page, which the name links. */
export interface TypeHead {
  readonly key: TypeKey
  readonly name: string
  readonly use: string
  readonly href: string
}

/** A drawing's forms, as `Responsive` takes them: each from the width it starts at. */
export type Forms = ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>

/** What an area's page shows. */
export interface AreaContent {
  readonly area: Area
  /** The example drawn large, and its forms at the widths its plate has. */
  readonly featured: { readonly card: Card; readonly forms: Forms }
  /**
   * Its types in its order, each with all its examples, the featured one too, whose card the area's page leaves out
   * (and a type with no other example with it) and /examples keeps.
   */
  readonly types: ReadonlyArray<{ readonly head: TypeHead; readonly cards: ReadonlyArray<Card> }>
}

/** The most room a featured drawing has: the page's 1,240 px, less the plate's padding (ui/Figure.css). */
export const plateWidest = 1176

/**
 * The widths beyond the library's own forms that a featured drawing is drawn at: a tablet's plate, and the page's
 * widest but for a laptop's last few pixels. A chart has one form, drawn as narrow as it can be, where a plate has
 * the room to draw it wide.
 */
export const plateWidths: ReadonlyArray<number> = [720, 1160]

const plural = (n: number): string => (n === 1 ? "1 example" : `${n.toLocaleString("en-US")} examples`)

/** Names in a list: `a, b and c`. */
const listed = (names: ReadonlyArray<string>): string =>
  names.length <= 1 ? Array.join(names, "") : `${Array.join(names.slice(0, -1), ", ")} and ${names.at(-1)}`

const lede = "Diagrams of protocols, releases, codebases and public data, each drawn by the library from its text."

/** An example's card, as a masonry holds it: the homepage's examples are cards like these. */
export const cardItem = (h: H, c: Card) => ({
  key: c.id,
  item: ExampleCard(h, {
    id: c.id,
    title: c.title,
    ...(c.href === undefined ? {} : { href: c.href }),
    tall: c.height > c.width * tallest,
    children: h.img.attrs({
      src: c.src,
      alt: c.alt,
      width: `${c.width}`,
      height: `${c.height}`,
      decoding: "async",
      loading: "lazy"
    })
  })
})

/** A type's examples under its heading: its icon and name, linking to its page, and what it is for. */
const typeSection = (h: H, head: TypeHead, cards: ReadonlyArray<Card>) =>
  Section(h, {
    id: head.key,
    title: head.name,
    icon: TypeIcon(h, { type: head.key, size: "lg" }),
    lede: head.use,
    href: head.href,
    children: [Masonry(h, { label: `${head.name} examples`, items: Array.map(cards, (c) => cardItem(h, c)) })]
  })

const countOf = (c: AreaContent): number => Number.sumAll(Array.map(c.types, (t) => t.cards.length))

/** An examples' page: the title, the tabs with its own pressed, and what it shows under them. */
const examplesPage = (
  built: Built,
  meta: { readonly title: string; readonly description: string; readonly path: string },
  body: (h: H) => ReadonlyArray<Content>
) =>
  page("ExamplesPage", meta.title, meta.description, (h: H) =>
    Page(h, {
      current: allPath,
      built: builtSentence(built),
      width: "page",
      children: [
        Hero(h, { title: "Examples", lede }),
        TabNav(h, { id: tabsId, label: "Examples by area", tabs: areaTabs(h), current: `${meta.path}#${tabsId}` }),
        ...body(h)
      ]
    }))

/** /examples: every area's examples, by type in the areas' order, the featured ones on cards like the rest. */
export const AllPage = (built: Built, all: ReadonlyArray<AreaContent>) => {
  const types = Array.flatMap(all, (c) => c.types)
  const named = Array.filter(types, (t) => t.head.key !== "custom").length
  return examplesPage(
    built,
    {
      title: "Examples · effect-diagram",
      description: `${plural(Number.sumAll(Array.map(all, countOf)))} of the ${named} types and of types of their ` +
        "own, each drawn by effect-diagram from its text.",
      path: allPath
    },
    (h) => Array.map(Array.filter(types, (t) => t.cards.length > 0), ({ cards, head }) => typeSection(h, head, cards))
  )
}

/** An area's page: its featured example drawn large, then its types' examples, the featured one's card left out. */
export const AreaPage = (built: Built, content: AreaContent) => {
  const { area, featured, types } = content
  const others = (cards: ReadonlyArray<Card>) => Array.filter(cards, (c) => c.id !== featured.card.id)
  return examplesPage(
    built,
    {
      title: `Examples: ${area.title} · effect-diagram`,
      description:
        `${plural(countOf(content))} of the ${listed(Array.map(types, (t) => t.head.name))} types, each drawn ` +
        "by effect-diagram from its text.",
      path: areaPath(area)
    },
    (h) => [
      Figure(h, {
        caption: featured.card.title,
        end: featured.card.href === undefined
          ? undefined
          : Button(h, { label: "Open in the playground", href: featured.card.href, size: "sm", variant: "ghost" }),
        children: Responsive(h, featured.forms, { label: featured.card.alt, scheme: "auto" })
      }),
      ...Array.map(
        Array.filter(types, (t) => others(t.cards).length > 0),
        ({ cards, head }) => typeSection(h, head, others(cards))
      )
    ]
  )
}

const where = "Each opens in the playground (`/play?example=<id>`), which reads its text from `/e/<id>.mmd` (or " +
  "`.yaml`, `.json`, `.txt`); its drawing at a phone's width is `/e/<id>.svg`."

const typesMd = (c: AreaContent, level: string): string =>
  Array.join(
    Array.map(c.types, ({ cards, head }) =>
      `${level} ${head.name}\n\n${head.use}\n\n${
        Array.join(
          Array.map(cards, (card) => `- [${card.title}](/e/${card.id}.md): ${card.story}`),
          "\n"
        )
      }`),
    "\n\n"
  )

/** An area's `.md` twin: its examples by type, each linking to its own twin. */
export const areaMd = (c: AreaContent): string =>
  Array.join([
    `# Examples: ${c.area.title}`,
    `> ${lede}`,
    `${plural(countOf(c))} of the ${listed(Array.map(c.types, (t) => t.head.name))} types. ${where} Every area's ` +
    "examples: [/examples.md](/examples.md).",
    typesMd(c, "##")
  ], "\n\n") + "\n"

/** /examples' twin, the index of them all: every area's examples by type, each linking to its own twin. */
export const examplesMd = (all: ReadonlyArray<AreaContent>): string =>
  Array.join([
    "# Examples",
    `> ${lede}`,
    `${plural(Number.sumAll(Array.map(all, countOf)))} in ${all.length} areas. ${where}`,
    ...Array.map(all, (c) => `## ${c.area.title}\n\n${typesMd(c, "###")}`)
  ], "\n\n") + "\n"
