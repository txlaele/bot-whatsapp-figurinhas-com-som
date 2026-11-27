import { config } from '../config/env.js';

export function createMenuCommand(getQueue) {
  const startedAt = Date.now();
  return async ({ sock, jid }) => {
    const uptimeSeconds = Math.floor((Date.now() - startedAt) / 1000);
    const days = Math.floor(uptimeSeconds / 86400);
    const hours = Math.floor((uptimeSeconds % 86400) / 3600);
    const minutes = Math.floor((uptimeSeconds % 3600) / 60);
    const memoryMb = (process.memoryUsage().rss / 1024 / 1024).toFixed(0);
    const queue = getQueue();
    const menu = [
      '╭─ *BOT FIG · MENU*',
      '│',
      `│ Prefixo: *${config.prefix}*`,
      '│',
      '├─ *Figurinhas*',
      `│ ${config.prefix}fig ou ${config.prefix}s — imagem/vídeo como figurinha`,
      `│ ${config.prefix}fig Nome | Autor — define os metadados EXIF`,
      `│ ${config.prefix}figfull — ocupa o quadrado com corte central`,
      `│ ${config.prefix}figtexto texto ou ${config.prefix}ttp texto — texto colorido`,
      `│ ${config.prefix}attp texto — texto animado em cores`,
      `│ ${config.prefix}toimg — figurinha para PNG/vídeo`,
      `│ ${config.prefix}roubar Pacote | Autor — troca metadados EXIF`,
      `│ ${config.prefix}figaudio — vídeo/áudio ou imagem + áudio (até 10 s)`,
      '│',
      '├─ *Áudio*',
      `│ ${config.prefix}tomp3 — extrai MP3; use ${config.prefix}tomp3 ptt para nota de voz`,
      `│ ${config.prefix}bass — reforça os graves`,
      `│ ${config.prefix}estourado — distorce o áudio`,
      `│ ${config.prefix}esquilo — eleva o tom`,
      '│',
      '├─ *Administração · dono*',
      `│ ${config.prefix}ban / ${config.prefix}unban — responda à mensagem ou mencione`,
      `│ ${config.prefix}grupos — lista grupos ativos`,
      `│ ${config.prefix}broadcast texto — envia aos grupos ativos`,
      '│',
      `├─ Uptime: ${days}d ${hours}h ${minutes}m · RAM: ${memoryMb} MB · Fila: ${queue.size}`,
      '╰─ Responda à mídia com o comando ou envie o comando na legenda.',
    ].join('\n');
    await sock.sendMessage(jid, { text: menu });
  };
}
