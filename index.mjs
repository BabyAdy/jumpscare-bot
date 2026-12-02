// The bot.
//
// It owns exactly one thing the game server cannot: WHO IS TALKING. Everything
// else -- the cooldown, the reach, the picture, the log -- belongs to ph-funny,
// and this forwards one request and reads back one sentence.
//
// THE ROLE CHECK IS THE WHOLE OF THE SECURITY HERE. The server's token says
// THE BOT may ask; it says nothing about who asked the bot, and it cannot --
// there is no member on that side to look at. So a bot without this check is a
// bot that hands every member of the Discord a stranger's screen.

import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js'

import { config } from './config.mjs'
import { fire, images, hello } from './server.mjs'

// Guilds alone. No message content, no members intent: a slash command carries
// its own member, and an intent asked for and not needed is a permission
// somebody has to justify later.
const client = new Client({ intents: [GatewayIntentBits.Guilds] })

const ephemeral = config.publicReply ? {} : { flags: MessageFlags.Ephemeral }

// ------------------------------------------------------------------
// Whether this member may press it
//
// TWO SHAPES, because `interaction.member` is a `GuildMember` when the guild is
// cached and the raw API object when it is not -- and in the second one `roles`
// is a plain array of ids rather than a manager. Reading only the first would
// refuse everybody after a restart until the cache filled, which looks exactly
// like a wrong role id.
//
// Anything else is a refusal. There is no branch here that lets somebody
// through because the shape was unfamiliar.
// ------------------------------------------------------------------

function isStaff(member) {
  if (!member) return false

  const roles = member.roles

  if (roles && roles.cache && typeof roles.cache.has === 'function') {
    return roles.cache.has(config.staffRoleId)
  }

  if (Array.isArray(roles)) return roles.includes(config.staffRoleId)

  return false
}

// ------------------------------------------------------------------
// Autocomplete
//
// It cannot be deferred and it has three seconds, so the list is served out of
// `server.mjs`'s cache. An empty answer is fine: the option is NOT restricted
// to its choices, so somebody who knows a key can still type it.
// ------------------------------------------------------------------

async function complete(interaction) {
  const typed = String(interaction.options.getFocused() ?? '').toLowerCase()

  let keys = []

  try {
    keys = await images()
  } catch (err) {
    console.error('[bot] autocomplete: ' + err.message)
  }

  const matching = keys
    .filter((key) => key.toLowerCase().includes(typed))
    // Discord takes at most 25.
    .slice(0, 25)
    .map((key) => ({ name: key, value: key }))

  // Wrapped: an autocomplete that is answered twice, or answered after its
  // window, throws -- and an unhandled rejection here would take the process
  // down for a dropdown.
  try {
    await interaction.respond(matching)
  } catch (err) {
    console.error('[bot] autocomplete reply: ' + err.message)
  }
}

// ------------------------------------------------------------------
// The press
// ------------------------------------------------------------------

async function press(interaction) {
  // Only in the guild the command was registered for. A bot added somewhere
  // else carries its commands with it, and the role id means nothing there.
  if (interaction.guildId !== config.guildId) {
    return interaction.reply({
      content: 'Not available here.',
      flags: MessageFlags.Ephemeral
    })
  }

  if (!isStaff(interaction.member)) {
    // The role is not named: somebody who may not press it does not need to
    // know which role would have let them.
    return interaction.reply({
      content: 'Not for you.',
      flags: MessageFlags.Ephemeral
    })
  }

  // DEFERRED FIRST, and that is not tidiness. Discord gives three seconds to
  // acknowledge an interaction at all; a game server that is slow or off would
  // otherwise spend them and the member would be told the application did not
  // respond -- which reads as a broken bot rather than as a server that is
  // down.
  await interaction.deferReply(ephemeral)

  const target = interaction.options.getString('player', true)
  const image = interaction.options.getString('image')

  const result = await fire({
    target,
    image,
    // Who pressed it, for the log and for the staff line in game. Taken from
    // the interaction and never from anything typed.
    by: interaction.user.tag
  })

  // One sentence either way, and it is the server's wherever it had one. This
  // side has no opinion about which it got.
  await interaction.editReply({ content: result.message })

  console.log('[bot] ' + interaction.user.tag + ' -> ' + target
    + (image ? ' [' + image + ']' : '') + ': ' + result.message)
}

// ------------------------------------------------------------------

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) return await complete(interaction)
    if (!interaction.isChatInputCommand()) return
    if (interaction.commandName !== 'jumpscare') return

    await press(interaction)
  } catch (err) {
    // An interaction that is never answered is the worst outcome here, so the
    // handler's own failure still tries to say something.
    console.error('[bot] ' + (err && err.stack ? err.stack : err))

    try {
      const said = { content: 'Something went wrong on this side.' }

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(said)
      } else if (interaction.isRepliable()) {
        await interaction.reply({ ...said, flags: MessageFlags.Ephemeral })
      }
    } catch { /* the window is gone; the log above is what is left */ }
  }
})

client.once(Events.ClientReady, async (ready) => {
  console.log('[bot] logged in as ' + ready.user.tag)

  // Asked once, so "is this bot even talking to the server" is answered before
  // the first press rather than by it. A failure is printed and the bot stays
  // up: the server being off right now says nothing about five minutes from
  // now, and a bot that exited would have to be restarted by hand.
  await hello()
})

// A rejection nobody caught would otherwise end the process on a version of
// Node where that is fatal -- for a bot, staying up and saying so is better.
process.on('unhandledRejection', (reason) => {
  console.error('[bot] unhandled rejection: ' + reason)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('[bot] ' + signal + ', closing')
    client.destroy().finally(() => process.exit(0))
  })
}

client.login(config.discordToken)
