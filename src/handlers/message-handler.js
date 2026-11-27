import { config } from '../config/env.js';
import { audioCommands } from '../commands/audio.js';
import { createAdminCommands } from '../commands/admin.js';
import { createMenuCommand } from '../commands/menu.js';
import { stickerCommands } from '../commands/stickers.js';
import { logger } from '../utils/logger.js';
import { ageInSeconds, jidDigits, parseCommand, rawSenderJid, resolvedSenderJid, safeCommandName } from '../utils/message.js';
import { QueueFullError } from '../utils/queue.js';

const mediaCommandNames = new Set([
  ...Object.keys(stickerCommands),
  ...Object.keys(audioCommands),
]);

function isStale(message) {
  const age = ageInSeconds(message);
  return age > 300 || age < -60;
}

function commandOwner(canonicalSender) {
  return config.ownerNumbers.includes(jidDigits(canonicalSender));
}

function isOwnerSelfChatMessage(message, sock) {
  const key = message.key;
  const remoteJid = key?.remoteJid || '';
  if (!key?.fromMe || remoteJid.endsWith('@g.us')) return false;

  const ownNumber = jidDigits(sock.user?.id || '');
  if (!ownNumber) return false;
  return [remoteJid, key.remoteJidAlt || ''].some((jid) => jidDigits(jid) === ownNumber);
}

export function createMessageHandler({ queue, bannedUsers, groups, startedAt }) {
  const cooldowns = new Map();
  const seen = new Set();
  const seenOrder = [];
  const adminCommands = createAdminCommands({ bannedUsers, groups });
  const menu = createMenuCommand(() => queue);
  const commands = {
    ...stickerCommands,
    ...audioCommands,
    ...adminCommands,
    menu,
  };

  async function react(sock, key, text) {
    try { await sock.sendMessage(key.remoteJid, { react: { text, key } }); } catch { /* Reações são apenas feedback visual. */ }
  }

  async function execute(sock, message, command, owner, sender) {
    const jid = message.key.remoteJid;
    const ctx = { sock, message, jid, sender, owner, startedAt };
    await react(sock, message.key, '⏳');
    try {
      const run = () => commands[command.name](ctx, command.args);
      if (mediaCommandNames.has(command.name)) await queue.add(run);
      else await run();
      await react(sock, message.key, '✅');
    } catch (error) {
      await react(sock, message.key, '❌');
      if (error instanceof QueueFullError) {
        await sock.sendMessage(jid, { text: error.message });
      } else {
        logger.warn({ error, command: command.name, jid }, 'Falha ao executar comando');
        await sock.sendMessage(jid, { text: error?.message || 'Não foi possível concluir o comando.' });
      }
    }
  }

  return async function handleUpsert(sock, update) {
    // 'notify' representa mensagens novas; append/notify de histórico offline é ignorado.
    if (update.type !== 'notify') return;
    for (const message of update.messages || []) {
      const key = message.key;
      const selfChatMessage = isOwnerSelfChatMessage(message, sock);
      if (!key?.remoteJid || (key.fromMe && !selfChatMessage) || key.remoteJid === 'status@broadcast') continue;
      if (isStale(message)) continue;
      const dedupeKey = `${key.remoteJid}:${key.id || ''}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      seenOrder.push(dedupeKey);
      if (seenOrder.length > 10000) seen.delete(seenOrder.shift());

      const command = parseCommand(message, config.prefix);
      if (!command) continue;
      command.name = safeCommandName(command.name);
      if (!commands[command.name]) {
        await sock.sendMessage(key.remoteJid, { text: `Comando desconhecido. Envie ${config.prefix}menu para ver as opções.` });
        continue;
      }

      const rawSender = rawSenderJid(message);
      const sender = await resolvedSenderJid(message, sock);
      const owner = commandOwner(sender);
      if (!owner && (bannedUsers.has(sender) || bannedUsers.has(rawSender))) continue;
      if (!owner) {
        const now = Date.now();
        const expiry = cooldowns.get(sender) || 0;
        if (now < expiry) continue;
        cooldowns.set(sender, now + config.cooldownMs);
        if (cooldowns.size > 5000) {
          for (const [user, until] of cooldowns) if (until <= now) cooldowns.delete(user);
        }
      }

      if (key.remoteJid.endsWith('@g.us')) {
        void sock.groupMetadata(key.remoteJid)
          .then((metadata) => groups.upsert(key.remoteJid, metadata.subject))
          .catch(() => groups.upsert(key.remoteJid, key.remoteJid));
      }
      void execute(sock, message, command, owner, sender);
    }
  };
}
