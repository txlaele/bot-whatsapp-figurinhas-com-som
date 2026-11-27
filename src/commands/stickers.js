import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { config } from '../config/env.js';
import { DATA_DIR } from '../utils/paths.js';
import { createJobDir, removeJobDir } from '../utils/temp.js';
import {
  audioDurationSeconds,
  audioToOgg,
  downloadToFile,
  makeBratSticker,
  makeEmojiMixSticker,
  makeImageEffectSticker,
  makeQuoteSticker,
  makeRoundSticker,
  makeSticker,
  makeStillAnimatedSticker,
  makeTextSticker,
  probeMedia,
  setStickerMetadata,
  stickerIsAnimated,
  stickerToMp4,
  stickerToPng,
  stickerToGif,
} from '../utils/media.js';
import { commandSource, jidDigits, mediaKind, quotedMessage, textFromMessage } from '../utils/message.js';
import { downloadFromUrl } from '../utils/downloader.js';
import { validatePublicUrl } from '../utils/http.js';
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
  let source = commandSource(message, ['image', 'gif', 'video']);
  const jobDir = await createJobDir();
  try {
    let packArgs = args;
    let input;
    if (ctx.preloadedInput) {
      input = ctx.preloadedInput;
    } else if (source) {
      input = await downloadToFile(sock, source, jobDir);
    } else {
      const pieces = args.split('|');
      const candidate = pieces.shift()?.trim() || '';
      if (!candidate) throw new Error(`Anexe uma imagem/vídeo, responda à mídia ou envie um link. Ex.: ${config.prefix}${full ? 'figfull' : 'fig'} Nome | Autor`);
      const publicUrl = validatePublicUrl(candidate);
      const downloaded = await downloadFromUrl(publicUrl.href, jobDir);
      const mimeByExt = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
      const extension = downloaded.filename.slice(downloaded.filename.lastIndexOf('.')).toLowerCase();
      input = { path: downloaded.path, mimetype: mimeByExt[extension] || '', kind: ['.mp4', '.mkv', '.webm', '.mov'].includes(extension) ? 'video' : extension === '.gif' ? 'gif' : 'image' };
      packArgs = pieces.join('|').trim();
    }
    const duration = input.kind === 'video' || input.kind === 'gif'
      ? Number((await probeMedia(input.path)).format?.duration || 0)
      : 0;
    const animated = input.kind === 'video' || input.kind === 'gif' || (input.kind === 'image' && input.mimetype === 'image/gif');
    if (animated && duration > config.maxStickerSeconds + 0.5) {
      throw new Error(`O vídeo/GIF tem ${duration.toFixed(1)}s; o limite é ${config.maxStickerSeconds}s.`);
    }
    const output = join(jobDir, 'sticker.webp');
    await makeSticker(input.path, output, { full, animated });
    const { pack, author } = splitPackArgs(packArgs);
    await sendStickerFromJob(sock, jid, output, jobDir, { animated, pack, author });
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function fig(ctx, args) { return makeStickerCommand(ctx, args, false); }
export async function figfull(ctx, args) { return makeStickerCommand(ctx, args, true); }

export async function s(ctx, args) {
  const source = commandSource(ctx.message, ['image', 'gif', 'video']);
  if (source && mediaKind(source) === 'video') {
    const jobDir = await createJobDir();
    try {
      const input = await downloadToFile(ctx.sock, source, jobDir);
      const probe = await probeMedia(input.path);
      if (probe.streams?.some((stream) => stream.codec_type === 'audio')) return await figaudio(ctx, args);
    } finally {
      await removeJobDir(jobDir);
    }
  }
  if (!source && args.trim()) {
    const pieces = args.split('|');
    const candidate = pieces.shift()?.trim() || '';
    const publicUrl = validatePublicUrl(candidate);
    const jobDir = await createJobDir();
    try {
      const downloaded = await downloadFromUrl(publicUrl.href, jobDir);
      const extension = downloaded.filename.slice(downloaded.filename.lastIndexOf('.')).toLowerCase();
      const mimeByExt = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
      const kind = ['.mp4', '.mkv', '.webm', '.mov'].includes(extension) ? 'video' : extension === '.gif' ? 'gif' : 'image';
      const input = { path: downloaded.path, mimetype: mimeByExt[extension] || '', kind };
      const metadataArgs = pieces.join('|').trim();
      if (kind === 'video') {
        const probe = await probeMedia(input.path);
        if (probe.streams?.some((stream) => stream.codec_type === 'audio')) {
          return await figaudio({ ...ctx, preloadedMedia: { visual: input, audio: input } }, metadataArgs);
        }
      }
      return await makeStickerCommand({ ...ctx, preloadedInput: input }, metadataArgs, false);
    } finally { await removeJobDir(jobDir); }
  }
  return fig(ctx, args);
}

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

const bratColors = {
  brat: '#b8f542', bratbranco: '#ffffff', bratrosa: '#ffadd6', bratpreto: '#222222',
  bratvinho: '#941c36', bratazul: '#6ab7ff',
};

async function sendGeneratedSticker(ctx, create, { animated = false, pack = config.stickerPackName, author = config.stickerAuthor } = {}) {
  const jobDir = await createJobDir();
  try {
    const outputPath = join(jobDir, 'generated.webp');
    await create(outputPath, jobDir);
    await sendStickerFromJob(ctx.sock, ctx.jid, outputPath, jobDir, { animated, pack, author });
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function brat(ctx, args) {
  return sendGeneratedSticker(ctx, (path) => makeBratSticker(args, path));
}

export async function bratanimado(ctx, args) {
  return sendGeneratedSticker(ctx, (path) => makeBratSticker(args, path, { animated: true }), { animated: true });
}

function makeBratColorCommand(name) {
  const foreground = name === 'bratpreto' || name === 'bratvinho' ? '#ffffff' : '#111111';
  return (ctx, args) => sendGeneratedSticker(ctx, (path) => makeBratSticker(args, path, { background: bratColors[name], foreground }));
}

async function imageEffectCommand(ctx, effect) {
  const source = commandSource(ctx.message, ['image']);
  if (!source) throw new Error(`Anexe ou responda a uma foto com ${config.prefix}${effect}.`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    const output = join(jobDir, 'effect.webp');
    await makeImageEffectSticker(input.path, output, effect);
    const sticker = join(jobDir, 'effect-sticker.webp');
    await makeSticker(output, sticker);
    await sendStickerFromJob(ctx.sock, ctx.jid, sticker, jobDir);
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function sfundo(ctx) {
  const source = commandSource(ctx.message, ['image']);
  if (!source) throw new Error(`Anexe ou responda a uma foto com ${config.prefix}sfundo.`);
  if (!config.removeBgApiKey) throw new Error('A remoção de fundo precisa de uma chave da API remove.bg. Configure REMOVE_BG_API_KEY no Render.');
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    const form = new FormData();
    form.append('image_file', new Blob([await readFile(input.path)], { type: input.mimetype || 'image/jpeg' }), 'image');
    form.append('size', 'auto');
    const response = await fetch('https://api.remove.bg/v1.0/removebg', {
      method: 'POST',
      headers: { 'X-Api-Key': config.removeBgApiKey },
      body: form,
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`remove.bg respondeu HTTP ${response.status}; confira a chave e a cota da API.`);
    const output = join(jobDir, 'no-background.png');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > config.maxMediaBytes) throw new Error('A imagem sem fundo ficou vazia ou grande demais.');
    await writeFile(output, bytes);
    const stickerPath = join(jobDir, 'sticker.webp');
    await makeSticker(output, stickerPath);
    await sendStickerFromJob(ctx.sock, ctx.jid, stickerPath, jobDir);
  } finally {
    await removeJobDir(jobDir);
  }
}

export async function redonda(ctx) {
  const source = commandSource(ctx.message, ['image']);
  if (!source) throw new Error(`Anexe ou responda a uma foto com ${config.prefix}redonda.`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    const output = join(jobDir, 'round.webp');
    await makeRoundSticker(input.path, output);
    const sticker = join(jobDir, 'round-sticker.webp');
    await makeSticker(output, sticker);
    await sendStickerFromJob(ctx.sock, ctx.jid, sticker, jobDir);
  } finally { await removeJobDir(jobDir); }
}

export async function emojimix(ctx, args) {
  const value = args.replace(/[\s+×x]/gu, '');
  const segments = [...new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(value)].map((item) => item.segment);
  if (segments.length !== 2) throw new Error(`Use dois emojis, por exemplo: ${config.prefix}emojimix 😂+🔥.`);
  return sendGeneratedSticker(ctx, (path) => makeEmojiMixSticker(segments[0], segments[1], path));
}

export async function qc(ctx) {
  const quote = quotedMessage(ctx.message);
  const text = quote ? textFromMessage(quote) : '';
  const name = quote?.key?.participant?.split('@')[0] || quote?.key?.remoteJid?.split('@')[0] || 'WhatsApp';
  return sendGeneratedSticker(ctx, (path) => makeQuoteSticker(name, text, path));
}

async function packageKey(ctx) {
  const user = jidDigits(ctx.sender);
  if (!user) throw new Error('Não consegui identificar o número do usuário para guardar o pacote.');
  return { key: `stickerPack:${user}`, directory: join(DATA_DIR, 'sticker-packs', user) };
}

export async function addpacote(ctx) {
  const source = commandSource(ctx.message, ['sticker']);
  if (!source) throw new Error(`Responda a uma figurinha com ${config.prefix}addpacote.`);
  const { key, directory } = await packageKey(ctx);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    const entries = ctx.stateStore?.get(key, []) || [];
    if (entries.length >= 100) throw new Error('O pacote já tem 100 figurinhas; use !limparpacote para começar outro.');
    await mkdir(directory, { recursive: true });
    const filename = `${randomUUID()}.webp`;
    await copyFile(input.path, join(directory, filename));
    entries.push({ file: filename, addedAt: Date.now() });
    await ctx.stateStore.set(key, entries);
    await ctx.sock.sendMessage(ctx.jid, { text: `Figurinha adicionada ao seu pacote (${entries.length}/100). Use ${config.prefix}pacote para baixar o ZIP.` });
  } finally { await removeJobDir(jobDir); }
}

export async function pacote(ctx) {
  const { key, directory } = await packageKey(ctx);
  const entries = ctx.stateStore?.get(key, []) || [];
  if (!entries.length) throw new Error(`Seu pacote está vazio. Responda a uma figurinha com ${config.prefix}addpacote.`);
  const archive = new JSZip();
  let added = 0;
  for (const entry of entries) {
    try { archive.file(`figurinha-${String(++added).padStart(2, '0')}.webp`, await readFile(join(directory, basename(entry.file)))); } catch { /* Ignora arquivo removido no disco efêmero. */ }
  }
  if (!added) throw new Error('Os arquivos do pacote foram removidos. Adicione as figurinhas novamente.');
  const zip = await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  await ctx.sock.sendMessage(ctx.jid, { document: zip, mimetype: 'application/zip', fileName: 'meu-pacote-de-figurinhas.zip', caption: 'Pacote exportado. O ZIP contém as figurinhas em WebP.' });
}

export async function limparpacote(ctx) {
  const { key, directory } = await packageKey(ctx);
  await rm(directory, { recursive: true, force: true });
  await ctx.stateStore.set(key, []);
  await ctx.sock.sendMessage(ctx.jid, { text: 'Seu pacote de figurinhas foi esvaziado.' });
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

export async function togif(ctx) {
  const source = commandSource(ctx.message, ['sticker']);
  if (!source) throw new Error(`Responda a uma figurinha animada com ${config.prefix}togif.`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    if (!await stickerIsAnimated(input.path)) throw new Error('A figurinha é estática; !togif precisa de uma animação.');
    const output = join(jobDir, 'sticker.gif');
    await stickerToGif(input.path, output);
    await ctx.sock.sendMessage(ctx.jid, { video: await readFile(output), mimetype: 'image/gif', caption: 'Figurinha convertida para GIF.' });
  } finally { await removeJobDir(jobDir); }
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

export async function figaudio(ctx, args = '') {
  const { sock, message, jid } = ctx;
  const quote = quotedMessage(message);
  const preloadedMedia = ctx.preloadedMedia;
  let imageSource = commandSource(message, ['image', 'gif', 'video']);
  let audioSource = null;

  if (imageSource && mediaKind(imageSource) === 'video') audioSource = imageSource;
  else if (quote && mediaKind(quote) === 'audio') audioSource = quote;
  else if (quote && mediaKind(quote) === 'video') {
    imageSource = quote;
    audioSource = quote;
  }

  if (!preloadedMedia && !imageSource) throw new Error(`Anexe/responda a um vídeo curto com áudio, ou anexe uma imagem e responda a um áudio.`);
  if (!preloadedMedia && mediaKind(imageSource) !== 'video' && !audioSource) {
    throw new Error(`Para imagem + áudio, anexe a imagem e responda a um áudio com ${config.prefix}figaudio.`);
  }

  const jobDir = await createJobDir();
  try {
    const visual = preloadedMedia?.visual || await downloadToFile(sock, imageSource, jobDir);
    let audioInput = preloadedMedia?.audio || null;
    if (!preloadedMedia && audioSource) {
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
    const { pack, author } = splitPackArgs(args);
    const sticker = await stickerBytesWithMetadata(webpPath, jobDir, { animated: true, pack, author });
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
  s,
  figfull,
  figtexto,
  attp,
  toimg,
  togif,
  roubar,
  brat,
  bratanimado,
  bratbranco: makeBratColorCommand('bratbranco'),
  bratrosa: makeBratColorCommand('bratrosa'),
  bratpreto: makeBratColorCommand('bratpreto'),
  bratvinho: makeBratColorCommand('bratvinho'),
  bratazul: makeBratColorCommand('bratazul'),
  sfundo,
  redonda,
  emojimix,
  qc,
  pacote,
  addpacote,
  limparpacote,
  wasted: (ctx) => imageEffectCommand(ctx, 'wasted'),
  preso: (ctx) => imageEffectCommand(ctx, 'prison'),
  rip: (ctx) => imageEffectCommand(ctx, 'rip'),
  procurado: (ctx) => imageEffectCommand(ctx, 'wanted'),
  desfoque: (ctx) => imageEffectCommand(ctx, 'blur'),
  pixel: (ctx) => imageEffectCommand(ctx, 'pixel'),
  inverter: (ctx) => imageEffectCommand(ctx, 'invert'),
  cinza: (ctx) => imageEffectCommand(ctx, 'gray'),
  sepia: (ctx) => imageEffectCommand(ctx, 'sepia'),
  espelho: (ctx) => imageEffectCommand(ctx, 'mirror'),
  triste: (ctx) => imageEffectCommand(ctx, 'sad'),
  brilho: (ctx) => imageEffectCommand(ctx, 'bright'),
  contraste: (ctx) => imageEffectCommand(ctx, 'contrast'),
  figaudio,
};
