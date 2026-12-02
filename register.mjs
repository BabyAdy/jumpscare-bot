// Registers the slash command. Run once, and again whenever the shape below
// changes -- not on every boot: it is a write to Discord, and a bot that did it
// at startup would do it on every restart for nothing.
//
//   npm run register
//
// GUILD-SCOPED. A guild command appears INSTANTLY and exists only in your
// server; a global one takes up to an hour to propagate and shows up anywhere
// the bot is ever added. For a staff tool the second is both slower and wider
// than anybody wants.
//
// A PUT, so it is idempotent: this replaces the bot's commands in that guild
// rather than adding to them, which means running it twice leaves one command
// and renaming an option does not leave the old one behind.

import { REST, Routes, ApplicationCommandOptionType } from 'discord.js'

import { config } from './config.mjs'

const commands = [
  {
    name: 'jumpscare',
    description: 'Put a scream and a full-screen picture on a player screen',
    // The options' own descriptions are what somebody reads in the Discord
    // client, so they say what the server will accept rather than repeating
    // the command name.
    options: [
      {
        name: 'player',
        description: 'Account id or exact username -- they have to be online',
        type: ApplicationCommandOptionType.String,
        required: true
      },
      {
        name: 'image',
        description: 'Which picture. Leave empty and the server picks one',
        type: ApplicationCommandOptionType.String,
        required: false,
        // AUTOCOMPLETE AND NOT `choices`. A list of choices here would be a
        // SECOND COPY of `Config.Images` -- baked in at registration time, so
        // it would stop agreeing with the config the first time somebody adds
        // a picture, and the symptom would be an option Discord offers and the
        // server refuses. Autocomplete asks the server, which is the one list
        // there is.
        autocomplete: true
      }
    ]

    // NO `default_member_permissions`, and that is a decision.
    //
    // Setting it to 0 would hide the command from everybody until it is
    // granted per role in Server Settings -- which sounds like a free second
    // lock and is really a SECOND ANSWER to who may press it. Then
    // STAFF_ROLE_ID and Discord's integration screen can disagree, and the one
    // nobody looks at is the one that is wrong.
    //
    // (A bot cannot set per-command role permissions itself either: that part
    // of the API needs a user bearer token, not a bot one.)
    //
    // So there is one source of truth, `STAFF_ROLE_ID`, checked in index.mjs.
    // The cost, said rather than discovered: non-staff can SEE the command and
    // are told "Not for you" when they try it.
  }
]

const rest = new REST({ version: '10' }).setToken(config.discordToken)

try {
  const result = await rest.put(
    Routes.applicationGuildCommands(config.appId, config.guildId),
    { body: commands }
  )

  console.log('[register] ' + result.length + ' command(s) in guild '
    + config.guildId + ': ' + result.map((c) => '/' + c.name).join(', '))
  console.log('[register] it is available immediately -- guild commands do not'
    + ' wait to propagate.')
} catch (err) {
  // The two that actually happen, named -- the raw error says "Missing Access"
  // or "401: Unauthorized" and nothing about which id is wrong.
  if (err.status === 401) {
    console.error('[register] Discord refused the token. DISCORD_TOKEN is'
      + ' wrong, or it is the client secret rather than the bot token.')
  } else if (err.status === 403 || err.status === 404) {
    console.error('[register] Discord refused the guild. Check'
      + ' DISCORD_APP_ID and DISCORD_GUILD_ID, and that the bot has actually'
      + ' been invited to that server with the applications.commands scope.')
  }

  console.error('[register] ' + (err && err.stack ? err.stack : err))
  process.exitCode = 1
}
