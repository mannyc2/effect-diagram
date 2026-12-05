/**
 * The pages, rendered on the server as the build renders them. The plain guide and the 33 type pages decode as page
 * documents, also from their JSON (the form step 14's patches edit), and every anchor they offer is on the rendered
 * page: each block's id, and each part its drawings draw as a `data-mark`. A sheet's drawing is SVG with no script,
 * an example with `drag` leaves its board's place for the island, and each route's `.md` twin holds its text.
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { HtmlServer } from "effect/ui/html"
import { describe, expect, it } from "vitest"
import { plain, types as own } from "../guides/plain.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import { renderBlocks } from "../src/character/pages.ts"
import { at, drawBlocks, forms, marksOf, partsOf, prepare, scenesOf, widths } from "../src/draw.ts"
import type { Example } from "../src/Example.ts"
import { examples, read } from "../src/files.ts"
import { exampleMd, pageMd } from "../src/markdown.ts"
import * as Page from "../src/Page.ts"
import { typePage } from "../src/typePage.ts"
import { isKey, keys, names } from "../src/types.ts"
import type { Key } from "../src/types.ts"
import { DocumentPage, SheetPage } from "../src/views.ts"
import type { Site } from "../src/views.ts"

const site: Site = { version: "0.0.0", effect: "4.2.0", commit: "00000000", day: "2026-12-03", names }
const once = { budget: 0, static: true } as const
const all = await examples()

const keyOf = (e: Example): Key => {
  const key = e.types[0] ?? ""
  if (!isKey(key)) throw new Error(`${e.id}: ${key} is not a type`)
  return key
}
// A type's one-liner, as the build picks it: its first level-1 example in the catalog's order.
const place = (e: Example): number => catalog.findIndex((r) => r.id === e.id)
const oneLiner = (key: Key): Example => {
  const e = all.filter((x) => x.types[0] === key && x.level === 1).sort((a, b) => place(a) - place(b))[0]
  if (e === undefined) throw new Error(`no level-1 ${key} example`)
  return e
}
const attr = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const docs: ReadonlyArray<{ readonly doc: Page.Page; readonly own: typeof own | Record<string, never> }> = [
  { doc: plain(read), own },
  ...keys.map((key) => ({ doc: typePage({ key, example: oneLiner(key), examples: [] }), own: {} }))
]

const json = Schema.fromJsonString(Page.Page)

describe.each(docs.map((d) => [d.doc.id, d] as const))("the page document %s", (_, { doc, own: types }) => {
  it("decodes, also from its JSON", () => {
    expect(Schema.decodeSync(json)(Schema.encodeSync(json)(doc))).toEqual(doc)
  })

  it("has every anchor it offers on its rendered page, no id twice, and no script", async () => {
    const drawings = drawBlocks(doc, types)
    const page = await Effect.runPromise(HtmlServer.renderToHtml(DocumentPage(site, doc, drawings), {}, once))
    const parts = (block: string): ReadonlyArray<string> => {
      const d = drawings.get(block)
      return d === undefined ? [] : [...new Set(scenesOf(d).flatMap(partsOf))]
    }
    const anchors = Page.anchors(doc, parts)
    expect(anchors.length).toBeGreaterThanOrEqual(doc.blocks.length)
    for (const anchor of anchors) {
      const [block = "", part] = anchor.split(/#(.*)/s)
      expect(page.html, anchor).toContain(`id="${block}"`)
      if (part === undefined) continue
      const d = drawings.get(block)
      const marks = d === undefined ? [] : scenesOf(d).flatMap((scene) => marksOf(scene, part))
      expect(marks.some((id) => page.html.includes(`data-mark="${attr(id)}"`)), anchor).toBe(true)
    }
    const ids = [...page.html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
    expect(page.html).not.toMatch(/<script/i)
  })

  it("has a .md twin with every heading and code block", () => {
    const md = pageMd(doc)
    for (const b of doc.blocks) {
      if (b._tag === "heading") expect(md).toContain(`${"#".repeat(b.level)} ${b.text}`)
      if (b._tag === "code") expect(md).toContain(b.code)
    }
  })
})

describe("an example's sheet", () => {
  const sheet = async (e: Example, board: boolean) => {
    const p = prepare(e.format, e.text, keyOf(e))
    const fit = widths.map((width) => ({ width, problems: at(p, width).problems }))
    const guide = { id: "plain", title: plain(read).title }
    const input = { example: e, key: keyOf(e), found: p.found, fit, prev: undefined, next: undefined, guide, board }
    const drawing = { _tag: "forms", forms: forms(p) } as const
    const page = await Effect.runPromise(HtmlServer.renderToHtml(SheetPage(site, { ...input, drawing }), {}, once))
    const md = exampleMd({ example: e, name: names[keyOf(e)], key: keyOf(e), guide, found: p.found, fit })
    return { page: page.html, md }
  }

  it("draws as SVG with its parts anchored and no script, and gives its exact text", async () => {
    const e = oneLiner("flowchart")
    const { md, page } = await sheet(e, false)
    expect(page).toContain("<svg")
    expect(page).toContain(`data-mark="nodes/`)
    expect(page).not.toMatch(/<script/i)
    expect(page).toContain(`href="/e/${e.id}.mmd"`)
    expect(page).toContain(`href="/t/flowchart"`)
    expect(page).toContain(`href="/g/plain"`)
    expect(md).toContain(e.text)
  })

  it("leaves a board's place for its island when the example drags", async () => {
    const e = all.find((x) => x.features.includes("drag"))
    if (e === undefined) throw new Error("no example drags")
    const { page } = await sheet(e, true)
    expect(page).toContain(`data-island="Board"`)
    expect(page).not.toContain("<svg")
  })
})

/** Each form class a page's container rules name, with every rule naming it: a name two drawings share has one. */
const formRules = (html: string): ReadonlyMap<string, ReadonlySet<string>> => {
  const out = new Map<string, Set<string>>()
  for (
    const [rule, name = ""] of html.matchAll(
      /\.(ed-r\d+-[\w-]+)\{display:none\}@container [^{]+\{\.\1\{display:block\}\}/g
    )
  ) {
    out.set(name, (out.get(name) ?? new Set<string>()).add(rule))
  }
  return out
}
const formClasses = (html: string): ReadonlySet<string> =>
  new Set([...html.matchAll(/class="(ed-r\d+-[\w-]+)"/g)].map((m) => m[1] ?? ""))

describe("two responsive drawings on one page", () => {
  const flow = all.find((e) => e.id === "flowchart-format-render")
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

  it("keep their own forms, as the page renders them and as a tour's edit adds one", async () => {
    // The docs once renamed an added block's classes (renderBlocks), since every drawing named its forms alike.
    const drawings = drawBlocks(doc, {})
    const { html } = await Effect.runPromise(HtmlServer.renderToHtml(DocumentPage(site, doc, drawings), {}, once))
    const froms = (id: string) => {
      const d = drawings.get(id)
      return d?._tag === "forms" ? d.forms.map((f) => f.from) : []
    }
    expect(froms("flow")).toEqual([320, 544, 815])
    expect(froms("pie")).not.toEqual(froms("flow"))
    const [a, b] = [
      html.slice(html.indexOf(`id="flow"`), html.indexOf(`id="pie"`)),
      html.slice(html.indexOf(`id="pie"`))
    ]
    expect([formClasses(a).size, formClasses(b).size]).toEqual([3, froms("pie").length])
    expect([...formClasses(b)].filter((name) => formClasses(a).has(name))).toEqual([])
    const added = renderBlocks({})(doc, ["pie"])["pie"] ?? ""
    expect([...formClasses(added)].filter((name) => formClasses(a).has(name))).toEqual([])
    for (const [name, rules] of formRules(html + added)) expect(rules.size, name).toBe(1)
    // The plain guide's drawings have the same breakpoints, so they share their classes, and with them one rule.
    const guide = plain(read)
    const page = await Effect.runPromise(
      HtmlServer.renderToHtml(DocumentPage(site, guide, drawBlocks(guide, own)), {}, once)
    )
    expect(formClasses(page.html).size).toBeGreaterThan(0)
    for (const [name, rules] of formRules(page.html)) expect(rules.size, name).toBe(1)
  })
})
