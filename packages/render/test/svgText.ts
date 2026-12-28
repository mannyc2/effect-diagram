/**
 * An SVG's text read back as the XML it is, by `effect/encoding/Xml`: its elements, what one of them names in the
 * drawing's `<defs>`, and the colour each is painted with, through its class and the drawing's `<style>`. And the small
 * scenes the tests of the writer write by hand.
 */
import * as Svg from "@effect-diagram/render/Svg"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Xml from "effect/encoding/Xml"
import * as Formatter from "effect/Formatter"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"

/** An element of a drawing. */
export type Node = Xml.Element

/** A text as XML: a font inside `<style>` is one token, past the default limit. */
const parse = (svg: string) => Xml.parse(svg, { maxTokenSize: 64 * 1024 * 1024, namespaces: "strict" })

/** A drawing's root; a text that is not XML fails the test that reads it. */
export const read = (svg: string): Node => Result.getOrThrow(parse(svg))

/** The elements an element holds. */
export const inside = (n: Node): ReadonlyArray<Node> =>
  Array.flatMap(n.children, (c) => (Predicate.isString(c) ? [] : [c]))

/** An element and all it holds, in the order they are written. */
export const every = (n: Node): ReadonlyArray<Node> => [n, ...Array.flatMap(inside(n), every)]

/** The elements of one tag. */
export const tagged = (n: Node, tag: string): ReadonlyArray<Node> => Array.filter(every(n), (e) => e.name === tag)

/** The one element that passes; none, or two, fails the test. */
export const one = (n: Node, is: (e: Node) => boolean, what: string): Node => {
  const [found, ...more] = Array.filter(every(n), is)
  if (found === undefined || more.length > 0) throw new Error(`${found ? more.length + 1 : 0} elements: ${what}`)
  return found
}

/** The element a mark is drawn with, by the mark's id. */
export const drawn = (n: Node, mark: string): Node => one(n, (e) => e.attributes["data-mark"] === mark, mark)

/** The words an element holds itself. */
export const words = (n: Node): string => Array.join(Array.filter(n.children, Predicate.isString), "")

/** The definition an attribute names, `url(#…)` or `#…`; none when the element has no such attribute. */
export const named = (root: Node, n: Node, attribute: string): Node | undefined => {
  const value = n.attributes[attribute]
  if (value === undefined) return undefined
  const id = String.replace(value, /^url\(#(.*)\)$|^#(.*)$/, "$1$2")
  return one(root, (e) => e.attributes["id"] === id, value)
}

/** The rule of each class in the drawing's own `<style>`: what stands between its braces. */
const rules = (root: Node): ReadonlyMap<string, string> => {
  const style = Array.join(Array.map(tagged(root, "style"), words), "")
  return new Map(
    Array.map([...String.matchAll(style, /\.([\w-]+)\{([^{}]*)\}/g)], (m) => [m[1] ?? "", m[2] ?? ""] as const)
  )
}

/** What an element says of a colour (`fill`): its attribute, or its classes' rules; none when neither does. */
export const colourOf = (root: Node, n: Node, property: string): string | undefined => {
  const all = rules(root)
  const classes = String.split(n.attributes["class"] ?? "", " ")
  const said = Array.flatMap(classes, (c) => {
    const rule = all.get(c) ?? ""
    return String.startsWith(rule, `${property}:`) ? [String.slice(rule, property.length + 1)] : []
  })
  return n.attributes[property] ?? said[0]
}

/** A `url(#…)`; one that follows `src:` is a font file's own address. */
const URL_REF = /(src:)?url\(\s*["']?#([^"')\s]*)["']?\s*\)/g

/**
 * What a drawing's text gets wrong: why it is no XML, an id written twice, and each reference the writer makes
 * (`url(#…)`, `href="#…"`, `aria-labelledby`) that names no element. A link's and a picture's address is the author's.
 */
export const faults = (svg: string): ReadonlyArray<string> => {
  const parsed = parse(svg)
  if (Result.isFailure(parsed)) return [parsed.failure.message]
  const ids = new Map<string, number>()
  const refs: Array<readonly [string, string]> = []
  const urls = (where: string, value: string) => {
    for (const m of String.matchAll(value, URL_REF)) if (m[1] === undefined) refs.push([where, m[2] ?? ""])
  }
  for (const n of every(parsed.success)) {
    if (n.name === "style") urls("<style>", words(n))
    for (const [k, v] of Record.toEntries(n.attributes)) {
      const where = `<${n.name} ${k}>`
      if (k === "id") ids.set(v, (ids.get(v) ?? 0) + 1)
      if (k === "href" && n.name !== "a" && n.name !== "image" && String.startsWith(v, "#")) {
        refs.push([where, String.slice(v, 1)])
      }
      if (k === "aria-labelledby") { for (const id of String.split(v, " ")) refs.push([where, id]) }
      urls(where, v)
    }
  }
  return [
    ...Array.map(Array.filter([...ids], ([, n]) => n > 1), ([id, n]) => `id ${Formatter.format(id)} ${n} times`),
    ...Array.map(Array.filter(refs, ([, id]) => !ids.has(id)), ([where, id]) => `${where} names ${id}, no element`)
  ]
}

/** The palette the scenes below are painted from: a colour of two schemes, and one of the light scheme alone. */
const palette: Scene.Scene["palette"] = {
  ink: { light: "#101112", dark: "#e1e2e3" },
  paper: { light: "#fafbfc" }
}

/** A scene of these marks, 200 wide and 120 high. */
export const sceneOf = (marks: ReadonlyArray<Scene.Mark>, over: Partial<Scene.Scene> = {}): Scene.Scene => ({
  ...Scene.empty(200, 120),
  type: "sketch",
  title: "Sketch",
  palette,
  marks,
  ...over
})

/** A box called `box`, no two of its numbers alike. */
export const rect = (over: Partial<Omit<Scene.Rect, "_tag">> = {}): Scene.Rect => ({
  _tag: "Rect",
  id: "box",
  role: "node",
  x: 11,
  y: 23,
  width: 60,
  height: 40,
  ...over
})

/** Words called `words`: two lines of 30 and 44 px at size 10. */
export const text = (over: Partial<Omit<Scene.Text, "_tag">> = {}): Scene.Text => ({
  _tag: "Text",
  id: "words",
  role: "label",
  x: 17,
  y: 31,
  lines: ["one", "two more"],
  widths: [30, 44],
  font: { family: "Inter", size: 10 },
  anchor: "start",
  ...over
})

/** A line called `line` through points, straight from each to the next. */
export const path = (outline: Scene.Outline, over: Partial<Omit<Scene.Path, "_tag" | "outline">> = {}): Scene.Path => ({
  _tag: "Path",
  id: "line",
  role: "edge",
  outline,
  ...over
})

/** The root of a scene as `Svg.write` writes it. */
export const written = (scene: Scene.Scene, options?: Svg.Options): Node => read(Svg.write(scene, options))

/** What `Svg.write` writes for one mark: the drawing's root, and the mark's own element. */
export const writtenMark = (
  mark: Scene.Mark,
  over: Partial<Scene.Scene> = {},
  options?: Svg.Options
): { readonly root: Node; readonly own: Node } => {
  const root = written(sceneOf([mark], over), options)
  return { root, own: drawn(root, mark.id) }
}

/** The element that holds another. */
export const holding = (root: Node, n: Node): Node =>
  one(root, (e) => Array.some(inside(e), (c) => c === n), `around ${n.name}`)
