# effect-diagram/ui

effect-diagram's presenter for Effect UI (`@effect/ui`): a diagram's board as an Effect UI component. What the
board does when a reader presses, types, points or waits, and what it draws, is the core's `Board` from
`effect-diagram/board` (the guide, "Drawing it"). This entry writes the core's elements as Effect UI's
view, sends each event they name as the board's message, and carries out what the core asks: a focus, a frame, a
wait. It holds no rule of its own. The board is styled by `effect-diagram/board.css`.

It exports five namespaces: `Board`, the board a reader uses; `Still`, the same picture with nothing to use;
`Copy`, a board copied as a PNG; `Plane`, a picture's marks for a page that keeps a pin itself; and `Marks`, one
mark as Effect UI's view. Each name is unstable, by Effect's rule for an API that exposes another package: it
changes as Effect UI does, which is 0.0.0 and pinned to one snapshot in the repo root's catalog.

## The board

`Board.Board` is a component. Its props are the board's id, the type it draws, the state and the kinds a reader
may use: `Board.pin`, `Board.steps`, `Board.zoom`, or a drag from `effect-diagram/drag`. Its events are what the
core tells the page.

```ts
import { Board } from "effect-diagram/ui"

Board.Board(h, {
  key: "pets",
  props: { id: "pets", type: Pie.type, state: pets, allow: [Board.pin] },
  onEmit: (event) => (event._tag === "ChangedPin" ? PageMessage.ChangedPinPets({ pinned: event.pinned }) : undefined)
})
```

`Board.create(figure, { allow, context })` makes a board for one figure once, at the top of a page's module. The
figure is taken as it is and drawn by the drawer of the page's Context (`Drawer.fromContext`), else by
`Drawer.DEFAULT`. Its props are then the board's id and the state, with the page's cards and how the page moves it.

```ts
const Visitors = Board.create(Figure.make(Pie, DONUT), { allow: [Board.pin] })

Visitors(h, { key: "visitors", props: { id: "visitors", state: model.visitors } })
```

A parent can't send an Effect UI child a message, so what a page does to its board is a prop, and the board acts
on each change of it:

- `pin` is the mark the board shows pinned. A reader's own press pins as before and tells the page `ChangedPin`, so
  a page that keeps the pin it hears and gives it back keeps it when the board is drawn anew.
- `transition` plays a change of `state` from the picture the board showed to the new one. Without it a change is
  drawn at once.
- `step` is the step the board shows, played with `transition`. A reader's own pick tells the page `ChangedStep`.
- `hold`, with `step`, holds each step for that many milliseconds once its change ends, then tells the page
  `HeldOver`, which answers with the next step.
- `card` gives a mark with `card: true` the page's own HTML in its box, as `card(mark, state, look, h)`.

What the board tells the page is `Board.BoardEvents`: `ChangedPin`, `ChangedHover`, `ChangedStep`, `HeldOver`, and
`Dropped` with the state a drag left, which the page keeps as its state, or not. A page that keeps the board's
clock, `Board.tick`, has no prop for it yet.

## A still

`Still.Still` draws a board a reader does nothing to, for a page that only shows diagrams: its title and the
description its type gives, for a screen reader, with no control and nothing that moves. It draws the core's
`Board.stillElements` and measures its room and its cards as the board does, with none of the code a board a reader
uses carries: 15.6 kB gzipped where the board is 24.3 kB.

```ts
Still.Still(h, { key: "pets", props: { id: "pets", type: Pie.type, state: pets } })
```

## A copy as a PNG

`Copy.CopyBoard({ board, scale })` is a Command that copies the board of the id as a PNG, with the page's own cards
in it, as the reader sees it. It answers `Copy.CopyMessage.SucceededCopyBoard` with the PNG at an object URL and
its `width` and `height`, for the page to show or save and then revoke, or `FailedCopyBoard` with the reason in
words. The copy is the core's `Copy.image` from `effect-diagram/browser`, by HTML-in-Canvas, which Chrome 157 has
and no other engine yet; `Copy.isSupported()` says whether the browser has it.

## A plane and its marks

`Plane.plane(look, h)` draws a picture's marks for a page that keeps a figure's pin itself, as postalref's
casebook does. The page says which mark is pressed and which is under the pointer, and which message a press
(`onMark`) and a hover (`onHover`) send. Its elements are the core's `Board.planeElements`, each pressable mark a
control as on the board.

`Marks.mark(mark, h)` draws one mark, and `Marks.toView(element, h)` any Paint element, as Effect UI's view, from
the one description the SVG string writes out (`Paint.html`). So the board and `Svg.render` put every mark in the
same box, which `test/ui/Presenters.test.ts` holds.

## Examples

`examples/ui/` draws round 2's six shared examples on Effect UI pages: shadcn's donut with text, its active sector,
its label list and its interactive pie, React Flow's custom node and Kibo UI's kanban. Each figure is made once
in `examples/frameworks/figures.ts`. `test/ui/Frameworks.test.ts` reads one fact off what each page
shows: the note's words in the donut's hole, the active slice reaching 1.08 times as far, each name inside its
slice, the select's month the slice pinned, each node's card in its box, and a card dropped by the keyboard kept as
the page's state.

`examples/ui/scoreOnScroll.ts` plays a score from `effect-diagram/score` by either clock: on the screen's frames from
a press of Play, or on the page's scroll, each line of its script a paragraph a screen tall, so the diagram changes
as the reader reaches the line that cues it.

## Develop

```sh
bun run test       # vitest
bun run typecheck
bun run elements   # the HTML each example's board ships before it measures its room, and whether a board drawn at build then draws what that HTML showed; --check fails past a budget or on a shift
bun --conditions=@effect-diagram/source scripts/ui/probe-css.ts before.json   # every element's computed style in Chrome, on boards of every type pinned, hovered, stepped and held, and the selectors no board matches
bun scripts/ui/probe-css-diff.ts before.json after.json             # each style a change moved, after probe-css ran again
bun run build      # dist/ + .d.ts, for publishing
```

The board's bytes are held by the core's bytes gate, as the rows `effect-diagram/ui` and
`effect-diagram/ui, static board` (`bench/budgets.json`), each built from its fixture in
`bench/ui/fixtures`. The totals `bun run elements --check` holds are in `bench/ui/elements.json`.
