/**
 * The kinds of line a form has: a new part (`add`), a part by its id (`part`), a group that holds the parts its lines
 * name (`group`), one more line of a part (`on`), or fields of the model (`own`).
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as RegExp from "effect/RegExp"
import * as String from "effect/String"
import {
  type Block,
  type Body,
  type Fields,
  type Got,
  idOf,
  type Line,
  merge,
  type Piece,
  type Reading,
  type Statement,
  taken,
  unique
} from "./pieces.ts"

/** Lines inside a part that give fields of the part itself: the first of each stands, or with `last` the last. */
export const own = <P>(piece: Piece<P>, last = false): Body<P> => ({
  line: piece,
  read: (part, got, cx) => {
    const said = taken(piece, got, cx)
    Object.assign(part, last ? said : { ...said, ...part })
  },
  write: (part, out) => Array.fromNullishOr(piece.write(part, out))
})

/** Lines inside a part that each hold an item of the list `field` (`many`: any number of them). */
export const each = <const K extends string, P>(
  field: K,
  piece: Piece<P>,
  many = false
): Body<{ readonly [k in K]: ReadonlyArray<"" extends keyof P ? string : P> | undefined }> => ({
  line: piece,
  many,
  read: (part, got, cx) => {
    const said = taken(piece, got, cx)
    merge(part, { [field]: ["" in said ? said[""] : said] })
  },
  write: (part, out) => {
    const items = part[field]
    return Array.flatMap(
      Array.isArray(items) ? items : [],
      (item: unknown) => Array.fromNullishOr(piece.write(Predicate.isObject(item) ? item : { "": item }, out))
    )
  }
})

/** What a statement of parts may say besides its line. */
export interface Options<in P = never> extends Omit<Block<P>, "coll" | "holds"> {
  /**
   * The id of a part whose line has none: from what it read, the `n`th, and the parts before it, then made unique with
   * `sep` and a number.
   */
  readonly id?: ((part: Fields, n: number, before: ReadonlyArray<Fields>) => string) | undefined
  /** The line divides its group's block: written as deep as the block's own lines. */
  readonly divides?: boolean | undefined
  readonly sep?: string | undefined
  readonly mention?: Statement["mention"]
  readonly asRead?: boolean | undefined
  /** The line is one of a group's: what is wrong with one outside any. */
  readonly outside?: ((got: Got) => string) | undefined
  /** Whether a part has no block, though its line could open one: a deeper line is not in it. */
  readonly leaf?: ((part: Fields) => boolean) | undefined
}

/** The parts of a collection as a model holds them. */
export const partsOf = (model: Fields, coll: string): ReadonlyArray<Fields> => {
  const parts = model[coll]
  return Array.isArray(parts) ? Array.filter(parts, Predicate.isObject) : []
}

type Read = Statement["read"]

/** Reads a line into a part, a new one or, when `known`, the one of its id, and opens the part's `block`. */
const partRead = (coll: string, piece: Piece, o: Options, known: boolean, block?: Block): Read => (got, cx) => {
  const said: Fields = {}
  const before = cx.failed()
  piece.read(said, got, cx.of(coll))
  // What is wrong with the line is said; a part made of the rest of it would only add what it lacks.
  if (cx.failed() > before && !block) return
  if (block) cx.until(block)
  if (o.outside && !cx.inside()) return cx.fail(o.outside(got))
  const { id } = said
  if (o.id && id === undefined) {
    const before = cx.parts(coll)
    said["id"] = unique(o.id(said, before.length, before), (x) => cx.find(coll, x) !== undefined, o.sep ?? "_")
  }
  const part = known && Predicate.isString(id)
    ? merge(cx.named(coll, { id }), said)
    : cx.add(coll, merge({}, said))
  if (block && (o.open === undefined || got.at(-1) !== undefined) && !o.leaf?.(part)) cx.enter(part, block)
}

/** Writes a part as its line, with the lines and the parts in its block; `false` when the line cannot say the part. */
const partWritten = (piece: Piece, o: Options, holds: boolean): Statement["part"] => (part, out) => {
  const said = piece.write(part, out)
  if (said === undefined) return false
  const lines = Array.flatMap(o.body ?? [], (b) => b.write(part, out))
  if (!holds && !o.always && lines.length === 0) out.line(said, o.divides ? 1 : 0)
  else {
    out.block(o.open === undefined ? said : `${said} ${o.open}`, () => {
      Array.forEach(lines, (l) => out.line(l))
      if (holds) out.inside(part)
    }, o.close)
  }
  return true
}

const statement = (coll: string, piece: Piece, o: Options, known: boolean, holds: boolean): Statement => ({
  line: {
    re: piece.re + (o.open === undefined ? "" : `(?:\\s*(${RegExp.escape(o.open)}))${o.always ? "" : "?"}`)
  },
  read: partRead(coll, piece, o, known, holds || o.body ? { ...o, coll, holds } : undefined),
  coll,
  close: o.close,
  mention: o.mention,
  holds,
  sections: holds && o.close === undefined && o.tree !== true,
  asRead: o.asRead,
  part: partWritten(piece, o, holds)
})

/** What `chain` joins: the parts of `nodes`, by links that are parts of their own with the ends `ends`. */
interface Chain {
  readonly link: Piece
  readonly nodes: string
  readonly node: Piece
  readonly ends: readonly [string, string]
}
/** The start of a text, for a message about it. */
export const brief = (text: string): string => String.slice(String.split(text, "\n")[0], 0, 80)

/** A line that is read piece by piece from its start. */
type Bits = ReturnType<typeof bitsOf>
const bitsOf = (text: string, cx: Reading) => {
  let rest = text
  const eat = (re: globalThis.RegExp): Got | undefined => {
    const got = re.exec(rest)
    rest = String.slice(rest, got?.[0].length ?? 0)
    return got?.slice(1)
  }
  return {
    ended: () => rest === "",
    eat,
    take: (what: string, re: globalThis.RegExp, piece: Piece, coll: string): Fields | undefined => {
      const got = eat(re)
      if (got === undefined) return cx.fail(`expected a ${what}, found "${brief(rest)}"`)
      return taken(piece, got, cx.of(coll))
    }
  }
}

/** Reads the parts that stand next, `A & B`, each new or named before: their ids, or none when one does not read. */
const someNodes = (line: Bits, cx: Reading, { node, nodes }: Chain, at: globalThis.RegExp): ReadonlyArray<string> => {
  const all: Array<string> = []
  do {
    const said = line.take("name", at, node, nodes)
    if (said === undefined) return []
    merge(cx.named(nodes, { id: idOf(said) }), said)
    all.push(idOf(said))
  } while (line.eat(/^&\s*/))
  return all
}

/** Reads a chain: its nodes, and a part of `coll` for each link from one before it to one after it. */
const chainRead = (coll: string, o: Chain): Read => {
  const { ends: [from, to], link, node } = o
  const start = (re: string) => new RegExp.RegExp(`^${re}\\s*`, "su")
  const nodeAt = start(node.re)
  const linkAt = start(link.re)
  return ([text = ""], cx) => {
    const line = bitsOf(text, cx)
    let before = someNodes(line, cx, o, nodeAt)
    while (before.length > 0 && !line.ended()) {
      const over = line.eat(/^;\s*/)
      const joins = over ? {} : line.take("link", linkAt, link, coll)
      if (joins === undefined) return
      const { id, ...said } = joins
      const after = over && line.ended() ? [] : someNodes(line, cx, o, nodeAt)
      // The link's own id is its first line's.
      Array.forEach(
        over ? [] : Array.cartesian(before, after),
        ([a, b], i) => cx.add(coll, merge({}, { id: i === 0 ? id : undefined, ...said, [from]: a, [to]: b }))
      )
      before = after
    }
  }
}

const chain = (coll: string, o: Chain): Statement => ({
  line: { re: `(${o.node.re}.*)` },
  last: true,
  read: chainRead(coll, o),
  coll,
  part: (part, out) => {
    const said = o.link.write(part, out)
    const [from, to] = o.ends
    if (said !== undefined) out.line(`${globalThis.String(part[from])} ${said} ${globalThis.String(part[to])}`)
    return said !== undefined
  }
})

/** A line that is read, and that another line writes. */
export const unwritten = ({ line, read }: Statement): Statement => ({ line, read })

/** A line that is written, and that another line reads. */
export const unread = (s: Statement): Statement => ({ ...s, line: { re: "(?!)" } })

/** Every field of a part there, so a piece of a field it has not is an error. */
type Full<T> = T extends ReadonlyArray<infer A> ? ReadonlyArray<Full<A>>
  : T extends object ? { readonly [k in keyof T]-?: Full<T[k]> }
  : T

/** A piece of a part's fields: of one member's, for a collection of several. */
type PieceOf<T> = T extends unknown ? Piece<T> : never

/** The statements of a diagram type, each line checked against what its collection holds. */
export const of = <M, E>(_: Part.Cataloged<M, E>) => {
  type Of<K extends Part.Collections<M>> = Full<Part.ElementOf<M, K>>
  return {
    /** A line that is a new part each time. */
    add: <K extends Part.Collections<M>>(coll: K, piece: PieceOf<Of<K>>, o: Options<Of<K>> = {}) =>
      statement(coll, piece, o, false, false),
    /** A line that is a part by its id, new or named before. */
    part: <K extends Part.Collections<M>>(coll: K, piece: Piece<Of<K>>, o: Options<Of<K>> = {}) =>
      statement(coll, piece, o, true, false),
    /** A line that opens a group: the parts first named in it are its own. */
    group: <K extends Part.Collections<M>>(coll: K, piece: PieceOf<Of<K>>, o: Options<Of<K>> = {}) =>
      statement(coll, piece, o, true, true),
    /** Parts joined by links, `A & B --> C --> D`: a new part of `coll` from each before a link to each after it. */
    chain: <K extends Part.Collections<M>, N extends Part.Collections<M>>(coll: K, o: {
      readonly link: Piece<Of<K>>
      readonly nodes: N
      readonly node: Piece<Of<N>>
      readonly ends: readonly [keyof Of<K> & string, keyof Of<K> & string]
    }) => chain(coll, o),
    /** One more line of a part, written after the groups when it has something to say. */
    on: <K extends Part.Collections<M>>(coll: K, piece: Piece<Of<K>>): Statement => ({
      line: piece,
      read: (got, cx) => {
        const said = taken(piece, got, cx.of(coll))
        merge(cx.named(coll, { id: globalThis.String(said["id"]) }), said)
      },
      write: (out, group) => {
        for (const part of group === undefined ? partsOf(out.model, coll) : []) {
          Option.map(Option.fromUndefinedOr(piece.write(part, out)), out.line)
        }
      }
    }),
    /** A line that sets fields of the model. */
    own: (piece: Piece<Full<M>>): Statement => ({
      line: piece,
      read: (got, cx) => {
        merge(cx.model, taken(piece, got, cx))
      },
      write: (out, group) => {
        if (group === undefined) Option.map(Option.fromUndefinedOr(piece.write(out.model, out)), out.line)
      }
    })
  }
}

/** What a form says besides its statements. */
export interface Form {
  readonly keyword: string
  readonly aliases?: ReadonlyArray<string> | undefined
  /** The header line, when it is more than the keyword. */
  readonly header?: Piece | undefined
  readonly statements: ReadonlyArray<Statement>
  /** What a line may be, for the problem one that does not read gets: `a task, such as Walk: 3: Me`. */
  readonly expects: string
  readonly lines: (text: string) => ReadonlyArray<Line>
  readonly ignoreCase?: boolean | undefined
  /** The lines, but for the header, that a `;` ends as one of their words, where a statement takes it. */
  readonly whole?: globalThis.RegExp | undefined
  /** A `%%` comment may end every line. Without this, one is taken off a line that does not read with it. */
  readonly comments?: boolean | undefined
}
