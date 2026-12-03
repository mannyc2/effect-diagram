# Migrating from 0.1.0-beta.0

What today's released code (`main`, 0.1.0-beta.0) offers that the rewrite does not, and what a page does instead.
Each entry names the feature by its number in today's board and drag features (s1 RESULTS section 6), the user's
ruling that left it out (U-recommended, 2026-12-02), and what replaces it.

## Drags

Today's page-written drag specs come back as one drag algebra (`effect-diagram/Drag`): `fixed`, `vary`,
`dropTarget`, `closest`, `between`, `whenFar`, `switchToStateAndFollow`, `withFloating`, `withSnapRadius`,
`withChaining`, `onDrop` and `during`, over the specs each type generates from its catalog (`Drag.generate`). A
state is a JSON Patch on the model with the layout rules that place it, so a drop lands as a checked edit that undo
reverses. Four of today's specs have no counterpart.

### 29. `lockPast`: a winner held once it has carried the grab far enough

Today, `Drag.closest(specs, { lockPast })` held the state the pointer had carried that many pixels from where it
started, whatever else came nearer.

Instead, nest the choice: `Drag.whenFar` switches to its background once the pointer is past its gap, and
`Drag.switchToStateAndFollow` commits to a state and follows the pointer with its own spec from there. A choice
that must not change once made is a state the drag switches to:

```ts
// Once the pointer reaches a move, the drag commits to it and goes on with the spec drawn from there.
const spec = Drag.closest([
  g.stay,
  ...moves.map((choice) => Drag.switchToStateAndFollow(choice, (next) => specFrom(next)))
])
```

`stickiness` (the shown state keeps winning until another is that many pixels nearer, 8 by default) covers the
common case of a pointer near two states.

### 38. A spec as JSON (`Drag.fromData`, `Drag.toData`)

Today a spec could be written as data with no function in it (states as JSON Patches, numbers to search for as
JSON pointers, constraints as terms), and `fromData` made the spec from it.

Instead, the states are data already: each `Drag.Choice` is `{ key, label, gesture, patch, layout }`, plain JSON
that an agent writes and reads. The spec over them holds functions (a `vary`'s state, its constraint) and is not
written down: a type's generated specs are rebuilt from its catalog for each drag (`Drag.generate`), and a page's
own are code (`Board.Options.drag`, `Diagram.Options.drag`). An agent that wants a move applies the choice's
patch (`Board.edit`), which the page's `accept` vetoes like any change; a drag in progress is plain data in
`Board.State.drag` (the part, the state a drop lands on, its scene).

### 39. Goals met by the same least-squares solve (`goals`, `Goal.Touch`, `Goal.InView`, `Goal.Share`)

Today a page could give a drag more goals than the pointer (a part touching a target, parts in view, a part's
share of the room), which a `vary` met beside the grab in one solve, and a moment's pose was solved for goals with
no pointer.

Instead, a `vary` solves for the pointer alone, under its `constraint` (each entry at most 0); its `step` is the
keyboard's nudge. A goal that is a bound on the numbers is a constraint:

```ts
Drag.vary({
  params: [x, y],
  state: ([x, y]) => moveTo(x, y),
  constraint: ([x, y]) => [x - right, left - x, y - bottom, top - y]
})
```

A goal that reads the drawing (touching, in view, a share of the room) is a layout rule the drawing honours
(`Near`, `Gap`, `Size`, `Pin`), which the state's patch adds with its `layout`. A pose between two states for
motion is `Motion.between`, and a moment that holds a pose is a step of `Motion.build`.

### 80. `Drag.trace` and `Drag.tree`

Today `trace` gave a step with what each part of the spec found (the gaps a `closest` weighed, a `between`'s
weights, a `whenFar`'s side), and `tree` the spec as a tree of nodes, for the views of a running drag.

Instead, a running drag is read from its frames: `Drag.Session.frames` streams each `Drag.Frame` (the state a drop
lands on, its scene, the pointer, how many states are drawn of all the spec reaches, whether the drag has settled),
and `Drag.reach(spec)` lists every state a spec reaches, in order. `Testing.dragFeel` checks the feel laws over a
type's drags with no browser, and `Testing.TestSession` drives a board's drags frame by frame for a test.

## Boards

### 2. A page's own board kind (`Board.Allow` with `name`, `pressable` and `update`)

Today a page could add a kind of its own beside `Board.pin`, `Board.steps` and `Board.zoom`: the presses and keys
it answered went to its `update` first, and the board passed the rest to the next kind.

Instead, the board is a headless session the page drives (`effect-diagram/Board`): it sends inputs with
`Board.input`, edits with `Board.edit` and `Board.restyle`, and reads `Board.state` and the `Board.events` stream
(`Edited`, `Restyled`, `Refused`, `Drawn`, `Hovered`). A page that answers some presses itself does so in its own
handler before or instead of `Board.input`, and its veto of any change is `Board.Options.accept`. The type's drags,
and the page's over them (`Board.Options.drag`), are the only drags a board runs.

### 71. Ways at forks on the rail (`PickedWay`, the board's `ways`)

Today a board narrow enough for the reader's form drew one way at each fork, and the reader picked another by a
press, Enter or Space on its mark. The board kept the ways picked (`ways`, each fork's way) through hovers, pins and
measures, let the pin go when the way picked left the pinned part off, and let the ways go on a new step. They were
the board's own, so a page that allowed no pin had them too.

Instead, the rail (`engines/rail.ts`, step 7) draws every branch, indented under its stop, so every way shows at once
and there is no fork to pick at. A page that follows one way draws a model with that way alone, or names the way's
parts with the board's `select` (read back as `Board.State`'s `selection`). Left out by the lead's call (2026-12-02),
since the rail has no forks.
