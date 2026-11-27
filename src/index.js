import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import QRCode from 'qrcode';
import { config } from './config/env.js';
import { createMessageHandler } from './handlers/message-handler.js';
import { logger } from './utils/logger.js';
import { AUTH_DIR, ensureDirectories, resolveDataFile } from './utils/paths.js';
import { WorkQueue } from './utils/queue.js';
import { JsonSetStore, GroupStore, JsonDocumentStore } from './utils/store.js';
import { startReminderScheduler } from './commands/utilities.js';
import { startTempCleanup } from './utils/temp.js';
import { startHttpServer } from './server.js';

const queue = new WorkQueue(config.maxConcurrentJobs, config.maxQueuedJobs);
const bannedUsers = new JsonSetStore(resolveDataFile('banned-users.json'));
const groups = new GroupStore(resolveDataFile('active-groups.json'));
const commandState = new JsonDocumentStore(resolveDataFile('command-state.json'));
const startedAt = Date.now();
let reconnectTimer = null;
let reconnectAttempt = 0;
let stopping = false;
let waVersionPromise;
let whatsappStatus = 'starting';
let activeSocket = null;
let currentQrSvg = null;

const httpServer = startHttpServer({
  getPairingQrSvg: () => currentQrSvg,
  getWhatsAppStatus: () => whatsappStatus,
});

await ensureDirectories();
await Promise.all([bannedUsers.load(), groups.load(), commandState.load()]);
startTempCleanup();

if (config.ownerNumbers.length === 0) logger.warn('OWNER_NUMBER não está configurado; comandos administrativos ficam indisponíveis.');
const handleUpsert = createMessageHandler({ queue, bannedUsers, groups, stateStore: commandState, startedAt });
startReminderScheduler(commandState, () => whatsappStatus === 'connected' ? activeSocket : null, logger);

function reconnectDelay() {
  const base = Math.min(60_000, 1000 * (2 ** Math.min(reconnectAttempt, 6)));
  const jitter = 0.75 + Math.random() * 0.5;
  reconnectAttempt += 1;
  return Math.round(base * jitter);
}

function scheduleReconnect(error) {
  if (stopping || reconnectTimer) return;
  const delay = reconnectDelay();
  whatsappStatus = 'reconnecting';
  logger.warn({ error, delayMs: delay, attempt: reconnectAttempt }, 'Reconectando após falha');
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void connect().catch(scheduleReconnect);
  }, delay);
}

function getWaWebVersion() {
  if (!waVersionPromise) {
    waVersionPromise = (async () => {
      let timer;
      try {
        const result = await Promise.race([
          fetchLatestBaileysVersion(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Tempo limite buscando a versão do WhatsApp Web.')), 8000);
            timer.unref();
          }),
        ]);
        return result.version;
      } catch (error) {
        logger.warn({ error }, 'Falha ao buscar a versão atual do WhatsApp Web; usando a versão padrão do Baileys');
        return undefined;
      } finally {
        clearTimeout(timer);
      }
    })();
  }
  return waVersionPromise;
}

async function connect() {
  if (stopping) return;
  whatsappStatus = 'connecting';
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const version = await getWaWebVersion();
  const sock = makeWASocket({
    auth: state,
    version,
    logger,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    printQRInTerminal: false,
    browser: ['Bot Fig', 'Chrome', '1.0.0'],
  });
  activeSocket = sock;
  let pairingRequested = false;

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('messages.upsert', (update) => {
    void handleUpsert(sock, update).catch((error) => logger.error({ error }, 'Falha no processamento de mensagens'));
  });
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && config.authMode === 'qr') {
      try {
        currentQrSvg = await QRCode.toString(qr, {
          type: 'svg',
          errorCorrectionLevel: 'H',
          margin: 4,
          width: 420,
        });
        logger.info('QR atualizado; abra /pair com as credenciais QR_VIEW_USER e QR_VIEW_PASSWORD');
      } catch (error) {
        logger.error({ error }, 'Não foi possível gerar a imagem do QR; confira as dependências');
      }
    }

    if (qr && config.authMode === 'pairing' && !pairingRequested && !state.creds.registered) {
      pairingRequested = true;
      try {
        const code = await sock.requestPairingCode(config.phoneNumber);
        logger.info({ code }, 'Código de pareamento; informe-o no WhatsApp em Aparelhos conectados');
      } catch (error) {
        logger.error({ error }, 'Não foi possível gerar o código de pareamento');
      }
    }

    if (connection === 'open') {
      reconnectAttempt = 0;
      whatsappStatus = 'connected';
      currentQrSvg = null;
      logger.info({ user: sock.user?.id }, 'WhatsApp conectado');
    }
    if (connection === 'close') {
      whatsappStatus = 'disconnected';
      currentQrSvg = null;
      const disconnectError = lastDisconnect?.error;
      const statusCode = disconnectError?.output?.statusCode
        || disconnectError?.statusCode
        || new Boom(disconnectError || 'Conexão encerrada').output?.statusCode;
      if (statusCode === DisconnectReason.loggedOut) {
        whatsappStatus = 'logged_out';
        logger.error('Sessão desconectada. Apague auth_info/ e inicie o pareamento novamente.');
        return;
      }
      if (!stopping) scheduleReconnect(disconnectError || new Error(`Socket fechado (${statusCode || 'sem código'})`));
    }
  });
}

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  whatsappStatus = 'shutting_down';
  logger.info({ signal }, 'Encerrando bot');
  try { activeSocket?.end(new Error(`Encerramento por ${signal}`)); } catch (error) {
    logger.warn({ error }, 'Falha ao encerrar o socket do WhatsApp');
  }
  await new Promise((resolve) => httpServer.close(resolve));
  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

connect().catch(scheduleReconnect);
