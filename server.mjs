// The game server, from this side.
//
// Two calls -- `fire` and `images` -- and NEITHER OF THEM THROWS. Every way
// this can go wrong ends as a sentence somebody can read in Discord, because
// the alternative is an interaction that is never answered and a member
// staring at "the application did not respond".
//
// The server's own wording wins wherever it has one. It is the side that knows
// why it refused, and a sentence invented here would be this bot explaining a
// rule it does not own -- the same reason ph-funny's console door prints the
// server's refusal rather than its own.

import { config } from './config.mjs'

// ------------------------------------------------------------------
// What a status means
//
// Split in two deliberately:
//
//   the ones that are about THE PRESS -- not connected, cooling down, no such
//   picture -- where the server sent a sentence and that sentence is the
//   answer;
//
//   and the ones that are about THE SETUP, where the server sent an error code
//   and nobody pressing a button in Discord can do anything about it. Those say
//   so, and name the thing to go and look at.
// ------------------------------------------------------------------

const SETUP = {
  401: 'The server refused the token. PH_JUMPSCARE_TOKEN here and'
    + ' `set ph_jumpscare_token` in server.cfg are not the same value.',
  403: 'The server refused this address. Add the machine this bot runs on to'
    + ' `Config.Http.AllowFrom` in ph-funny.',
  405: 'The server refused the method -- this bot and ph-funny are out of step.',
  413: 'The server refused the request as too large.',
  503: 'The jumpscare door is shut: `ph_jumpscare_token` is not set in'
    + ' server.cfg, so the server accepts nothing.'
}

const UNREACHABLE = 'The game server did not answer. It may be off, or'
  + ' PH_SERVER_URL may be pointing somewhere else.'

async function ask(path, body) {
  let response

  try {
    response = await fetch(config.serverUrl + '/ph-funny/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'X-PH-Token': config.serverToken,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      // A server that is off must not hold the interaction open. Discord's own
      // window is three seconds for the acknowledgement, and index.mjs defers
      // inside it -- this is what keeps the follow-up from hanging after that.
      signal: AbortSignal.timeout(config.timeoutMs)
    })
  } catch (err) {
    // A timeout and a refused connection are the same thing from here: nothing
    // answered. Named in the log so the reason is recoverable, said as one
    // sentence to whoever pressed it.
    console.error('[server] ' + path + ': ' + err.message)
    return { ok: false, message: UNREACHABLE, setup: true }
  }

  // The body is read whatever the status, because a refusal about the press
  // carries the sentence that explains it.
  let payload = {}

  try {
    payload = await response.json()
  } catch {
    payload = {}
  }

  if (response.ok) return { ok: true, payload }

  const setup = SETUP[response.status]
  if (setup) {
    console.error('[server] ' + path + ' answered ' + response.status
      + ': ' + (payload.error ?? '-'))
    return { ok: false, message: setup, setup: true }
  }

  // The server's own words, and only a code when it sent none.
  return {
    ok: false,
    message: typeof payload.message === 'string' && payload.message !== ''
      ? payload.message
      : 'The server refused it (' + response.status + ': '
        + (payload.error ?? 'no reason given') + ').'
  }
}

// ------------------------------------------------------------------
// Firing one
//
// `by` is set HERE and never taken from anything the member typed. It is who
// pressed the button, and the server stores and says it -- a field somebody
// could fill in themselves would be a log that names whoever they liked.
// ------------------------------------------------------------------

export async function fire({ target, image, by }) {
  const result = await ask('fire', {
    target: String(target),
    // Left out rather than sent empty: absent is what tells the server to roll
    // one, and an empty string is a key it would refuse.
    ...(image ? { image: String(image) } : {}),
    by: String(by)
  })

  if (!result.ok) return { ok: false, message: result.message }

  return {
    ok: true,
    message: typeof result.payload.message === 'string'
      ? result.payload.message
      : 'Sent.'
  }
}

// ------------------------------------------------------------------
// The picture list
//
// FROM THE SERVER, never a copy. `Config.Images` in ph-funny is the one list
// there is; a second one in here would stop agreeing with it the first time
// somebody adds a picture, and the symptom would be an option Discord offers
// and the server refuses.
//
// CACHED, because autocomplete fires on every keystroke -- four letters typed
// would otherwise be four requests. A failure answers the last good list if
// there is one, and an empty list if there is not: the option is not
// restricted to its choices, so a key typed by hand still works.
// ------------------------------------------------------------------

let cached = { at: 0, images: [] }

export async function images() {
  const age = (Date.now() - cached.at) / 1000

  if (cached.at !== 0 && age < config.cacheSeconds) return cached.images

  const result = await ask('ping')

  if (!result.ok) {
    console.error('[server] ping: ' + result.message)
    // The stale list rather than nothing: a momentary blip should not empty
    // the dropdown somebody is typing into.
    return cached.images
  }

  const list = Array.isArray(result.payload.images) ? result.payload.images : []

  cached = {
    at: Date.now(),
    images: list.filter((key) => typeof key === 'string' && key !== '')
  }

  return cached.images
}

// Said once at startup, so "is this bot even talking to the server" is
// answered before the first press rather than by it.
export async function hello() {
  const result = await ask('ping')

  if (!result.ok) {
    console.error('[server] ' + result.message)
    return false
  }

  const list = Array.isArray(result.payload.images) ? result.payload.images : []

  console.log('[server] reached ' + config.serverUrl + ' -- '
    + (list.length === 0
      // The state ph-funny ships in, and it is a debt rather than a fault:
      // the command refuses with its own sentence until a picture exists.
      ? 'NO PICTURES CONFIGURED yet, so every press will be refused'
        + ' (see ph-funny/web/images/README.md)'
      : list.length + ' picture(s): ' + list.join(', ')))

  return true
}
