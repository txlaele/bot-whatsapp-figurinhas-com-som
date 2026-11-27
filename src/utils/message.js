import { normalizeMessageContent } from '@whiskeysockets/baileys';

export function normalizedContent(message) {
  return normalizeMessageContent(message?.message) || message?.message || {};
}

export function contentOf(rawMessage) {
  return normalizeMessageContent(rawMessage) || rawMessage || {};
}

export function getMessageType(content) {
  return Object.keys(content || {}).find((key) => key !== 'messageContextInfo' && content[key] != null) || null;
}

export function textFromMessage(message) {
  const content = normalizedContent(message);
  return content.conversation
    || content.extendedTextMessage?.text
    || content.imageMessage?.caption
    || content.videoMessage?.caption
    || content.documentMessage?.caption
    || content.buttonsResponseMessage?.selectedDisplayText
    || content.listResponseMessage?.title
    || '';
}

function findContextInfo(content) {
  for (const value of Object.values(content || {})) {
    if (value?.contextInfo) return value.contextInfo;
  }
  return null;
}

export function quotedMessage(message) {
  const context = findContextInfo(normalizedContent(message));
  if (!context?.quotedMessage) return null;
  return {
    key: {
      remoteJid: message.key.remoteJid,
      fromMe: false,
      id: context.stanzaId || `quoted-${Date.now()}`,
      participant: context.participant,
      participantAlt: context.participantAlt,
    },
    message: context.quotedMessage,
    messageTimestamp: message.messageTimestamp,
  };
}

export function findContext(message) {
  return findContextInfo(normalizedContent(message));
}

export function rawSenderJid(message) {
  const remote = message.key.remoteJid || '';
  return remote.endsWith('@g.us') ? (message.key.participant || '') : remote;
}

export function senderJid(message) {
  const key = message.key || {};
  const remote = key.remoteJid || '';
  if (remote.endsWith('@g.us')) {
    const participant = key.participant || '';
    const alternate = key.participantAlt || '';
    if (participant.endsWith('@s.whatsapp.net')) return participant;
    if (alternate.endsWith('@s.whatsapp.net')) return alternate;
    return participant || alternate;
  }
  const alternate = key.remoteJidAlt || '';
  if (remote.endsWith('@s.whatsapp.net')) return remote;
  if (alternate.endsWith('@s.whatsapp.net')) return alternate;
  return remote || alternate;
}

export async function resolvedSenderJid(message, sock) {
  const jid = senderJid(message);
  if (!jid.endsWith('@lid')) return jid;
  try {
    return await sock.signalRepository?.lidMapping?.getPNForLID(jid) || jid;
  } catch {
    return jid;
  }
}

export function jidDigits(jid = '') {
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function parseCommand(message, prefix) {
  const text = textFromMessage(message).trim();
  if (!text.startsWith(prefix)) return null;
  const body = text.slice(prefix.length).trim();
  if (!body) return null;
  const firstSpace = body.search(/\s/);
  const name = (firstSpace === -1 ? body : body.slice(0, firstSpace)).toLowerCase();
  const args = firstSpace === -1 ? '' : body.slice(firstSpace + 1).trim();
  return { name, args, text };
}

export function mediaKind(message) {
  const content = normalizedContent(message);
  const type = getMessageType(content);
  if (type === 'imageMessage') return content.imageMessage.mimetype === 'image/gif' ? 'gif' : 'image';
  if (type === 'videoMessage') return content.videoMessage.gifPlayback ? 'gif' : 'video';
  if (type === 'stickerMessage') return 'sticker';
  if (type === 'audioMessage') return 'audio';
  if (type === 'documentMessage') {
    const mime = content.documentMessage.mimetype || '';
    if (mime.startsWith('image/')) return mime === 'image/gif' ? 'gif' : 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    return 'document';
  }
  return null;
}

export function mimetypeOf(message) {
  const content = normalizedContent(message);
  const type = getMessageType(content);
  return content[type]?.mimetype || '';
}

export function commandSource(message, allowedKinds) {
  const quote = quotedMessage(message);
  if (quote && allowedKinds.includes(mediaKind(quote))) return quote;
  if (allowedKinds.includes(mediaKind(message))) return message;
  return null;
}

export function safeCommandName(name) {
  const aliases = {
    s: 'fig',
    sfull: 'figfull',
    ttp: 'figtexto',
    ajuda: 'menu',
  };
  return aliases[name] || name;
}

export function ageInSeconds(message) {
  const timestamp = Number(message.messageTimestamp || 0);
  if (!timestamp) return 0;
  return Math.floor(Date.now() / 1000) - timestamp;
}
