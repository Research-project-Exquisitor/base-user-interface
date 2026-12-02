// SPDX-FileCopyrightText: 2026 Ujjwal Sharma and Omar Shahbaz Khan
// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ClientLogEvent, EventTarget, EventType } from '@/types/logEvent'
import { getSessionId, isRecording, mock, post } from './http'
import { persistSequence, storedSequence } from './recordingStorage'
import { currentInput } from './inputLog'

let sequenceSession = ''
let nextSequence = 0

/** Capture a semantic event at its source, without blocking the interaction.
 * Phase 4 will add persistence, retries and deduplication to this transport.
 */
export function recordResearchEvent(
  type: EventType,
  target: EventTarget,
  data: Record<string, unknown>,
  requestId?: string,
): ClientLogEvent | undefined {
  const session = getSessionId()
  if (mock || !session || !isRecording()) return undefined
  if (session !== sequenceSession) {
    sequenceSession = session
    // A recording continued after a reload goes on with its sequence (D32)
    nextSequence = storedSequence(session) ?? 0
  }
  const event: ClientLogEvent = {
    type,
    target,
    source: 'client',
    time: { client: Date.now() },
    sequence: nextSequence++,
    request_id: requestId,
    input: currentInput(), // the press that caused it (D40)
    session_id: session,
    event_id: crypto.randomUUID(),
    v: 1,
    // Snapshot mutable inputs (seen lists, filters, results) at capture time.
    data: JSON.parse(JSON.stringify(data)),
  }
  persistSequence(session, nextSequence)
  // A hidden page may be closing: keepalive lets the request outlive it, so
  // the last events (e.g. the tab being hidden) still arrive.
  const keepalive = type === 'page_unload' || (typeof document !== 'undefined' && document.visibilityState === 'hidden')
  void post('/exq/log/clientEventV2', [event], undefined, { keepalive }).catch((error: unknown) => {
    console.error('Research event delivery failed', error)
  })
  return event
}

/** Logs a display state once per drawn frame: the state on screen when the
 * browser next paints. Steps the interface takes in between (e.g. group view
 * switching on before the new results arrive) were never drawn, so the
 * participant never saw them and they aren't logged. `key` identifies what is
 * shown; a frame whose state equals the last one logged logs nothing.
 * While the tab is hidden the browser draws nothing, so a change is logged
 * when the tab is shown again, which is when the participant can see it.
 */
export function frameStateRecorder(type: EventType, target: EventTarget) {
  const nextFrame: (callback: () => void) => unknown =
    typeof requestAnimationFrame === 'function' ? requestAnimationFrame : callback => setTimeout(callback, 16)
  let loggedKey: string | undefined
  let pending: { key: string; data: Record<string, unknown> } | undefined
  let scheduled = false

  function flush(): void {
    scheduled = false
    if (!pending) return
    const { key, data } = pending
    pending = undefined
    if (key === loggedKey) return
    loggedKey = key
    recordResearchEvent(type, target, data)
  }

  function update(key: string, data: Record<string, unknown>): void {
    pending = { key, data }
    if (!scheduled) {
      scheduled = true
      nextFrame(flush)
    }
  }

  /** Forget what was logged, so the current state is logged again: a recording
   * that starts mid-use needs the state already on screen (D32). */
  function forget(): void {
    loggedKey = undefined
  }

  return { update, flush, forget }
}

/** One change to a query box, logged raw: the full text after the change and
 * how it changed (the browser's inputType, e.g. insertText or insertFromPaste,
 * or 'clear' for the clear button). Not debounced, so no edit is lost.
 */
export function recordTextInput(surface: string, event: Event | 'clear', data: Record<string, unknown>): void {
  const input = event === 'clear' ? null : event.target as HTMLInputElement | null
  recordResearchEvent('text_input', 'search', {
    surface,
    text: input?.value ?? '',
    input_type: event === 'clear' ? 'clear' : (event as InputEvent).inputType ?? null,
    ...data,
  })
}
