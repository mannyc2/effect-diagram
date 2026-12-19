/**
 * The ids a visual is drawn with, given once its tree is settled; and those of the marks a node draws beside its own
 * (a connector's gap and label backing, a line's markers), taken as each scene is drawn. No id names two marks, nor two
 * groups.
 *
 * A node's id is its own (`withId`, else its first name, qualified) the first time the tree gives it, else its number
 * under its parent's id (`v.0` under the root, `card:a.1` under `card:a`): so the marks inside a node with an id keep
 * their ids wherever it moves among the others. A node's children are numbered in the order layout lays them (a
 * backdrop before what it is behind), the frames its surrounds draw behind them last: a surround added renumbers
 * nothing it frames. The root's number is `v` whatever the tree gives, so no id given moves
 * the numbers under it. An own id given again, and a number some node's own id spells, take the first of `#2`, `#3`,
 * ... that nothing holds (`card:a#2`).
 *
 * A scene brought in (`fromScene`, a bulk leaf's marks) keeps its marks' and groups' ids: a node drawn as a mark (a
 * shape, a link) whose own id or number spells one of the scene's marks, or one drawn as a group that spells one of
 * its groups, is drawn apart. A scene brought in again, or another that spells the same ids, is drawn apart from the
 * first: each of its ids drawn already takes the first `#n` nothing holds, its marks' groups and its groups' parents
 * following them. With an id, its marks and groups take the id the node is drawn with as their prefix (`x/m`, and
 * `x#2/m` brought in again as `x`), as a custom layout's routes do (`v.0/e1`); a bulk leaf's take its qualify prefix
 * (`p.m`). A scene leaf keeps the ids it was given (`leaf.ts`): they are named here, once.
 */
import * as Array from "effect/Array"
import * as Ids from "../scene/ids.ts"
import { type DrawnAs, type Laid, qualified, walk } from "./laid.ts"

/** What draws its id as a mark: a shape, or a link's line. The rest draw it, if at all, as a group. */
const SHAPES = /*#__PURE__*/ new Set(["Rect", "Ellipse", "Path", "Text", "Image", "Icon"])

const drawsMark = (l: Laid): boolean => l.link !== undefined || SHAPES.has(l.leaf._tag)

/** How a scene leaf names the ids it brings: as they are (0), under the stem it is drawn with (1), or qualified (2). */
type Naming = 0 | 1 | 2

/**
 * How a scene leaf names the ids it brings: a scene given an id prefixes its ids with the node's, a custom layout's
 * routes are named under the node they sit in, and a bulk leaf's marks under its qualify prefix; any other keeps them.
 * Told once a node, then given each id (`named`).
 */
const namingOf = (l: Laid): Naming => {
  const { leaf, node } = l
  if (node._tag === "FromScene") return node.prefix === undefined ? 0 : 1
  if (leaf._tag === "Marks" && leaf.scope === true) return 1
  return node._tag === "Marks" ? 2 : 0
}

/** An id a scene leaf brings, named as `naming` tells, under `stem`. */
const named = (naming: Naming, l: Laid, stem: string, id: string): string =>
  naming === 0 ? id : naming === 1 ? Ids.under(stem, id) : qualified(l.prefix, id)

/**
 * A node's children as they are numbered: its own, in the order layout lays them, then the frames its surrounds draw
 * behind them (`settle.ts` lays those first, to draw them first).
 */
const numbered = (l: Laid): ReadonlyArray<Laid> => {
  const own = Array.filter(l.children, (c) => c.role !== "extra")
  return own.length === l.children.length
    ? l.children
    : [...own, ...Array.filter(l.children, (c) => c.role === "extra")]
}

/** The ids each kind of thing is drawn with. */
interface Kinds {
  readonly marks: Set<string>
  readonly groups: Set<string>
}

const kinds = (): Kinds => ({ marks: new Set(), groups: new Set() })

/**
 * The ids the scenes brought in hold, as the tree lays them: what an id given or a number gives way to. A scene brought
 * in again under the same id lays its ids here as the first does; `claim` draws it apart from the first (x#2/m), and
 * where a node's id spells one it is drawn with, the scene's mark gives way again (x#2/m#2): no id is drawn twice.
 */
const broughtIn = (root: Laid): Kinds => {
  const out = kinds()
  walk(root, (l) => {
    const leaf = l.leaf
    if (leaf._tag !== "Marks" || leaf.scope === true) return
    const naming = namingOf(l)
    const stem = l.ownId ?? ""
    for (const m of leaf.marks) out.marks.add(named(naming, l, stem, m.id))
    for (const g of leaf.groups) out.groups.add(named(naming, l, stem, g.id))
  })
  return out
}

/**
 * Gives every node its key (its path from the root), its id and its parent, and every scene leaf the ids its marks
 * and groups are drawn with (`Laid.drawnAs`, where any differs from the id it was laid with). Returns every id given:
 * what a mark drawn beside a node's own steps aside from (`Ids.apart`).
 */
export const name = (root: Laid): ReadonlySet<string> => {
  const owned = new Set<string>()
  walk(root, (l) => {
    if (l.ownId !== undefined) owned.add(l.ownId)
  })
  const brought = broughtIn(root)
  const held = new Set<string>()
  const given = kinds()
  const claimed = kinds()
  const free = (id: string, mine: ReadonlySet<string>): boolean =>
    !held.has(id) && !owned.has(id) && !brought.marks.has(id) && !brought.groups.has(id) && !mine.has(id)
  const again = (id: string, mine: ReadonlySet<string> = held): string => Ids.again(id, (x) => !free(x, mine))
  const idOf = (l: Laid, number: string): string => {
    const spelled = drawsMark(l) ? brought.marks : brought.groups
    const own = l.ownId
    if (own !== undefined) return held.has(own) || spelled.has(own) ? again(own) : own
    return held.has(number) || owned.has(number) || spelled.has(number) ? again(number) : number
  }
  const visit = (l: Laid, key: string, number: string, parent: Laid | undefined): void => {
    l.key = key
    l.id = parent === undefined && l.ownId === undefined ? number : idOf(l, number)
    l.parent = parent
    held.add(l.id)
    const kind = drawsMark(l) ? given.marks : given.groups
    kind.add(l.id)
    Array.forEach(numbered(l), (c, i) => visit(c, Ids.child(key, i), Ids.child(l.id, i), l))
  }
  visit(root, "v", "v", undefined)
  /** An id a scene brings, as it is drawn: kept unless an id of its kind is drawn already. */
  const claim = (id: string, kind: keyof Kinds): string => {
    const mine = claimed[kind]
    const drawn = given[kind].has(id) || mine.has(id) ? again(id, mine) : id
    mine.add(drawn)
    return drawn
  }
  walk(root, (l) => {
    l.drawnAs = drawnAs(l, claim)
  })
  // Every id given, in one set: added a set at a time, with no list of them all made on the way.
  const taken = new Set(held)
  for (const ids of [owned, brought.marks, brought.groups, claimed.marks, claimed.groups]) {
    for (const id of ids) taken.add(id)
  }
  return taken
}

/** The ids a scene leaf's marks and groups are drawn with, by those it laid them with; none where all are the same. */
const drawnAs = (l: Laid, claim: (id: string, kind: keyof Kinds) => string): DrawnAs | undefined => {
  const leaf = l.leaf
  if (leaf._tag !== "Marks") return undefined
  const naming = namingOf(l)
  const marks = new Map<string, string>()
  const groups = new Map<string, string>()
  // A scene that names two of its own marks alike keeps that: each id it holds is claimed once.
  const seen = kinds()
  for (const g of leaf.groups) {
    if (seen.groups.has(g.id)) continue
    seen.groups.add(g.id)
    const drawn = claim(named(naming, l, l.id, g.id), "groups")
    if (drawn !== g.id) groups.set(g.id, drawn)
  }
  for (const m of leaf.marks) {
    if (seen.marks.has(m.id)) continue
    seen.marks.add(m.id)
    const drawn = claim(named(naming, l, l.id, m.id), "marks")
    if (drawn !== m.id) marks.set(m.id, drawn)
  }
  return marks.size === 0 && groups.size === 0 ? undefined : { marks, groups }
}
