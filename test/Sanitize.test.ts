/**
 * What a diagram may put in a drawing as it is. A diagram can come from anyone: text an agent wrote, JSON a
 * reader pasted. So the addresses and inline styles it names are held to an allow-list, by the one description of a
 * mark that both presenters write, `Paint.mark`, whatever made the mark, and by what reads a diagram's text.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { Mark, Paint, Svg } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"
import { drawn, pictureOf, said } from "./flowchart-drawn.ts"

/** Every element of a tree, the tree's root first. */
const elements = (element: Paint.Element): ReadonlyArray<Paint.Element> => [
  element,
  ...element.children.flatMap((child) => (typeof child === "string" || Paint.isTrusted(child) ? [] : elements(child)))
]

/** A box, the mark the addresses and styles here are given to. */
const BOX: Mark.Mark = { id: "a", role: "node", of: ["nodes", 0], shape: { type: "box", x: 0, y: 0, width: 40, height: 20 } }

/** The address `Paint.mark` writes for a link to the address given, or for a picture there: none where the allow-list refuses it. */
const hrefOf = (kind: "link" | "image", address: string): string | undefined =>
  elements(Paint.mark({ ...BOX, ...(kind === "link" ? { link: { href: address } } : { image: { href: address } }) }))
    .find((element) => element.tag === (kind === "link" ? "a" : "image"))?.attrs.href

/** The declarations of a style attribute that aren't Paint's own. */
const declarations = (style: string): ReadonlyArray<string> => style.split(";").filter((declaration) => declaration !== "" && declaration !== "white-space:pre")

/** The style `Paint.mark` writes on a mark's group for the style given by property, as its declarations. */
const styleOf = (style: Readonly<Record<string, string>>): ReadonlyArray<string> => {
  const written = Paint.mark({ ...BOX, style }).attrs.style
  return written === undefined ? [] : declarations(written)
}

/** A diagram's node with the style given by property, as a diagram given as data holds one. */
const styled = (style: Readonly<Record<string, string>>): Flowchart.Model => ({ title: "Styled", nodes: [{ id: "a", label: "A", style }], edges: [] })

describe("a link's address", () => {
  it.each([
    "https://example.com/a?b=1#c",
    "http://example.com",
    "mailto:someone@example.com",
    "/guides/labels",
    "labels.html#parts",
    "../up/one",
    "?page=2",
    "#part"
  ])("passes %s as a link", (address) => {
    expect(hrefOf("link", address)).toBe(address)
  })

  it.each([
    ["a script", "javascript:alert(1)"],
    ["a script in another case", " JaVaScRiPt:alert(1)"],
    ["a script with a tab in its scheme, which a browser reads past", "java\tscript:alert(1)"],
    ["a script with a line break in its scheme", "java\nscript:alert(1)"],
    ["a page as data", "data:text/html,<script>alert(1)</script>"],
    ["another scripting scheme", "vbscript:msgbox(1)"],
    ["a file", "file:///etc/passwd"],
    ["another host with no scheme", "//evil.example/x"],
    ["another host written with backslashes, which a browser reads as slashes", "\\\\evil.example/x"],
    ["another host with one slash of each kind", "/\\evil.example/x"],
    ["another host with a tab between its slashes", "/\t/evil.example/x"]
  ])("refuses %s", (_what, address) => {
    expect(hrefOf("link", address)).toBeUndefined()
  })

  it("passes an image only from https, from the page itself, or as image data", () => {
    const image = (address: string) => hrefOf("image", address)
    expect(image("https://example.com/a.png")).toBe("https://example.com/a.png")
    expect(image("figures/a.png")).toBe("figures/a.png")
    expect(image("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA")
    expect(image("http://example.com/a.png")).toBeUndefined()
    expect(image("data:text/html,<script>alert(1)</script>")).toBeUndefined()
    expect(image("data:image/svg+xml,<svg/>")).toBe("data:image/svg+xml,<svg/>")
  })

  // What a mark's drawing writes is held to this rule again (below), so an address it gives is one it gives as it
  // is: a quote or a space left at an end would be taken off by a second look. A random mark's image found the first.
  it.each(["\" \u0000", "' x", "\"\"a", " ' \"figures/a.png\" ' "])("gives %j as an address it gives as it is", (address) => {
    const once = hrefOf("image", address)
    expect(once).toBeDefined()
    expect(hrefOf("image", once ?? "")).toBe(once)
  })

  it.prop(
    "gives an address it gives as it is, of whatever quotes, spaces, controls and schemes it's made",
    { pieces: Schema.Array(Schema.Literals(['"', "'", " ", "\t", "\u0000", "a", "/", "\\", ":", "https:", "javascript:", "data:image/png,"])).check(Schema.isMaxLength(8)) },
    ({ pieces }) => {
      for (const kind of ["link", "image"] as const) {
        const once = hrefOf(kind, pieces.join(""))
        if (once !== undefined) expect(hrefOf(kind, once), JSON.stringify(pieces.join(""))).toBe(once)
      }
    }
  )
})

describe("a style", () => {
  it("keeps the properties that paint, with values that are colours, lengths and weights, as a source writes them", () => {
    const read = Result.getOrThrow(Mermaid.Flowchart.decode("flowchart LR\n  a\n  style a fill:#f9f,stroke:#333,stroke-width:4px,font-weight:bold"))
    expect(read.nodes[0]?.style).toEqual({ fill: "#f9f", stroke: "#333", "stroke-width": "4px", "font-weight": "bold" })
  })

  it.each([
    ["a property that loads from elsewhere", "background", "url(https://evil.example/x.png)"],
    ["a colour that is an address", "fill", "url(https://evil.example/x.svg#a)"],
    ["a property that isn't paint", "position", "fixed"],
    ["an old browser's script", "behavior", "url(x.htc)"],
    ["an old browser's expression", "width", "expression(alert(1))"],
    ["an old browser's expression where a colour goes", "fill", "expression(alert(1))"],
    ["an address with no url( around it", "background", "image-set(\"https://evil.example/x.png\" 1x)"],
    ["a second declaration hidden in a value", "color", "red;background:url(https://evil.example/x)"],
    ["a name every object has", "constructor", "red"],
    ["the name of an object's prototype", "__proto__", "red"]
  ])("leaves out %s, and says so", (_what, property, value) => {
    const style = Object.fromEntries([[property, value]])
    expect(styleOf(style)).toEqual([])
    expect(said(Flowchart.check(styled(style)))).toEqual([`style-not-allowed nodes[0].style.${property}`])
  })

  it("keeps a style given by property as it keeps one written as text", () => {
    expect(styleOf({ fill: "#f9f", Stroke: " #333 ", background: "url(https://evil.example/x)", position: "fixed" })).toEqual(["fill:#f9f", "stroke:#333"])
  })
})

describe("what a mark may put in a drawing", () => {
  it.prop("writes no address and no style the allow-list refuses, whatever the mark says", { mark: Mark.Mark }, ({ mark }) => {
    for (const element of elements(Paint.mark(mark))) {
      const { href, style } = element.attrs
      if (href !== undefined) expect(hrefOf(element.tag === "image" ? "image" : "link", href), `${element.tag} href`).toBe(href)
      if (style !== undefined) {
        const written = declarations(style)
        const byProperty = Object.fromEntries(written.map((declaration) => [declaration.slice(0, declaration.indexOf(":")), declaration.slice(declaration.indexOf(":") + 1)]))
        expect(styleOf(byProperty), `${element.tag} style`).toEqual(written)
      }
    }
  })

  const hostile: Flowchart.Model = {
    title: "Hostile </title><script>alert(1)</script>",
    nodes: [
      { id: "a", label: "A </text><script>alert(2)</script>", link: "javascript:alert(3)", style: { fill: "url(https://evil.example/fill.svg#a)" } },
      { id: "b", label: "B", link: "https://example.com/b", style: { fill: "#fde68a", background: "url(https://evil.example/pixel.png)" } }
    ],
    edges: [{ from: "a", to: "b", label: "<b>to</b>", style: { stroke: "red", behavior: "url(evil.htc)" } }]
  }

  it("draws a diagram given as data with its script link, its outside addresses and its markup left out", () => {
    const svg = Svg.render(pictureOf(drawn(hostile)))
    expect(svg).not.toContain("javascript:")
    expect(svg).not.toContain("evil.example")
    expect(svg).not.toContain("behavior")
    expect(svg).not.toContain("<script")
    // What the allow-list passes is still drawn: the second node's link and colour, and the line's.
    expect(svg).toContain('href="https://example.com/b"')
    expect(svg).toContain("fill:#fde68a")
    expect(svg).toContain("stroke:red")
  })

  it("tells the author each link and style it left out, by where it is", () => {
    const left = Flowchart.type.check(hostile).filter((problem) => problem.code.endsWith("-not-allowed"))
    expect(left.map((problem) => [problem.code, problem.severity, problem.path])).toEqual([
      ["link-not-allowed", "warning", "nodes[0].link"],
      ["style-not-allowed", "warning", "nodes[0].style.fill"],
      ["style-not-allowed", "warning", "nodes[1].style.background"],
      ["style-not-allowed", "warning", "edges[0].style.behavior"]
    ])
  })
})
