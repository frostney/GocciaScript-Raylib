// SPDX-License-Identifier: GPL-2.0-only

// Plays the example for a test: presses keys in raylib's own input state and
// checks what the engine did.

import {
  AutomationEvent,
  PlayAutomationEvent,
} from "../../../../bindings/raylib.ts";

const keyUp = 1; // raylib's automation event types, which raylib.h leaves out
const keyDown = 2;
const tapPolls = 4; // raylib is polled twice in a frame
const settlePolls = 12;
const patiencePolls = 1200; // a screen melt alone takes some 130

let failures = 0;

export const check = (condition: boolean, name: string): void => {
  console.log(`${condition ? "pass" : "FAIL"}: ${name}`);
  if (!condition) failures += 1;
};

export const finish = (): void => {
  if (failures > 0) throw new Error(`${failures} checks failed`);
};

const send = (type: number, key: number): void => {
  const event = AutomationEvent.create({ frame: 0, type });
  event.params[0] = key;
  PlayAutomationEvent(event);
};

function* rest(polls: number) {
  for (let poll = 0; poll < polls; poll += 1) yield;
}

function* play(steps) {
  yield* rest(settlePolls);
  for (const { name, keys, holds } of steps) {
    for (const press of keys) {
      const [key, polls, modifier] = Array.isArray(press)
        ? press
        : [press, tapPolls];
      if (modifier !== undefined) send(keyDown, modifier);
      send(keyDown, key);
      yield* rest(polls);
      send(keyUp, key);
      if (modifier !== undefined) send(keyUp, modifier);
      yield* rest(settlePolls);
    }
    for (let poll = 0; poll < patiencePolls && !holds(); poll += 1) yield;
    check(holds(), name);
  }
}

/**
 * Turns steps of { name, keys, holds } into the run's "drive" option. Each
 * presses its keys, a number of polls long where one says [key, polls] and with
 * another key held where it says [key, polls, modifier], and then waits until its
 * condition holds. The run ends after the last step.
 */
export const createScript = (steps) => {
  const script = play(steps);
  return (): boolean => !script.next().done;
};
