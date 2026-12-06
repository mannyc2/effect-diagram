/**
 * /examples: every drawn example on a card, in columns with no holes (ui/Masonry.ts), under a search and a type
 * picker. A card opens its example in the playground, which reads its text from the file beside the drawing
 * (islands/playExample.ts); an example of a type of its own, which the playground does not draw, goes nowhere.
 *
 * The cards come in rounds: each type's first example, then each type's second, and so on, the types with the most
 * examples first, so the page opens on every type at once rather than on a run of one. The search and the picker
 * work in place once islands/examples.ts is in; before it, the search is a form, each type a link, and the page
 * shows every card. Its `.md` twin lists every example by type, each linking to its own twin.
 */
import type { Key } from "./keys.ts"
import { type Built, builtSentence, page } from "./shell.ts"
import type { H } from "./ui/Design.ts"
import { ExampleCard } from "./ui/ExampleCard.ts"
import { Filters } from "./ui/Filters.ts"
import { Hero } from "./ui/Hero.ts"
import { Masonry } from "./ui/Masonry.ts"
import { Note } from "./ui/Note.ts"
import { Page } from "./ui/Page.ts"
import { tallest } from "./ui/samples.ts"
import { SearchField } from "./ui/SearchField.ts"
import { type Choice, typeChoices, TypePicker } from "./ui/TypePicker.ts"

export const path = "/examples"

/** An example as its card draws it. */
export interface Card {
  readonly id: string
  readonly title: string
  /** Its first sentence or two, for the `.md` twin. */
  readonly story: string
  readonly type: Key | "custom"
  readonly typeName: string
  /** The playground with its text, or nothing for a type of its own. */
  readonly href?: string | undefined
  /** Its drawing at a phone's width, as a file (`/e/<id>.svg`), and that drawing's size. */
  readonly src: string
  readonly width: number
  readonly height: number
  /** The drawing's description, cut to a sentence: the image's alt text. */
  readonly alt: string
}

/** The playground with an example's text: it names the example, and the playground fetches its text. */
export const playHref = (id: string, format: string, type: Key | "custom"): string | undefined =>
  type === "custom"
    ? undefined
    : `/play?format=${format}${format === "mermaid" ? "" : `&type=${type}`}&example=${id}`

/**
 * The cards in rounds: each type's first, then each type's second, and so on, the types with the most first (in
 * the order they first come, when two have as many). Each type's own keep the order they came in.
 */
export const rounds = <A>(items: ReadonlyArray<A>, typeOf: (a: A) => string): ReadonlyArray<A> => {
  const byType = new Map<string, Array<A>>()
  for (const item of items) {
    const t = typeOf(item)
    byType.set(t, [...(byType.get(t) ?? []), item])
  }
  const types = [...byType.values()].sort((a, b) => b.length - a.length)
  const longest = types[0]?.length ?? 0
  return Array.from({ length: longest }, (_, round) => types.flatMap((list) => list.slice(round, round + 1))).flat()
}

/** How many cards' drawings load at once rather than when they near the screen: about the first screenful. */
const eager = 6

const plural = (n: number): string => (n === 1 ? "1 example" : `${n.toLocaleString("en-US")} examples`)

const lede = "Diagrams of protocols, releases, codebases and public data, each drawn by the library from its text."

export const ExamplesPage = (built: Built, cards: ReadonlyArray<Card>) => {
  const have = new Set<string>(cards.map((c) => c.type))
  const choices: ReadonlyArray<Choice> = typeChoices(path, (t) => have.has(t))
  return page(
    "ExamplesPage",
    "Examples · effect-diagram",
    `${plural(cards.length)} across the diagram types effect-diagram reads and draws, each drawn from its text.`,
    (h: H) =>
      Page(h, {
        current: path,
        built: builtSentence(built),
        width: "page",
        children: [
          Hero(h, { title: "Examples", lede }),
          Filters(h, {
            status: plural(cards.length),
            children: [
              SearchField(h, { action: path, placeholder: "Search the examples" }),
              TypePicker(h, { id: "types", choices })
            ]
          }),
          h.div.attrs({ id: "examples-empty", hidden: "" }).children(
            Note(h, {
              children: [
                "No example has all these words in its title, its type or its drawing. ",
                h.a.attrs({ href: path }).children("Show every example")
              ]
            })
          ),
          Masonry(h, {
            label: "Examples",
            items: cards.map((c, i) => ({
              key: c.id,
              item: ExampleCard(h, {
                id: c.id,
                title: c.title,
                type: c.type,
                typeName: c.typeName,
                ...(c.href === undefined ? {} : { href: c.href }),
                tall: c.height > c.width * tallest,
                children: h.img.attrs({
                  src: c.src,
                  alt: c.alt,
                  width: `${c.width}`,
                  height: `${c.height}`,
                  decoding: "async",
                  ...(i < eager ? {} : { loading: "lazy" })
                })
              })
            }))
          })
        ]
      })
  )
}

/** The `.md` twin: every example by type, the types by name, each linking to the example's own twin. */
export const examplesMd = (cards: ReadonlyArray<Card>): string => {
  const types = [...new Set(cards.map((c) => c.typeName))].sort((a, b) => a.localeCompare(b))
  return [
    "# Examples",
    `> ${lede}`,
    `${plural(cards.length)}. Each opens in the playground (\`/play?example=<id>\`), which reads its text from ` +
    "`/e/<id>.mmd` (or `.yaml`, `.json`, `.txt`); its drawing at a phone's width is `/e/<id>.svg`.",
    ...types.map((name) =>
      `## ${name}\n\n${
        cards.filter((c) => c.typeName === name).map((c) => `- [${c.title}](/e/${c.id}.md): ${c.story}`).join("\n")
      }`
    )
  ].join("\n\n") + "\n"
}
