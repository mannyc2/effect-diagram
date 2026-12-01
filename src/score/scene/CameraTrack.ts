/**
 * A camera as a track of a scene: what it looks at, a view of the stage, cued as set-ups it cuts or moves to, follows
 * that keep a subject of another track in view, and shots, one for each act of another track, cut as the act starts
 * and framed round its subject as the act lands. A move goes along the path a score's camera takes, which zooms out as
 * far as it travels. The camera reads the tracks its staff names, so the scene resolves them first; where the subject
 * is, is the camera's own option, read off what a track shows. Everything the camera will show is worked out when its
 * cue is applied, so a frame reads its plan alone.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import type { Box } from "../../model/Mark.ts"
import * as Problem from "../../model/Problem.ts"
import * as Motion from "../../picture/Motion.ts"
import * as Camera from "../../internal/score/Camera.ts"
import { Box as BoxSchema } from "../../internal/score/Schemas.ts"
import * as Track from "./Track.ts"

/**
 * What a camera's cue does: cut or move to a set-up, a view of the stage; keep the subject of a track in view while it
 * lasts, with room round it; or frame the subject of each act of a track that starts while it lasts, cut as the act
 * starts and framed as it lands.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Shot =
  | Readonly<{ _tag: "Set"; view: Box }>
  | Readonly<{ _tag: "Follow"; track: string; pad?: number | undefined }>
  | Readonly<{ _tag: "Shots"; track: string; pad?: number | undefined }>

const pad = Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "The room round the subject, in the stage's pixels" }))

/**
 * What a camera's cue does.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Shot: Schema.Codec<Shot> = Schema.TaggedUnion({
  Set: { view: BoxSchema },
  Follow: { track: Schema.String.annotate({ description: "The name of the track whose subject it follows" }), pad },
  Shots: { track: Schema.String.annotate({ description: "The name of the track whose acts it frames" }), pad }
}).annotate({ title: "Shot", description: "A set-up, a follow, or a shot for each act of a track" })

/**
 * A camera's cue: when it comes, how long it lasts, a move's length or how long a follow or the shots go on, and what
 * it does.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Cue = Track.Timed & Readonly<{ duration?: number | undefined; shot: Shot }>

/**
 * A camera's cue.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Cue: Schema.Codec<Cue> = Schema.Struct({
  ...Track.fields,
  duration: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "How long it lasts, in milliseconds; a set-up with none is a cut" })),
  shot: Shot
}).annotate({ title: "Cue", description: "A camera's cue on a scene's track" })

/**
 * A camera at a time: its view, and, for a follow or shots, the views it was given over the cue, each from its time.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type State = Readonly<{ view: Box; views?: ReadonlyArray<Readonly<{ ms: number; view: Box }>> | undefined }>

/**
 * How a camera is made: the view it starts on, the shape of the room it is shown in, which every view it frames
 * keeps, where a track's subject is in what that track shows, and how often a follow looks, in milliseconds.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  start: Box
  room: Readonly<{ width: number; height: number }>
  subject: (track: string, shown: unknown) => Box | undefined
  every?: number | undefined
}>

/** A camera's move, eased in and out, as a score's is. */
const EASE: Motion.Easing = { kind: "bezier", x1: 0.65, y1: 0, x2: 0.35, y2: 1 }

/** A view round a box, with room round it, grown to the room's shape about its middle. */
const framed = (box: Box, room: Options["room"], by: number): Box => {
  const width = box.width + 2 * by
  const height = box.height + 2 * by
  const shape = room.height <= 0 ? 1 : room.width / room.height
  const [w, h] = width / Math.max(1e-9, height) > shape ? [width, width / shape] : [height * shape, height]
  return { x: box.x + box.width / 2 - w / 2, y: box.y + box.height / 2 - h / 2, width: w, height: h }
}

/** The view a list of views from their times has at a time: the last cut by then, or the walk between two looks. */
const viewIn = (views: ReadonlyArray<Readonly<{ ms: number; view: Box }>>, ms: number, walks: boolean, before: Box): Box => {
  let index = -1
  views.forEach((each, at) => {
    if (each.ms <= ms) index = at
  })
  const here = views[index]
  if (here === undefined) return walks ? (views[0]?.view ?? before) : before
  const next = views[index + 1]
  if (!walks || next === undefined) return here.view
  const share = (ms - here.ms) / Math.max(1e-9, next.ms - here.ms)
  return { x: here.view.x + (next.view.x - here.view.x) * share, y: here.view.y + (next.view.y - here.view.y) * share, width: here.view.width + (next.view.width - here.view.width) * share, height: here.view.height + (next.view.height - here.view.height) * share }
}

/** The problem with a cue that reads a track its staff doesn't read. */
const unread = (path: string, track: string): Problem.Problem => {
  const staff = path.replace(/\/cues\/\d+$/, "")
  return Problem.make({ code: "camera-no-read", path: `${path}/shot/track`, what: `The camera's cue at ${path} looks at "${track}", which its staff doesn't read.`, why: "A track reads only the tracks its staff names, so the scene resolves them first.", fix: `Add "${track}" to the staff's reads.`, change: { op: "add", path: `${staff}/reads/-`, value: track } })
}

/**
 * A camera's track: set-ups cut to or moved to on a score's camera path, follows that look at their subject as often
 * as `every` says, 30 times a second where it doesn't, and a shot for each act of a track.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = (options: Options): Track.Track<State, Cue> => {
  const every = options.every ?? 1000 / 30
  return {
    decode: Track.decoder(Cue),
    start: { view: options.start },
    length: (_from, cue) => (cue.shot._tag === "Set" ? { lead: cue.duration ?? 0, tail: 0 } : { lead: 0, tail: cue.duration ?? 0 }),
    apply: (from, cue, span, input) => {
      const shot = cue.shot
      if (shot._tag === "Set") return { to: { view: shot.view }, problems: [] }
      if (input.read.steps(shot.track) === undefined) return { problems: [unread(input.path, shot.track)] }
      const by = shot.pad ?? 0
      const looks: ReadonlyArray<Readonly<{ ms: number; lands: number }>> =
        shot._tag === "Follow"
          ? Array.from({ length: Math.floor((span.end - span.start) / every) + 1 }, (_, at) => ({ ms: span.start + at * every, lands: span.start + at * every }))
          : (input.read.steps(shot.track) ?? []).filter((step) => step.span.start >= span.start - 0.5 && step.span.start < span.end - 0.5).map((step) => ({ ms: step.span.start, lands: step.span.lands }))
      const views = looks.flatMap((look) => {
        const subject = options.subject(shot.track, input.read.frame(shot.track, look.lands))
        return subject === undefined ? [] : [{ ms: look.ms, view: framed(subject, options.room, by) }]
      })
      const problems = views.length < looks.length
        ? [Problem.make({ code: "camera-no-subject", severity: "warning", path: `${input.path}/shot`, what: `The camera's cue at ${input.path} found no subject on "${shot.track}" at ${looks.length - views.length} of its ${looks.length} looks.`, why: "A camera frames what its track shows; where it shows nothing, the camera holds its last view.", fix: "Look at a track that shows its subject then, or cue the camera when it does." })]
        : []
      return { to: { view: views.at(-1)?.view ?? from.view, views }, problems }
    },
    at: (step, ms) => {
      const shot = step.cue.shot
      if (shot._tag === "Set") {
        const length = step.span.lands - step.span.start
        const share = length <= 0 || ms >= step.span.lands ? 1 : Math.max(0, (ms - step.span.start) / length)
        return share >= 1 ? step.to : { view: Camera.between(step.from.view, step.to.view, Motion.ease(EASE, share)) }
      }
      return { ...step.to, view: viewIn(step.to.views ?? [], ms, shot._tag === "Follow", step.from.view) }
    },
    rests: (step) => (step.cue.shot._tag === "Set" ? step.span.lands : Math.max(step.span.start, ...(step.to.views ?? []).map((each) => each.ms)))
  }
}
