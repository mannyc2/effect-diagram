/**
 * Mermaid's `stateDiagram` and `stateDiagram-v2` read as a state diagram, and a state diagram written back as
 * Mermaid. The statements of Mermaid's grammar (StateGrammar.ts) are gathered into the model the way Mermaid's
 * state database and its graph of nodes do, and as Pele does where the two differ.
 */
import { Result } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as Reader from "../internal/model/Reader.ts"
import { type ClassDef, type Direction, type Kind, type Model, ordered, scopeOf, type State, type Transition, type as state } from "../types/State.ts"
import { decodeEntities, shown, written } from "../internal/mermaid/Codes.ts"
import * as Grammar from "./Grammar.ts"
import { frontMatter } from "./Source.ts"
import { parse, type Stated, type Statement } from "../internal/mermaid/StateGrammar.ts"
import { safeUrl } from "../internal/mermaid/Url.ts"

/** The classes Mermaid gives every state, which an author's class of the same name is lost among. */
const BUILT_IN = new Set(["statediagram-state", "statediagram-cluster", "statediagram-cluster-alt"])

const unquote = (text: string): string => text.replace(/^"(.*)"$/s, "$1")

/** The kinds of state Mermaid draws with a shape of their own. Any other shape is a plain state. */
const KINDS: Readonly<Record<string, Kind>> = { stateStart: "start", stateEnd: "end", choice: "choice", fork: "fork", join: "join", divider: "region" }

/** The way a composite's inside reads: its last `direction` line, or top to bottom. */
const wayOf = (doc: ReadonlyArray<Statement>): string => doc.reduce((way, item) => (item.is === "direction" ? item.way : way), "TB")

/** What is known of a state while the statements that name it are read. */
type Draft = {
  /** The shape Mermaid draws it as, which the first statement to name it sets and a later one changes only by describing it or holding states in it. */
  shape: string
  /** Its name and the lines under it, once a statement gives it one. Until then its name is its id. */
  said: Array<string> | undefined
  group: boolean
  way: string | undefined
  parent: string | undefined
  note: Stated["note"]
}

/** The list kept under a key, made where there is none yet. */
const listOf = (lists: Map<string, Array<string>>, key: string): Array<string> => {
  const list = lists.get(key) ?? []
  lists.set(key, list)
  return list
}

/**
 * What the lines at the top of a diagram say of how its states look: the classes each takes, its own style,
 * what each class is and where a state links to. Mermaid reads these at the top alone, so inside a composite
 * state they say nothing.
 */
const looksOf = (root: ReadonlyArray<Statement>) => {
  const classes = new Map<string, Array<string>>()
  const styles = new Map<string, ReadonlyArray<string>>()
  const defs = new Map<string, Array<string>>()
  const links = new Map<string, Readonly<{ url: string; tooltip: string }>>()
  /** Ids with commas between them take the class, each of them. */
  const tag = (ids: string, name: string): void => ids.split(",").forEach((id) => listOf(classes, id.trim()).push(name))
  for (const item of root) {
    if (item.is === "relation") {
      item.from.classes.forEach((name) => tag(item.from.id === "[*]" ? "root_start" : item.from.id, name))
      item.to.classes.forEach((name) => tag(item.to.id === "[*]" ? "root_end" : item.to.id, name))
    } else if (item.is === "class") tag(item.id, item.text)
    else if (item.is === "style") item.id.split(",").forEach((id) => styles.set(id.trim(), item.text.split(",").map((part) => part.replaceAll(";", "").trim())))
    else if (item.is === "classDef") {
      const styles = listOf(defs, item.id)
      item.text.split(",").forEach((part) => styles.push(part.replace(";", "").trim()))
    }
    else if (item.is === "click") links.set(item.id, item)
  }
  return { classes, styles, defs, links }
}

const model = (root: ReadonlyArray<Statement>, dividers: number, title: string | undefined): Result.Result<Model, Grammar.Failure> => {
  const drafts = new Map<string, Draft>()
  const transitions: Array<Transition> = []
  let regions = dividers

  /**
   * A composite's statements as its regions, where lines of `--` split them: each line's region holds what is
   * written above it, and what follows the last line is one more. Mermaid gives that last one a random id and
   * Pele the next number, counted on from the text's lines of `--` in the order the composites open.
   */
  const split = (doc: ReadonlyArray<Statement>): ReadonlyArray<Statement> => {
    const parts: Array<Stated> = []
    let rest: Array<Statement> = []
    for (const item of doc) {
      if (item.is === "state" && item.type === "divider") {
        parts.push({ ...item, doc: rest })
        rest = []
      } else rest.push(item)
    }
    if (parts.length === 0) return doc
    if (rest.length === 0) return parts
    regions += 1
    return [...parts, { is: "state", id: `divider-id-${regions}`, type: "divider", doc: rest }]
  }

  /** A statement that names a state, in the scope it is written in. `start` says which a `[*]` is. */
  const visit = (scope: string, id: string, item: Omit<Stated, "is" | "id">, start?: boolean): void => {
    // Mermaid draws no state named `root`, which is its own name for the diagram, and none with no name.
    if (id === "root" || id === "") return
    const draft: Draft = drafts.get(id) ?? {
      shape: item.type !== "default" ? item.type : start === undefined ? "rect" : start ? "stateStart" : "stateEnd",
      said: undefined,
      group: false,
      way: undefined,
      parent: undefined,
      note: undefined
    }
    drafts.set(id, draft)
    const more = typeof item.said === "string" ? (item.said === "" ? [] : [item.said]) : item.said ?? []
    if (more.length > 0) {
      draft.said = draft.said ?? []
      draft.said.push(...more)
      draft.shape = draft.said.length > 1 ? "rectWithTitle" : draft.group ? "roundedWithTitle" : "rect"
    }
    if (!draft.group && item.doc !== undefined) {
      draft.group = true
      draft.way = wayOf(item.doc)
      draft.shape = item.type === "divider" ? "divider" : "roundedWithTitle"
    }
    if (scope !== "root") draft.parent = scope
    if (item.note !== undefined) draft.note = item.note
  }

  /** A scope's statements in turn. A `[*]` is the scope's start, or its end where a transition goes to it. */
  const walk = (doc: ReadonlyArray<Statement>, scope: string): void => {
    for (const item of doc) {
      if (item.is === "state") {
        const id = item.id === "[*]" ? `${scope}_start` : item.id.trim()
        const inside = item.doc === undefined ? undefined : split(item.doc)
        visit(scope, id, { ...item, doc: inside }, item.id === "[*]" ? true : undefined)
        if (inside !== undefined) walk(inside, id)
      } else if (item.is === "relation") {
        const from = item.from.id === "[*]" ? `${scope}_start` : item.from.id
        const to = item.to.id === "[*]" ? `${scope}_end` : item.to.id
        visit(scope, from, { type: "default" }, item.from.id === "[*]" ? true : undefined)
        visit(scope, to, { type: "default" }, item.to.id === "[*]" ? false : undefined)
        transitions.push({ from, to, ...(item.label === "" ? {} : { label: shown(item.label) }) })
      }
    }
  }

  walk(root, "root")
  // A state named inside its own braces, or two that each name the other inside theirs, would hold itself. Pele
  // draws one of them at the top: the first that a walk up from state to state, starting at each state in the
  // order they are first named, comes back to. So `state A { b --> A }` is A at the top with b inside. A walk
  // stops at a state an earlier walk passed, so states nested deep are each walked once.
  const settled = new Set<Draft>()
  for (const first of drafts.values()) {
    const walked = new Set<Draft>()
    let at: Draft | undefined = first
    while (at !== undefined && !settled.has(at) && !walked.has(at)) {
      walked.add(at)
      at = at.parent === undefined ? undefined : drafts.get(at.parent)
    }
    if (at !== undefined && walked.has(at)) at.parent = undefined
    walked.forEach((draft) => settled.add(draft))
  }
  // A composite state has a name and nothing under it.
  const described = [...drafts].find(([, draft]) => draft.group && (draft.said?.length ?? 0) > 1)
  if (described !== undefined) {
    return Result.fail({ what: `Group nodes can only have label. Remove the additional description for node [${described[0]}]`, code: "meaning" })
  }
  const looks = looksOf(root)
  const direction = wayOf(root)
  const states = [...drafts].map(([id, draft]): State => {
    const [label = id, ...details] = draft.said ?? []
    const kind: Kind = draft.group ? (draft.shape === "divider" ? "region" : "composite") : (KINDS[draft.shape] ?? "state")
    const style = Grammar.styleOf(looks.styles.get(id) ?? [])
    const link = looks.links.get(id)
    const checked = link === undefined ? undefined : safeUrl(unquote(link.url))
    const href = checked === undefined ? undefined : Sanitize.href(checked)
    const tooltip = link === undefined ? "" : decodeEntities(unquote(link.tooltip))
    // A composite's inside reads top to bottom unless it says otherwise, whatever holds it, as Pele draws it; the
    // model keeps the way only where it differs from the way the drawing would take from what holds it.
    const held = (draft.parent === undefined ? undefined : drafts.get(draft.parent)?.way) ?? direction
    const way = draft.group && draft.way !== held ? GraphDraw.directionOf(draft.way) : undefined
    const position: "left" | "right" = draft.note?.position === "left of" ? "left" : "right"
    return {
      id,
      label: kind === "state" || kind === "composite" ? shown(label) : "",
      details: details.map(shown),
      kind,
      ...(draft.parent === undefined ? {} : { parent: draft.parent }),
      ...(way === undefined ? {} : { direction: way }),
      ...(draft.note === undefined ? {} : { note: { position, text: shown(draft.note.text).split("\n").map((line) => line.trim()).join("\n").trim() } }),
      classes: (looks.classes.get(id) ?? []).join(" ").split(" ").filter((name) => name !== "" && !BUILT_IN.has(name)),
      ...(Object.keys(style).length === 0 ? {} : { style }),
      ...(href === undefined ? {} : { link: { href, ...(tooltip === "" ? {} : { tooltip }) } })
    }
  })
  return Result.succeed(ordered({
    // Front matter hides no code, so its title is a label as it is written.
    title: title ?? "",
    direction: GraphDraw.directionOf(direction) ?? "TB",
    states,
    transitions,
    classes: [...looks.defs].map(([id, styles]): ClassDef => ({ id, style: Grammar.styleOf(styles) }))
  }))
}

// ---------------------------------------------------------------------------------------------- encode

/** A label between quotes. A quote inside it would end it, so it goes out as its code. */
const quote = (text: string): string => `"${Entities.fit(text, "\"")}"`

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ")

/**
 * A label after a colon, on one line. A semicolon would end the statement there, so it goes out as its code. The
 * grammar reads a colon in such a label only before a character that is neither a colon nor the line's end, so a
 * colon before another or at the end goes out as its code too: `a::b` is written `a#58;:b`.
 */
const after = (text: string): string => Entities.fit(oneLine(text), ";").replace(/:(?=:|$)/g, "#58;")

/** The model written as Mermaid: its states in the order they're read in, then what each is inside, then its transitions. */
export const encode = (model: Model): string => {
  const out: Array<string> = []
  const byId = new Map(model.states.map((state) => [state.id, state]))
  /** The way a composite's inside reads as drawn: its own, or the way what holds it reads. */
  const readsOf = (id: string): Direction => {
    const seen = new Set<string>()
    for (let at: string | undefined = id; at !== undefined && !seen.has(at); at = byId.get(at)?.parent) {
      const own = byId.get(at)?.direction
      if (own !== undefined) return own
      seen.add(at)
    }
    return model.direction
  }
  const childrenOf = (id: string | undefined) => model.states.filter((state) => state.parent === id)
  const regionsOf = (state: State) => childrenOf(state.id).filter((child) => child.kind === "region")
  const placed = (id: string): string => {
    const state = byId.get(id)
    return state?.kind === "start" || state?.kind === "end" ? "[*]" : id
  }
  const declare = (state: State, indent: string): void => {
    if (state.kind === "composite") {
      const regions = regionsOf(state)
      out.push(state.label !== state.id ? `${indent}state ${quote(state.label)} as ${state.id} {` : `${indent}state ${state.id} {`)
      if (regions.length === 0) scope(childrenOf(state.id), `${indent}  `, state.id)
      else {
        regions.forEach((region, index) => {
          if (index > 0) out.push(`${indent}  --`)
          scope(childrenOf(region.id), `${indent}  `, region.id)
        })
      }
      out.push(`${indent}}`)
    } else if (state.kind === "fork" || state.kind === "join" || state.kind === "choice") out.push(`${indent}state ${state.id} <<${state.kind}>>`)
    else if (state.details.length > 0 || state.label !== state.id) {
      out.push(`${indent}${state.id} : ${after(state.label)}`)
      state.details.forEach((detail) => out.push(`${indent}${state.id} : ${after(detail)}`))
    } else out.push(`${indent}state ${quote(state.id)} as ${state.id}`)
  }
  /** One scope: its states declared, with what each holds, and then its transitions. */
  const scope = (members: ReadonlyArray<State>, indent: string, parent: string | undefined): void => {
    // Mermaid reads a composite's inside top to bottom unless it says otherwise, so one drawn another way says so.
    const direction = parent === undefined ? undefined : readsOf(parent)
    if (direction !== undefined && direction !== "TB") out.push(`${indent}direction ${direction}`)
    members.forEach((state) => {
      if (state.kind !== "start" && state.kind !== "end") declare(state, indent)
    })
    model.transitions.filter((transition) => scopeOf(model, transition) === parent).forEach((transition) => {
      out.push(`${indent}${placed(transition.from)} --> ${placed(transition.to)}${transition.label === undefined ? "" : ` : ${after(transition.label)}`}`)
    })
    members.forEach((state) => {
      if (state.note === undefined) return
      if (state.note.text.includes("\n")) out.push(`${indent}note ${state.note.position} of ${state.id}`, ...state.note.text.split("\n").map((line) => `${indent}  ${line}`), `${indent}end note`)
      // A note on one line ends at a second colon as well.
      else out.push(`${indent}note ${state.note.position} of ${state.id} : ${Entities.fit(state.note.text, ";:")}`)
    })
  }
  const head = frontMatter(model.title)
  out.push("stateDiagram-v2")
  if (model.direction !== "TB") out.push(`  direction ${model.direction}`)
  scope(childrenOf(undefined), "  ", undefined)
  model.classes.forEach((item) => out.push(`  classDef ${item.id} ${GraphDraw.styleText(item.style)}`))
  model.states.forEach((state) => {
    state.classes.forEach((name) => out.push(`  class ${state.id} ${name}`))
    if (state.style !== undefined) out.push(`  style ${state.id} ${GraphDraw.styleText(state.style)}`)
    if (state.link !== undefined) out.push(`  click ${state.id} ${quote(state.link.href)}${state.link.tooltip === undefined ? "" : ` ${quote(state.link.tooltip)}`}`)
  })
  return [...head, ...out].join("\n") + "\n"
}

/**
 * Mermaid's `stateDiagram` and `stateDiagram-v2`, read into the state diagram's model and written back, with the type
 * it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: state,
  keywords: [["stateDiagram", /^\s*stateDiagram/]],
  decode: (text) =>
    Grammar.read(text, "state", (parsed, { title, place }) =>
      parse(parsed, place).pipe(
        Result.flatMap(({ doc, dividers }) => model(doc, dividers, title)),
        Result.map(written)
      )),
  encode: Reader.always(encode)
})

export type { Direction }
