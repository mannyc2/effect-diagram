/**
 * The homepage (homePage.ts): its title and lede over the ways to every example and to the playground; an example on
 * a plate, its drawing first and its Mermaid one press away; a drawing in a room, whose slider stays hidden until a
 * script finds the box can cross one of the drawing's edges; the install and a first drawing as it is given them, the
 * install read from the package's README; an example from each area on cards that open the playground, under a
 * heading that leads to every example; and the `.md` twin, which says the same.
 */
import * as BunServices from "@effect/platform-bun/BunServices"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import type { TypeKey } from "../src/areas.ts"
import { type Card, playHref } from "../src/examplesPage.ts"
import { type HomeContent, homeMd, HomePage, installOf, lede, plateId, roomId, title } from "../src/homePage.ts"
import { edgesOf, narrowest, widestOf } from "../src/ui/Room.ts"
import { samples } from "../src/ui/samples.ts"

const card = (id: string, title: string, type: TypeKey): Card => ({
  id,
  title,
  story: `${title}, in a sentence.`,
  type,
  href: playHref(id, "mermaid", type),
  src: `/e/${id}.svg`,
  width: 390,
  height: 300,
  alt: `${title}, drawn.`
})

const forms = samples.flowchart.forms()

const content: HomeContent = {
  plate: {
    card: card(plateId, "Where PKCE's code verifier travels", "sequence"),
    forms: samples.sequence.forms(),
    text: "sequenceDiagram\n  Client->>Server: <code_verifier> & t_m"
  },
  room: {
    card: card(roomId, "What effect-diagram does with a text", "flowchart"),
    forms,
    file: "/assets/forms-flowchart-format-render-0.json"
  },
  install: "bun add effect-diagram@beta effect",
  first: { name: "first-drawing.ts", code: "export const pets = 1 < 2 && 3 > 2" },
  examples: [card("swimlane-a", "How an RFC is published", "swimlane"), card("packet-a", "The IPv4 header", "packet")]
}

const built = { commit: "00000000", day: "2026-12-06", effect: "4.2.0" }

/** The page, rendered on the server. */
const rendered = Effect.map(
  HtmlServer.renderToHtml(HomePage(built, content), {}, { budget: 0, static: true }),
  (p) => p.html
)

const escaped = (text: string): string =>
  String.replaceAll(String.replaceAll(String.replaceAll(text, "&", "&amp;"), "<", "&lt;"), ">", "&gt;")

/** Where `text` first is in `html` (from `position` on), or -1. */
const indexIn = (html: string, text: string, position?: number): number =>
  Option.getOrElse(String.indexOf(html, text, position), () => -1)

/** The part of the page from the first `from` on, up to the next `to`. */
const between = (html: string, from: string, to: string): string => {
  const start = indexIn(html, from)
  expect(start).toBeGreaterThanOrEqual(0)
  const end = indexIn(html, to, start + from.length)
  return String.slice(html, start, end < 0 ? undefined : end)
}

describe("the homepage", () => {
  it.effect("opens with its title and lede, over the ways to every example and to the playground", () =>
    Effect.gen(function*() {
      const html = yield* rendered
      expect(html).toContain(`<h1 class="hero-title">${title}</h1>`)
      expect(html).toContain(`<p class="hero-lede">${lede}</p>`)
      const actions = between(html, `<div class="hero-actions">`, "</header>")
      expect(Array.map([...String.matchAll(actions, / href="([^"]*)"/g)], (m) => m[1])).toEqual(["/examples", "/play"])
    }))

  it.effect("shows an example on a plate, its drawing first and its Mermaid one press away, with no script", () =>
    Effect.gen(function*() {
      const html = yield* rendered
      const plate = between(html, `<div class="tabs"`, `<section class="section"`)
      expect(plate).toContain(`data-frame="plate"`)
      expect(indexIn(plate, `id="plate-drawing"`)).toBeLessThan(indexIn(plate, `id="plate-text"`))
      expect(Option.getOrNull(String.match(plate, /<div class="ed-r\d+-[\d_-]+">/g)))
        .toHaveLength(content.plate.forms.length)
      expect(plate).toContain(`<code>${escaped(content.plate.text)}</code>`)
      expect(plate).toContain(`<p class="tabs-caption">${content.plate.card.title}</p>`)
      const radios = [
        ...String.matchAll(plate, /<input class="tabs-input" type="radio" name="plate" value="(\w+)"( checked)?>/g)
      ]
      expect(Array.map(radios, (m) => [m[1], m[2] !== undefined])).toEqual([["drawing", true], ["text", false]])
      expect(plate).toContain(`>Mermaid</label>`)
      expect(plate).not.toContain("<script")
    }))

  it.effect("puts a drawing in a room, its slider from a phone's width to the widest form, hidden till of use", () =>
    Effect.gen(function*() {
      const html = yield* rendered
      const room = between(html, `<figure class="room"`, "</figure>")
      const widest = Math.ceil(widestOf(forms))
      expect(room).toContain(`data-edges="${Array.join(Array.map(edgesOf(forms), (edge) => `${edge}`), " ")}"`)
      expect(room).toContain(`data-forms="${content.room.file}"`)
      expect(room).toContain(`<div class="room-box" id="room" style="--room-widest:${widest}px">`)
      expect(Option.getOrNull(String.match(room, /<div class="ed-r\d+-[\d_-]+">/g))).toHaveLength(forms.length)
      expect(room).toContain(`<span class="room-caption">${content.room.card.title}</span>`)
      expect(room).toContain(`<span class="room-control" hidden>`)
      expect(room).toContain(
        `<input class="room-slider" id="room-width" type="range" min="${narrowest}" max="${widest}" step="1" ` +
          `value="${widest}" aria-controls="room">`
      )
      expect(room).toContain(`<output class="room-width" for="room-width">${widest} px</output>`)
    }))

  it.effect("gives the install and a first drawing as it is given them", () =>
    Effect.gen(function*() {
      const html = yield* rendered
      const install = between(html, `<section class="section" aria-labelledby="install">`, "</section>")
      expect(install).toContain(`<code>${escaped(content.install)}</code>`)
      expect(install).toContain(`<figcaption class="code-block-title">${content.first.name}</figcaption>`)
      expect(install).toContain(`<code>${escaped(content.first.code)}</code>`)
    }))

  it.effect("ends with an example of each area on cards that open the playground, under a link to every example", () =>
    Effect.gen(function*() {
      const html = yield* rendered
      const examples = between(html, `<section class="section" aria-labelledby="examples">`, "</section>")
      expect(examples).toContain(`<a class="section-link" href="/examples">Examples`)
      expect(Array.map([...String.matchAll(examples, /class="example-card-link" href="([^"]*)"/g)], (m) => m[1]))
        .toEqual(Array.map(content.examples, (c) => escaped(c.href ?? "")))
    }))

  it.effect("writes no dot between data", () =>
    Effect.gen(function*() {
      expect(yield* rendered).not.toMatch(/[·•]/)
    }))
})

describe("the room's numbers", () => {
  it("are its forms' widths: the widest form, and each width from which the drawing takes another", () => {
    expect(widestOf(forms)).toBe(
      Number.ReducerMax.combineAll(Array.map(forms, (f) => f.scene.width * f.scene.fit.scale))
    )
    const froms = Array.sort(Array.map(forms, (f) => f.from), Number.Order)
    expect(edgesOf(forms)).toEqual(froms.slice(1))
    expect(edgesOf([...forms].reverse())).toEqual(froms.slice(1))
  })
})

describe("the install", () => {
  layer(BunServices.layer)((it) => {
    it.effect("is the sh block under a README's Install, and the package's README has one", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        expect(installOf("# x\n\n## Install\n\n```sh\nbun add x\n```\n\n```sh\nnot this\n```\n")).toBe("bun add x")
        expect(installOf("# x\n\n## Use\n\n```sh\nbun add x\n```\n")).toBeUndefined()
        const readme = yield* fs.readFileString(
          path.join(import.meta.dirname, "../../../packages/effect-diagram/README.md")
        )
        expect(installOf(readme)).toMatch(/^bun add effect-diagram/)
      }))
  })
})

describe("the homepage's twin", () => {
  it.effect("says the same in Markdown, under the page's headings, the drawings as their texts", () =>
    Effect.gen(function*() {
      const md = homeMd(content)
      const html = yield* rendered
      const headings = Array.map(
        [...String.matchAll(html, /<h2 class="section-title"[^>]*>(.*?)<\/h2>/g)],
        (m) => String.replace(String.replace(m[1]!, /<svg[\s\S]*?<\/svg>/g, ""), /<[^>]*>/g, "")
      )
      expect(String.startsWith(md, `# effect-diagram\n\n> ${lede}\n\n`)).toBe(true)
      expect(Array.map([...String.matchAll(md, /^## (.*)$/gm)], (m) => m[1])).toEqual([
        content.plate.card.title,
        ...headings
      ])
      expect(md).toContain("```mermaid\n" + content.plate.text + "\n```")
      expect(md).toContain("```sh\n" + content.install + "\n```")
      expect(md).toContain("```ts\n" + content.first.code + "\n```")
      for (const c of [content.room.card, ...content.examples]) {
        expect(md).toContain(`- [${c.title}](/e/${c.id}.md): ${c.story}`)
      }
      expect(String.endsWith(md, "Every example, by area and type: [/examples.md](/examples.md).\n")).toBe(true)
    }))
})
