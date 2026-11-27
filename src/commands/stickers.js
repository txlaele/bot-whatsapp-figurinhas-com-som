import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config/env.js';
import { createJobDir, removeJobDir } from '../utils/temp.js';
import {
  audioDurationSeconds,
  audioToOgg,
  downloadToFile,
  makeSticker,
  makeStillAnimatedSticker,
  makeTextSticker,
  probeMedia,
  setStickerMetadata,
  stickerIsAnimated,
  stickerToMp4,
  stickerToPng,
} from '../utils/media.js';
import { commandSource, mediaKind, quotedMessage } from '../utils/message.js';
import { logger } from '../utils/logger.js';
import { sendSoundSticker } from '../utils/sound-sticker.js';

function splitPackArgs(args) {
  const pieces = args.split('|').map((part) => part.trim());
  return {
    pack: (pieces[0] || config.stickerPackName).slice(0, 128),
    author: (pieces[1] || config.stickerAuthor).slice(0, 128),
  };
}

async function sendStickerFromJob(sock, jid, stickerPath, jobDir, options = {}) {
  const sticker = await stickerBytesWithMetadata(stickerPath, jobDir, options);
  await sock.sendMessage(jid, { sticker, isAnimated: Boolean(options.animated) });
}

async function stickerBytesWithMetadata(stickerPath, jobDir, options = {}) {
  const metadataPath = join(jobDir, 'sticker-with-exif.webp');
  await setStickerMetadata(
    stickerPath,
    metadataPath,
    options.pack || config.stickerPackName,
    options.author || config.stickerAuthor,
  );
  return readFile(metadataPath);
}

async function makeStickerCommand(ctx, args, full) {
  const { sock, message, jid } = ctx;
  const source = commandSource(message, ['image', 'gif', 'video']);
  if (!source) throw new Error(`Anexe uma imagem/vídeo com o comando ou responda a uma mídia. Ex.: ${config.prefix}${full ? 'figfull' : 'fig'} Nome | Autor`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(sock, source, jobDir);
    const duration = input.kind === 'video' || input.kind === 'gif'
      ? Number((await probeMedia(input.path)).format?.duration || 0)
      : 0;
    const animated = input.kind === 'video' || input.kind === 'gif' || (input.kind === 'image' && input.mimetype === 'image/gif');
    if (animated && duration > config.maxStickerSeconds + 0.5) {
      throw new Error(`O vídeo/GIF tem ${duration.toFixed(1)}s; o limite é ${config.maxStickerSeconds}s.`);
    }
    const output = join(jobDir, 'sticker.webp');
    await makeSticker(input.path, output, { full, animated });
    const { pack, author } = splitPackArgs(args);
    await sendStickerFromJob(sock, jid, output, jobDir, { animated, pack, author });
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function fig(ctx, args) { return makeStickerCommand(ctx, args, false); }
export async function figfull(ctx, args) { return makeStickerCommand(ctx, args, true); }

export async function figtexto(ctx, args) {
  const jobDir = await createJobDir();
  try {
    const stickerPath = await makeTextSticker(args, jobDir, false);
    await sendStickerFromJob(ctx.sock, ctx.jid, stickerPath, jobDir);
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function attp(ctx, args) {
  const jobDir = await createJobDir();
  try {
    const stickerPath = await makeTextSticker(args, jobDir, true);
    await sendStickerFromJob(ctx.sock, ctx.jid, stickerPath, jobDir, { animated: true });
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function toimg(ctx) {
  const source = commandSource(ctx.message, ['sticker']);
  if (!source) throw new Error(`Responda a uma figurinha com ${config.prefix}toimg.`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    const animated = await stickerIsAnimated(input.path);
    if (animated) {
      const output = join(jobDir, 'sticker.mp4');
      await stickerToMp4(input.path, output);
      await ctx.sock.sendMessage(ctx.jid, { video: await readFile(output), mimetype: 'video/mp4', caption: 'Figurinha animada convertida para vídeo.' });
    } else {
      const output = join(jobDir, 'sticker.png');
      await stickerToPng(input.path, output);
      await ctx.sock.sendMessage(ctx.jid, { image: await readFile(output), mimetype: 'image/png', caption: 'Figurinha convertida para PNG.' });
    }
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function roubar(ctx, args) {
  const source = commandSource(ctx.message, ['sticker']);
  if (!source) throw new Error(`Responda a uma figurinha com ${config.prefix}roubar Pacote | Autor.`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    if (input.mimetype && !input.mimetype.includes('webp')) throw new Error('O comando precisa de uma figurinha WebP.');
    const output = join(jobDir, 'renamed.webp');
    const { pack, author } = splitPackArgs(args);
    await setStickerMetadata(input.path, output, pack, author);
    await ctx.sock.sendMessage(ctx.jid, { sticker: await readFile(output), isAnimated: await stickerIsAnimated(output) });
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function figaudio(ctx) {
  const { sock, message, jid } = ctx;
  const quote = quotedMessage(message);
  let imageSource = commandSource(message, ['image', 'gif', 'video']);
  let audioSource = null;

  if (imageSource && mediaKind(imageSource) === 'video') audioSource = imageSource;
  else if (quote && mediaKind(quote) === 'audio') audioSource = quote;
  else if (quote && mediaKind(quote) === 'video') {
    imageSource = quote;
    audioSource = quote;
  }

  if (!imageSource) throw new Error(`Anexe/responda a um vídeo curto com áudio, ou anexe uma imagem e responda a um áudio.`);
  if (mediaKind(imageSource) !== 'video' && !audioSource) {
    throw new Error(`Para imagem + áudio, anexe a imagem e responda a um áudio com ${config.prefix}figaudio.`);
  }

  const jobDir = await createJobDir();
  try {
    const visual = await downloadToFile(sock, imageSource, jobDir);
    let audioInput = null;
    if (audioSource) {
      const sameMedia = audioSource.key?.id && imageSource.key?.id && audioSource.key.id === imageSource.key.id;
      audioInput = sameMedia ? visual : await downloadToFile(sock, audioSource, jobDir);
    }

    const audioProbe = await probeMedia(audioInput.path);
    if (!audioProbe.streams?.some((stream) => stream.codec_type === 'audio')) {
      throw new Error('A mídia escolhida não contém uma faixa de áudio.');
    }
    const audioDuration = await audioDurationSeconds(audioInput.path);
    if (!Number.isFinite(audioDuration) || audioDuration <= 0) throw new Error('Não consegui determinar a duração do áudio.');

    const visualIsAnimated = visual.kind === 'video' || visual.kind === 'gif';
    const visualDuration = visualIsAnimated
      ? Number((await probeMedia(visual.path)).format?.duration || 0)
      : audioDuration;
    const durationSeconds = Math.min(10, audioDuration, visualDuration || 10);
    if (durationSeconds < 0.25) throw new Error('O trecho de áudio é curto demais para uma figurinha sonora.');

    const webpPath = join(jobDir, 'sound-sticker.webp');
    if (visualIsAnimated) {
      await makeSticker(visual.path, webpPath, {
        animated: true,
        maxDurationSeconds: durationSeconds,
        maxBytes: 500 * 1024,
        truncateDuration: true,
      });
    } else {
      await makeStillAnimatedSticker(visual.path, webpPath, durationSeconds);
    }

    const voicePath = join(jobDir, 'sound.ogg');
    await audioToOgg(audioInput.path, voicePath, null, durationSeconds, {
      bitrate: '64k',
      application: 'audio',
      fade: true,
    });
    const sticker = await stickerBytesWithMetadata(webpPath, jobDir, { animated: true });
    const audio = await readFile(voicePath);

    try {
      await sendSoundSticker(sock, jid, {
        sticker,
        audio,
        durationMs: Math.round(durationSeconds * 1000),
      });
    } catch (error) {
      // O envelope é experimental. Preserve o resultado mesmo se WhatsApp/Baileys o rejeitar.
      logger.warn({ err: error, jid }, 'Envio nativo da figurinha com som falhou; usando fallback');
      const fallbackFailures = [];
      try {
        await sock.sendMessage(jid, { sticker, isAnimated: true });
      } catch (fallbackError) {
        fallbackFailures.push(`figurinha: ${fallbackError.message}`);
      }
      try {
        await sock.sendMessage(jid, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true });
      } catch (fallbackError) {
        fallbackFailures.push(`áudio: ${fallbackError.message}`);
      }
      const detail = fallbackFailures.length
        ? ` Falha no fallback (${fallbackFailures.join('; ')}).`
        : ' Enviei a figurinha e o áudio separadamente.';
      const reason = String(error?.message || error || 'erro desconhecido').slice(0, 180);
      await sock.sendMessage(jid, {
        text: `O WhatsApp/Baileys não aceitou a figurinha sonora nesta tentativa.${detail} Motivo: ${reason}`,
      });
    }
  } finally {
    await removeJobDir(jobDir);
  }
}

export const stickerCommands = {
  fig,
  figfull,
  figtexto,
  attp,
  toimg,
  roubar,
  figaudio,
};
