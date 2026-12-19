/**
 * The guides' pages, on the design system: /guides, every guide on a card under its group, and a page for each
 * guide. A guide's page is its page document (Page.ts) set in the guides' frame: the list of every guide on the
 * left, the guide in the middle, and the list of its own sections on the right where there is room. Its blocks keep
 * their ids, so a link, the list of its sections and the character's tours each find a block by its id; a drawing's
 * marks carry `data-mark`, so a tour finds a part of it too.
 *
 * A guide's drawings are the library's, drawn at build time as SVG in the page; nothing on these pages hydrates. A
 * block that shows one of the catalog's examples draws it as its sheet does (in its look, with the drawings it adds)
 * and shows the code it runs, which the docs' tests run as well.
 */
import { DiagramView, Responsive } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { Markdown, MarkdownParser } from "effect/ui/html"
import { type Drawing, matchDrawing } from "./draw.ts"
import type { Example } from "./Example.ts"
import type { Key } from "./keys.ts"
import * as Page from "./Page.ts"
import { type Built, builtSentence, page } from "./shell.ts"
import { Article, ArticleBlock, ArticleHeading } from "./ui/Article.ts"
import { Button } from "./ui/Button.ts"
import { CardGrid } from "./ui/CardGrid.ts"
import { CodeBlock } from "./ui/CodeBlock.ts"
import type { Content, H } from "./ui/Design.ts"
import { DocsLayout } from "./ui/DocsLayout.ts"
import { Figure } from "./ui/Figure.ts"
import { GuideCard, most } from "./ui/GuideCard.ts"
import { Hero } from "./ui/Hero.ts"
import { Masonry } from "./ui/Masonry.ts"
import { Note } from "./ui/Note.ts"
import { Page as PageFrame } from "./ui/Page.ts"
import { Prose } from "./ui/Prose.ts"
import { Section } from "./ui/Section.ts"
import { SideNav } from "./ui/SideNav.ts"
import { Toc } from "./ui/Toc.ts"

/** The guides' groups, in the list's order. */
export const groups = ["Start", "Drawing", "Checking", "Going further"] as const
export type Group = (typeof groups)[number]

/** /guides, which the navigation bar's Guides links. */
export const guidesPath = "/guides"
export const guidePath = (id: string): string => `${guidesPath}/${id}`

export const title = "Guides"
export const lede = "How to read a diagram from its text, check it and draw it to fit, and how to use the library " +
  "from the command line, an agent or an Effect program."

/** A guide as the guides' pages list it: its document, its group, and the types its drawings draw. */
export interface Listed {
  readonly doc: Page.Page
  readonly group: Group
  /** The types its drawings draw, in its order, for its card's strip. */
  readonly types: ReadonlyArray<Key | "custom">
}

/** How the build has drawn an example a guide shows. */
export interface Shown {
  readonly example: Example
  /** Its drawing in its own look: every form, or one width. */
  readonly drawing: Drawing
  /** Its drawing's description, cut to a sentence. */
  readonly alt: string
  /** The drawings it adds under its own, each with its caption, in one scheme when it names one. */
  readonly also: ReadonlyArray<
    { readonly caption: string; readonly drawing: Drawing; readonly scheme?: "light" | "dark" | undefined }
  >
  /** The playground with its text, or nothing for a type of its own. */
  readonly href?: string | undefined
  /** The file its text is offered as: `<id>.mmd`. */
  readonly file: string
}

/** What a guide's page draws: the drawings of its diagram blocks, and the examples it shows by id. */
export interface Drawn {
  readonly drawings: ReadonlyMap<string, Drawing>
  readonly shown: (example: string) => Shown | undefined
}

/** The most lines of an example's code a block shows before the rest scrolls inside it. */
export const codeLines = 32

/**
 * A drawing taller than this, in px, shows `drawingMost` of its height on its plate, and the rest scrolls inside it:
 * a guide goes on past it.
 */
export const drawingTallest = 1200
export const drawingMost = 900

/** A drawing's height in its tallest form. */
const heightOf: (d: Drawing) => number = /*#__PURE__*/ matchDrawing({
  forms: (d) => Number.ReducerMax.combineAll(Array.map(d.forms, (f) => f.scene.height)),
  at: (d) => d.scene.height
})
const mostOf = (d: Drawing): { readonly most?: number } => heightOf(d) > drawingTallest ? { most: drawingMost } : {}

/** Every guide, by group, as the list beside a guide's page names them. */
const navGroups = (listed: ReadonlyArray<Listed>) =>
  Array.filter(
    Array.map(groups, (g) => ({
      title: g,
      links: Array.map(
        Array.filter(listed, (l) => l.group === g),
        (l) => ({ href: guidePath(l.doc.id), label: l.doc.title })
      )
    })),
    (g) => g.links.length > 0
  )

const nav = (h: H, listed: ReadonlyArray<Listed>, current?: string) =>
  SideNav(h, { label: "Guides", groups: navGroups(listed), ...(current === undefined ? {} : { current }) })

const markdown = (h: H, text: string) => Markdown.view(h, MarkdownParser.parseMarkdownLenient(text).document)

/** A drawing as a guide sets it: every form under container queries, or the one scene, which scales down to fit. */
const drawingView = (h: H, d: Drawing, label: string, scheme: "light" | "dark" | "auto" = "auto"): Content =>
  matchDrawing(d, {
    forms: (f) => Responsive(h, f.forms, { label, scheme }),
    at: (a) => DiagramView(h, a.scene, { label, scheme })
  })

/** The headings a guide's list of sections names: its sections', not those inside them. */
export const sections = (doc: Page.Page): ReadonlyArray<{ readonly href: string; readonly label: string }> =>
  Array.flatMap(doc.blocks, (b) => (Page.isHeading(b) && b.level === 2 ? [{ href: `#${b.id}`, label: b.text }] : []))

/** The drawings an example adds (all, or the first `kept`): one or two each on a plate, more in columns. */
const alsoView = (h: H, s: Shown, id: string, kept: true | number): ReadonlyArray<Content> => {
  const figures = Array.map(typeof kept === "number" ? s.also.slice(0, kept) : s.also, (a, i) => ({
    key: `${id}-also-${i + 1}`,
    item: Figure(h, {
      caption: a.caption,
      ...mostOf(a.drawing),
      children: drawingView(h, a.drawing, a.caption, a.scheme)
    })
  }))
  if (figures.length <= 2) return Array.map(figures, (f) => f.item)
  return [Masonry(h, { label: `${s.example.title}: the drawings it adds`, items: figures })]
}

/** An example a guide shows: its drawing on a plate, the drawings it adds, its text, and its code. */
const shows = (h: H, b: typeof Page.Shows.Type, s: Shown): ReadonlyArray<Content | null> => {
  const e = s.example
  const play = s.href === undefined
    ? undefined
    : Button(h, { label: "Open in the playground", href: s.href, size: "sm", variant: "ghost" })
  const main = Figure(h, {
    caption: e.title,
    end: play,
    ...mostOf(s.drawing),
    children: drawingView(h, s.drawing, s.alt)
  })
  const code = e.code
  return [
    main,
    ...(b.also === false ? [] : alsoView(h, s, b.id, b.also ?? true)),
    b.text === true ? CodeBlock(h, { code: e.text, title: s.file }) : null,
    code === undefined || b.code === false ? null : CodeBlock(h, {
      code: String.trimEnd(code.text),
      title: code.file,
      ...(String.split(String.trimEnd(code.text), "\n").length > codeLines + 4 ? { lines: codeLines } : {})
    })
  ]
}

/** One block of a guide as its page sets it, under its id. */
export const guideBlock = (h: H, doc: Page.Page, drawn: Drawn, b: Page.Block): Content => {
  const block = (drawing: boolean, ...children: ReadonlyArray<Content | null>) =>
    ArticleBlock(h, { id: b.id, drawing, children: Array.filter(children, (c): c is Content => c !== null) })
  return Page.Block.match(b, {
    heading: (x) => ArticleHeading(h, { id: x.id, level: x.level, text: x.text }),
    text: (x) => block(false, Prose(h, { markdown: x.text })),
    note: (x) => block(false, Note(h, { children: [markdown(h, x.text)] })),
    code: (x) =>
      block(
        false,
        CodeBlock(h, {
          code: x.code,
          ...(x.runs === undefined ? {} : { title: Array.lastNonEmpty(String.split(x.runs, "/")) })
        })
      ),
    diagram: (x) => {
      const d = drawn.drawings.get(x.id)
      return block(
        true,
        Figure(h, {
          caption: x.caption ?? doc.title,
          children: d === undefined ? null : drawingView(h, d, x.caption ?? "")
        })
      )
    },
    example: (x) => {
      const d = drawn.drawings.get(x.id)
      return block(
        true,
        CodeBlock(h, { code: x.code, title: x.lang }),
        Figure(h, { caption: doc.title, children: d === undefined ? null : drawingView(h, d, doc.title) })
      )
    },
    blank: (x) => block(false, Prose(h, { markdown: x.prompt })),
    shows: (x) => {
      const s = drawn.shown(x.example)
      if (s === undefined) throw new Error(`guide ${doc.id}: block ${x.id} shows ${x.example}, which is no example`)
      return block(true, ...shows(h, x, s))
    }
  })
}

/** One block alone, as a guide's page renders it: the markup a character's edit puts in. */
export const GuideBlockView = (shown: Drawn["shown"]) =>
(
  doc: Page.Page,
  drawings: ReadonlyMap<string, Drawing>,
  b: Page.Block
) => page("GuideBlockView", doc.title, doc.lede, (h) => guideBlock(h, doc, { drawings, shown }, b))

/** A guide's page: every guide beside it, the guide, and its sections where there is room. */
export const GuidePage = (built: Built, listed: ReadonlyArray<Listed>, doc: Page.Page, drawn: Drawn) =>
  page("GuidePage", `${doc.title} · effect-diagram`, doc.lede, (h: H) =>
    PageFrame(h, {
      current: guidesPath,
      built: builtSentence(built),
      children: [
        DocsLayout(h, {
          nav: nav(h, listed, guidePath(doc.id)),
          aside: Toc(h, { links: sections(doc) }),
          children: h.div.children(
            Hero(h, { title: doc.title, lede: doc.lede }),
            Article(h, { children: Array.map(doc.blocks, (b) => guideBlock(h, doc, drawn, b)) })
          )
        })
      ]
    }))

/** /guides: every guide on a card under its group, beside the list of them. */
export const GuidesPage = (built: Built, listed: ReadonlyArray<Listed>) =>
  page("GuidesPage", `${title} · effect-diagram`, lede, (h: H) =>
    PageFrame(h, {
      current: guidesPath,
      built: builtSentence(built),
      children: [
        DocsLayout(h, {
          nav: nav(h, listed),
          children: h.div.children(
            Hero(h, { title, lede }),
            ...Array.map(groups, (g) => {
              const of = Array.filter(listed, (l) => l.group === g)
              return of.length === 0 ? null : Section(h, {
                id: String.replace(String.toLowerCase(g), /\s+/g, "-"),
                title: g,
                children: [
                  CardGrid(h, {
                    label: `${g}: guides`,
                    items: Array.map(of, (l) => ({
                      key: l.doc.id,
                      item: GuideCard(h, {
                        href: guidePath(l.doc.id),
                        title: l.doc.title,
                        about: l.doc.lede,
                        types: l.types.slice(0, most)
                      })
                    }))
                  })
                ]
              })
            })
          )
        })
      ]
    }))

/** /guides' `.md` twin: every guide by group, each linking to its own twin. */
export const guidesMd = (listed: ReadonlyArray<Listed>): string =>
  Array.join([
    `# ${title}`,
    `> ${lede}`,
    ...Array.map(groups, (g) =>
      `## ${g}\n\n${
        Array.join(
          Array.map(Array.filter(listed, (l) => l.group === g), (l) =>
            `- [${l.doc.title}](${guidePath(l.doc.id)}.md): ${l.doc.lede}`),
          "\n"
        )
      }`)
  ], "\n\n") + "\n"
