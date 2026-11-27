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
      `│ ${config.prefix}brat / ${config.prefix}bratanimado texto — estilo brat`,
      `│ ${config.prefix}bratrosa/bratbranco/bratpreto/bratvinho/bratazul — cores`,
      `│ ${config.prefix}toimg / ${config.prefix}togif — converte figurinhas`,
      `│ ${config.prefix}take Pacote | Autor — troca metadados EXIF`,
      `│ ${config.prefix}sfundo — remove o fundo (requer API remove.bg)`,
      `│ ${config.prefix}redonda, ${config.prefix}emojimix 😀+🔥, ${config.prefix}qc — novas figurinhas`,
      `│ ${config.prefix}wasted/preso/rip/procurado — efeitos em foto`,
      `│ ${config.prefix}desfoque/pixel/inverter/cinza/sepia/espelho/triste/brilho/contraste — filtros`,
      `│ ${config.prefix}addpacote — respondendo a uma figurinha; ${config.prefix}pacote gera ZIP`,
      `│ ${config.prefix}figaudio — vídeo/áudio ou imagem + áudio (até 10 s)`,
      '│',
      '├─ *Áudio e downloads*',
      `│ ${config.prefix}tomp3 — extrai MP3; use ${config.prefix}tomp3 ptt para nota de voz`,
      `│ ${config.prefix}bass — reforça os graves`,
      `│ ${config.prefix}estourado — distorce o áudio`,
      `│ ${config.prefix}esquilo — eleva o tom`,
      `│ ${config.prefix}play nome/link — áudio do YouTube`,
      `│ ${config.prefix}playvideo nome/link — vídeo do YouTube`,
      `│ ${config.prefix}ytsearch termo — pesquisa no YouTube`,
      `│ ${config.prefix}baixar link — download de mídia pública suportada`,
      `│ ${config.prefix}falar texto — texto vira áudio`,
      `│ ${config.prefix}transcrever — responda a áudio/vídeo (requer OPENAI_API_KEY)`,
      '│',
      '├─ *Utilidades*',
      `│ ${config.prefix}clima cidade, ${config.prefix}cep 00000000, ${config.prefix}ddd 81, ${config.prefix}feriados`,
      `│ ${config.prefix}moedas / ${config.prefix}converter 10 USD BRL / ${config.prefix}wiki termo`,
      `│ ${config.prefix}calc (2+3)*4 / ${config.prefix}signo DD/MM / ${config.prefix}encurtar link`,
      `│ ${config.prefix}fazernick nome / ${config.prefix}tagme / ${config.prefix}wame`,
      `│ ${config.prefix}notas add texto / ${config.prefix}notas / ${config.prefix}notas del 1`,
      `│ ${config.prefix}afk motivo / ${config.prefix}niver DD/MM / ${config.prefix}aniversarios`,
      `│ ${config.prefix}lembrete 30min texto / ${config.prefix}lembretes / ${config.prefix}cancelarlembrete 1`,
      `│ ${config.prefix}lista nome / ${config.prefix}vou / ${config.prefix}naovou / ${config.prefix}fecharlista`,
      `│ ${config.prefix}antiapagar on|off / ${config.prefix}antieditar on|off`,
      '│',
      '├─ *Informações*',
      `│ ${config.prefix}ping / ${config.prefix}bots / ${config.prefix}suporte / ${config.prefix}premium / ${config.prefix}apoiar / ${config.prefix}conectar`,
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
