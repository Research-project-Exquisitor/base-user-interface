// SPDX-FileCopyrightText: 2026 Ujjwal Sharma and Omar Shahbaz Khan
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { InputCause } from '@/types/logEvent'

/** The press that caused an event (research-workspace D40). Every event
 * logged while the browser handles a click, key, input or change carries it
 * in the envelope's `input`, so a replay can press the same element again.
 * - `n`: numbers the page's inputs; events with the same `n` came from one press.
 * - `eid`: the `data-eid` of the element pressed. Every control has its own,
 *   so this is the nearest one around the target. It's null when the press
 *   landed on a part Vuetify draws inside a named element (a field's clear
 *   icon, a chip's close button, a dropdown option): pressing that element
 *   would do something else.
 * - `modifiers`: the keys held during the press (Shift-click opens a set as a dialog). */

const INPUT_TYPES: InputCause['type'][] = ['click', 'dblclick', 'contextmenu', 'keydown', 'input', 'change']
// Vuetify's own clickable parts, which carry no data-eid of their own
const UNNAMED_PART = 'button, a[href], [role="button"], [role="option"], [role="menuitem"]'

let installed = false
let count = 0
let current: InputCause | undefined

/** The press being handled, if any. Set when the browser dispatches it and
 * cleared once that task ends: it covers what its handlers and Vue's watchers
 * log, not what comes later (a search's answer, the next frame). */
export function currentInput(): InputCause | undefined {
  return current
}

function causeOf(event: Event, type: InputCause['type']): InputCause {
  const target = event.target instanceof Element ? event.target : null
  const named = target?.closest('[data-eid]')
  const part = target?.closest(UNNAMED_PART)
  const pressedNamed = named && !(part && part !== named && named.contains(part))
  const held = event as Partial<MouseEvent>
  const modifiers = [held.shiftKey && 'Shift', held.ctrlKey && 'Control', held.altKey && 'Alt', held.metaKey && 'Meta']
    .filter((m) => !!m) as NonNullable<InputCause['modifiers']>
  return {
    n: ++count,
    type,
    eid: pressedNamed ? named.getAttribute('data-eid') : null,
    ...(modifiers.length ? { modifiers } : {}),
  }
}

/** Starts listening; call once when the app starts. */
export function installInputLogging(): void {
  if (installed) return
  installed = true
  for (const type of INPUT_TYPES) {
    window.addEventListener(type, (event) => {
      if (!event.isTrusted) return // the app's own synthetic events aren't the participant's
      const cause = causeOf(event, type)
      current = cause
      setTimeout(() => { if (current === cause) current = undefined }, 0)
    }, { capture: true })
  }
}
