// A drag over state of your own, with no diagram: books moved between two shelves.
import * as BoardView from "effect-diagram/BoardView"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import type * as Scene from "effect-diagram/Scene"
import * as Stage from "effect-diagram/Stage"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

export interface Shelves {
  readonly shelves: ReadonlyArray<{ readonly id: string; readonly books: ReadonlyArray<string> }>
}

// The state after a move: the book out of where it was, and into `shelf` at `index`.
export const move = (state: Shelves, book: string, shelf: string, index: number): Shelves => ({
  shelves: Array.map(state.shelves, (s) => {
    const rest = Array.filter(s.books, (b) => b !== book)
    return s.id === shelf ? { ...s, books: [...Array.take(rest, index), book, ...Array.drop(rest, index)] } : {
      ...s,
      books: rest
    }
  })
})

// The drawing. `withId` names what a press finds and a drag holds: a book is the part `book:<title>`.
export const draw = (state: Shelves) =>
  Visual.row(
    Array.map(state.shelves, (shelf) =>
      Visual.column(
        Array.map(shelf.books, (book) =>
          Visual.text(book, { size: 14 }).pipe(
            Visual.pad({ x: 14, y: 10 }),
            Visual.withBackdrop(Visual.rect({ width: 160, radius: 8, fill: "surface", stroke: "border" })),
            Visual.withId(`book:${book}`)
          )),
        { gap: 10 }
      ).pipe(
        Visual.pad(12),
        Visual.withBackdrop(Visual.rect({ width: 184, minHeight: 240, radius: 12, fill: "muted" })),
        Visual.withId(`shelf:${shelf.id}`)
      )),
    { gap: 20 }
  )

// A target is how a state is drawn and what a press on one of its parts may do. The state type is read from the
// callbacks' annotations.
export const target = Drag.target({
  render: (state: Shelves) => Visual.compile(draw(state)),
  specAt: (state: Shelves, _scene, part) => {
    // A press anywhere but on a book moves nothing: the one state it reaches is the one it has.
    if (!String.startsWith(part, "book:")) return Drag.state(state)
    const book = String.slice(part, "book:".length)
    // Every place the book can go: each slot of each shelf, a state of its own with a key that tells them apart, and a
    // label a screen reader says while the book is carried there. The slots are counted with the book taken out, so its
    // own shelf has one fewer and no two keys name one state.
    const places = Array.flatMap(
      state.shelves,
      (shelf) =>
        Array.makeBy(
          Array.filter(shelf.books, (b) => b !== book).length + 1,
          (i) =>
            Drag.state(move(state, book, shelf.id, i), {
              key: `${shelf.id}:${i}`,
              label: `Place ${i + 1} on the ${shelf.id} shelf`
            })
        )
    )
    return Drag.closest(places, { stickiness: 8 }).pipe(
      // More than 56 px from every place, a release puts the book back; it comes back in reach within 36 px.
      Drag.whenFar(Drag.state(state), { gapIn: 36, gapOut: 56 }),
      // The book is drawn under the pointer while the rest shows where it would land.
      Drag.withFloating,
      Drag.withBranchTransition({ spring: { frequency: 5, damping: 0.9 } }),
      Drag.withDropTransition({ spring: { frequency: 6, damping: 0.85 } })
    )
  }
})

// With no browser: the feel laws (all 18 unless some are named) over every part that drags, read from the drag's
// previews alone. Each answers `{ law, ok, checked, message }`, `checked` the number of moves it checked, and a law
// that checked nothing is not ok. A test provides `Layers.test`.
export const feel = (initial: Shelves, laws?: ReadonlyArray<DragTesting.Law>) =>
  Effect.gen(function*() {
    const prepared = yield* Visual.prepare(draw(initial))
    return yield* DragTesting.feel(target, [{ state: initial, scene: prepared.scene }], { laws })
  })

// The verdict over the laws that apply: every law that checked something holds. In plain JavaScript,
// `results.filter((r) => r.checked > 0).every((r) => r.ok)`.
export const holds = (results: ReadonlyArray<DragTesting.Result>): boolean =>
  Array.every(Array.filter(results, (r) => r.checked > 0), (r) => r.ok)

// One drag with no page: `part` pressed at the path's first point and moved along it. The last preview's `choice` is
// the state a release there lands on.
export const dragged = (initial: Shelves, part: string, path: ReadonlyArray<Scene.Point>) =>
  Effect.gen(function*() {
    const scene = yield* Visual.compile(draw(initial))
    const previews = yield* Stream.runCollect(Drag.play(target, initial, scene, part, path))
    return Array.last(previews)
  })

// Live: a stage holds the state, takes the pointer's and the keyboard's events (`stage.input`), shows each preview
// (`stage.scene`) and lands each drop in `stage.state`. It lives as long as the scope it is made in. A page provides
// `Layers.browser`, and a test `Layers.test`.
export const stage = (initial: Shelves) => Stage.make({ state: initial, target })

// On a page: the stage's view in Effect UI, for a parent's view to place with its own `h`: `view(h)`. It is a board's
// view, so it takes the mouse, touch, the wheel and the keys, says each step to a screen reader, and has the same
// plugins.
export const viewOf = (stage: Stage.Stage<Shelves>) =>
  BoardView.make(stage, { label: "Two shelves of books", scheme: "auto", plugins: [BoardView.plugins.zoomHud()] })
