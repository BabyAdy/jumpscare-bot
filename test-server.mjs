// The half of this bot that can be tested without Discord: everything it says
// to the game server, and everything it makes of the answers.
//
// A REAL HTTP SERVER answering the way ph-funny's door answers, rather than a
// stubbed `fetch`. A stub is only ever worth the shape somebody gave it, and
// the shape here is the thing under test -- the header name, the path, the
// method, the field names in the body.
//
//   npm test
//
// What it is written against:
//
//   THE TOKEN HAS TO ARRIVE, in the header ph-funny reads. A request without
//   it is refused with a 401, which this bot reports as a configuration
//   problem -- so a header spelt wrong would look like a mismatched token and
//   send somebody to edit server.cfg.
//
//   `by` MUST COME FROM THE INTERACTION, never from anything typed. It is what
//   the log and the staff line name.
//
//   AN ABSENT PICTURE MUST BE ABSENT, not an empty string: absent is what tells
//   the server to roll one, and '' is a key it would refuse.
//
//   A SERVER THAT IS OFF MUST ANSWER A SENTENCE. An interaction that is never
//   replied to is the worst outcome this bot has.
//
//   AND AUTOCOMPLETE MUST NOT HAMMER THE SERVER. It fires on every keystroke.

import { createServer } from 'node:http'

const NL = String.fromCharCode(10)

let failures = 0
function check(name, condition, detail) {
  if (condition) { console.log('  ok    ' + name); return }
  failures += 1
  console.log('  FAIL  ' + name
    + (detail === undefined ? '' : ' -- ' + JSON.stringify(detail)))
}

// ------------------------------------------------------------------
// A stand-in for ph-funny's door
//
// It records what arrived and answers whatever the current script says, so each
// case below can play one status without a new server.
// ------------------------------------------------------------------

const seen = []
let script = { status: 200, body: { ok: true, message: 'Jumpscare sent to Marcel.' } }
let hang = false

const door = createServer((req, res) => {
  const chunks = []

  req.on('data', (chunk) => chunks.push(chunk))
  req.on('end', () => {
    let parsed = null
    const raw = Buffer.concat(chunks).toString('utf8')

    if (raw !== '') { try { parsed = JSON.parse(raw) } catch { parsed = false } }

    seen.push({
      method: req.method,
      url: req.url,
      token: req.headers['x-ph-token'] ?? null,
      contentType: req.headers['content-type'] ?? null,
      body: parsed,
      raw
    })

    // The one case a timeout is the point. Left open deliberately; the socket
    // is destroyed when the server closes at the end.
    if (hang) return

    res.writeHead(script.status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(script.body))
  })
})

await new Promise((done) => door.listen(0, '127.0.0.1', done))
const port = door.address().port

// ------------------------------------------------------------------
// config.mjs reads the environment AT IMPORT, so it is set first and the
// modules are pulled in dynamically after.
// ------------------------------------------------------------------

process.env.DISCORD_TOKEN = 'not-used-here'
process.env.DISCORD_APP_ID = '1'
process.env.DISCORD_GUILD_ID = '2'
process.env.STAFF_ROLE_ID = '3'
process.env.PH_SERVER_URL = 'http://127.0.0.1:' + port
process.env.PH_JUMPSCARE_TOKEN = 'a'.repeat(32)
process.env.PH_TIMEOUT_MS = '600'
process.env.PH_CACHE_SECONDS = '60'

const { fire, images, hello } = await import('./server.mjs')

// The folder this file lives in, for the child processes in the
// PH_SERVER_URL section -- they import `./config.mjs` relative to their own
// cwd. Declared here rather than reusing `HERE` further down, which is
// imported later in the file.
// NOT `new URL(...).pathname`, which URL-ENCODES. This project lives under
// a path with a SPACE in it, so that gives `/D:/Project%20X/...` -- and
// every child then fails to start with nothing on stderr to say why, which
// read as seven broken checks rather than as one wrong cwd.
const { fileURLToPath: toPath } = await import('node:url')
const HERE_FOR_CHILD = toPath(new URL('.', import.meta.url))

const lastSeen = () => seen[seen.length - 1]
const reset = () => { seen.length = 0 }

// ==================================================================
console.log(NL + 'What leaves this bot')

reset()
script = { status: 200, body: { ok: true, message: 'Jumpscare sent to Marcel.' } }

let result = await fire({ target: '22', image: 'clown', by: 'BabyAdy#1234' })

check('it POSTs to /ph-funny/fire',
  lastSeen().method === 'POST' && lastSeen().url === '/ph-funny/fire',
  { seen: lastSeen() })

// A header spelt wrong would come back as a 401, which this bot reports as a
// token mismatch -- sending somebody to edit server.cfg over a typo in here.
check('the token arrives in the header ph-funny reads',
  lastSeen().token === 'a'.repeat(32), { token: lastSeen().token })

check('the body carries the target, the picture and who pressed it',
  lastSeen().body.target === '22'
  && lastSeen().body.image === 'clown'
  && lastSeen().body.by === 'BabyAdy#1234',
  { body: lastSeen().body })

check('the server sentence is what comes back, unchanged',
  result.ok === true && result.message === 'Jumpscare sent to Marcel.',
  { result })

// ABSENT AND NOT EMPTY. Absent is what tells the server to roll one; '' is a
// key it would refuse, so a picture nobody named would start failing.
reset()
result = await fire({ target: 'Marcel', image: null, by: 'A#1' })

check('no picture named leaves the field out entirely',
  !('image' in lastSeen().body), { body: lastSeen().body })

check('a username goes through as the target just like an id',
  lastSeen().body.target === 'Marcel', { body: lastSeen().body })

// ==================================================================
console.log(NL + 'What the answers mean')

// The refusals that are about THE PRESS carry the server's own sentence, and
// that sentence is the answer -- this side does not own the rule.
reset()
script = {
  status: 409,
  body: { ok: false, message: 'Error: Marcel was jumpscared 6 second(s) ago, wait 14 more.' }
}
result = await fire({ target: '22', by: 'A#1' })

check('a cooldown refusal is passed through word for word',
  result.ok === false && /wait 14 more/.test(result.message), { result })

reset()
script = {
  status: 404,
  body: { ok: false, error: 'not connected', message: 'Error: nobody with the id or name 99 is connected.' }
}
result = await fire({ target: '99', by: 'A#1' })

check('a target that is not online is passed through too',
  result.ok === false && /nobody with the id or name 99/.test(result.message),
  { result })

// The ones that are about THE SETUP say so instead, and name the thing to go
// and look at: nobody pressing a button in Discord can do anything about them.
reset()
script = { status: 401, body: { ok: false, error: 'token' } }
result = await fire({ target: '22', by: 'A#1' })

check('a 401 names the two places the token has to match',
  result.ok === false
  && /PH_JUMPSCARE_TOKEN/.test(result.message)
  && /server\.cfg/.test(result.message),
  { result })

reset()
script = { status: 403, body: { ok: false, error: 'address' } }
result = await fire({ target: '22', by: 'A#1' })

check('a 403 names Config.Http.AllowFrom',
  result.ok === false && /AllowFrom/.test(result.message), { result })

reset()
script = { status: 503, body: { ok: false, error: 'not configured' } }
result = await fire({ target: '22', by: 'A#1' })

check('a 503 says the door is shut and which convar shuts it',
  result.ok === false && /ph_jumpscare_token/.test(result.message), { result })

// A status with no sentence still has to produce one: a reply that said
// nothing would be an interaction answered with an empty message.
reset()
script = { status: 400, body: { ok: false, error: 'no target' } }
result = await fire({ target: '', by: 'A#1' })

check('a refusal with no sentence still answers something readable',
  result.ok === false && /no target/.test(result.message), { result })

// ==================================================================
console.log(NL + 'A server that does not answer')

reset()
hang = true
const started = Date.now()
result = await fire({ target: '22', by: 'A#1' })
const waited = Date.now() - started
hang = false

check('a hanging server is given up on, not waited out',
  result.ok === false && waited < 3000, { waited, result })

// THE WORST OUTCOME THIS BOT HAS is an interaction nobody ever answers, so a
// timeout has to come back as a sentence rather than as a throw.
check('and it comes back as a sentence somebody can read',
  /did not answer/.test(result.message), { result })

// ==================================================================
console.log(NL + 'The picture list')

reset()
script = { status: 200, body: { ok: true, images: ['clown', 'jeff'], cooldown: 20, ms: 2500 } }

const first = await images()
check('the list comes from the server',
  Array.isArray(first) && first.join(',') === 'clown,jeff', { first })

// AUTOCOMPLETE FIRES ON EVERY KEYSTROKE. Without the cache, four letters typed
// would be four requests to the game server.
const before = seen.length
await images()
await images()
await images()

check('a cached list is not re-fetched on every call',
  seen.length === before, { requests: seen.length - before })

// A momentary blip must not empty a dropdown somebody is typing into.
reset()
script = { status: 503, body: { ok: false, error: 'not configured' } }
const { default: nothing } = { default: null }
void nothing

// Forced past the cache by reaching for a fresh module instance: the cache is
// module state, which is exactly what makes it a cache.
const fresh = await import('./server.mjs?blip=1')
const blipped = await fresh.images()

check('a failed list is an empty one rather than a throw',
  Array.isArray(blipped) && blipped.length === 0, { blipped })

// ==================================================================
console.log(NL + 'The startup line')

reset()
script = { status: 200, body: { ok: true, images: [], cooldown: 20, ms: 2500 } }

const lines = []
const realLog = console.log
console.log = (line) => lines.push(String(line))
const greetEmpty = await (await import('./server.mjs?hello=1')).hello()
console.log = realLog

// The state ph-funny ships in. Said at startup rather than found out by the
// first press, which is refused with a sentence about a config file.
check('an empty shelf is called out when the bot starts',
  greetEmpty === true && lines.some((l) => /NO PICTURES CONFIGURED/.test(l)),
  { lines })

// ==================================================================
// PH_SERVER_URL
//
// `new URL()` ON ITS OWN IS NOT A CHECK, and that is what this section is
// for. `http://http://host/:30120` -- the shape somebody gets by pasting an
// address into a field that already had a scheme -- PARSES PERFECTLY: the
// host becomes `http` and the rest becomes a path. Every request then goes
// to a host called `http`, fails, and the bot reports "the game server did
// not answer": the exact misleading symptom the check exists to prevent.
//
// Run as CHILD PROCESSES, because config.mjs validates at import and exits
// -- there is no way to ask it twice in one process, and a module that
// called `process.exit` inside this suite would take the suite with it.
// ==================================================================
console.log(NL + 'PH_SERVER_URL')

const { execFileSync } = await import('node:child_process')

function tryUrl(url) {
  const env = {
    ...process.env,
    DISCORD_TOKEN: 'x',
    DISCORD_APP_ID: '1',
    DISCORD_GUILD_ID: '2',
    STAFF_ROLE_ID: '3',
    PH_JUMPSCARE_TOKEN: 'a'.repeat(32),
    PH_SERVER_URL: url
  }

  try {
    const out = execFileSync(process.execPath, ['-e',
      "import('./config.mjs').then(m => console.log('ACCEPTED ' + m.config.serverUrl))"
    ], { env, cwd: HERE_FOR_CHILD, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

    return { ok: true, said: String(out).trim() }
  } catch (err) {
    return { ok: false, said: String(err.stderr ?? '').trim() }
  }
}

// The two that have to work: with and without a trailing slash, normalised
// to the same origin so `server.mjs` can append a route to either.
for (const good of ['http://127.0.0.1:30120', 'http://31.214.141.56:30120/']) {
  const result = tryUrl(good)
  check('accepts ' + good,
    result.ok && /ACCEPTED http:\/\/[^/]+$/.test(result.said), result)
}

// THE ONE THAT MATTERS, and it has its own sentence: "remove a path" would
// send somebody looking for a path they cannot see.
const doubled = tryUrl('http://http://31.214.141.56/:30120')
check('a doubled scheme is refused, and the reason names it',
  !doubled.ok && /scheme twice/.test(doubled.said), doubled)

// The route is this bot's to add, so anything already on the end is a second
// one -- and `//ph-funny/fire` is a 404 nothing explains.
const withPath = tryUrl('http://127.0.0.1:30120/ph-funny')
check('a path on the end is refused',
  !withPath.ok && /has a path/.test(withPath.said), withPath)

const noScheme = tryUrl('31.214.141.56:30120')
check('an address with no scheme is refused rather than guessed at',
  !noScheme.ok && /is not a URL/.test(noScheme.said), noScheme)

// The token has one place to live, and a URL is not it: a password in there
// would travel in logs and in error messages.
const creds = tryUrl('http://user:pw@127.0.0.1:30120')
check('credentials in the URL are refused, and the token is named instead',
  !creds.ok && /PH_JUMPSCARE_TOKEN/.test(creds.said), creds)

// Nothing set at all: the whole point of the config file is that it fails
// CLOSED and says what is missing.
const empty = tryUrl('')
check('an empty value is one of the missing-variable problems',
  !empty.ok && /PH_SERVER_URL is not set/.test(empty.said), empty)

// ==================================================================
// THE BOT AND THE RESOURCE, READ AGAINST EACH OTHER
//
// Everything above tests this bot against a server that answers the way it
// EXPECTS. That proves the bot is consistent with itself, which is not the
// same as being consistent with ph-funny -- and the two are in different
// languages, in different folders, with nothing between them but four strings.
//
// So the four are read out of `ph-funny/server/http.lua` itself. A header
// renamed on one side is a 401 this bot reports as a token mismatch, which
// sends somebody to edit server.cfg over a typo somewhere else entirely.
// ==================================================================
console.log(NL + 'Against ph-funny itself')

const { readFileSync, existsSync } = await import('node:fs')
const { resolve, dirname } = await import('node:path')
const { fileURLToPath } = await import('node:url')

const HERE = dirname(fileURLToPath(import.meta.url))
const DOOR = resolve(HERE, '../../resources/[core]/ph-funny/server/http.lua')

if (!existsSync(DOOR)) {
  // Said rather than skipped in silence: a check that does not run looks
  // exactly like one that passed.
  check('ph-funny/server/http.lua was found', false, { looked: DOOR })
} else {
  const doorLua = readFileSync(DOOR, 'utf8')
  const client = readFileSync(resolve(HERE, 'server.mjs'), 'utf8')

  check('both sides agree on the header name',
    /'x-ph-token'/.test(doorLua) && /'X-PH-Token'/.test(client))

  check('both sides agree the route is `fire`',
    /path ~= 'fire'/.test(doorLua) && /'\/ph-funny\/' \+ path/.test(client))

  check('both sides agree on the `ping` route',
    /path == 'ping'/.test(doorLua) && /ask\('ping'\)/.test(client))

  // The three fields the body carries. `target` and `image` are read by name on
  // the Lua side; `by` lands in `byName`.
  check('both sides agree the target field is `target`',
    /body\.target/.test(doorLua) && /target: String\(target\)/.test(client))

  check('both sides agree the picture field is `image`',
    /body\.image/.test(doorLua) && /image: String\(image\)/.test(client))

  check('both sides agree who-pressed-it is `by`',
    /body\.by/.test(doorLua) && /by: String\(by\)/.test(client))

  // And that the answer this bot reads is the one that side sends.
  check('both sides agree the answer carries `message`',
    /message = said/.test(doorLua) && /payload\.message/.test(client))

  check('both sides agree ping answers `images`',
    /images = Jumpscare\.Keys\(\)/.test(doorLua) && /payload\.images/.test(client))
}

// ==================================================================

door.close()

console.log(NL + (failures === 0 ? 'all green' : failures + ' failure(s)'))
process.exitCode = failures === 0 ? 0 : 1
