import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from '../config/env.js';
import { createJobDir, removeJobDir } from '../utils/temp.js';
import { audioToMp3, audioToOgg, downloadToFile, probeMedia } from '../utils/media.js';
import { downloadFromUrl, downloadYoutube, searchYoutube } from '../utils/downloader.js';
import { fetchJson, validatePublicUrl } from '../utils/http.js';
import { commandSource, jidDigits, normalizedContent, quotedMessage, textFromMessage } from '../utils/message.js';

const BRT_OFFSET_HOURS = 3;
const formatDate = (value) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
const durationText = (seconds) => {
  if (!seconds) return 'duração não informada';
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};

function cleanName(value = '') { return value.replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 32) || 'usuário'; }

async function sendDownloaded(ctx, result, mode) {
  const extension = result.filename.slice(result.filename.lastIndexOf('.')).toLowerCase();
  const bytes = await readFile(result.path);
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(extension)) {
    await ctx.sock.sendMessage(ctx.jid, { image: bytes, caption: 'Download concluído.' });
  } else if (['.mp3', '.m4a', '.ogg', '.opus'].includes(extension)) {
    await ctx.sock.sendMessage(ctx.jid, { audio: bytes, mimetype: extension === '.mp3' ? 'audio/mpeg' : 'audio/ogg; codecs=opus', ptt: false, fileName: result.filename });
  } else {
    await ctx.sock.sendMessage(ctx.jid, { video: bytes, mimetype: 'video/mp4', caption: `Download concluído${mode === 'audio' ? '' : '.'}` });
  }
}

async function downloadCommand(ctx, mode = 'video') {
  const link = ctx.args.trim();
  if (!link) throw new Error(`Envie um link público compatível depois do comando. Ex.: ${config.prefix}baixar https://...`);
  const url = validatePublicUrl(link);
  const jobDir = await createJobDir();
  try {
    const result = await downloadFromUrl(url.href, jobDir, mode);
    await sendDownloaded(ctx, result, mode);
  } finally { await removeJobDir(jobDir); }
}

async function youtubeCommand(ctx, mode) {
  const query = ctx.args.trim();
  if (!query) throw new Error(`Informe um nome ou link. Ex.: ${config.prefix}${mode === 'audio' ? 'play' : 'playvideo'} artista música`);
  const jobDir = await createJobDir();
  try {
    const result = await downloadYoutube(query, jobDir, mode);
    await sendDownloaded(ctx, result, mode);
  } finally { await removeJobDir(jobDir); }
}

async function youtubeSearch(ctx) {
  const query = ctx.args.trim();
  if (!query) throw new Error(`Informe o que deseja pesquisar. Ex.: ${config.prefix}ytsearch música brasileira.`);
  const results = await searchYoutube(query, 5);
  if (!results.length) throw new Error('Não encontrei resultados para essa pesquisa.');
  await ctx.sock.sendMessage(ctx.jid, { text: `🔎 *YouTube: ${query}*\n\n${results.map((item, index) => `${index + 1}. *${item.title}*${item.uploader ? ` — ${item.uploader}` : ''}\n${durationText(item.duration)} · ${item.url}`).join('\n\n')}` });
}

function safeCalculation(expression) {
  const normalized = expression.replace(/,/g, '.').replace(/×/g, '*').replace(/÷/g, '/').replace(/\^/g, '**');
  if (!normalized || normalized.length > 100 || !/^[\d\s.+*/()%*-]+$/.test(normalized)) {
    throw new Error('Use apenas números e operações +, -, *, /, %, ^ e parênteses.');
  }
  if (/\*\*\s*\d{4,}/.test(normalized)) throw new Error('O expoente é grande demais.');
  let result;
  try { result = Function(`"use strict"; return (${normalized});`)(); } catch { throw new Error('A conta está incompleta ou inválida.'); }
  if (typeof result !== 'number' || !Number.isFinite(result) || Math.abs(result) > 1e100) throw new Error('O resultado não é um número finito.');
  return Number(result.toPrecision(12));
}

function zodiacSign(month, day) {
  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return 'áries';
  if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return 'touro';
  if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return 'gêmeos';
  if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return 'câncer';
  if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return 'leão';
  if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return 'virgem';
  if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return 'libra';
  if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) return 'escorpião';
  if ((month === 11 && day >= 22) || (month === 12 && day <= 21)) return 'sagitário';
  if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return 'capricórnio';
  return 'aquário';
}

function parseBirthDate(value) {
  const match = value.trim().match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (!match) throw new Error(`Use o formato DD/MM. Ex.: ${config.prefix}niver 25/12`);
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = match[3] ? Number(match[3]) : null;
  if (month < 1 || month > 12 || day < 1 || day > 31 || (year && (year < 1900 || year > new Date().getFullYear()))) throw new Error('A data informada não é válida.');
  const date = new Date(Date.UTC(2024, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error('A data informada não existe.');
  return { day, month, year };
}

function parseReminderTime(value) {
  const text = value.trim().toLowerCase();
  const relative = text.match(/^(\d{1,4})\s*(min|minuto|minutos|m|h|hora|horas|d|dia|dias)$/);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2];
    const factor = unit.startsWith('h') ? 3_600_000 : unit.startsWith('d') ? 86_400_000 : 60_000;
    if (amount <= 0 || amount > 365) throw new Error('O intervalo precisa ficar entre 1 minuto e 365 dias.');
    return Date.now() + amount * factor;
  }

  const time = text.match(/(?:(amanhã|amanha)\s+)?(?:(\d{1,2}):(\d{2})|(\d{1,2})\s*h(?:\s*(\d{2}))?)/);
  const date = text.match(/^(\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,2})(?::(\d{2})|h(?:\s*(\d{2}))?))?$/);
  const now = new Date(Date.now() - BRT_OFFSET_HOURS * 3_600_000);
  const nowLocal = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours(), now.getUTCMinutes()));
  let year = nowLocal.getUTCFullYear();
  let month = nowLocal.getUTCMonth();
  let day = nowLocal.getUTCDate();
  let hour = 9;
  let minute = 0;
  if (date) {
    day = Number(date[1]); month = Number(date[2]) - 1;
    hour = Number(date[3] || 9); minute = Number(date[4] || date[5] || 0);
    if (month < 0 || month > 11 || day < 1 || day > 31) throw new Error('Data do lembrete inválida.');
    if (hour > 23 || minute > 59) throw new Error('Horário inválido.');
    const candidate = new Date(Date.UTC(year, month, day, hour, minute + BRT_OFFSET_HOURS * 60));
    if (candidate.getTime() < Date.now()) year += 1;
    const calendarDate = new Date(Date.UTC(year, month, day));
    if (calendarDate.getUTCMonth() !== month || calendarDate.getUTCDate() !== day) throw new Error('A data do lembrete não existe nesse ano.');
  } else if (time) {
    if (time[1]) day += 1;
    hour = Number(time[2] || time[4] || 9);
    minute = Number(time[3] || time[5] || 0);
    if (hour > 23 || minute > 59) throw new Error('Horário inválido.');
    const candidate = new Date(Date.UTC(year, month, day, hour + BRT_OFFSET_HOURS, minute));
    if (candidate.getTime() <= Date.now()) day += 1;
  } else throw new Error(`Use ${config.prefix}lembrete 30min texto, ${config.prefix}lembrete 18:30 texto ou ${config.prefix}lembrete amanhã 9h texto.`);
  const due = Date.UTC(year, month, day, hour + BRT_OFFSET_HOURS, minute);
  if (due < Date.now() + 60_000) throw new Error('O lembrete precisa ser para pelo menos 1 minuto no futuro.');
  if (due > Date.now() + 365 * 86_400_000) throw new Error('O lembrete não pode passar de 365 dias.');
  return due;
}

function displayCurrency(amount, currency) {
  try { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(amount); }
  catch { return `${amount} ${currency}`; }
}

async function convertCurrency(ctx) {
  const parts = ctx.args.trim().toUpperCase().split(/\s+/);
  if (parts.length !== 3 || !Number.isFinite(Number(parts[0])) || Number(parts[0]) <= 0) {
    throw new Error(`Use ${config.prefix}converter 100 USD BRL.`);
  }
  const [amountRaw, from, to] = parts;
  const amount = Number(amountRaw);
  if (from === to) return ctx.sock.sendMessage(ctx.jid, { text: `${displayCurrency(amount, from)} = ${displayCurrency(amount, to)}.` });
  const result = await fetchJson(`https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`);
  const rate = Number(result.rates?.[to]);
  if (!Number.isFinite(rate)) throw new Error('Não encontrei essa moeda. Use códigos como BRL, USD, EUR ou GBP.');
  await ctx.sock.sendMessage(ctx.jid, { text: `${displayCurrency(amount, from)} = *${displayCurrency(amount * rate, to)}*\nCotação de ${result.date}; taxa ${rate}.` });
}

async function currencies(ctx) {
  const pairs = ctx.args.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (pairs.length >= 2) return convertCurrency({ ...ctx, args: `1 ${pairs[0]} ${pairs[1]}` });
  const [fiat, bitcoin] = await Promise.all([
    fetchJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL,EUR'),
    fetchJson('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=brl').catch(() => null),
  ]);
  const btc = bitcoin?.bitcoin?.brl;
  await ctx.sock.sendMessage(ctx.jid, { text: `💱 *Cotações de ${fiat.date}*\nUSD/BRL: ${fiat.rates.BRL}\nEUR/BRL: ${(fiat.rates.BRL / fiat.rates.EUR).toFixed(4)}\n${btc ? `BTC/BRL: ${displayCurrency(btc, 'BRL')}` : ''}\nUse ${config.prefix}converter 100 USD BRL para converter.` });
}

async function weather(ctx) {
  const city = ctx.args.trim();
  if (!city) throw new Error(`Informe uma cidade. Ex.: ${config.prefix}clima Recife.`);
  const place = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=pt&format=json`);
  const location = place.results?.[0];
  if (!location) throw new Error('Não encontrei essa cidade. Tente informar também o estado ou país.');
  const forecast = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&timezone=auto`);
  const current = forecast.current;
  const descriptions = { 0: 'céu limpo', 1: 'predominantemente limpo', 2: 'parcialmente nublado', 3: 'nublado', 45: 'neblina', 48: 'neblina com gelo', 51: 'garoa leve', 53: 'garoa', 55: 'garoa forte', 61: 'chuva leve', 63: 'chuva', 65: 'chuva forte', 71: 'neve leve', 73: 'neve', 75: 'neve forte', 80: 'pancadas leves', 81: 'pancadas de chuva', 82: 'pancadas fortes', 95: 'trovoada', 96: 'trovoada com granizo', 99: 'trovoada forte' };
  await ctx.sock.sendMessage(ctx.jid, { text: `🌦️ *${location.name}${location.admin1 ? `, ${location.admin1}` : ''}*\n${descriptions[current.weather_code] || 'condição atual'}\nTemperatura: ${current.temperature_2m} °C (sensação ${current.apparent_temperature} °C)\nUmidade: ${current.relative_humidity_2m}% · Vento: ${current.wind_speed_10m} km/h · Chuva: ${current.precipitation} mm` });
}

async function cep(ctx) {
  const digits = ctx.args.replace(/\D/g, '');
  if (digits.length !== 8) throw new Error(`Use ${config.prefix}cep 01001000.`);
  const data = await fetchJson(`https://brasilapi.com.br/api/cep/v2/${digits}`);
  await ctx.sock.sendMessage(ctx.jid, { text: `📍 *CEP ${data.cep}*\n${[data.street, data.neighborhood, data.city, data.state].filter(Boolean).join(' — ') || 'Endereço não encontrado.'}` });
}

async function ddd(ctx) {
  const digits = ctx.args.replace(/\D/g, '');
  if (!/^\d{2}$/.test(digits)) throw new Error(`Use ${config.prefix}ddd 81.`);
  const data = await fetchJson(`https://brasilapi.com.br/api/ddd/v1/${digits}`);
  await ctx.sock.sendMessage(ctx.jid, { text: `☎️ *DDD ${digits}*\nEstado: ${data.state}\nCidades: ${(data.cities || []).slice(0, 30).join(', ')}${data.cities?.length > 30 ? '…' : ''}` });
}

async function holidays(ctx) {
  const year = Number(ctx.args.trim() || new Date().getFullYear());
  if (!Number.isInteger(year) || year < new Date().getFullYear() || year > new Date().getFullYear() + 2) throw new Error('Informe o ano atual ou um dos próximos dois anos.');
  const items = await fetchJson(`https://brasilapi.com.br/api/feriados/v1/${year}`);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const next = items.filter((item) => item.date >= today).slice(0, 12);
  await ctx.sock.sendMessage(ctx.jid, { text: `🗓️ *Feriados nacionais ${year}*\n${next.length ? next.map((item) => `${item.date.split('-').reverse().join('/')} — ${item.name}`).join('\n') : 'Não há mais feriados nacionais neste ano.'}` });
}

async function wiki(ctx) {
  const term = ctx.args.trim();
  if (!term) throw new Error(`Informe um assunto. Ex.: ${config.prefix}wiki Recife.`);
  const data = await fetchJson(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(term.replace(/\s+/g, '_'))}`, { headers: { accept: 'application/json' } });
  const summary = data.extract || data.description;
  if (!summary) throw new Error('Não encontrei um resumo para esse assunto.');
  await ctx.sock.sendMessage(ctx.jid, { text: `📚 *${data.title || term}*\n${summary.slice(0, 2500)}\n\n${data.content_urls?.desktop?.page || ''}` });
}

async function shorten(ctx) {
  let url;
  try { url = new URL(ctx.args.trim()); } catch { throw new Error(`Use ${config.prefix}encurtar https://seusite.com/pagina.`); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('O link deve começar com http:// ou https://.');
  const response = await fetch(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(url.href)}`, { signal: AbortSignal.timeout(12_000) });
  const short = (await response.text()).trim();
  if (!response.ok || !short.startsWith('https://')) throw new Error('O serviço de encurtamento não aceitou esse link.');
  await ctx.sock.sendMessage(ctx.jid, { text: `🔗 ${short}` });
}

function nickname(text) {
  const maps = [
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', '𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ𝕒𝕓𝕔𝕕𝕖𝕗𝕘𝕙𝕚𝕛𝕜𝕝𝕞𝕟𝕠𝕡𝕢𝕣𝕤𝕥𝕦𝕧𝕨𝕩𝕪𝕫'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', 'ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ'],
  ];
  return maps.map(([, target], index) => `${index + 1}. ${[...text].map((char) => {
    const alphabet = maps[index][0];
    const position = alphabet.indexOf(char);
    return position < 0 ? char : [...target][position];
  }).join('')}`).join('\n');
}

function spawnProcess(command, args, { timeoutMs = 30_000, maxOutput = 2 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const chunks = [];
    let size = 0;
    let stderr = '';
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(Buffer.concat(chunks));
    };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('O processo demorou demais.')); }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size <= maxOutput) chunks.push(chunk);
      else { child.kill('SIGKILL'); finish(new Error('O arquivo gerado passou do limite.')); }
    });
    child.stderr.on('data', (chunk) => { if (stderr.length < 4000) stderr += chunk.toString(); });
    child.once('error', (error) => finish(/ENOENT/.test(error.code || '') ? new Error(`${command} não está instalado no servidor.`) : error));
    child.once('close', (code) => code === 0 ? finish() : finish(new Error(stderr.trim().slice(-500) || `${command} terminou com código ${code}.`)));
  });
}

async function speak(ctx) {
  const quote = quotedMessage(ctx.message);
  const text = (ctx.args.trim() || (quote && textFromMessage(quote)) || '').slice(0, 500);
  if (!text) throw new Error(`Escreva o texto ou responda a uma mensagem: ${config.prefix}falar bom dia.`);
  const jobDir = await createJobDir();
  try {
    const wavPath = join(jobDir, 'speech.wav');
    const oggPath = join(jobDir, 'speech.ogg');
    const wav = await spawnProcess(config.espeakPath, ['-v', 'pt-br', '-s', '155', '-w', wavPath, text], { timeoutMs: 30_000, maxOutput: 1 });
    void wav;
    await audioToOgg(wavPath, oggPath, null, null, { application: 'voip', bitrate: '48k' });
    await ctx.sock.sendMessage(ctx.jid, { audio: await readFile(oggPath), mimetype: 'audio/ogg; codecs=opus', ptt: true });
  } finally { await removeJobDir(jobDir); }
}

async function transcribe(ctx) {
  if (!config.openAiApiKey) throw new Error('A transcrição precisa de OPENAI_API_KEY configurada no Render.');
  const source = commandSource(ctx.message, ['audio', 'video']);
  if (!source) throw new Error(`Responda a um áudio ou vídeo com ${config.prefix}transcrever.`);
  const jobDir = await createJobDir();
  try {
    const input = await downloadToFile(ctx.sock, source, jobDir);
    const probe = await probeMedia(input.path);
    if (!probe.streams?.some((stream) => stream.codec_type === 'audio')) throw new Error('O vídeo não tem faixa de áudio.');
    let audioPath = input.path;
    if ((await readFile(audioPath)).length > 24 * 1024 * 1024 || input.kind === 'video') {
      audioPath = join(jobDir, 'transcription.mp3');
      await audioToMp3(input.path, audioPath);
    }
    const bytes = await readFile(audioPath);
    if (bytes.length > 24 * 1024 * 1024) throw new Error('O áudio ainda passa de 24 MB após a conversão. Envie um trecho menor.');
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: 'audio/mpeg' }), 'audio.mp3');
    form.append('model', config.transcriptionModel);
    form.append('language', 'pt');
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${config.openAiApiKey}` }, body: form,
      signal: AbortSignal.timeout(90_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || `API de transcrição respondeu HTTP ${response.status}.`);
    if (!data.text) throw new Error('Não encontrei fala nesse áudio.');
    await ctx.sock.sendMessage(ctx.jid, { text: `📝 *Transcrição*\n${data.text.slice(0, 5000)}` });
  } finally { await removeJobDir(jobDir); }
}

function birthdayText(item) {
  return `${String(item.day).padStart(2, '0')}/${String(item.month).padStart(2, '0')}${item.year ? `/${item.year}` : ''}`;
}

export function createUtilityCommands(stateStore, groups) {
  async function notes(ctx) {
    const key = `notes:${ctx.jid}`;
    const items = stateStore.get(key, []);
    const [action, ...rest] = ctx.args.trim().split(/\s+/);
    if (!action) return ctx.sock.sendMessage(ctx.jid, { text: items.length ? `🗒️ *Anotações*\n${items.map((item, i) => `${i + 1}. ${item.text} — ${cleanName(item.by)}`).join('\n')}` : `Não há anotações. Use ${config.prefix}notas add texto.` });
    if (action.toLowerCase() === 'add' || action.toLowerCase() === 'adicionar') {
      const text = rest.join(' ').trim();
      if (!text) throw new Error(`Use ${config.prefix}notas add texto.`);
      if (items.length >= 50) throw new Error('O grupo já tem 50 anotações. Apague alguma antes de adicionar outra.');
      items.push({ text: text.slice(0, 500), by: jidDigits(ctx.sender) });
      await stateStore.set(key, items);
      return ctx.sock.sendMessage(ctx.jid, { text: `Anotação ${items.length} salva.` });
    }
    if (action.toLowerCase() === 'del' || action.toLowerCase() === 'apagar') {
      const index = Number(rest[0]) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= items.length) throw new Error(`Informe o número mostrado em ${config.prefix}notas.`);
      items.splice(index, 1);
      await stateStore.set(key, items);
      return ctx.sock.sendMessage(ctx.jid, { text: 'Anotação apagada.' });
    }
    throw new Error(`Uso: ${config.prefix}notas, ${config.prefix}notas add texto ou ${config.prefix}notas del número.`);
  }

  async function birthday(ctx) {
    if (ctx.args.trim()) {
      const date = parseBirthDate(ctx.args);
      const key = `birthdays:${ctx.jid}`;
      const entries = stateStore.get(key, []);
      const index = entries.findIndex((item) => item.user === ctx.sender);
      const item = { user: ctx.sender, date: birthdayText(date), day: date.day, month: date.month, year: date.year };
      if (index >= 0) entries[index] = item; else entries.push(item);
      await stateStore.set(key, entries);
      return ctx.sock.sendMessage(ctx.jid, { text: `🎂 Aniversário salvo: ${item.date}. Use ${config.prefix}aniversarios para ver a lista.` });
    }
    const entries = stateStore.get(`birthdays:${ctx.jid}`, []).sort((a, b) => a.month - b.month || a.day - b.day);
    await ctx.sock.sendMessage(ctx.jid, { text: entries.length ? `🎂 *Aniversários cadastrados*\n${entries.map((item) => `• @${jidDigits(item.user)} — ${item.date}`).join('\n')}` : `Nenhum aniversário cadastrado. Use ${config.prefix}niver DD/MM.`, mentions: entries.map((item) => item.user) });
  }

  async function reminder(ctx) {
    const words = ctx.args.trim().split(/\s+/).filter(Boolean);
    let parsed = null;
    for (let splitAt = words.length - 1; splitAt > 0; splitAt -= 1) {
      try {
        parsed = { dueAt: parseReminderTime(words.slice(0, splitAt).join(' ')), text: words.slice(splitAt).join(' ') };
        break;
      } catch { /* Tenta uma expressão de horário com mais palavras. */ }
    }
    if (!parsed?.text) throw new Error(`Use ${config.prefix}lembrete 30min texto, ${config.prefix}lembrete 18:30 texto ou ${config.prefix}lembrete amanhã 9h texto.`);
    const { dueAt, text } = parsed;
    const items = stateStore.get('reminders', []);
    if (items.filter((item) => item.user === ctx.sender).length >= 20) throw new Error('Você já tem 20 lembretes ativos. Cancele algum antes de criar outro.');
    const item = { id: randomUUID().slice(0, 8), dueAt, jid: ctx.jid, user: ctx.sender, text };
    items.push(item);
    await stateStore.set('reminders', items);
    await ctx.sock.sendMessage(ctx.jid, { text: `⏰ Lembrete #${item.id} salvo para ${formatDate(dueAt)}.` });
  }

  async function listReminders(ctx) {
    const items = stateStore.get('reminders', []).filter((item) => item.user === ctx.sender).sort((a, b) => a.dueAt - b.dueAt);
    await ctx.sock.sendMessage(ctx.jid, { text: items.length ? `⏰ *Seus lembretes*\n${items.map((item, i) => `${i + 1}. #${item.id} · ${formatDate(item.dueAt)} · ${item.text}`).join('\n')}` : 'Você não tem lembretes ativos.' });
  }

  async function cancelReminder(ctx) {
    const id = ctx.args.trim().replace(/^#/, '');
    if (!id) throw new Error(`Use ${config.prefix}cancelarlembrete número ou ID.`);
    const items = stateStore.get('reminders', []);
    const own = items.filter((item) => item.user === ctx.sender).sort((a, b) => a.dueAt - b.dueAt);
    const target = /^\d+$/.test(id) ? own[Number(id) - 1] : own.find((item) => item.id === id);
    if (!target) throw new Error(`Não encontrei esse lembrete. Use ${config.prefix}lembretes para listar.`);
    const filtered = items.filter((item) => item.id !== target.id || item.user !== ctx.sender);
    await stateStore.set('reminders', filtered);
    await ctx.sock.sendMessage(ctx.jid, { text: 'Lembrete cancelado.' });
  }

  async function attendance(ctx, action) {
    const key = `attendance:${ctx.jid}`;
    let list = stateStore.get(key, null);
    if (action === 'create') {
      if (!ctx.args.trim()) return ctx.sock.sendMessage(ctx.jid, { text: list ? `📋 *${list.title}*\n${list.members.map((item) => `• @${jidDigits(item)}`).join('\n') || 'Ninguém confirmou ainda.'}` : `Informe o nome da lista. Ex.: ${config.prefix}lista Churrasco sábado.` });
      if (list?.open) throw new Error(`Já existe uma lista aberta: *${list.title}*. Use ${config.prefix}fecharlista antes de criar outra.`);
      list = { title: ctx.args.trim().slice(0, 100), creator: ctx.sender, open: true, members: [], createdAt: Date.now() };
      await stateStore.set(key, list);
      return ctx.sock.sendMessage(ctx.jid, { text: `📋 Lista criada: *${list.title}*. Use ${config.prefix}vou para confirmar.` });
    }
    if (!list?.open) throw new Error(`Não há lista aberta. Crie uma com ${config.prefix}lista nome.`);
    if (action === 'join') {
      if (!list.members.includes(ctx.sender)) list.members.push(ctx.sender);
      await stateStore.set(key, list);
      return ctx.sock.sendMessage(ctx.jid, { text: `✅ Você entrou em *${list.title}* (${list.members.length} confirmado(s)).` });
    }
    if (action === 'leave') {
      list.members = list.members.filter((item) => item !== ctx.sender);
      await stateStore.set(key, list);
      return ctx.sock.sendMessage(ctx.jid, { text: `Você saiu de *${list.title}*.` });
    }
    if (action === 'close') {
      if (list.creator !== ctx.sender && !ctx.owner) throw new Error('Só quem criou a lista ou o dono do bot pode fechá-la.');
      list.open = false;
      await stateStore.set(key, list);
      return ctx.sock.sendMessage(ctx.jid, { text: `🔒 *${list.title}* encerrada.\n${list.members.map((item) => `• @${jidDigits(item)}`).join('\n') || 'Ninguém confirmou.'}`, mentions: list.members });
    }
  }

  async function afk(ctx) {
    const reason = ctx.args.trim().slice(0, 160);
    await stateStore.set(`afk:${ctx.sender}`, { reason, since: Date.now() });
    await ctx.sock.sendMessage(ctx.jid, { text: `🌙 Você está ausente${reason ? `: ${reason}` : ''}. Uma mensagem sua remove o status.` });
  }

  async function websiteInfo(ctx, name) {
    if (name === 'bots') {
      const active = groups.list();
      const phone = jidDigits(ctx.sock.user?.id || '');
      return ctx.sock.sendMessage(ctx.jid, { text: `🤖 Este serviço está conectado${phone ? ` ao número +${phone}` : ''} e já registrou ${active.length} grupo(s).` });
    }
    if (name === 'suporte') return ctx.sock.sendMessage(ctx.jid, { text: config.supportNumber ? `💬 Suporte: https://wa.me/${config.supportNumber}` : 'O número de suporte não foi configurado para esta instalação.' });
    if (name === 'premium') return ctx.sock.sendMessage(ctx.jid, { text: config.premiumUrl ? `⭐ Informações e recursos Premium: ${config.premiumUrl}` : 'Esta instalação é pessoal e não oferece planos Premium.' });
    if (name === 'apoiar') return ctx.sock.sendMessage(ctx.jid, { text: config.donationPixKey ? `Se quiser apoiar o projeto, a chave Pix configurada é: ${config.donationPixKey}` : 'Não há chave de apoio configurada para esta instalação.' });
    return ctx.sock.sendMessage(ctx.jid, { text: 'Este bot já está conectado a esta conta. Para usar outro número, crie outra instância do serviço e faça o pareamento desse número nela.' });
  }

  return {
    notas: notes,
    afk,
    niver: birthday,
    aniversarios: birthday,
    baixar: (ctx) => downloadCommand(ctx),
    play: (ctx) => youtubeCommand(ctx, 'audio'),
    playvideo: (ctx) => youtubeCommand(ctx, 'video'),
    ytsearch: youtubeSearch,
    moedas: currencies,
    converter: convertCurrency,
    clima: weather,
    cep,
    ddd,
    feriados: holidays,
    wiki,
    encurtar: shorten,
    calc: async (ctx) => {
      if (!ctx.args.trim()) throw new Error(`Use ${config.prefix}calc (12 + 8) / 2.`);
      await ctx.sock.sendMessage(ctx.jid, { text: `🧮 ${ctx.args.trim()} = *${safeCalculation(ctx.args)}*` });
    },
    signo: async (ctx) => {
      const { day, month } = parseBirthDate(ctx.args);
      await ctx.sock.sendMessage(ctx.jid, { text: `Seu signo é *${zodiacSign(month, day)}*.` });
    },
    falar: speak,
    transcrever: transcribe,
    fazernick: async (ctx) => {
      const value = ctx.args.trim() || (quotedMessage(ctx.message) && textFromMessage(quotedMessage(ctx.message)));
      if (!value) throw new Error(`Use ${config.prefix}fazernick seu nome.`);
      await ctx.sock.sendMessage(ctx.jid, { text: nickname(value.slice(0, 80)) });
    },
    tagme: async (ctx) => {
      const number = jidDigits(ctx.sender);
      if (!number) throw new Error('Não consegui encontrar seu número para marcar você.');
      await ctx.sock.sendMessage(ctx.jid, { text: `👋 @${number}`, mentions: [ctx.sender] });
    },
    wame: async (ctx) => {
      const digits = jidDigits(ctx.sender);
      if (!digits) throw new Error('Não consegui encontrar seu número.');
      await ctx.sock.sendMessage(ctx.jid, { text: `https://wa.me/${digits}` });
    },
    antiapagar: async (ctx) => {
      const key = `antiDelete:${ctx.jid}`;
      const value = /^(off|0|não|nao)$/i.test(ctx.args.trim()) ? false : /^(on|1|sim)$/i.test(ctx.args.trim()) ? true : !stateStore.get(key, false);
      await stateStore.set(key, value);
      await ctx.sock.sendMessage(ctx.jid, { text: `Recuperação de mensagens apagadas: ${value ? 'ativada' : 'desativada'} neste chat.` });
    },
    antieditar: async (ctx) => {
      const key = `antiEdit:${ctx.jid}`;
      const value = /^(off|0|não|nao)$/i.test(ctx.args.trim()) ? false : /^(on|1|sim)$/i.test(ctx.args.trim()) ? true : !stateStore.get(key, false);
      await stateStore.set(key, value);
      await ctx.sock.sendMessage(ctx.jid, { text: `Aviso de mensagens editadas: ${value ? 'ativado' : 'desativado'} neste chat.` });
    },
    lembrete: reminder,
    lembretes: listReminders,
    cancelarlembrete: cancelReminder,
    lista: (ctx) => attendance(ctx, 'create'),
    vou: (ctx) => attendance(ctx, 'join'),
    naovou: (ctx) => attendance(ctx, 'leave'),
    fecharlista: (ctx) => attendance(ctx, 'close'),
    bots: (ctx) => websiteInfo(ctx, 'bots'),
    suporte: (ctx) => websiteInfo(ctx, 'suporte'),
    premium: (ctx) => websiteInfo(ctx, 'premium'),
    apoiar: (ctx) => websiteInfo(ctx, 'apoiar'),
    conectar: (ctx) => websiteInfo(ctx, 'conectar'),
    ping: async (ctx) => {
      const elapsed = ctx.message.messageTimestamp ? Math.max(0, Date.now() - Number(ctx.message.messageTimestamp) * 1000) : 0;
      await ctx.sock.sendMessage(ctx.jid, { text: `🏓 Pong! WhatsApp: ${elapsed} ms · processo ativo há ${Math.floor(process.uptime())} s.` });
    },
  };
}

export const mediaUtilityCommandNames = new Set(['baixar', 'play', 'playvideo', 'falar', 'transcrever']);

export async function handlePassiveUtilityMessage(sock, message, sender, stateStore) {
  if (!sender) return;
  const jid = message.key.remoteJid;
  if (!jid) return;
  const ownAfkKey = `afk:${sender}`;
  if (!message.key.fromMe && stateStore.get(ownAfkKey)) {
    await stateStore.delete(ownAfkKey);
    await sock.sendMessage(jid, { text: 'Bem-vindo de volta! Seu status de ausência foi removido.' });
  }

  const content = normalizedContent(message);
  const context = Object.values(content).find((value) => value?.contextInfo)?.contextInfo;
  const mentions = context?.mentionedJid || [];
  for (const mention of mentions) {
    const afkInfo = stateStore.get(`afk:${mention}`);
    if (!afkInfo || mention === sender) continue;
    await sock.sendMessage(jid, { text: `🌙 @${jidDigits(mention)} está ausente${afkInfo.reason ? `: ${afkInfo.reason}` : ''}.`, mentions: [mention] });
  }
}

export function startReminderScheduler(stateStore, getSocket, logger) {
  let running = false;
  const timer = setInterval(async () => {
    const sock = getSocket();
    if (running || !sock?.user?.id) return;
    const reminders = stateStore.get('reminders', []);
    const due = reminders.filter((item) => item.dueAt <= Date.now());
    if (!due.length) return;
    running = true;
    try {
      await stateStore.set('reminders', reminders.filter((item) => item.dueAt > Date.now()));
      for (const item of due) {
        try {
          await sock.sendMessage(item.jid, { text: `⏰ Lembrete para @${jidDigits(item.user)}: ${item.text}`, mentions: [item.user] });
        } catch (error) {
          logger.warn({ error, reminderId: item.id }, 'Não foi possível enviar lembrete');
        }
      }
    } catch (error) {
      logger.error({ error }, 'Falha ao processar a fila de lembretes');
    } finally { running = false; }
  }, 15_000);
  timer.unref();
  return () => clearInterval(timer);
}
