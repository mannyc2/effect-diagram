/** /llms.txt: the pages' Markdown twins, by section (markdown.ts). */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { guidePath, guidesPath, lede as guidesLede, title as guidesTitle } from "../guidesPage.ts"
import { type Listed, llms } from "../markdown.ts"
import type * as Page from "../Page.ts"
import type { Built } from "./examples.ts"
import type { Guides } from "./guides.ts"
import { write } from "./site.ts"

const listed = (path: string, title: string, about: string): Listed => ({ path, title, about })

export const llmsTxt = Effect.fn("docs/build/llms/llmsTxt")(
  function*(guides: Guides, typeDocs: ReadonlyArray<Page.Page>, built: ReadonlyArray<Built>) {
    yield* write(
      "llms.txt",
      llms([
        {
          name: "Start",
          pages: [
            listed("/index.md", "effect-diagram", "what it does, how to install it, and a first drawing"),
            listed("/examples.md", "Examples", "every example by area and type, each with its text")
          ]
        },
        {
          name: "Guides",
          pages: [
            listed(`${guidesPath}.md`, guidesTitle, guidesLede),
            ...Array.map(guides.docs, ({ doc }) => listed(`${guidePath(doc.id)}.md`, doc.title, doc.lede))
          ]
        },
        { name: "Types", pages: Array.map(typeDocs, (d) => listed(`/t/${d.id}.md`, d.title, d.lede)) },
        {
          name: "Examples",
          pages: Array.map(built, (b) => listed(`/e/${b.example.id}.md`, b.example.title, b.example.story))
        },
        { name: "Tools", pages: [listed("/play.md", "Playground", "text in, the drawing and its problems out")] }
      ])
    )
  }
)
