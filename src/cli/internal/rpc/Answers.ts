/**
 * What the contract answers about one diagram a format read, as plain functions of it: its problems and its
 * picture, drawn once; that picture lit at a step or with a pin; a contact sheet of it; the states a part can take;
 * its fixes made; its text written back. `Handlers.ts` answers each request with them, and the command line answers
 * each diagram of each file it reads with them too, a module's exports among them, which no text holds. Each that
 * draws takes the drawer its caller made, so it draws with the host's choices.
 */
import { Array as Arr, JsonPatch, Option, Result, Schema } from "effect"
import { type Drawer, Figure, Form, type Format, type Mark, Paint, Picture as PictureNs, Problem, Type } from "effect-diagram"
import { Drag } from "effect-diagram/drag"

type Picture = Mark.Picture

/** What a room gives a type's draw: `room` across and, where it has one, `height`. */
export const roomOptions = (room: Type.Room | undefined): Pick<Type.At, "room" | "height"> =>
  room === undefined ? {} : typeof room === "number" ? { room } : { room: room.width, height: room.height }

/**
 * The type with the drawer's draw for its own, so a still of it, its check and its sheet are drawn with the host's
 * choices the drawer holds.
 *
 * NOTE: the other way was a drawer that draws as a still does, in its type's words. Then `Figure.draw`, which is the
 * default drawer's, would no longer draw as the type does. The form a room takes is drawn inside the type's own draw,
 * so it measures with the host's choices here too. To take it, give the type's words where the drawer's picture
 * has none, as `Type.still` does.
 */
const through = (drawer: Drawer.Drawer, type: Type.Any): Type.Any => Type.make({ ...type, draw: (model, at) => drawer.draw(Figure.make(type), model, at) })

/** Where a problem a type's check found is, for a diagram whose format can find the part its path names. */
export const located = (entry: Format.Entry, problem: Problem.Problem): Problem.Problem => {
  if (problem.at !== undefined || entry.locate === undefined || problem.path === "") return problem
  const at = entry.locate(Problem.stepsOf(problem.path))
  return at === undefined ? problem : { ...problem, at }
}

/**
 * Everything wrong with a diagram, as `check` reports it: its type's checks and its drawing's, drawn by the drawer in
 * the room given, each where its text has it when its format can say, and the picture they were found on, drawn
 * once. There is no picture where one is an error, since a drawing of it could mislead.
 */
export const checked = (drawer: Drawer.Drawer, entry: Format.Entry, room?: Type.Room): Readonly<{ problems: ReadonlyArray<Problem.Problem>; picture: Picture | undefined }> => {
  const found = Type.checked(through(drawer, entry.type), entry.model, roomOptions(room))
  const problems = found.problems.map((problem) => located(entry, problem))
  return { problems, picture: Problem.errors(problems).length > 0 ? undefined : found.picture }
}

/** Everything wrong with a diagram, as `checked` finds it. */
export const problemsOf = (drawer: Drawer.Drawer, entry: Format.Entry, room?: Type.Room): ReadonlyArray<Problem.Problem> => checked(drawer, entry, room).problems

/** A problem as the terminal shows it: the text's name, the problem, and the line it's on with a caret under its column. */
export const formatted = (name: string, problem: Problem.Problem): string =>
  `${problem.severity === "warning" ? "warning" : "error"} ${name} [${problem.code}] ${Problem.formatWithSource(problem)}`

/** What a report says where nothing is wrong. */
export const ALL_RIGHT = "Nothing is wrong with the diagram."

/** Each problem as `formatted` writes it, by the name of the text it's in, or `none` where there are none. */
export const report = (named: ReadonlyArray<readonly [name: string, problems: ReadonlyArray<Problem.Problem>]>, none = ALL_RIGHT): string => {
  const lines = named.flatMap(([name, problems]) => problems.map((problem) => formatted(name, problem)))
  return lines.length === 0 ? none : lines.join("\n")
}

export const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`

/** The problem where a mark is named by an id no mark of the picture has, with the closest id offered after `verb`. */
export const noMark = (id: string, picture: Picture, why: string, verb: string): Problem.Problem => Problem.make({
  code: "no-mark",
  what: `No mark has the id "${id}"`,
  why,
  fix: Option.match(Problem.closest(id, picture.marks.map((mark) => mark.id)), { onNone: () => `${verb} a mark by the id the drawing gives it`, onSome: (near) => `${verb} "${near}"` })
})

/** The diagram's steps, each the parts it is about, as its type gives them, and none where its type gives none. */
export const stepsOf = (entry: Format.Entry): ReadonlyArray<Type.Step> => entry.type.steps?.(entry.model) ?? []

/** The problem where a step, counted from 1 as the board's list numbers them, is none of the diagram's. */
export const noStep = (steps: number, step: number): Problem.Problem => Problem.make({
  code: "no-step",
  what: `The diagram has ${steps === 0 ? "no steps" : counted(steps, "step")}, and none is step ${step}`,
  why: `Step ${step} lights nothing`,
  fix: steps === 0 ? "Leave the step out" : "Give a step the diagram has, counted from 1, or leave it out"
})

/**
 * The picture lit as a reader lights it, by one rule for every type: a pin, any mark by its id, by what each mark
 * draws and what each line joins, and a step by the parts its type's `steps` names. The problem where the step or
 * the pin names nothing to light.
 */
export const lit = (entry: Format.Entry, picture: Picture, at: Readonly<{ step?: number | undefined; pin?: string | undefined }>): Result.Result<Picture, Problem.Problem> => {
  const { step, pin } = at
  if (step === undefined && pin === undefined) return Result.succeed(picture)
  if (pin !== undefined && !picture.marks.some((mark) => mark.id === pin)) {
    return Result.fail(noMark(pin, picture, "A pin names the mark a reader presses, and none is drawn by that id", "Pin"))
  }
  const steps = stepsOf(entry)
  if (step !== undefined && (step < 1 || step > steps.length)) return Result.fail(noStep(steps.length, step))
  return Result.succeed(Paint.lit(picture, { pin, step: step === undefined ? undefined : step - 1, steps }))
}

/**
 * The diagram as `draw`, `look` and `marks` answer it, on both surfaces: checked and drawn once in its room, then lit
 * at its step and with its pin. Every problem found, and the picture where none of them is an error, which a step or
 * a pin that names nothing is.
 */
export const drawn = (drawer: Drawer.Drawer, entry: Format.Entry, at: Readonly<{ room?: Type.Room | undefined; step?: number | undefined; pin?: string | undefined }>): Readonly<{ problems: ReadonlyArray<Problem.Problem>; picture?: Picture }> => {
  const found = checked(drawer, entry, at.room)
  if (found.picture === undefined) return { problems: found.problems }
  return Result.match(lit(entry, found.picture, at), {
    onFailure: (problem) => ({ problems: [...found.problems, problem] }),
    onSuccess: (picture) => ({ problems: found.problems, picture })
  })
}

/** The widths a form is the first to hold in, as a cell of the forms sheet names them, or where it's taken where it never is. */
const said = (band: Form.Band | undefined): string =>
  band === undefined ? "where none before it fits"
  : band.below === Infinity ? (band.from === 0 ? "any width" : `${band.from} wide and up`)
  : band.from === 0 ? `under ${band.below} wide`
  : `${band.from} to ${band.below} wide`

/**
 * A contact sheet of the diagram: a row at each room given, or one at its own, and in each row what a still draws in
 * that room (`Type.still`) and each step its type gives, lit as `lit` lights it. Each row is drawn once. With `forms`,
 * each row holds the diagram drawn in each of its type's forms by room in place of its steps, by the form's name
 * (`Type.At`'s `form`), each labelled with its name and the widths it's the first to hold in (`Form.bands`), and one
 * cell as a still draws it where the type gives none.
 *
 * NOTE: the forms are the type's own. A diagram read with a look of its own, as JSON with `look` beside the model, has
 * the figure's type (`Figure.toType`), which gives none, so its sheet is one cell, drawn in the form its room takes.
 * To list the look's and the host's, ask the drawer for the list, as `formsOf` in internal/draw/Stages.ts finds it.
 */
export const sheetOf = (drawer: Drawer.Drawer, entry: Format.Entry, rooms: ReadonlyArray<number>, forms = false): Picture => {
  const steps = stepsOf(entry)
  const type = through(drawer, entry.type)
  const own = forms ? (entry.type.forms?.(entry.model) ?? []) : []
  const bands = Form.bands(own)
  const rows: Arr.NonEmptyReadonlyArray<number | undefined> = Arr.isReadonlyArrayNonEmpty(rooms) ? rooms : [undefined]
  const cells = Arr.flatMap(rows, (room): Arr.NonEmptyReadonlyArray<PictureNs.SheetCell> => {
    if (Arr.isReadonlyArrayNonEmpty(own)) {
      return Arr.map(own, (form) => ({
        label: `${room === undefined ? "" : `${room} wide, `}${form.name} (${said(bands.find((band) => band.form === form.name))})`,
        picture: Type.still(type, entry.model, { ...roomOptions(room), form: form.name })
      }))
    }
    const picture = Type.still(type, entry.model, roomOptions(room))
    return [
      { label: room === undefined ? "As drawn" : `${room} wide`, picture },
      ...(forms ? [] : steps).map((_, step) => ({ label: room === undefined ? `Step ${step + 1}` : `${room} wide, step ${step + 1}`, picture: Paint.lit(picture, { step, steps }) }))
    ]
  })
  return PictureNs.sheet(cells, forms ? Math.max(1, own.length) : steps.length + 1)
}

/** Where a part names none of the diagram's that can move: the one its id is nearest, or one that can. */
export const noPart = (part: string, parts: ReadonlyArray<string>): Problem.Problem => Problem.make({
  code: "no-part",
  what: `The diagram has no part "${part}" that a drag can move`,
  why: "A part is a mark a drag can move, named by its id, as marks lists them",
  fix: Option.match(Problem.closest(part, parts), {
    onNone: () => (parts[0] === undefined ? "Give a diagram with a part a drag can move" : `Name one of its ${counted(parts.length, "part")}, such as "${parts[0]}"`),
    onSome: (id) => `Name "${id}"`
  })
})

/** The problem where a diagram's type is none of the types read here, so nothing says what a drag of its parts leaves. */
export const noType = (name: string): Problem.Problem => Problem.make({
  code: "no-type",
  what: `This is a ${name}, which isn't one of the types read here`,
  why: "The states a part can take are what a drag of it can leave, and a drag reads the type's Schema",
  fix: "Give a diagram of one of the types types lists"
})

/** The problem where a pick names none of a part's choices. */
export const noChoice = (part: string, count: number, pick: number): Problem.Problem => Problem.make({
  code: "no-choice",
  what: `${part} has ${counted(count, "choice")}, numbered from 1, and none is ${pick}`,
  why: "A pick names a choice by its number",
  fix: count === 0 ? "Pick another part" : `Pick a number from 1 to ${count}`
})

/**
 * The states one drag of a part can leave, by the part's mark's id, as `Drag.choices` gives them for the type's
 * module, each drawn at the room given, or the problem where the part is none a drag can move. `picture` is the
 * diagram as drawn there, which isn't drawn again.
 */
export const choicesOf = (drawer: Drawer.Drawer, module: Type.AnyModule, entry: Format.Entry, picture: Picture, part: string, room?: Type.Room) => {
  const rules = Drag.of(module)
  const type = through(drawer, entry.type)
  const draw = (state: unknown): Picture => (state === entry.model ? picture : Type.still(type, state, roomOptions(room)))
  const listed = Drag.choices(rules, entry.model, part, draw)
  const parts = Drag.parts(rules, entry.model, listed.picture)
  return parts.includes(part) ? Result.succeed(listed) : Result.fail(noPart(part, parts))
}

/**
 * The model with each problem's change made, one at a time, as Effect's JsonPatch applies it to the model as JSON,
 * keeping a change only where the model still fits the Schema of its type, `module`, after it, and how many were
 * made. A type the caller's types don't hold has no Schema to fit, and keeps every change.
 */
export const applied = (module: Option.Option<Type.AnyModule>, model: unknown, problems: ReadonlyArray<Problem.Problem>): Readonly<{ model: unknown; made: number }> => {
  const fits = Option.match(module, { onNone: () => () => true, onSome: (each) => Schema.is(each.Model) })
  // A change is a JSON Patch operation, so it edits the model as JSON writes it, as a fix's text is written.
  let current = Problem.json(model)
  let made = 0
  for (const problem of problems) {
    if (problem.change === undefined) continue
    const change = problem.change
    // A change whose pointer names a place the model lacks is left out, as one the Schema refuses is.
    const next = Result.try(() => JsonPatch.apply([change], current))
    if (Result.isFailure(next) || !fits(next.success)) continue
    current = next.success
    made++
  }
  return { model: current, made }
}

/**
 * Checked, changed and checked again until nothing more changes, at most five rounds, so a fix that reveals another
 * takes it too, each change held to the Schema of the diagram's type, `module`, as the caller's types give it.
 */
export const fixed = (drawer: Drawer.Drawer, module: Option.Option<Type.AnyModule>, entry: Format.Entry): Readonly<{ model: unknown; made: number; left: ReadonlyArray<Problem.Problem> }> => {
  let model = entry.model
  let made = 0
  for (let round = 0; round < 5; round++) {
    const step = applied(module, model, problemsOf(drawer, { ...entry, model }))
    if (step.made === 0) break
    model = step.model
    made += step.made
  }
  return { model, made, left: problemsOf(drawer, { ...entry, model }) }
}

/** What a diagram's writer says where the text it gives doesn't read back. */
export const notWritten = (entry: Format.Entry): Problem.Problem => Problem.make({
  code: "not-written",
  what: `The diagram can't be written back as ${entry.reader?.format ?? "its file's format"}`,
  why: "The text its writer gives doesn't read as the diagram again, so it would replace one that does",
  fix: "Make the change by hand, or keep the diagram as JSON or YAML of its model, which always writes back"
})

/**
 * The model as its text, or why there is none: the writer's own problems where its text can't say the model, as
 * the flowchart's can't say an id Mermaid's grammar doesn't read as one name, or `notWritten` where the text it
 * gives doesn't read back. Neither is ever written over a file or handed to an agent.
 */
export const written = (entry: Format.Entry, model: unknown): Result.Result<string, ReadonlyArray<Problem.Problem>> => {
  const reader = entry.reader
  if (reader?.encode === undefined) return Result.fail([notWritten(entry)])
  return Result.match(reader.encode(model), {
    onFailure: (error) => Result.fail(error.problems),
    onSuccess: (text) => (Result.isSuccess(reader.decode(text)) ? Result.succeed(text) : Result.fail([notWritten(entry)]))
  })
}

/** The text of a model in the entry's own format where its reader writes it, or as JSON where it has no writer. */
export const textOf = (entry: Format.Entry, model: unknown): Result.Result<string, ReadonlyArray<Problem.Problem>> =>
  entry.reader?.encode === undefined ? Result.succeed(`${JSON.stringify(model, null, 2)}\n`) : written(entry, model)
