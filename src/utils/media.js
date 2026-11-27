import { createWriteStream } from 'node:fs';
import { rename, rm, stat } from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import ffmpeg from 'fluent-ffmpeg';
import sharp from 'sharp';
import WebP from 'node-webpmux';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { config } from '../config/env.js';
import { silentLogger } from './logger.js';
import { getMessageType, mediaKind, mimetypeOf, normalizedContent } from './message.js';

if (config.ffmpegPath) ffmpeg.setFfmpegPath(config.ffmpegPath);
if (config.ffprobePath) ffmpeg.setFfprobePath(config.ffprobePath);

const extensions = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/3gpp': '.3gp', 'video/quicktime': '.mov',
  'audio/ogg': '.ogg', 'audio/opus': '.opus', 'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a', 'audio/aac': '.aac', 'audio/wav': '.wav',
};

export function extensionFor(message) {
  const mime = mimetypeOf(message).split(';')[0].toLowerCase();
  if (extensions[mime]) return extensions[mime];
  const kind = mediaKind(message);
  if (kind === 'video' || kind === 'gif') return '.mp4';
  if (kind === 'audio') return '.ogg';
  if (kind === 'sticker') return '.webp';
  return '.bin';
}

export async function downloadToFile(sock, message, directory) {
  const content = normalizedContent(message);
  const type = getMessageType(content);
  const hintedBytes = Number(content[type]?.fileLength || 0);
  if (Number.isFinite(hintedBytes) && hintedBytes > config.maxMediaBytes) {
    throw new Error(`A mídia excede o limite de ${Math.floor(config.maxMediaBytes / 1024 / 1024)} MB.`);
  }
  const path = join(directory, `${randomUUID()}${extensionFor(message)}`);
  let downloadedBytes = 0;
  const sizeLimitMessage = `A mídia excede o limite de ${Math.floor(config.maxMediaBytes / 1024 / 1024)} MB.`;
  const sizeLimiter = new Transform({
    transform(chunk, _encoding, callback) {
      downloadedBytes += chunk.length;
      if (downloadedBytes > config.maxMediaBytes) callback(new Error(sizeLimitMessage));
      else callback(null, chunk);
    },
  });

  try {
    const mediaStream = await downloadMediaMessage(
      message,
      'stream',
      {},
      { logger: silentLogger, reuploadRequest: (msg) => sock.updateMediaMessage(msg) },
    );
    await pipeline(mediaStream, sizeLimiter, createWriteStream(path, { flags: 'wx' }));
  } catch (error) {
    await rm(path, { force: true }).catch(() => {});
    if (error?.message === sizeLimitMessage) throw error;
    throw new Error(`Não consegui baixar a mídia: ${error?.message || String(error)}`);
  }

  if (downloadedBytes === 0) {
    await rm(path, { force: true });
    throw new Error('Não consegui baixar a mídia da mensagem.');
  }
  return { path, kind: mediaKind(message), mimetype: mimetypeOf(message) };
}

export function runFfmpeg(inputPath, outputPath, { inputOptions = [], outputOptions = [], format, timeoutMs = config.processTimeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let killedByTimeout = false;
    const command = ffmpeg(inputPath)
      .inputOptions([...inputOptions, '-threads 1'])
      .outputOptions([...outputOptions, '-threads 1', '-filter_threads 1'])
      .output(outputPath);
    if (format) command.format(format);
    const timer = setTimeout(() => {
      killedByTimeout = true;
      command.kill('SIGKILL');
    }, timeoutMs);
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(outputPath);
    };
    command.once('end', () => finish());
    command.once('error', (error) => {
      const message = killedByTimeout
        ? `FFmpeg excedeu o limite de ${Math.ceil(timeoutMs / 1000)}s; tente uma mídia mais curta ou menor.`
        : /SIGKILL/i.test(error.message)
          ? 'FFmpeg foi encerrado à força (SIGKILL), provavelmente pelo limite de memória do servidor. Tente um vídeo menor e de menor resolução.'
          : `FFmpeg falhou: ${error.message}`;
      finish(new Error(message));
    });
    command.run();
  });
}

export function probeMedia(path) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(path, (error, data) => {
      if (error) reject(new Error(`Não consegui ler a mídia: ${error.message}`));
      else resolve(data);
    });
  });
}

async function encodeAnimatedWebp(inputPath, outputPath, {
  inputOptions = [],
  durationSeconds,
  fit,
  maxBytes = null,
} = {}) {
  const qualities = maxBytes ? [48, 38, 28] : [68];
  for (const quality of qualities) {
    const candidate = maxBytes ? `${outputPath}.${quality}.candidate.webp` : outputPath;
    await runFfmpeg(inputPath, candidate, {
      inputOptions,
      outputOptions: [
        `-t ${durationSeconds}`,
        ...(fit ? [`-vf fps=10,${fit},format=yuva420p`] : []),
        '-an', '-loop 0', '-c:v libwebp_anim', '-lossless 0', `-q:v ${quality}`,
        '-compression_level 3', '-vsync 0',
      ],
      format: 'webp',
    });
    if (!maxBytes || (await stat(candidate)).size <= maxBytes) {
      if (candidate !== outputPath) await rename(candidate, outputPath);
      return;
    }
    await rm(candidate, { force: true });
  }
  throw new Error(`Não consegui comprimir a figurinha animada para menos de ${Math.ceil(maxBytes / 1024)} KB.`);
}

export async function makeSticker(inputPath, outputPath, {
  full = false,
  animated = false,
  maxDurationSeconds = config.maxStickerSeconds,
  maxBytes = null,
  truncateDuration = false,
} = {}) {
  if (animated) {
    const probe = await probeMedia(inputPath);
    const duration = Number(probe.format?.duration || 0);
    if (!truncateDuration && duration > maxDurationSeconds + 0.5) {
      throw new Error(`O vídeo/GIF tem ${duration.toFixed(1)}s; o limite é ${maxDurationSeconds}s.`);
    }
    const fit = full
      ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512'
      : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
    await encodeAnimatedWebp(inputPath, outputPath, {
      durationSeconds: maxDurationSeconds,
      fit,
      maxBytes,
    });
    return;
  }

  const resize = full
    ? { fit: 'cover', position: 'centre' }
    : { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } };
  const maxStaticBytes = maxBytes || 96 * 1024;
  for (const quality of [88, 80, 72, 64, 56, 48, 40, 32, 24]) {
    await sharp(inputPath, { animated: false })
      .rotate()
      .resize(512, 512, resize)
      .webp({ quality, effort: 6, alphaQuality: 100 })
      .toFile(outputPath);
    if ((await stat(outputPath)).size <= maxStaticBytes) return;
  }
  throw new Error('A imagem é complexa demais para caber no limite de figurinha estática (100 KB).');
}

export async function makeStillAnimatedSticker(inputPath, outputPath, durationSeconds, { full = false } = {}) {
  const fit = full
    ? 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512'
    : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
  await encodeAnimatedWebp(inputPath, outputPath, {
    inputOptions: ['-loop 1'],
    durationSeconds: Math.max(1, Math.min(10, durationSeconds)),
    fit,
    maxBytes: 500 * 1024,
  });
}

function escapeXml(text) {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
}

function wrapText(text, maxChars = 18) {
  const words = text.trim().split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const parts = word.length > maxChars
      ? word.match(new RegExp(`.{1,${maxChars}}`, 'gu')) || [word]
      : [word];
    for (const part of parts) {
      if (line && `${line} ${part}`.length > maxChars) {
        lines.push(line);
        line = part;
      } else {
        line = line ? `${line} ${part}` : part;
      }
    }
  }
  if (line) lines.push(line);
  if (lines.length > 8) throw new Error('Use um texto com no máximo 8 linhas (cerca de 140 caracteres).');
  return lines;
}

export async function renderTextPng(text, outputPath, colorHue = 0) {
  if (!text.trim()) throw new Error('Informe o texto depois do comando.');
  if (text.length > 140) throw new Error('O texto pode ter no máximo 140 caracteres.');
  const lines = wrapText(text.replace(/\r/g, '').split('\n').join(' '));
  const fontSize = Math.max(32, Math.min(58, Math.floor(500 / Math.max(...lines.map((line) => line.length * 0.62)))));
  const lineHeight = fontSize * 1.18;
  const startY = 256 - ((lines.length - 1) * lineHeight) / 2;
  const stops = [0, 0.25, 0.5, 0.75, 1].map((offset, index) => {
    const hue = (colorHue + index * 72) % 360;
    return `<stop offset="${offset}" stop-color="hsl(${hue}, 100%, 62%)"/>`;
  }).join('');
  const labels = lines.map((line, index) => {
    const y = startY + index * lineHeight;
    return `<text x="256" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="900" fill="url(#rainbow)" stroke="#171717" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${escapeXml(line)}</text>`;
  }).join('');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><linearGradient id="rainbow" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#000" flood-opacity=".45"/></filter></defs><g filter="url(#shadow)">${labels}</g></svg>`);
  await sharp(svg).png().toFile(outputPath);
}

function textSvg(text, { background = 'transparent', foreground = '#111111', fontSize = 64, stroke = null } = {}) {
  const lines = wrapText(text.replace(/\r/g, '').split('\n').join(' '), 15);
  const size = Math.max(30, Math.min(fontSize, Math.floor(410 / Math.max(...lines.map((line) => line.length * 0.62)))));
  const lineHeight = size * 1.08;
  const startY = 256 - ((lines.length - 1) * lineHeight) / 2;
  const labels = lines.map((line, index) => {
    const strokeAttrs = stroke ? `stroke="${stroke}" stroke-width="5" stroke-linejoin="round" paint-order="stroke"` : '';
    return `<text x="256" y="${startY + index * lineHeight}" text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif" font-size="${size}" font-weight="900" fill="${foreground}" ${strokeAttrs}>${escapeXml(line)}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="24" fill="${background}"/>${labels}</svg>`;
}

export async function makeBratSticker(text, outputPath, { background = '#b8f542', foreground = '#111111', animated = false } = {}) {
  if (!text.trim()) throw new Error('Escreva um texto depois do comando.');
  if (text.length > 120) throw new Error('O texto pode ter no máximo 120 caracteres.');
  if (!animated) {
    await sharp(Buffer.from(textSvg(text, { background, foreground, fontSize: 82 })))
      .webp({ quality: 88, effort: 6, alphaQuality: 100 }).toFile(outputPath);
    return outputPath;
  }

  const directory = join(outputPath, '..');
  for (let frame = 0; frame < 8; frame += 1) {
    const frameText = frame % 2 === 0 ? text : text.toUpperCase();
    await sharp(Buffer.from(textSvg(frameText, { background, foreground, fontSize: frame % 2 ? 72 : 82 })))
      .png().toFile(join(directory, `brat-${String(frame).padStart(2, '0')}.png`));
  }
  await runFfmpeg(join(directory, 'brat-%02d.png'), outputPath, {
    inputOptions: ['-framerate 6'],
    outputOptions: ['-loop 0', '-c:v libwebp_anim', '-lossless 0', '-q:v 72', '-compression_level 3', '-vsync 0'],
    format: 'webp',
  });
  return outputPath;
}

export async function makeImageEffectSticker(inputPath, outputPath, effect) {
  const svgOverlay = (label, color, { bars = false, border = false } = {}) => Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${bars ? '<g fill="#111" opacity=".85"><rect x="100" width="24" height="512"/><rect x="200" width="24" height="512"/><rect x="300" width="24" height="512"/><rect x="400" width="24" height="512"/></g>' : ''}${border ? '<rect x="14" y="14" width="484" height="484" fill="none" stroke="#6b3d1f" stroke-width="24"/>' : ''}${label ? `<text x="256" y="438" text-anchor="middle" font-family="Arial,sans-serif" font-size="62" font-weight="900" fill="${color}" stroke="#111" stroke-width="5" paint-order="stroke">${escapeXml(label)}</text>` : ''}</svg>`,
  );

  if (effect === 'pixel') {
    const pixelated = await sharp(inputPath, { animated: false }).rotate().resize(36, 36, { fit: 'cover' }).png().toBuffer();
    await sharp(pixelated).resize(512, 512, { kernel: 'nearest' }).webp({ quality: 86, effort: 6 }).toFile(outputPath);
    return outputPath;
  }

  let image = sharp(inputPath, { animated: false }).rotate();
  switch (effect) {
    case 'blur': image = image.blur(12); break;
    case 'invert': image = image.negate({ alpha: false }); break;
    case 'gray': image = image.grayscale(); break;
    case 'sepia': image = image.grayscale().tint('#c59a61'); break;
    case 'mirror': image = image.flop(); break;
    case 'sad': image = image.modulate({ hue: 215, saturation: 0.72, brightness: 0.82 }); break;
    case 'bright': image = image.modulate({ brightness: 1.3 }); break;
    case 'contrast': image = image.linear(1.35, -28); break;
    case 'wasted': image = image.grayscale().modulate({ brightness: 0.68 }); break;
    case 'rip': image = image.grayscale().modulate({ brightness: 0.62 }); break;
    case 'wanted': image = image.grayscale().tint('#cfaa70'); break;
    case 'prison': break;
    default: throw new Error('Efeito de imagem desconhecido.');
  }

  image = image.resize(512, 512, { fit: 'cover', position: 'centre' });
  const overlays = {
    wasted: svgOverlay('WASTED', '#ef2424'),
    rip: svgOverlay('R.I.P.', '#ffffff'),
    wanted: svgOverlay('PROCURADO', '#6b3d1f', { border: true }),
    prison: svgOverlay('', '#ffffff', { bars: true }),
  };
  if (overlays[effect]) image = image.composite([{ input: overlays[effect] }]);
  await image.webp({ quality: 86, effort: 6, alphaQuality: 100 }).toFile(outputPath);
  return outputPath;
}

export async function makeRoundSticker(inputPath, outputPath) {
  const mask = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><circle cx="256" cy="256" r="252" fill="#fff"/></svg>');
  await sharp(inputPath, { animated: false }).rotate().resize(512, 512, { fit: 'cover' })
    .composite([{ input: mask, blend: 'dest-in' }])
    .webp({ quality: 88, effort: 6, alphaQuality: 100 }).toFile(outputPath);
  return outputPath;
}

export async function makeEmojiMixSticker(firstEmoji, secondEmoji, outputPath) {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><clipPath id="left"><path d="M0 0h512v512H0z"/></clipPath><clipPath id="right"><path d="M512 0H0v512h512z"/></clipPath><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#fff1c9"/><stop offset="1" stop-color="#dceeff"/></linearGradient></defs><rect x="16" y="16" width="480" height="480" rx="120" fill="url(#bg)"/><path d="M256 60v392" stroke="#ffffff" stroke-width="12"/><text x="150" y="296" text-anchor="middle" font-size="150" font-family="Noto Color Emoji, Segoe UI Emoji, Apple Color Emoji, sans-serif">${escapeXml(firstEmoji)}</text><text x="362" y="296" text-anchor="middle" font-size="150" font-family="Noto Color Emoji, Segoe UI Emoji, Apple Color Emoji, sans-serif">${escapeXml(secondEmoji)}</text><text x="256" y="390" text-anchor="middle" font-size="44" font-family="Arial,sans-serif" fill="#555">EMOJI MIX</text></svg>`);
  await sharp(svg).webp({ quality: 90, effort: 6, alphaQuality: 100 }).toFile(outputPath);
  return outputPath;
}

export async function makeQuoteSticker(name, quote, outputPath) {
  if (!quote.trim()) throw new Error('Responda uma mensagem de texto para usar !qc.');
  if (quote.length > 240) throw new Error('A mensagem precisa ter até 240 caracteres para virar figurinha.');
  const lines = wrapText(quote.trim(), 25);
  const fontSize = Math.max(24, Math.min(36, Math.floor(360 / Math.max(...lines.map((line) => line.length * 0.6)))));
  const lineHeight = fontSize * 1.2;
  const textY = Math.max(218, 254 - ((lines.length - 1) * lineHeight) / 2);
  const labels = lines.map((line, index) => `<text x="86" y="${textY + index * lineHeight}" font-family="Arial,sans-serif" font-size="${fontSize}" fill="#161616">${escapeXml(line)}</text>`).join('');
  const safeName = escapeXml(name.slice(0, 32) || 'WhatsApp');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="40" fill="#ece5dd"/><rect x="34" y="50" width="444" height="44" rx="18" fill="#075e54"/><circle cx="66" cy="72" r="12" fill="#bce5d9"/><text x="94" y="79" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#fff">${safeName}</text><rect x="58" y="132" width="396" height="270" rx="28" fill="#ffffff"/><path d="M58 180l-16 18 16 12" fill="#fff"/>${labels}<text x="402" y="374" font-family="Arial,sans-serif" font-size="18" fill="#888">10:00</text></svg>`);
  await sharp(svg).webp({ quality: 88, effort: 6 }).toFile(outputPath);
  return outputPath;
}

export async function stickerToGif(inputPath, outputPath) {
  await runFfmpeg(inputPath, outputPath, {
    outputOptions: ['-vf fps=12,scale=512:512:flags=lanczos', '-loop 0', '-an'],
    format: 'gif',
  });
  return outputPath;
}

export async function makeTextSticker(text, directory, animated = false) {
  const outputPath = join(directory, 'text-sticker.webp');
  if (!animated) {
    const pngPath = join(directory, 'text.png');
    await renderTextPng(text, pngPath);
    await sharp(pngPath).webp({ quality: 90, effort: 6, alphaQuality: 100 }).toFile(outputPath);
    return outputPath;
  }
  for (let frame = 0; frame < 8; frame += 1) {
    await renderTextPng(text, join(directory, `frame-${String(frame).padStart(2, '0')}.png`), frame * 45);
  }
  await runFfmpeg(join(directory, 'frame-%02d.png'), outputPath, {
    inputOptions: ['-framerate 8'],
    outputOptions: ['-loop 0', '-c:v libwebp_anim', '-lossless 0', '-q:v 68', '-compression_level 3', '-vsync 0'],
    format: 'webp',
  });
  return outputPath;
}

function makeExifBuffer(packName, author) {
  const header = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': randomUUID(),
    'sticker-pack-name': packName.slice(0, 128),
    'sticker-pack-publisher': author.slice(0, 128),
    emojis: [],
  }));
  header.writeUIntLE(json.length, 14, 4);
  return Buffer.concat([header, json]);
}

export async function setStickerMetadata(inputPath, outputPath, packName, author) {
  const image = new WebP.Image();
  await image.load(inputPath);
  await image.save(outputPath, { exif: makeExifBuffer(packName, author) });
}

export async function stickerIsAnimated(path) {
  try {
    const image = new WebP.Image();
    await image.load(path);
    return Boolean(image.hasAnim);
  } catch {
    return false;
  }
}

export async function stickerToPng(inputPath, outputPath) {
  await sharp(inputPath, { animated: false }).png().toFile(outputPath);
}

export async function stickerToMp4(inputPath, outputPath) {
  const probe = await probeMedia(inputPath);
  const duration = Number(probe.format?.duration || 0);
  const safeDuration = Math.min(Math.max(duration, 1), 30);
  await runFfmpeg(inputPath, outputPath, {
    outputOptions: [
      `-t ${safeDuration}`,
      '-an', '-movflags +faststart', '-vf fps=24,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black',
      '-c:v libx264', '-pix_fmt yuv420p', '-preset veryfast', '-crf 24',
    ],
    format: 'mp4',
  });
}

export async function audioToOgg(inputPath, outputPath, filter = null, durationSeconds = null, {
  bitrate = '48k',
  application = 'voip',
  fade = false,
} = {}) {
  const filters = [filter].filter(Boolean);
  if (fade && durationSeconds) {
    const fadeOutStart = Math.max(0, durationSeconds - 0.12).toFixed(3);
    filters.push(`afade=t=in:d=0.02,afade=t=out:st=${fadeOutStart}:d=0.12`);
  }

  const opts = [
    ...(durationSeconds ? [`-t ${Math.min(10, durationSeconds)}`] : []),
    '-map 0:a:0', '-vn', '-sn', '-dn', '-ac 1', '-ar 48000',
    ...(filters.length ? [`-af ${filters.join(',')}`] : []),
    '-c:a libopus', `-b:a ${bitrate}`, `-application ${application}`,
    '-map_metadata -1',
  ];
  await runFfmpeg(inputPath, outputPath, { outputOptions: opts, format: 'ogg' });
}

export async function audioToMp3(inputPath, outputPath) {
  await runFfmpeg(inputPath, outputPath, {
    outputOptions: ['-vn', '-c:a libmp3lame', '-q:a 3'],
    format: 'mp3',
  });
}

export async function audioDurationSeconds(path) {
  const info = await probeMedia(path);
  return Number(info.format?.duration || 0);
}

