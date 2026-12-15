/**
 * The black-box feel laws (specs/04 §4.1) against hand-built engines, before the real one exists: each law passes the
 * correct slider engine having checked something, and rejects every broken engine aimed at it (`../feel/kernel.ts`).
 * Seed 1, as the gate runs (T1). A law that checks nothing is not ok.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { laws } from "../../../drag/src/internal/drag/feel/types.ts"
import { driver } from "../feel/engine.ts"
import { asBuilt, correct, type Kernel, variants } from "../feel/kernel.ts"
import {
  type Act,
  cases,
  draw,
  type Far,
  farTarget,
  floatingTarget,
  type Slider,
  Spec,
  target,
  UNIT,
  X0
} from "../feel/slider.ts"

/** `blend`'s fade bound (`paced`): a frame shows more than the pointer explains, with the fade it pays for. */
const PACED =
  /: mark \S+ moved \d+\.\d\d px from the last settled frame, past the \d+\.\d\d px the pointer's \d+\.\d\d px move explains with the fade it pays for$/

describe("the feel laws on the correct slider engine", () => {
  for (const law of laws) {
    it.effect(`${law} holds, having checked something`, () =>
      Effect.gen(function*() {
        const [result] = yield* feelWith(driver(correct))(target, cases, { laws: [law] })
        expect(result?.message).toBeUndefined()
        expect(result?.ok).toBe(true)
        expect(result?.checked).toBeGreaterThan(0)
      }))
  }
})

describe("each law rejects the broken engines aimed at it", () => {
  it("every law has a broken engine aimed at it", () => {
    const aimed = new Set(Array.flatMap(variants, (v) => v.laws))
    expect(Array.filter(laws, (law) => !aimed.has(law))).toEqual([])
  })
  for (const v of variants) {
    for (const law of v.laws) {
      it.effect(`${law} rejects ${v.name}`, () =>
        Effect.gen(function*() {
          const [result] = yield* feelWith(driver(v.kernel))(target, cases, { laws: [law] })
          expect(result?.ok, `${law} passed "${v.name}"`).toBe(false)
          expect(result?.message).toMatch(
            new RegExp(`^${law} fails on case \\d, part knob:[a-e], zoom [\\d.]+, seed 1: `)
          )
        }))
    }
  }
})

describe("a vary under withFloating, drawn on the pointer past its reach", () => {
  /**
   * The slider's vary `b` floating (`Spec.floating`), pressed 0.29 across its knob at 0.5 (case 0): at zoom 0.5 the
   * pointer finds the nudge 0.42 at 39.32 px, and `follow`'s walk rests 40 px past it, at -0.68 (-1.36 in the scene).
   * The solve stops at the rail's start, value 0, whose render puts the knob at 32 to 48; floating, the knob is drawn
   * with its grabbed point on the pointer, at -6.00 to 10.00, 38 scene px off the render, 19.00 screen px, as the
   * engine that draws it so unfloated draws it (`floatsVary`). The engine says the knob floats (`Driver.floats`), so
   * `follow` holds its grabbed point to the pointer and every other mark to the render.
   */
  it.effect("follow holds on the correct engine floating it, having checked something", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(driver(correct))(floatingTarget, cases, { laws: ["follow"] })
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * An engine that keeps the floating knob where its value puts it, at 32 to 48 there: its grabbed point, 0.29 across,
   * at 36.64, is 38 scene px from the pointer at -1.36, 19.00 screen px. The walk's own check allows it, the nudge's
   * anchor 40 px away.
   */
  it.effect("follow rejects an engine that keeps the floating knob where its value puts it, past the rail's end", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(driver({ ...correct, floats: false }))(floatingTarget, cases, {
        laws: ["follow"]
      })
      expect(result?.message).toBe(
        "follow fails on case 0, part knob:b, zoom 0.5, seed 1: at rest past the anchors, the floating part's " +
          "grabbed point is 19.00 px from the pointer"
      )
    }))
})

describe("a law that compares a scene with what it shows reads settled previews only", () => {
  // drag-semantics §5: until the shown state's render lands, a preview's scene is the start's, with `settled` false.
  // This engine is the correct one answering each sample first with just such a preview, then as it would.
  const unsettledFirst = (base: Driver): Driver => ({
    ...base,
    start: (target, options) =>
      Effect.map(base.start(target, options), (session) => {
        let answered = 0
        const first = <A>(p: Drag.Preview<A>): Drag.Preview<A> => {
          if (p.pointerSeq <= answered) return p
          answered = p.pointerSeq
          return { ...p, scene: options.scene, settled: false }
        }
        return { ...session, latest: Effect.map(session.latest, first) }
      })
  })
  const laws = [
    "follow",
    "small",
    "order",
    "chainRoundTrip",
    "betweenExactAtVertices",
    "betweenFarField"
  ] as const
  for (const law of laws) {
    it.effect(`${law} holds there, having checked something`, () =>
      Effect.gen(function*() {
        const [result] = yield* feelWith(unsettledFirst(driver(correct)))(target, cases, { laws: [law] })
        expect(result?.message).toBeUndefined()
        expect(result?.checked).toBeGreaterThan(0)
      }))
  }
  it.effect("still does not: at rest the start's scene and the drawn one take turns", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(unsettledFirst(driver(correct)))(target, cases, { laws: ["still"] })
      expect(result?.message).toMatch(/^still fails on case \d, part knob:[a-e], zoom [\d.]+, seed 1: mark /)
    }))
  // `blend` reads every frame for its fade bound (JOIN_FADES): a frame that shows the start's scene again once the
  // walk has gone on from it shows more than the pointer explains, settled or not, as a screen would flicker.
  it.effect("nor does blend: the start's scene shown again mid-walk is a jump the pointer did not pay for", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(unsettledFirst(driver(correct)))(target, cases, { laws: ["blend"] })
      expect(result?.message).toMatch(/^blend fails on case \d, part knob:[a-e], zoom [\d.]+, seed 1: /)
      expect(result?.message).toMatch(PACED)
    }))
})

describe("the engine as m2-drag built it: a landed render shown whole (drag-semantics §5)", () => {
  it.effect("every law holds there but still, having checked something", () =>
    Effect.gen(function*() {
      const results = yield* feelWith(driver(asBuilt))(target, cases, {
        laws: Array.filter(laws, (l) => l !== "still")
      })
      for (const r of results) {
        expect(r.message, r.law).toBeUndefined()
        expect(r.checked, r.law).toBeGreaterThan(0)
      }
    }))
  it.effect("still does not: spec 04 has a landed render fade in, so whole at rest is a jump", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(driver(asBuilt))(target, cases, { laws: ["still"] })
      expect(result?.message).toMatch(/^still fails on case \d, part knob:[a-e], zoom [\d.]+, seed 1: mark \S+ jumped /)
    }))
})

describe("the admission cap shows in a blend (drag-semantics §10)", () => {
  // A blend's members fade in as admission pays, whatever their guesses. Shown whole once landed, as built, the
  // uncapped engine differs from the capped one on the blend of `c` only in how much of a member's fade one frame pays.
  const blendOnly: Drag.Target<Slider, Act> = {
    ...target,
    specAt: (state, scene, part, grip) =>
      part === "knob:c" ? target.specAt(state, scene, part, grip) : new Spec(undefined, state)
  }
  it.effect("flick rejects uncapped admission on the blend alone", () =>
    Effect.gen(function*() {
      const uncapped: Kernel = { ...asBuilt, admit: (travel) => travel }
      const [result] = yield* feelWith(driver(uncapped))(blendOnly, cases, { laws: ["flick"] })
      expect(result?.message).toMatch(
        /^flick fails on case \d, part knob:c, zoom [\d.]+, seed 1: a frame paid more than a third of admitPx: /
      )
    }))
  it.effect("and holds there on the capped one, having checked something", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(driver(asBuilt))(blendOnly, cases, { laws: ["flick"] })
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))
})

describe("a band is measured only across a handover the matches show (G3's kanban card: a far home)", () => {
  // `a`'s stops under a far home, the start shown again past 36 screen px from every stop (`farTarget`): the start's
  // `""` stands for its own stop and for the home. At zoom 1 the way from that stop to the next passes through the home
  // unseen, the band there being the home's gap; at zoom 0.5 the stops are 50 screen px apart and the way never leaves
  // them, the band being the stops' stickiness. Both are right in screen px.
  it.effect("zoomInvariance holds on the correct engine, having checked something", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(driver(correct))(farTarget, cases, { laws: ["zoomInvariance"] })
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }))
  it.effect("the start's `\"\"` naming one listed state, its handovers are measured; naming two, they are not", () =>
    Effect.gen(function*() {
      // `a`'s stops alone; then the same with the start listed twice, as a home that is never taken (no gap reaches it).
      const aOnly = (far?: Far): Drag.Target<Slider, Act> => ({
        ...target,
        specAt: (state, _scene, part) => new Spec(part === "knob:a" ? "a" : undefined, state, far)
      })
      const run = (t: Drag.Target<Slider, Act>) => feelWith(driver(correct))(t, cases, { laws: ["zoomInvariance"] })
      const [once] = yield* run(aOnly())
      const [twice] = yield* run(aOnly({ gapIn: Infinity, gapOut: Infinity }))
      expect(once).toMatchObject({ ok: true })
      expect(twice).toMatchObject({ ok: true })
      expect(twice?.checked).toBeLessThan(once?.checked ?? 0)
    }))
})

describe("a drop takes the move it races first, and lands on what that move shows (drag-semantics §9)", () => {
  // `a` torn off: its start its one stop, under a far vary (past 42 screen px from it the knob follows the pointer
  // along the rail, as Parcel's flap opens free past its poses; back inside 16, the start again), its numbers any the
  // rail holds. Its one anchor the press, `reach` races its drop with a move 80 px out in steps of 80 / 14 px: from
  // 40 px, the start's still, to 45.71, past 42. That move makes the first match, the vary's, and the drop, taking it
  // first, lands on the vary's numbers, which no list holds; no preview before the drop's shows a continuous state.
  const torn: Drag.Target<Slider, Act> = {
    ...target,
    apply: (state, act) =>
      act.knob !== "a"
        ? target.apply(state, act)
        : Number.between(act.value, { minimum: 0, maximum: 4 })
        ? Option.some({ ...state, a: act.value })
        : Option.none(),
    specAt: (state, _scene, part) =>
      new Spec(part === "knob:a" ? "a" : undefined, state, { gapIn: 16, gapOut: 42, vary: true }, [state.a])
  }
  it.effect("reach holds on the correct engine, having checked something", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(driver(correct))(torn, cases, { laws: ["reach"] })
      expect(result?.message).toBeUndefined()
      expect(result?.ok).toBe(true)
      expect(result?.checked).toBeGreaterThan(0)
    }))
  // A broken engine: the correct one behind a session that hands it a move only once that move's preview is read, and
  // drops with the move it holds thrown away, landing on what the drag showed before it.
  const dropsRaced = (base: Driver): Driver => ({
    ...base,
    start: (target, options) =>
      Effect.map(base.start(target, options), (session) => {
        let pending: Drag.PointerSample | undefined
        const handOn = Effect.suspend(() => {
          const sample = pending
          pending = undefined
          return sample === undefined ? Effect.void : session.move(sample)
        })
        return {
          ...session,
          move: (sample) =>
            Effect.sync(() => {
              pending = sample
            }),
          latest: Effect.andThen(handOn, session.latest),
          awaitSettled: Effect.andThen(handOn, session.awaitSettled),
          drop: Effect.andThen(
            Effect.sync(() => {
              pending = undefined
            }),
            session.drop
          )
        }
      })
  })
  it.effect("and rejects an engine whose drop throws the move it races away", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(dropsRaced(driver(correct)))(target, cases, { laws: ["reach"] })
      expect(result?.message).toMatch(
        /^reach fails on case \d, part knob:[a-e], zoom [\d.]+, seed 1: the drop did not take the move it raced$/
      )
    }))
})

describe("a point inside the press's tremor radius is still only once a move has matched there (drag-semantics §1)", () => {
  // `b` nudged finely: its vary lists the knob 0.018 either way, so its anchors lie 1.8 screen px either side of the
  // press at zoom 1 (0.9 at zoom 0.5), inside the 2 px tremor radius, and so do jitter's still points there and still's
  // first stop. No move reaches them: the walk there is one sample of tremor, and the drag matches nothing. Then
  // jitter's tremor, up to 2 px about the point, and still's rest, up to 0.4 px about it, cross the radius, and the
  // first sample past it makes the first match, the vary's, as §1 says it should.
  const fine: Drag.Target<Slider, Act> = {
    ...target,
    specAt: (state, _scene, part) =>
      new Spec(part === "knob:b" ? "b" : undefined, state, undefined, [state.b - 0.018, state.b + 0.018])
  }
  for (const law of ["jitter", "still"] as const) {
    it.effect(`${law} holds on the correct engine there, having checked something`, () =>
      Effect.gen(function*() {
        const [result] = yield* feelWith(driver(correct))(fine, cases, { laws: [law] })
        expect(result?.message).toBeUndefined()
        expect(result?.ok).toBe(true)
        expect(result?.checked).toBeGreaterThan(0)
      }))
  }
})

describe("blend's fade bound is past what the pointer explains (JOIN_FADES)", () => {
  // `c` with a lever: a 10 px square under the rails that moves 40 px for each px the knob moves, as a lid's far edge
  // swings further than the point it is held by. Only `c` drags. The blend of `c` tracks the pointer at once, unfaded:
  // a 1.5 px step of the walk moves the lever 60 screen px, within twice the listed renders' 40 px a px over the step
  // and half a px (120.5 px), which the pointer explains (the first match, past the tremor radius, moves it 120 px
  // for the walk's second 1.5 px step). The fade bound alone would allow a frame's 1/14.4 of the scene's 624.82 px
  // diagonal, and 1.5 px and half a px: 45.39 screen px at zoom 1, 23.70 at zoom 0.5.
  const LEVER = 40
  const levered = (s: Slider): Scene.Scene =>
    Scene.overlay(draw(s), [{
      _tag: "Rect",
      id: "lever",
      role: "decoration",
      ...Scene.box(X0 + LEVER * UNIT * s.c - 5, 370, 10, 10)
    }])
  const lever: Drag.Target<Slider, Act> = {
    ...target,
    render: (state) => Effect.succeed(levered(state)),
    specAt: (state, scene, part, at) =>
      part === "knob:c" ? target.specAt(state, scene, part, at) : new Spec(undefined, state)
  }
  const leverCases = Array.map(cases, ({ state }) => ({ state, scene: levered(state) }))
  it.effect("blend holds where a between moves a lever 40 px for each px of the pointer, drawn at once", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(driver(correct))(lever, leverCases, { laws: ["blend"] })
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))
  // A between whose member's fade, while the drag is unsettled, runs to its end before the pointer pays for it: the
  // correct engine behind a session that answers each sample first, before it settles, with the render of `c`'s anchor
  // nearest the state shown, whole, as if that member stood in for the blend while a render ran; then as the engine
  // answers it. Its settled previews are the correct engine's, so `glides`, `statesGlide` and a fade bound that reads
  // settled previews alone pass it. A whole unit from the nearest anchor the knob stands in 100 scene px from where the
  // blend drew it a step before: 50 screen px at zoom 0.5, past the 3.5 px the pointer's 1.5 px step explains (the
  // knob's listed 1 px a px, twice, and half a px) and the 21.70 px of the diagonal a frame pays of a fade.
  const standsIn = (base: Driver): Driver => ({
    ...base,
    start: (target, options) =>
      Effect.map(base.start(target, options), (session) => {
        // The suite is generic over the state; this session stands in for the slider's alone (a test's casts).
        const state = options.state as unknown as Slider
        let answered = 0
        const first = <A>(p: Drag.Preview<A>): Drag.Preview<A> => {
          if (p.pointerSeq <= answered) return p
          answered = p.pointerSeq
          const shown = Option.getOrUndefined(p.shown) as unknown as Act | undefined
          if (shown?.knob !== "c") return p
          return { ...p, scene: draw({ ...state, c: Math.round(shown.value / 2) * 2 }), settled: false }
        }
        return { ...session, latest: Effect.map(session.latest, first) }
      })
  })
  it.effect("blend rejects a between that shows its nearest member whole while unsettled", () =>
    Effect.gen(function*() {
      const [result] = yield* feelWith(standsIn(driver(correct)))(target, cases, { laws: ["blend"] })
      expect(result?.message).toMatch(/^blend fails on case \d, part knob:c, zoom [\d.]+, seed 1: /)
      expect(result?.message).toMatch(PACED)
    }))
})

describe("no vacuous pass", () => {
  it.effect("with no cases, every law checked nothing and is not ok", () =>
    Effect.gen(function*() {
      const results = yield* feelWith(driver(correct))(target, [])
      expect(Array.map(results, (r) => r.law)).toEqual(laws)
      for (const r of results) {
        expect(r.ok).toBe(false)
        expect(r.checked).toBe(0)
        expect(r.message).toBe(`${r.law} checked nothing: no case reached it`)
      }
    }))

  it.effect("a case whose parts drag nothing checks nothing", () =>
    Effect.gen(function*() {
      const state = { a: 0, b: 0.5, c: 0, d: 0, e: 0 }
      const still = { ...target, specAt: () => target.specAt(state, draw(state), "rail:a", { x: 0, y: 0 }) }
      const [result] = yield* feelWith(driver(correct))(still, cases, { laws: ["reach"] })
      expect(result).toMatchObject({ ok: false, checked: 0 })
    }))

  it.effect("zoomInvariance at zoom 1 alone has nothing to compare, and says so", () =>
    Effect.gen(function*() {
      const [alone] = yield* feelWith(driver(correct))(target, cases, { laws: ["zoomInvariance"], zoomLevels: [1] })
      expect(alone).toMatchObject({ ok: false, checked: 0 })
      const [two] = yield* feelWith(driver(correct))(target, cases, { laws: ["zoomInvariance"], zoomLevels: [1, 2] })
      expect(two?.ok).toBe(true)
      expect(two?.checked).toBeGreaterThan(0)
    }))

  it.effect("zoomInvariance runs zoom 2: the scene-px engine fails there alone", () =>
    Effect.gen(function*() {
      const scenePx = Option.getOrElse(
        Array.findFirst(variants, (v) => !v.kernel.screenPx),
        () => ({ kernel: correct })
      )
        .kernel
      const [result] = yield* feelWith(driver(scenePx))(target, cases, { laws: ["zoomInvariance"], zoomLevels: [1, 2] })
      expect(result?.message).toMatch(/zoom 2, seed 1: a band is/)
    }))
})

describe("seeds", () => {
  it.effect("one seed, one verdict: a law run twice checks the same moves", () =>
    Effect.gen(function*() {
      const run = feelWith(driver(correct))(target, cases, { laws: ["flick", "small"] })
      expect(yield* run).toEqual(yield* run)
    }))

  it.effect("another seed walks other paths", () =>
    Effect.gen(function*() {
      const [one] = yield* feelWith(driver(correct), 1)(target, cases, { laws: ["flick"] })
      const [two] = yield* feelWith(driver(correct), 2)(target, cases, { laws: ["flick"] })
      expect(two?.ok).toBe(true)
      expect(two?.checked).not.toBe(one?.checked)
    }))
})
