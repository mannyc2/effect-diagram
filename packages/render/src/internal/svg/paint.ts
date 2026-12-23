/**
 * Elements as SVG text: each colour a class that reads the palette's custom properties (or, with literal colours, its
 * value), each definition written once in the drawing's `<defs>` under the hash of what it draws. Ids carry a
 * placeholder for the drawing's prefix (`PREFIX`), which the writer fills in once the drawing's hash is known.
 */
import * as Digest from "@effect-diagram/doc/Digest"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { Colour, Element } from "./describe.ts"
import { cssVariable, ident, idOf, num, safeCssValue, xml, xmlAttr } from "./escape.ts"

/** A drawing being written: its palette, how it writes colours, and what it has found and defined so far. */
export interface Writer {
  readonly palette: Scene.Scene["palette"]
  /** Colours as their values (`colorMode: "literal"`), in the dark scheme's when `dark`. */
  readonly literal: boolean
  readonly dark: boolean
  /** Each colour as written, by property and value, found once. */
  readonly found: Readonly<Record<Colour["property"], Map<string, string>>>
  /** Each class's rule. */
  readonly rules: Map<string, string>
  /** Each definition's id, by itself and by its text, and the `<defs>` they make. */
  readonly ids: Map<Element | string, string>
  defs: string
}

/** Stands for the id prefix until the drawing's hash is known; control characters never reach the output. */
export const PREFIX = "\u0001"

const SHORT = { fill: "f", stroke: "s", "stop-color": "sc", "flood-color": "fc" } as const

/** A colour's class, made: a token's names its variable; a literal's is named by a hash of its rule. */
const classFor = (w: Writer, { property, value }: Colour): string => {
  const token = Record.has(w.palette, value)
  if (!token && !safeCssValue(value)) return ""
  const rule = `{${property}:${token ? `var(${cssVariable(value)})` : value}}`
  const name = `ed-${SHORT[property]}${token ? `-${ident(value)}` : Digest.of(rule)}`
  w.rules.set(name, rule)
  return name
}

/** A colour's value: a token's in the drawing's scheme, a CSS colour as it is; `""` when it is not a safe value. */
const literalOf = (w: Writer, value: string): string => {
  const token = Record.has(w.palette, value) ? w.palette[value] : undefined
  const c = token === undefined ? value : w.dark && token.dark !== undefined ? token.dark : token.light
  return safeCssValue(c) ? c : ""
}

const colourOf = (w: Writer, c: Colour): string => {
  const known = w.found[c.property].get(c.value)
  if (known !== undefined) return known
  const made = w.literal ? literalOf(w, c.value) : classFor(w, c)
  w.found[c.property].set(c.value, made)
  return made
}

/** An element's colours: classes, or as attributes `none` and, with literal colours, each value. */
const colours = (w: Writer, all: ReadonlyArray<Colour>): string => {
  let classes = ""
  let out = ""
  for (const c of all) {
    const v = c.value === "none" ? "none" : colourOf(w, c)
    // Class names and safe values hold nothing to escape.
    if (v !== "" && (w.literal || v === "none")) out += ` ${c.property}="${v}"`
    else if (v !== "") classes += classes === "" ? v : ` ${v}`
  }
  return classes === "" ? out : ` class="${classes}"${out}`
}

/** An element as text. */
export const write = (w: Writer, n: Element): string => {
  let out = `<${n.tag}`
  if (n.mark !== undefined) out += ` id="${PREFIX}${idOf(n.mark.id)}" data-mark="${xmlAttr(n.mark.id)}"`
  for (const k in n.attrs) {
    const v = n.attrs[k]
    if (v !== undefined) out += ` ${k}="${typeof v === "number" ? num(v) : xmlAttr(v)}"`
  }
  if (n.colours !== undefined) out += colours(w, n.colours)
  for (const k in n.refs) {
    const def = n.refs[k]
    if (def !== undefined) out += k === "href" ? ` href="#${define(w, def)}"` : ` ${k}="url(#${define(w, def)})"`
  }
  if (n.children === undefined) return `${out}/>`
  out += ">"
  for (const c of n.children) out += typeof c === "string" ? xml(c) : write(w, c)
  return `${out}</${n.tag}>`
}

/** A definition's id: written once in the drawing's `<defs>`, under the hash of what it draws. */
const define = (w: Writer, n: Element): string => {
  const known = w.ids.get(n)
  if (known !== undefined) return known
  const body = write(w, n)
  const id = w.ids.get(body) ?? `${PREFIX}:fx-${Digest.ofLong(body)}`
  if (!w.ids.has(body)) w.defs += `<${n.tag} id="${id}"${String.slice(body, n.tag.length + 1)}`
  w.ids.set(n, id).set(body, id)
  return id
}

export const writerOf = (palette: Scene.Scene["palette"], literal: boolean, dark: boolean): Writer => {
  const found = { fill: new Map(), stroke: new Map(), "stop-color": new Map(), "flood-color": new Map() }
  return { palette, literal, dark, found, rules: new Map(), ids: new Map(), defs: "" }
}
