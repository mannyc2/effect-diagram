/**
 * The pages, rendered on the server as the build renders them. The guides and the 33 type pages decode as page
 * documents, also from their JSON (the form step 14's patches edit), and every anchor they offer is on the rendered
 * page: each block's id, and each part its drawings draw as a `data-mark`, the drawings of the examples a guide shows
 * among them. A sheet's drawing is SVG with no script,
 * an example with `drag` leaves its board's place for the island, and each route's `.md` twin holds its text.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { guides } from "../guides/index.ts"
import { nameOf } from "../src/build/examples.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import { renderBlocks } from "../src/character/pages.ts"
import {
  at,
  drawBlocks,
  type Drawing,
  forms,
  isDrawing,
  marksOf,
  partsOf,
  prepareExample,
  scenesOf,
  widths
} from "../src/draw.ts"
import { custom, type Example } from "../src/Example.ts"
import { examples, read } from "../src/files.ts"
import { GuidePage, type Listed } from "../src/guidesPage.ts"
import { exampleMd, pageMd } from "../src/markdown.ts"
import * as Page from "../src/Page.ts"
import { typePage } from "../src/typePage.ts"
import { isKey, keys, names } from "../src/types.ts"
import type { Key } from "../src/types.ts"
import { DocumentPage, SheetPage } from "../src/views.ts"
import type { Site } from "../src/views.ts"
import { drawnOf } from "./guideDrawn.ts"
import { load } from "./load.ts"
import { isCode } from "./tags.ts"

const site: Site = { version: "0.0.0", effect: "4.2.0", commit: "00000000", day: "2026-12-03", names }
const built = { commit: "00000000", day: "2026-12-03", effect: "4.2.0" }
const once = { budget: 0, static: true } as const
/** Whether a drawing is every form, re-forming with its box. */
const isForms = /*#__PURE__*/ isDrawing("forms")
const all = await load(examples)

/** The key an example's sheet is drawn with: its first type, or custom where it brings its own diagram. */
const keyOf = (e: Example): Key | typeof custom => {
  const key = e.types[0] ?? ""
  if (isKey(key)) return key
  if (key === custom && e.diagram !== undefined) return custom
  throw new Error(`${e.id}: ${key} is not a type, or custom with its diagram`)
}
// A type's one-liner, as the build picks it: its first level-1 example in the catalog's order.
const place = (e: Example): number => Option.getOrElse(Array.findFirstIndex(catalog, (r) => r.id === e.id), () => -1)
const oneLiner = (key: Key): Example => {
  const e = Array.sortWith(Array.filter(all, (x) => x.types[0] === key && x.level === 1), place, Number.Order)[0]
  if (e === undefined) throw new Error(`no level-1 ${key} example`)
  return e
}
const attr = (s: string): string =>
  pipe(
    s,
    String.replaceAll("&", "&amp;"),
    String.replaceAll("<", "&lt;"),
    String.replaceAll(">", "&gt;"),
    String.replaceAll("\"", "&quot;")
  )

const guideDocs = Array.map(guides, (g) => ({ doc: g.page(read), group: g.group, own: g.types ?? {} }))
const listed: ReadonlyArray<Listed> = Array.map(guideDocs, ({ doc, group }) => ({ doc, group, types: [] }))
const byId = (id: string): Example | undefined => Option.getOrUndefined(Array.findFirst(all, (e) => e.id === id))

/** A page document, its drawings, and its page as the build renders it. */
interface Rendered {
  readonly doc: Page.Page
  readonly drawings: ReadonlyMap<string, Drawing>
  readonly render: () => Effect.Effect<string>
}
const html = (rendering: Effect.Effect<HtmlServer.Rendered<unknown>>): Effect.Effect<string> =>
  Effect.map(rendering, (r) => r.html)
const docs: ReadonlyArray<Rendered> = [
  ...Array.map(guideDocs, ({ doc, own }): Rendered => {
    const drawn = drawnOf(doc, own, all)
    return {
      doc,
      drawings: drawn.drawings,
      render: () => html(HtmlServer.renderToHtml(GuidePage(built, listed, doc, drawn), {}, once))
    }
  }),
  ...Array.map(keys, (key): Rendered => {
    const doc = typePage({ key, example: oneLiner(key), examples: [] })
    const drawings = drawBlocks(doc, {})
    return { doc, drawings, render: () => html(HtmlServer.renderToHtml(DocumentPage(site, doc, drawings), {}, once)) }
  })
]

const json = Schema.fromJsonString(Page.Page)

const decodeJson = Schema.decodeEffect(json)
const encodeJson = Schema.encodeEffect(json)

describe.each(Array.map(docs, (d) => [d.doc.id, d] as const))(
  "the page document %s",
  (_, { doc, drawings, render }) => {
    it.effect("decodes, also from its JSON", () =>
      Effect.gen(function*() {
        expect(yield* decodeJson(yield* encodeJson(doc))).toEqual(doc)
      }))

    it.effect("has every anchor it offers on its rendered page, no id twice, and no script", () =>
      Effect.gen(function*() {
        const page = { html: yield* render() }
        const parts = (block: string): ReadonlyArray<string> => {
          const d = drawings.get(block)
          return d === undefined ? [] : [...new Set(Array.flatMap(scenesOf(d), partsOf))]
        }
        const anchors = Page.anchors(doc, parts)
        expect(anchors.length).toBeGreaterThanOrEqual(doc.blocks.length)
        for (const anchor of anchors) {
          const [block, part] = String.split(anchor, /#(.*)/s)
          expect(page.html, anchor).toContain(`id="${block}"`)
          if (part === undefined) continue
          const d = drawings.get(block)
          const marks = d === undefined ? [] : Array.flatMap(scenesOf(d), (scene) => marksOf(scene, part))
          expect(Array.some(marks, (id) => String.includes(page.html, `data-mark="${attr(id)}"`)), anchor).toBe(true)
        }
        const ids = Array.map([...String.matchAll(page.html, / id="([^"]+)"/g)], (m) => m[1])
        expect(Array.filter(ids, (id, i) => ids.indexOf(id) !== i)).toEqual([])
        expect(page.html).not.toMatch(/<script/i)
      }))

    it("has a .md twin with every heading and code block, and the text of every example it shows", () => {
      const md = pageMd(doc, byId)
      for (const b of doc.blocks) {
        if (Page.isHeading(b)) expect(md).toContain(`${String.repeat("#", b.level)} ${b.text}`)
        if (isCode(b)) expect(md).toContain(b.code)
        if (Page.isShows(b)) expect(md).toContain(byId(b.example)?.text ?? `no example ${b.example}`)
      }
    })
  }
)

describe("an example's sheet", () => {
  const sheet = (e: Example, board: boolean) =>
    Effect.gen(function*() {
      const p = prepareExample(e)
      const fit = Array.map(widths, (width) => ({ width, problems: at(p, width).problems }))
      const guide = { id: "getting-started", title: "Getting started" }
      const input = { example: e, key: keyOf(e), found: p.found, fit, prev: undefined, next: undefined, guide, board }
      const drawing = { _tag: "forms", forms: forms(p) } as const
      const page = yield* HtmlServer.renderToHtml(SheetPage(site, { ...input, drawing }), {}, once)
      const md = exampleMd({ example: e, name: nameOf(keyOf(e)), key: keyOf(e), guide, found: p.found, fit })
      return { page: page.html, md }
    })

  it.effect("draws as SVG with its parts anchored and no script, and gives its exact text", () =>
    Effect.gen(function*() {
      const e = oneLiner("flowchart")
      const { md, page } = yield* sheet(e, false)
      expect(page).toContain("<svg")
      expect(page).toContain(`data-mark="nodes/`)
      expect(page).not.toMatch(/<script/i)
      expect(page).toContain(`href="/e/${e.id}.mmd"`)
      expect(page).toContain(`href="/t/flowchart"`)
      expect(page).toContain(`href="/guides/getting-started"`)
      expect(md).toContain(e.text)
    }))

  it.effect("leaves a board's place for its island when the example drags", () =>
    Effect.gen(function*() {
      const e = Option.getOrUndefined(Array.findFirst(all, (x) => x.features.includes("drag")))
      if (e === undefined) throw new Error("no example drags")
      const { page } = yield* sheet(e, true)
      expect(page).toContain(`data-island="Board"`)
      expect(page).not.toContain("<svg")
    }))
})

/** Each form class a page's container rules name, with every rule naming it: a name two drawings share has one. */
const formRules = (html: string): ReadonlyMap<string, ReadonlySet<string>> => {
  const out = new Map<string, Set<string>>()
  for (
    const [rule, name = ""] of String.matchAll(
      html,
      /\.(ed-r\d+-[\w-]+)\{display:none\}@container [^{]+\{\.\1\{display:block\}\}/g
    )
  ) {
    out.set(name, (out.get(name) ?? new Set<string>()).add(rule))
  }
  return out
}
const formClasses = (html: string): ReadonlySet<string> =>
  new Set(Array.map([...String.matchAll(html, /class="(ed-r\d+-[\w-]+)"/g)], (m) => m[1] ?? ""))

describe("two responsive drawings on one page", () => {
  const flow = Option.getOrUndefined(Array.findFirst(all, (e) => e.id === "flowchart-format-render"))
  if (flow === undefined) throw new Error("no flowchart-format-render example")
  const doc = Page.make({
    id: "two-drawings",
    title: "Two drawings",
    lede: "A flowchart with three forms and a pie with others, each re-forming with its own box.",
    blocks: [
      { _tag: "diagram", id: "flow", diagram: { format: flow.format, text: flow.text } },
      { _tag: "diagram", id: "pie", diagram: { format: "mermaid", text: "pie\n  \"Read\" : 3\n  \"Draw\" : 2" } }
    ]
  })

  it.effect("keep their own forms, as the page renders them and as a tour's edit adds one", () =>
    Effect.gen(function*() {
      // The docs once renamed an added block's classes (renderBlocks), since every drawing named its forms alike.
      const drawings = drawBlocks(doc, {})
      const { html } = yield* HtmlServer.renderToHtml(DocumentPage(site, doc, drawings), {}, once)
      const froms = (id: string) => {
        const d = drawings.get(id)
        return isForms(d) ? Array.map(d.forms, (f) => f.from) : []
      }
      expect(froms("flow")).toEqual([320, 544, 815])
      expect(froms("pie")).not.toEqual(froms("flow"))
      const indexIn = (text: string) => Option.getOrElse(String.indexOf(html, text), () => -1)
      const a = String.slice(html, indexIn(`id="flow"`), indexIn(`id="pie"`))
      const b = String.slice(html, indexIn(`id="pie"`))
      expect([formClasses(a).size, formClasses(b).size]).toEqual([3, froms("pie").length])
      expect(Array.filter([...formClasses(b)], (name) => formClasses(a).has(name))).toEqual([])
      const added = renderBlocks({})(doc, ["pie"])["pie"] ?? ""
      expect(Array.filter([...formClasses(added)], (name) => formClasses(a).has(name))).toEqual([])
      for (const [name, rules] of formRules(html + added)) expect(rules.size, name).toBe(1)
      // Drawings with the same breakpoints share their classes, and with them one rule: on every guide too.
      for (const { render } of docs) {
        const page = yield* render()
        for (const [name, rules] of formRules(page)) expect(rules.size, name).toBe(1)
      }
    }))
})
