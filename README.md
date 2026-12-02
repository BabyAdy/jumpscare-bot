# The jumpscare bot

`/jumpscare` in Discord, straight to **ph-funny**'s HTTP door.

```
/jumpscare player:22 image:clown
          -> Jumpscare sent to Marcel.
```

It owns exactly one thing the game server cannot: **who is talking.** Everything
else — the cooldown, the picture, the log, the staff line — belongs to ph-funny.
This forwards one request and reads back one sentence.

---

## The one thing to get right

> **`STAFF_ROLE_ID` is the only thing between a Discord member and somebody's
> screen.**
>
> ph-funny's token says *the bot* may ask. It says nothing about who asked the
> bot, and it cannot — there is no member on that side to look at. So the check
> lives here, because this is the only side that can see one.

Unset means **nobody** can press it, not everybody. Same direction ph-funny's
own door takes with an unset token: nothing configured is *shut*, not open.

The Discord-side permission gate is deliberately **not** used — see the long
note at the bottom of `register.mjs`. One source of truth, and it is that
variable.

---

## Setting it up

### 1. Make the application

[discord.com/developers/applications](https://discord.com/developers/applications)
→ **New Application**.

- **General Information** → copy the **Application ID** → `DISCORD_APP_ID`
- **Bot** → **Reset Token** → copy it → `DISCORD_TOKEN`
  (the bot token. Not the client secret and not the public key — both are on
  nearby pages and both produce a 401 that does not say which one you used)
- **Bot** → the three *Privileged Gateway Intents* can all stay **off**. A
  slash command carries its own member, so none of them is needed.

### 2. Invite it

**OAuth2** → **URL Generator** → scopes `bot` **and** `applications.commands`.
No bot permissions are needed at all — it only answers interactions.

Open the URL, pick your server.

### 3. Fill in `.env`

```powershell
cd "D:\Project X\bots\jumpscare"
Copy-Item .env.example .env
```

Turn on **Developer Mode** in Discord (Settings → Advanced) and you can
right-click to copy ids.

| | What |
|---|---|
| `DISCORD_GUILD_ID` | right-click the server → Copy Server ID |
| `STAFF_ROLE_ID` | right-click the role → Copy Role ID |
| `PH_SERVER_URL` | **just the origin** — `http://127.0.0.1:30120`, or the server's address. No path, no second `http://` |
| `PH_JUMPSCARE_TOKEN` | the same value as `set ph_jumpscare_token` in `server.cfg` |

### 4. Install, register, run

```powershell
npm install
```

```powershell
npm run register
```

```powershell
npm start
```

`register` is run **once**, and again whenever an option changes — not on every
boot: it is a write to Discord. It is a `PUT`, so running it twice leaves one
command rather than two.

The command is **guild-scoped**, so it appears immediately. A global one takes
up to an hour to propagate and shows up anywhere the bot is ever added, which
for a staff tool is both slower and wider than anybody wants.

---

## If the bot is not on the game server's machine

Two things, and the second is the one people miss:

1. `PH_SERVER_URL` points at the server's address rather than `127.0.0.1`.
2. **The address the bot calls from goes in `Config.Http.AllowFrom`** in
   `ph-funny/config/config.lua`. Until it does, every request is refused with a
   403 — and this bot reports that by naming the table, so the reason is not a
   mystery.

```lua
Config.Http.AllowFrom = {
    ['127.0.0.1'] = true,
    ['::1'] = true,
    ['localhost'] = true,
    ['203.0.113.7'] = true     -- where the bot runs
}
```

`['*'] = true` turns the address check off and leaves the token as the only
lock. That is a real decision, not a shortcut: the address list is the one
guard still standing when a token leaks.

---

## What it does and does not decide

| | Who owns it |
|---|---|
| who may press it | **this bot** (`STAFF_ROLE_ID`) |
| who gets frightened | ph-funny, out of ph-auth's sessions |
| which picture exists | ph-funny (`Config.Images`) |
| the cooldown | ph-funny — **and this bot cannot waive it** |
| the sentence | ph-funny, wherever it has one |
| the log | ph-funny (`jumpscare_logs` + the staff channel) |

- **The picture dropdown comes from the server**, over `/ph-funny/ping`, not
  from a list in here. A second copy would stop agreeing with `Config.Images`
  the first time somebody adds a picture, and the symptom would be an option
  Discord offers and the server refuses. It is cached, because **autocomplete
  fires on every keystroke**.
- **`by` is taken from the interaction, never from anything typed.** It is what
  the log and the staff line in game name, and a field somebody could fill in
  themselves would be a log naming whoever they liked.
- **The target can be an account id or an exact username**, the same as in
  game, and they have to be online — a fright happens to a body in the world.
- **Replies are ephemeral.** A refusal (*"wait 14 more"*) is noise in a
  channel, and the audit already exists twice on the server. `PH_REPLY_PUBLIC=1`
  makes them public.

---

## Tests

```powershell
npm test
```

A **real HTTP server** answering the way ph-funny's door answers, rather than a
stubbed `fetch` — a stub is only ever worth the shape somebody gave it, and the
shape is the thing under test here: the path, the header name, the method, the
field names.

It also reads the **last nine checks straight out of
`ph-funny/server/http.lua`**, because everything else only proves this bot
agrees with itself. The two sides are in different languages, in different
folders, with nothing between them but four strings — and a header renamed on
one side comes back as a 401 that this bot reports as a *token mismatch*,
sending somebody to edit `server.cfg` over a typo somewhere else entirely.

```powershell
npm run check     # syntax only, no Discord and no server needed
```

---

## Keeping it running

Nothing here is specific to a supervisor; it is a plain Node process that reads
its config from the environment, so `.env` is optional in production.

```powershell
# Windows, as a scheduled task or via nssm
node "D:\Project X\bots\jumpscare\index.mjs"
```

- It **stays up when the game server is down.** The first thing it does after
  logging in is ask `/ping` and print what it found; a failure is printed and
  the bot keeps running, because the server being off right now says nothing
  about five minutes from now.
- It exits **1** with a list when the configuration is incomplete, so a
  supervisor restarting it in a loop is visible rather than silent.
- `SIGINT` and `SIGTERM` close the gateway connection before exiting.

## Troubleshooting

| What you see | What it is |
|---|---|
| *"PH_SERVER_URL has the scheme twice"* | `http://http://1.2.3.4:30120` — drop the second `http://`. It has to be **just the origin**: `http://1.2.3.4:30120` |
| the command is not in Discord | `npm run register` has not been run, or `DISCORD_GUILD_ID` is another server |
| *"the application did not respond"* | the bot process is not running |
| *"Not for you."* | the member does not have `STAFF_ROLE_ID` |
| *"The server refused the token."* | `PH_JUMPSCARE_TOKEN` ≠ `set ph_jumpscare_token` |
| *"The server refused this address."* | add the bot's address to `Config.Http.AllowFrom` |
| *"the jumpscare door is shut"* | `ph_jumpscare_token` is empty in `server.cfg` |
| *"no jumpscare images are configured"* | the real one — see `ph-funny/web/images/README.md` |
| the dropdown is empty | same thing: there are no pictures yet |

`/jumpscarebridge` in game (`manager`) says whether the door is configured and
who called it last. It never prints the token.
