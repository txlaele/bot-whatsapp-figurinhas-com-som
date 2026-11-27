import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config/env.js';
import { createJobDir, removeJobDir } from '../utils/temp.js';
import {
  audioDurationSeconds,
  audioToMp3,
  audioToOgg,
  downloadToFile,
  probeMedia,
} from '../utils/media.js';
import { commandSource } from '../utils/message.js';

const filters = {
  bass: 'equalizer=f=90:t=q:w=1:g=12,alimiter=limit=0.95',
  estourado: 'volume=1.8,acrusher=bits=8:mix=0.35,alimiter=limit=0.95',
  esquilo: 'asetrate=48000*1.55,aresample=48000,atempo=0.645161',
};

async function audioJob(ctx, mode, args = '') {
  const source = commandSource(ctx.message, ['video', 'gif', 'audio']);
  if (!source) throw new Error(`Anexe ou responda a um vídeo/áudio com ${config.prefix}${mode}.`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    const details = await probeMedia(input.path);
    const duration = Number(details.format?.duration || 0);
    if (duration > config.maxAudioSeconds) throw new Error(`O áudio tem ${duration.toFixed(0)}s; o limite é ${config.maxAudioSeconds}s.`);

    if (mode === 'tomp3' && args.trim().toLowerCase() !== 'ptt') {
      const output = join(jobDir, 'audio.mp3');
      await audioToMp3(input.path, output);
      await ctx.sock.sendMessage(ctx.jid, {
        audio: await readFile(output),
        mimetype: 'audio/mpeg',
        ptt: false,
        fileName: 'audio.mp3',
      });
      return;
    }

    const filter = mode === 'tomp3' ? null : filters[mode];
    const output = join(jobDir, 'audio.ogg');
    await audioToOgg(input.path, output, filter);
    await ctx.sock.sendMessage(ctx.jid, {
      audio: await readFile(output),
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true,
    });
  } finally {
    await removeJobDir(jobDir);
  }
}

export const audioCommands = {
  tomp3: (ctx, args) => audioJob(ctx, 'tomp3', args),
  bass: (ctx) => audioJob(ctx, 'bass'),
  estourado: (ctx) => audioJob(ctx, 'estourado'),
  esquilo: (ctx) => audioJob(ctx, 'esquilo'),
};
