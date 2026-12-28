/**
 * Pieces on tracks. A piece is a measured thing that draws itself where it is put; `row` and `column` make one of
 * several. `tracks` puts pieces on named lines `along` a drawing's direction and `across` it, and turns both once, so a
 * type that runs across the page or down it is written one way. `solve` places every piece as the author's rules have
 * it; `draw` then draws them in the order they were put. And `drawable`: a type drawn on a sheet, said once.
 */
import type * as Track from "@effect-diagram/layout/Track"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type * as Diagram from "../Diagram.ts"
import * as S from "./Sheet.ts"

/** A measured thing: its size, and what draws it in its box. */
export interface Piece {
  readonly width: number
  readonly height: number
  readonly draw: (box: S.Box) => void
}

/** Words as a piece, a text mark of `of`; `o` is asked for when they are drawn. */
export const text = (s: S.Sheet, of: S.Of, name: string, words: S.Words, o?: () => S.Options): Piece => ({
  width: words.width,
  height: words.height,
  draw: ([x, y]) => s.text(of, name, words, [x, y], o?.())
})

/** Pieces one under another, `gap` apart, each in the middle. */
export const column = (pieces: ReadonlyArray<Piece>, gap: number): Piece => ({
  width: Math.max(0, ...Array.map(pieces, (p) => p.width)),
  height: Number.sumAll(Array.map(pieces, (p) => p.height)) + gap * Math.max(0, pieces.length - 1),
  draw: ([x, y, w]) => {
    let top = y
    for (const p of pieces) {
      p.draw([x + (w - p.width) / 2, top, p.width, p.height])
      top += p.height + gap
    }
  }
})

/** Pieces side by side, `gap` apart, their tops level. */
export const row = (pieces: ReadonlyArray<Piece>, gap: number): Piece => ({
  width: Number.sumAll(Array.map(pieces, (p) => p.width)) + gap * Math.max(0, pieces.length - 1),
  height: Math.max(0, ...Array.map(pieces, (p) => p.height)),
  draw: ([x, y]) => {
    let left = x
    for (const p of pieces) {
      p.draw([left, y, p.width, p.height])
      left += p.width + gap
    }
  }
})

/** The lines a drawing's pieces sit on, the least room between two of them, and whether `along` runs down the page. */
export interface Lines {
  readonly down: boolean
  readonly along: ReadonlyArray<string>
  readonly across: ReadonlyArray<string>
  readonly gap: readonly [along: number, across: number]
}

/** The tracks of one drawing. */
export const tracks = (s: S.Sheet, { across, along, down, gap }: Lines) => {
  const turned = <A>(a: A, c: A) => (down ? { x: c, y: a } : { x: a, y: c })
  const page = ([a, c]: S.At): S.At => (down ? [c, a] : [a, c])
  const put: Array<Track.Item & { readonly piece: Piece }> = []
  return {
    /** A point along and across, on the page. */
    page,
    /** Puts a piece on a line along and one across, unless it is empty; the author's rules name it by `id`. */
    put: (id: string, piece: Piece, a: Track.Span, c: Track.Span) => {
      const { height, width } = piece
      if (width > 0 || height > 0) put.push({ id, ...turned(a, c), width, height, piece })
    },
    /** Places every piece as the author's rules have it. */
    solve: () => {
      // `Track.solve` gives its lines' places; the sheet's `solve` keeps them, so here an empty item stands on each.
      const stand = (axis: string, a = "", c = ""): Track.Item => {
        return { id: `|${axis}|${axis === "along" ? a : c}`, ...turned({ on: a }, { on: c }), width: 0, height: 0 }
      }
      const stands = [
        ...Array.map(along, (a) => stand("along", a, across[0])),
        ...Array.map(across, (c) => stand("across", along[0], c))
      ]
      const box = s.solve({ ...turned(along, across), gap: turned(...gap) }, [...stands, ...put])
      const line = (axis: string, name: string, side: boolean) => box(`|${axis}|${name}`)[side ? 1 : 0]
      return {
        /** How far along, and how far across, a line is. */
        along: (name: string) => line("along", name, down),
        across: (name: string) => line("across", name, !down),
        /** A piece's box, on the page. */
        box,
        /** The least box round every piece. */
        hull: () => S.hull(Array.map(put, ({ id }) => box(id))),
        /** Draws every piece, in the order they were put. */
        draw: () => Array.forEach(put, ({ id, piece }) => piece.draw(box(id)))
      }
    }
  }
}
export type Tracks = ReturnType<typeof tracks>

type Own = Parameters<typeof S.sheet>[3]
type Done = NonNullable<Parameters<S.Sheet["done"]>[1]>
/** A type drawn on a sheet: its members, with what the sheet is told, and `draw` in place of a drawing. */
export interface Drawn<M> extends Omit<Diagram.Drawable<M>, "drawing" | "engines" | "collections">, Own {
  readonly describe: (model: M) => string
  readonly draw: (s: S.Sheet, model: M, attempt: Diagram.DrawAttempt) => Done
}

/** A sheet type's Schema-free members. */
export const drawable = <M extends { readonly title?: string; readonly description?: string }>(
  { compact, draw, honors, ...type }: Drawn<M>
): Diagram.Drawable<M> => ({
  ...type,
  engines: [],
  drawing: (model, attempt) => {
    const own = { collections: type.collections, ...(honors && { honors }), ...(compact && { compact }) }
    const s = S.sheet(type.name, model, attempt, own)
    return s.done(type.describe(model), draw(s, model, attempt))
  }
})
