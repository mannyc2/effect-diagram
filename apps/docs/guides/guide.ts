/**
 * What a guide is, and the blocks it is written in. A guide is a page document (src/Page.ts) under a group of the
 * guides' list: headings, Markdown, code from files the tests run, drawings, and the catalog's examples, each shown
 * by id as its sheet draws it, with the code it runs. A guide's own types, beyond the 33, draw its diagrams whose
 * source names them.
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { Group } from "../src/guidesPage.ts"
import * as Page from "../src/Page.ts"

export interface Guide {
  readonly group: Group
  /** The page, given a way to read a file under `apps/docs` (the build and the tests each read them). */
  readonly page: (read: (file: string) => string) => Page.Page
  /** The files its code blocks show whole, under `apps/docs`, which the tests run. */
  readonly files?: Readonly<Record<string, string>>
  /** Its own types, beyond the 33: a diagram block whose source names one is drawn with it. */
  readonly types?: Readonly<Record<string, Diagram.Any>>
}

/** Makes a guide's page, decoding it (a block that does not decode throws, naming the guide). */
export const page = (input: Page.Page): Page.Page => Page.make(input)

/** A section's heading: its id is the section's anchor (`/guides/<id>#<heading>`). */
export const section = (id: string, text: string): Page.Block => ({ _tag: "heading", id, level: 2, text })

/** A heading inside a section. */
export const sub = (id: string, text: string): Page.Block => ({ _tag: "heading", id, level: 3, text })

/** Running text, in Markdown. */
export const text = (id: string, ...lines: ReadonlyArray<string>): Page.Block => ({
  _tag: "text",
  id,
  text: Array.join(lines, "\n\n")
})

/** A note the reader should not miss. */
export const note = (id: string, text: string): Page.Block => ({ _tag: "note", id, text })

/** A file shown whole, which the tests run. */
export const file = (id: string, path: string, read: (file: string) => string): Page.Block => ({
  _tag: "code",
  id,
  lang: String.endsWith(path, ".ts") ? "ts" : "text",
  code: String.trimEnd(read(path)),
  runs: path
})

/** Code or a command, as written. */
export const code = (id: string, lang: string, code: string): Page.Block => ({ _tag: "code", id, lang, code })

/** A drawing of a text, with its caption. */
export const drawing = (id: string, diagram: Page.Source, caption: string): Page.Block => ({
  _tag: "diagram",
  id,
  diagram,
  caption
})

/** One of the catalog's examples, as its sheet draws it, with its code (src/Page.ts's `Shows`). */
export const shows = (
  id: string,
  example: string,
  options: {
    readonly text?: boolean
    readonly also?: boolean | number
    readonly code?: boolean
  } = {}
): Page.Block => ({ _tag: "shows", id, example, ...options })
