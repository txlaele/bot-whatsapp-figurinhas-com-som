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
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const aliases = {
    s: 's', f: 's', fig: 's', figu: 's', figurinha: 's', sticker: 's', stk: 's', stiker: 's', sticke: 's', fsticker: 's', figurinhas: 's', stickers: 's',
    sfull: 'figfull',
    img: 'toimg', imagem: 'toimg', jpg: 'toimg', toimage: 'toimg', simg: 'toimg', paraimagem: 'toimg',
    take: 'roubar', rename: 'roubar', renomear: 'roubar', wm: 'roubar', rn: 'roubar', robar: 'roubar', snome: 'roubar', roubarfig: 'roubar',
    attp2: 'attp', attp3: 'attp', attp4: 'attp', ttp: 'figtexto', ttp2: 'figtexto', ttp3: 'figtexto', ttp4: 'figtexto',
    bratvid: 'bratanimado', semfundo: 'sfundo', removebg: 'sfundo', removerfundo: 'sfundo', rmbg: 'sfundo', sremovebg: 'sfundo', ssf: 'sfundo', nobg: 'sfundo', tirarfundo: 'sfundo',
    circulo: 'redonda', circle: 'redonda', circular: 'redonda', redondo: 'redonda', scircle: 'redonda',
    mix: 'emojimix', emogimix: 'emojimix', emojismix: 'emojimix', emix: 'emojimix', misturar: 'emojimix',
    citar: 'qc', print: 'qc', pack: 'pacote', stickerpack: 'pacote', addpack: 'addpacote',
    cadeia: 'preso', tumulo: 'rip', wanted: 'procurado', blur: 'desfoque', embacar: 'desfoque', pixelar: 'pixel', negativo: 'inverter', pb: 'cinza', pretoebranco: 'cinza', antiga: 'sepia', espelhar: 'espelho', clarear: 'brilho',
    tovideo: 'togif', gif: 'togif', tomp4: 'togif',
    anotacoes: 'notas', ausente: 'afk', aniversario: 'niver', nivers: 'aniversarios',
    download: 'baixar', dl: 'baixar', tiktok: 'baixar', tk: 'baixar', insta: 'baixar', instagram: 'baixar', ig: 'baixar', twitter: 'baixar', x: 'baixar', kwai: 'baixar', pinterest: 'baixar', facebook: 'baixar', fb: 'baixar', threads: 'baixar', video: 'baixar', tt: 'baixar', ttdl: 'baixar', tiktokdl: 'baixar', igdl: 'baixar', instadl: 'baixar', fbdl: 'baixar', twdl: 'baixar', xdl: 'baixar', pin: 'baixar', pinterestdl: 'baixar', kwaidl: 'baixar', reels: 'baixar',
    tocar: 'play', musica: 'play', playaudio: 'play', ytmp3: 'play', pa: 'play', ytmp4: 'playvideo', ytvideo: 'playvideo', youtubevideo: 'playvideo', ytv: 'playvideo', yt: 'ytsearch', buscayt: 'ytsearch', yts: 'ytsearch', buscaryt: 'ytsearch', pesquisayt: 'ytsearch',
    dolar: 'moedas', cotacao: 'moedas', euro: 'moedas', bitcoin: 'moedas', dolarhoje: 'moedas', eurohoje: 'moedas', conversao: 'converter', tempo: 'clima', previsao: 'clima', weather: 'clima', temperatura: 'clima', feriado: 'feriados', wikipedia: 'wiki', encurtarlink: 'encurtar', calcular: 'calc', calculadora: 'calc', conta: 'calc', calcula: 'calc', horoscopo: 'signo', tomp3: 'tomp3', mp3: 'tomp3', toaudio: 'tomp3', paraaudio: 'tomp3', tts: 'falar', voz: 'falar', fala: 'falar', transcreve: 'transcrever', ouvir: 'transcrever', legenda: 'transcrever', nick: 'fazernick', fontes: 'fazernick', letras: 'fazernick', marcarme: 'tagme', linkzap: 'wame', antidelete: 'antiapagar', antiapagadas: 'antiapagar', antiedit: 'antieditar', editadas: 'antieditar', lembrar: 'lembrete', lembra: 'lembrete', meuslembretes: 'lembretes', rmlembrete: 'cancelarlembrete',
    presenca: 'lista', listapresenca: 'lista', euvou: 'vou', encerrarlista: 'fecharlista',
    ajuda: 'menu', help: 'menu', comandos: 'menu', allmenu: 'menu', menucompleto: 'menu', listacomandos: 'menu', suporte: 'suporte', vip: 'premium', semdivulgacao: 'premium', vaquinha: 'apoiar', doar: 'apoiar', meubot: 'conectar', querobot: 'conectar', alugarbot: 'conectar', criarbot: 'conectar', alugar: 'conectar', pong: 'ping', speed: 'ping', velocidade: 'ping',
  };
  return aliases[normalized] || normalized;
}

export function ageInSeconds(message) {
  const timestamp = Number(message.messageTimestamp || 0);
  if (!timestamp) return 0;
  return Math.floor(Date.now() / 1000) - timestamp;
}
