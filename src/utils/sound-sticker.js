/**
 * Envia figurinhas sonoras no formato experimental descrito por
 * https://github.com/coelhobugado/whatsapp-figurinhas-com-som.
 * O envelope não faz parte do schema oficial do Baileys e pode quebrar após
 * mudanças do WhatsApp. O chamador deve sempre fornecer um fallback.
 */
import { createCipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  generateWAMessageFromContent,
  getMediaKeys,
  prepareWAMessageMedia,
  proto,
} from '@whiskeysockets/baileys';

const FIELD_STICKER = 26;
const FIELD_STICKER_AUDIO = 26;
const FIELD_SOUND_WRAPPER = 134;
const FIELD_FUTURE_PROOF_MESSAGE = 1;
const SIDECAR_CHUNK = 64 * 1024;
const SOUND_STICKER_BYTES = Symbol.for('bot-figurinha-som.wrapper');

function varint(value) {
  const bytes = [];
  do {
    let byte = value % 128;
    value = Math.floor(value / 128);
    if (value) byte |= 0x80;
    bytes.push(byte);
  } while (value);
  return Buffer.from(bytes);
}

function lengthField(field, payload) {
  return Buffer.concat([varint(field * 8 + 2), varint(payload.length), payload]);
}

function buildSoundStickerWrapper(sticker, audio) {
  const stickerBytes = Buffer.concat([
    proto.Message.StickerMessage.encode(sticker).finish(),
    lengthField(FIELD_STICKER_AUDIO, proto.Message.AudioMessage.encode(audio).finish()),
  ]);
  const innerMessage = lengthField(FIELD_STICKER, stickerBytes);
  return lengthField(FIELD_FUTURE_PROOF_MESSAGE, innerMessage);
}

let encoderInstalled = false;

function installSoundStickerEncoder() {
  if (encoderInstalled) return;
  const originalEncode = proto.Message.encode;
  proto.Message.encode = function encode(message, writer) {
    const wrapper = message?.[SOUND_STICKER_BYTES];
    if (!wrapper) return originalEncode.call(proto.Message, message, writer);

    // O stickerMessage visível mantém o roteamento de mídia do Baileys como sticker.
    const { stickerMessage: _visibleToBaileys, ...rest } = message;
    const encoded = originalEncode.call(proto.Message, rest, writer);
    encoded.uint32(FIELD_SOUND_WRAPPER * 8 + 2).bytes(wrapper);
    return encoded;
  };
  encoderInstalled = true;
}

async function createStreamingSidecar(audio, mediaKey, fileEncSha256) {
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio');
  if (!iv || !cipherKey || !macKey) throw new Error('Não consegui derivar as chaves do áudio.');

  const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
  const encrypted = Buffer.concat([cipher.update(audio), cipher.final()]);
  const mac = createHmac('sha256', macKey).update(iv).update(encrypted).digest().subarray(0, 10);
  const calculatedHash = createHash('sha256').update(encrypted).update(mac).digest();
  const expectedHash = Buffer.from(fileEncSha256);

  if (calculatedHash.length !== expectedHash.length || !timingSafeEqual(calculatedHash, expectedHash)) {
    throw new Error('O áudio cifrado não confere com o arquivo enviado ao WhatsApp.');
  }

  const chunks = [];
  for (let start = 0; start < encrypted.length; start += SIDECAR_CHUNK) {
    const previous = start === 0 ? iv : encrypted.subarray(start - 16, start);
    const chunk = encrypted.subarray(start, start + SIDECAR_CHUNK);
    chunks.push(createHmac('sha256', macKey).update(previous).update(chunk).digest().subarray(0, 10));
  }
  return Buffer.concat(chunks);
}

/**
 * Prepara os dois uploads e os envia como uma única mensagem de figurinha sonora.
 * `sticker` deve ser WebP animado 512x512; `audio` deve ser Ogg/Opus.
 */
export async function sendSoundSticker(sock, jid, { sticker, audio, durationMs, quoted }) {
  if (!sock.user?.id) throw new Error('O socket ainda não está autenticado.');
  if (!Buffer.isBuffer(sticker) || sticker.length === 0) throw new Error('A figurinha animada está vazia ou inválida.');
  if (!Buffer.isBuffer(audio) || audio.length === 0) throw new Error('O áudio da figurinha está vazio ou inválido.');
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('A duração do áudio da figurinha é inválida.');

  const options = { upload: sock.waUploadToServer, mediaUploadTimeoutMs: 60_000 };
  let stage = 'preparação do upload da figurinha';
  try {
    const visual = await prepareWAMessageMedia(
      { sticker, isAnimated: true, width: 512, height: 512 },
      options,
    );

    stage = 'preparação do upload do áudio';
    const sound = await prepareWAMessageMedia({
      audio,
      mimetype: 'audio/ogg; codecs=opus',
      seconds: Math.max(1, Math.ceil(durationMs / 1000)),
    }, options);

    const audioMessage = sound.audioMessage;
    if (!visual.stickerMessage || !audioMessage?.mediaKey || !audioMessage.fileEncSha256) {
      throw new Error('O Baileys não preparou os uploads da figurinha sonora.');
    }

    stage = 'criação do streamingSidecar';
    audioMessage.streamingSidecar = await createStreamingSidecar(audio, audioMessage.mediaKey, audioMessage.fileEncSha256);

    stage = 'montagem do envelope de figurinha sonora';
    const outgoing = generateWAMessageFromContent(jid, visual, { userJid: sock.user.id, quoted });
    const content = outgoing.message;
    if (!content?.stickerMessage || !outgoing.key?.id) throw new Error('Não consegui montar a mensagem sonora.');

    content.stickerMessage.isAnimated = true;
    content[SOUND_STICKER_BYTES] = buildSoundStickerWrapper(content.stickerMessage, audioMessage);
    installSoundStickerEncoder();

    stage = 'envio ao WhatsApp';
    await sock.relayMessage(jid, content, { messageId: outgoing.key.id });
    return outgoing.key.id;
  } catch (error) {
    const detail = error?.message || String(error);
    throw new Error(`Falha na ${stage}: ${detail}`, { cause: error });
  }
}
