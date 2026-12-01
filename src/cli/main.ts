#!/usr/bin/env bun
/** The `effect-diagram` command, on Bun's platform, which is all it's given: the command builds its handlers, its PNG writer and its font from its flags. `src/cli/Commands.ts` says what it does. */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect } from "effect"
import { Command } from "effect/cli"
import { command } from "./Commands.ts"

Command.run(command, { version: "0.1.0-beta.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
