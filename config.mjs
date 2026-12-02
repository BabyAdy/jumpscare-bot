// Everything this bot needs to know, read once and checked once.
//
// IT FAILS CLOSED, and that is the whole shape of this file. A missing role id
// means NOBODY may press the button, not everybody -- the same decision
// ph-funny's own door makes about an unset token, and the opposite of what a
// `||` with a friendly default would do.
//
// No `dotenv`. Node loads an env file itself from 20.12 on, which is one
// dependency fewer in a bot whose whole job is to forward one HTTP request.

import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ENV_FILE = resolve(HERE, '.env')

// Only if there is one: in production the variables usually come from the
// process environment (a systemd unit, a container, pm2) and a missing file is
// not a problem there.
if (existsSync(ENV_FILE)) {
  try {
    process.loadEnvFile(ENV_FILE)
  } catch (err) {
    // Node under 20.12 does not have it. Said plainly rather than swallowed:
    // the symptom otherwise is every variable missing at once, which reads as
    // an empty .env rather than as an old Node.
    console.error('[config] could not read .env -- Node 20.12 or newer is needed'
      + ' for that, or set the variables in the environment instead.')
    console.error('[config] ' + err.message)
    process.exit(1)
  }
}

const problems = []

function required(name, hint) {
  const value = process.env[name]

  if (typeof value !== 'string' || value.trim() === '') {
    problems.push(name + ' is not set -- ' + hint)
    return null
  }

  return value.trim()
}

function number(name, fallback, min, max) {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return fallback

  const value = Number(raw)
  if (!Number.isFinite(value)) {
    problems.push(name + ' is not a number')
    return fallback
  }

  return Math.min(Math.max(value, min), max)
}

export const config = {
  // ------------------------------------------------------------------
  // Discord
  // ------------------------------------------------------------------
  discordToken: required('DISCORD_TOKEN',
    'the bot token from the Discord developer portal'),
  appId: required('DISCORD_APP_ID',
    'the application id, which is what the slash command is registered against'),
  // GUILD-SCOPED on purpose. A guild command appears instantly and exists only
  // in your server; a global one takes up to an hour to propagate and is
  // visible anywhere the bot is added. For a staff tool the second is both
  // slower and wider than anybody wants.
  guildId: required('DISCORD_GUILD_ID',
    'the server the command is registered in'),

  // ------------------------------------------------------------------
  // THE ONLY THING BETWEEN A DISCORD MEMBER AND SOMEBODY'S SCREEN
  //
  // The game server cannot see who is talking to this bot. Its token says THE
  // BOT may ask; it says nothing about who asked the bot. So this check has to
  // live here, because this is the only side that can see a member at all.
  //
  // Required, and unset means nobody rather than everybody.
  // ------------------------------------------------------------------
  staffRoleId: required('STAFF_ROLE_ID',
    'the role allowed to press it -- without one, nobody is'),

  // ------------------------------------------------------------------
  // The game server
  // ------------------------------------------------------------------
  serverUrl: (required('PH_SERVER_URL',
    'where FiveM listens, e.g. http://127.0.0.1:30120') || '')
    .replace(/\/+$/, ''),
  serverToken: required('PH_JUMPSCARE_TOKEN',
    'the same value as `set ph_jumpscare_token` in server.cfg'),

  // ------------------------------------------------------------------
  // Dials
  // ------------------------------------------------------------------

  // A server that is off must not hang the interaction. Discord gives three
  // seconds to acknowledge one at all, which is why index.mjs defers first --
  // but a fetch with no timeout would still leave the reply unanswered until
  // Node gave up, minutes later.
  timeoutMs: number('PH_TIMEOUT_MS', 4000, 500, 15000),

  // AUTOCOMPLETE FIRES ON EVERY KEYSTROKE. Without a cache, typing four
  // letters is four requests to the game server -- so the image list is
  // fetched at most this often and held in between.
  cacheSeconds: number('PH_CACHE_SECONDS', 60, 0, 3600),

  // Replies are ephemeral by default: a refusal ("wait 14 more") is noise in a
  // channel, and the audit already exists twice on the server -- the staff
  // channel in game and `jumpscare_logs`, both of which name the Discord
  // handle. Set it to `1` and the reply is public instead.
  publicReply: process.env.PH_REPLY_PUBLIC === '1'
}

if (problems.length > 0) {
  console.error('[config] ' + problems.length + ' problem(s); see .env.example:')
  for (const line of problems) console.error('  - ' + line)
  process.exit(1)
}

// ------------------------------------------------------------------
// PH_SERVER_URL HAS TO BE AN ORIGIN AND NOTHING ELSE
//
// Caught here rather than as a fetch failure on the first press, where it would
// read as a server that is down.
//
// AND `new URL()` ALONE IS NOT THAT CHECK, which is the whole reason this is
// more than three lines. `http://http://31.214.141.56/:30120` -- the shape
// somebody gets by pasting an address into a field that already had a scheme --
// PARSES PERFECTLY: the host becomes `http`, the rest becomes a path, and the
// protocol test passes. Then every request goes to a host called `http`, fails,
// and this bot reports "the game server did not answer" -- the exact misleading
// symptom the check exists to prevent.
//
// So the parts that must be absent are named: a path, a query, a fragment, and
// credentials. `server.mjs` appends `/ph-funny/...`, so anything already on the
// end is a second path.
// ------------------------------------------------------------------

function badUrl(why, hint) {
  console.error('[config] PH_SERVER_URL ' + why + ': ' + config.serverUrl)
  console.error('[config] it has to be just the origin -- ' + hint)
  process.exit(1)
}

let parsed

try {
  parsed = new URL(config.serverUrl)
} catch {
  badUrl('is not a URL', 'e.g. http://127.0.0.1:30120')
}

if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
  badUrl('is not http or https', 'e.g. http://127.0.0.1:30120')
}

// A host that is a bare scheme word is the tell-tale of a doubled scheme, and
// it deserves its own sentence: "remove a path" would send somebody looking for
// a path they cannot see.
if (parsed.hostname === 'http' || parsed.hostname === 'https') {
  badUrl('has the scheme twice', 'drop the second http:// -- '
    + 'e.g. http://31.214.141.56:30120')
}

if (parsed.hostname === '') {
  badUrl('has no host', 'e.g. http://127.0.0.1:30120')
}

if (parsed.pathname !== '' && parsed.pathname !== '/') {
  badUrl('has a path on it', 'the route is added by this bot -- '
    + 'e.g. http://127.0.0.1:30120')
}

if (parsed.search !== '' || parsed.hash !== '') {
  badUrl('has a query or a fragment on it', 'e.g. http://127.0.0.1:30120')
}

if (parsed.username !== '' || parsed.password !== '') {
  badUrl('carries credentials', 'the token goes in PH_JUMPSCARE_TOKEN -- '
    + 'e.g. http://127.0.0.1:30120')
}

// Normalised to exactly the origin, so `server.mjs` can append a route to it
// without caring what shape it arrived in.
config.serverUrl = parsed.origin
