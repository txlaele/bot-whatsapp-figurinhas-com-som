import 'dotenv/config';

function intFromEnv(name, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} deve ser um número inteiro entre ${min} e ${max}.`);
  }
  return value;
}

const prefix = process.env.PREFIX || '!';
if (prefix.length !== 1 || !['!', '/', '.'].includes(prefix)) {
  throw new Error('PREFIX deve ser !, / ou .');
}

const authMode = (process.env.AUTH_MODE || 'qr').toLowerCase();
if (!['qr', 'pairing'].includes(authMode)) {
  throw new Error('AUTH_MODE deve ser qr ou pairing.');
}

const ownerNumbers = (process.env.OWNER_NUMBER || '')
  .split(',')
  .map((value) => value.replace(/\D/g, ''))
  .filter(Boolean);

export const config = Object.freeze({
  authMode,
  phoneNumber: (process.env.PHONE_NUMBER || '').replace(/\D/g, ''),
  ownerNumbers,
  prefix,
  stickerPackName: process.env.STICKER_PACK_NAME || 'Figurinhas do Bot',
  stickerAuthor: process.env.STICKER_AUTHOR || 'Bot Fig',
  maxConcurrentJobs: intFromEnv('MAX_CONCURRENT_JOBS', 2, { min: 1, max: 8 }),
  maxQueuedJobs: intFromEnv('MAX_QUEUED_JOBS', 12, { min: 1, max: 100 }),
  maxMediaBytes: intFromEnv('MAX_MEDIA_MB', 40, { min: 1, max: 500 }) * 1024 * 1024,
  maxStickerSeconds: intFromEnv('MAX_STICKER_SECONDS', 30, { min: 1, max: 30 }),
  maxAudioSeconds: intFromEnv('MAX_AUDIO_SECONDS', 300, { min: 1, max: 1800 }),
  cooldownMs: intFromEnv('COOLDOWN_SECONDS', 5, { min: 0, max: 3600 }) * 1000,
  processTimeoutMs: intFromEnv('PROCESS_TIMEOUT_SECONDS', 150, { min: 10, max: 900 }) * 1000,
  tempTtlMs: intFromEnv('TEMP_TTL_HOURS', 12, { min: 1, max: 720 }) * 60 * 60 * 1000,
  broadcastMaxGroups: intFromEnv('BROADCAST_MAX_GROUPS', 20, { min: 1, max: 100 }),
  broadcastDelayMs: intFromEnv('BROADCAST_DELAY_MS', 1500, { min: 250, max: 60000 }),
  ffmpegPath: process.env.FFMPEG_PATH || undefined,
  ffprobePath: process.env.FFPROBE_PATH || undefined,
  espeakPath: process.env.ESPEAK_PATH || 'espeak-ng',
  removeBgApiKey: process.env.REMOVE_BG_API_KEY || '',
  openAiApiKey: process.env.OPENAI_API_KEY || '',
  transcriptionModel: process.env.TRANSCRIPTION_MODEL || 'gpt-4o-mini-transcribe',
  supportNumber: (process.env.SUPPORT_NUMBER || '').replace(/\D/g, ''),
  premiumUrl: process.env.PREMIUM_URL || '',
  donationPixKey: process.env.DONATION_PIX_KEY || '',
});

if (config.authMode === 'pairing' && !config.phoneNumber) {
  throw new Error('PHONE_NUMBER é obrigatório quando AUTH_MODE=pairing.');
}
