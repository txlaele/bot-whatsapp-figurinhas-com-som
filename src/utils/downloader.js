import { spawn } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { config } from '../config/env.js';
import { validatePublicUrl } from './http.js';

const MEDIA_EXTENSIONS = new Set(['.mp4', '.mkv', '.webm', '.mov', '.m4v', '.mp3', '.m4a', '.ogg', '.opus', '.jpg', '.jpeg', '.png', '.webp', '.gif']);

function runYtDlp(args, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(process.env.YTDLP_PATH || 'yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      reject(new Error(`Não consegui iniciar yt-dlp: ${error.message}`));
      return;
    }

    let stdout = '';
    let stderr = '';
    let finished = false;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error('O download demorou demais. Tente um link menor ou novamente mais tarde.'));
    }, timeoutMs);
    timer.unref?.();

    const finish = (error, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };

    child.stdout.on('data', (chunk) => { if (stdout.length < 200_000) stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { if (stderr.length < 12_000) stderr += chunk.toString(); });
    child.once('error', (error) => {
      finish(new Error(/ENOENT/.test(error.code || '')
        ? 'yt-dlp não está instalado no servidor.'
        : `Falha ao iniciar yt-dlp: ${error.message}`));
    });
    child.once('close', (code) => {
      if (code === 0) finish(null, { stdout, stderr });
      else finish(new Error(`yt-dlp não conseguiu baixar esse conteúdo. ${stderr.trim().slice(-900) || `Código ${code}.`}`));
    });
  });
}

function commonArgs() {
  const maxMb = Math.floor(config.maxMediaBytes / (1024 * 1024));
  return ['--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '15', '--retries', '1', '--max-filesize', `${maxMb}M`];
}

export async function downloadFromUrl(url, directory, mode = 'video') {
  const outputTemplate = join(directory, 'download.%(ext)s');
  const args = [...commonArgs()];
  if (mode === 'audio') {
    args.push('--format', 'bestaudio/best', '--extract-audio', '--audio-format', 'mp3', '--audio-quality', '5');
  } else {
    args.push('--format', 'best[height<=720]/best', '--recode-video', 'mp4');
  }
  args.push('--output', outputTemplate, '--', String(url));
  await runYtDlp(args);
  const files = (await readdir(directory))
    .filter((name) => name.startsWith('download.') && MEDIA_EXTENSIONS.has(name.slice(name.lastIndexOf('.')).toLowerCase()))
    .map((name) => join(directory, name));
  if (!files.length) throw new Error('O link não trouxe um vídeo, áudio ou imagem compatível.');
  const path = files[0];
  const size = (await stat(path)).size;
  if (!size) throw new Error('O arquivo baixado veio vazio.');
  if (size > config.maxMediaBytes) throw new Error(`O arquivo baixado passa do limite de ${Math.floor(config.maxMediaBytes / 1024 / 1024)} MB.`);
  return { path, filename: basename(path), size };
}

export async function searchYoutube(query, limit = 5) {
  const safeLimit = Math.max(1, Math.min(10, limit));
  const { stdout } = await runYtDlp([
    '--flat-playlist', '--dump-single-json', '--no-warnings', '--no-download',
    '--playlist-end', String(safeLimit), '--default-search', `ytsearch${safeLimit}`, '--', query,
  ], 45_000);
  let result;
  try { result = JSON.parse(stdout); } catch { throw new Error('Não consegui interpretar os resultados do YouTube.'); }
  const entries = result.entries || [result];
  return entries.filter((item) => item.id && item.title).slice(0, safeLimit).map((item) => ({
    title: item.title,
    url: item.url?.startsWith('http') ? item.url : `https://www.youtube.com/watch?v=${item.id}`,
    duration: Number(item.duration || 0),
    uploader: item.uploader || item.channel || '',
  }));
}

export async function downloadYoutube(query, directory, mode = 'audio') {
  const search = query.startsWith('http://') || query.startsWith('https://') ? validatePublicUrl(query).href : `ytsearch1:${query}`;
  const outputTemplate = join(directory, 'download.%(ext)s');
  const args = [...commonArgs()];
  if (mode === 'audio') args.push('--format', 'bestaudio/best', '--extract-audio', '--audio-format', 'mp3', '--audio-quality', '5');
  else args.push('--format', 'best[height<=720]/best', '--recode-video', 'mp4');
  args.push('--output', outputTemplate, '--', search);
  await runYtDlp(args, 180_000);
  const files = (await readdir(directory))
    .filter((name) => name.startsWith('download.') && MEDIA_EXTENSIONS.has(name.slice(name.lastIndexOf('.')).toLowerCase()))
    .map((name) => join(directory, name));
  if (!files.length) throw new Error('O YouTube não forneceu um arquivo compatível.');
  const path = files[0];
  const size = (await stat(path)).size;
  if (!size || size > config.maxMediaBytes) throw new Error('O arquivo baixado veio vazio ou excede o limite do bot.');
  return { path, filename: basename(path), size };
}
