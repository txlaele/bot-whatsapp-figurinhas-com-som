import { config } from '../config/env.js';
import { findContext, jidDigits, quotedMessage } from '../utils/message.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function targetFromMessage(message, args) {
  const context = findContext(message);
  const mentioned = context?.mentionedJid?.[0];
  if (mentioned) return mentioned;
  const quote = quotedMessage(message);
  if (quote?.key?.participant?.endsWith('@s.whatsapp.net')) return quote.key.participant;
  if (quote?.key?.participantAlt?.endsWith('@s.whatsapp.net')) return quote.key.participantAlt;
  if (quote?.key?.participantAlt) return quote.key.participantAlt;
  if (quote?.key?.participant) return quote.key.participant;
  if (quote?.key?.remoteJid && !quote.key.remoteJid.endsWith('@g.us')) return quote.key.remoteJid;
  const phone = args.replace(/\D/g, '');
  if (phone.length >= 8) return `${phone}@s.whatsapp.net`;
  return null;
}

function formatTarget(target) {
  const digits = jidDigits(target);
  return digits ? `+${digits}` : target;
}

export function createAdminCommands({ bannedUsers, groups }) {
  return {
    ban: async ({ message, sock, jid }, args) => {
      const target = targetFromMessage(message, args);
      if (!target) throw new Error(`Responda à mensagem ou mencione alguém. Uso: ${config.prefix}ban @pessoa`);
      if (config.ownerNumbers.includes(jidDigits(target))) throw new Error('Não é possível bloquear um dono configurado.');
      await bannedUsers.add(target);
      await sock.sendMessage(jid, { text: `Acesso ao bot bloqueado para ${formatTarget(target)}.` });
    },

    unban: async ({ message, sock, jid }, args) => {
      const target = targetFromMessage(message, args);
      if (!target) throw new Error(`Responda à mensagem ou mencione alguém. Uso: ${config.prefix}unban @pessoa`);
      const removed = await bannedUsers.delete(target);
      await sock.sendMessage(jid, { text: removed ? `Acesso liberado para ${formatTarget(target)}.` : 'Esse usuário não estava bloqueado.' });
    },

    grupos: async ({ sock, jid }) => {
      const list = groups.list();
      if (!list.length) {
        await sock.sendMessage(jid, { text: 'Ainda não há grupos ativos. O bot registra um grupo quando recebe um comando nele.' });
        return;
      }
      const lines = list.slice(0, 80).map((group, index) => `${index + 1}. ${group.subject}\n   ${group.jid}`);
      await sock.sendMessage(jid, { text: `*Grupos ativos (${list.length})*\n\n${lines.join('\n')}${list.length > 80 ? '\n… lista limitada a 80 grupos' : ''}` });
    },

    broadcast: async ({ sock, jid }, args) => {
      const text = args.trim();
      if (!text) throw new Error(`Uso: ${config.prefix}broadcast mensagem`);
      const recipients = groups.list().slice(0, config.broadcastMaxGroups);
      if (!recipients.length) throw new Error('Não há grupos ativos registrados para broadcast.');
      let sent = 0;
      let failed = 0;
      for (const group of recipients) {
        try {
          await sock.sendMessage(group.jid, { text });
          sent += 1;
        } catch {
          failed += 1;
        }
        if (sent + failed < recipients.length) await pause(config.broadcastDelayMs);
      }
      await sock.sendMessage(jid, {
        text: `Broadcast finalizado: ${sent} enviado(s), ${failed} falha(s), limite configurado de ${config.broadcastMaxGroups} grupo(s).`,
      });
    },
  };
}
