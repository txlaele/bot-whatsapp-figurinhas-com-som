# Bot Fig para WhatsApp

Bot modular em JavaScript ES Modules com Baileys, `fluent-ffmpeg` e `sharp`. Os comandos de mídia aceitam comando na legenda ou uma resposta à mídia.

O `package.json` fixa `@whiskeysockets/baileys@7.0.0-rc14`, que está marcado como `latest` no npm consultado em 26/11/2026. É uma release candidate; se preferir a linha legacy, altere para `6.7.24` e reinstale as dependências.

## Árvore do projeto

```text
bot-fig-whatsapp/
├── .env.example
├── .dockerignore
├── .gitignore
├── Dockerfile
├── package.json
├── render.yaml
├── README.md
├── THIRD_PARTY_NOTICES.md
├── auth_info/                 # criado no primeiro início; sessão Baileys
├── data/                      # listas locais de bloqueio e grupos ativos
├── temp/                      # arquivos de trabalho; limpeza automática
└── src/
    ├── index.js
    ├── server.js               # HTTP /health e página protegida /pair
    ├── commands/
    │   ├── admin.js
    │   ├── audio.js
    │   ├── menu.js
    │   ├── stickers.js
    │   └── utilities.js
    ├── config/
    │   └── env.js
    ├── handlers/
    │   └── message-handler.js
    └── utils/
        ├── logger.js
        ├── media.js
        ├── message.js
        ├── downloader.js
        ├── http.js
        ├── paths.js
        ├── queue.js
        ├── sound-sticker.js
        ├── store.js
        └── temp.js
```

## Requisitos e instalação

- Node.js 20.9 ou superior.
- FFmpeg e ffprobe instalados e acessíveis no `PATH`.
- O FFmpeg precisa dos encoders `libwebp_anim`, `libx264`, `libmp3lame` e `libopus` para os comandos de mídia.
- `yt-dlp` habilita downloads e pesquisas do YouTube/redes sociais; `espeak-ng` habilita texto para voz.
- Este projeto usa `sharp` para imagens; ImageMagick e Canvas não precisam ser instalados.

### Windows

1. Instale Node.js LTS pelo instalador oficial.
2. Instale FFmpeg por um gerenciador como `winget install Gyan.FFmpeg` ou baixe uma build que inclua os encoders listados acima.
3. Adicione a pasta `bin` do FFmpeg ao `PATH`. Se preferir, preencha `FFMPEG_PATH` e `FFPROBE_PATH` no `.env` com os caminhos dos executáveis.
4. Instale o `yt-dlp` com `py -m pip install --user yt-dlp` e confirme que ele está no `PATH`.
5. Para `!falar`, instale e adicione o eSpeak NG ao `PATH`; se necessário, preencha `ESPEAK_PATH` com o executável.
6. Abra um terminal novo e confirme `ffmpeg -version`, `ffprobe -version` e `yt-dlp --version`.

Para usar ImageMagick em uma adaptação própria, instale o pacote oficial no Windows ou `sudo apt install imagemagick` no Ubuntu/Debian. Esta implementação não chama ImageMagick. O módulo `canvas` também não é necessário: `sharp` fornece os recursos de desenho e conversão usados aqui e normalmente inclui os binários de `libvips` nos pacotes do npm.

### Ubuntu/Debian

```bash
sudo apt update
sudo apt install -y nodejs npm ffmpeg python3 python3-pip espeak-ng fonts-noto-color-emoji
python3 -m pip install --break-system-packages yt-dlp
ffmpeg -version
```

Em servidores com builds mínimas, confira se os encoders `libwebp_anim`, `libx264`, `libmp3lame` e `libopus` aparecem em `ffmpeg -encoders`. Se algum faltar, instale uma build completa do FFmpeg.

### Instalar o bot

```bash
npm install
cp .env.example .env       # Windows PowerShell: Copy-Item .env.example .env
npm start
```

No modo QR local, abra `http://localhost:10000/pair` depois de definir `QR_VIEW_USER` e `QR_VIEW_PASSWORD`; a página é protegida por autenticação HTTP Basic. Você também pode enviar os comandos no chat consigo mesmo (“Você”): só comandos enviados pela própria conta nesse chat privado são aceitos. Para código de pareamento, configure `AUTH_MODE=pairing` e `PHONE_NUMBER` com DDI + DDD + número, sem `+`, e siga o código mostrado no terminal.

## Deploy como Web Service no Render

O projeto inclui `Dockerfile` (Node.js + FFmpeg), `render.yaml` e o servidor HTTP da rota `/health`. O processo escuta em `0.0.0.0:$PORT`, como o Render exige. O Dockerfile instala FFmpeg dentro da imagem, então não é necessário instalar FFmpeg manualmente no serviço.

1. Envie este projeto para um repositório GitHub privado ou público. Confira que `.env`, `auth_info/` e `data/*.json` não foram commitados.
2. No Render, crie um **Blueprint** e conecte o repositório. O Render lê `render.yaml` e prepara o Web Service Docker no plano `free`.
3. Quando solicitado, preencha `OWNER_NUMBER` com seu número no formato internacional só com dígitos (por exemplo, `5511999999999`). Não publique esse valor em repositório público.
4. Em **Environment**, configure `AUTH_MODE=qr`, `QR_VIEW_USER` e `QR_VIEW_PASSWORD`. Use uma senha única e forte para a página do QR; não coloque esses dados no GitHub.
5. Faça o deploy e abra `https://NOME-DO-SERVICO.onrender.com/pair`. O navegador pedirá usuário e senha HTTP; a página mostra o QR como imagem e atualiza sozinha. Exiba-a em outra tela e escaneie com o celular principal em *WhatsApp → Aparelhos conectados → Conectar aparelho*.
6. Acesse `https://NOME-DO-SERVICO.onrender.com/health`. Uma resposta JSON com `ok: true` indica que o servidor HTTP está respondendo. Para usar código de pareamento em vez do QR, configure `AUTH_MODE=pairing` e `PHONE_NUMBER` nas variáveis do serviço.

Se o método que você conhece usa um monitor externo para manter o serviço ativo, configure-o para fazer uma requisição HTTP real à URL `/health` em intervalos menores que 15 minutos (por exemplo, a cada 5 minutos). O endpoint existe para isso e para checagem de saúde; a checagem interna de saúde do Render é separada. No plano grátis, isso pode reduzir o sono por inatividade, mas não impede reinícios da plataforma nem garante disponibilidade contínua.

**Persistência da sessão:** o plano grátis do Render tem sistema de arquivos efêmero e não oferece disco persistente. Reinícios, novo deploy ou o serviço voltar do estado de suspensão podem apagar `auth_info/`, exigindo pareamento novamente. O caminho pode ser configurado com `AUTH_DIR`; em um plano que permita disco persistente, monte o disco e aponte essa variável para o diretório montado. Não suba a pasta de sessão ao GitHub.

O serviço gratuito também pode demorar cerca de um minuto para responder quando estiver iniciando após ficar suspenso. A página `/health` informa a saúde HTTP do processo; ela não confirma que a sessão do WhatsApp já terminou de conectar.

## Configuração

Edite `.env`: `PREFIX` pode ser `!`, `/` ou `.`. Defina `OWNER_NUMBER` com números separados por vírgula. A fila limita processamento simultâneo e tamanho de espera; downloads acima de `MAX_MEDIA_MB` são rejeitados. Arquivos de job são apagados ao terminar e a limpeza periódica remove resíduos mais antigos que `TEMP_TTL_HOURS`.

`sfundo` usa `REMOVE_BG_API_KEY`; `transcrever` usa `OPENAI_API_KEY` e envia o áudio à API configurada, que pode cobrar pelo uso. Esses comandos respondem com instruções claras quando a chave não está definida. `falar` é local e usa `espeak-ng`. Os dados de lembretes, listas, aniversários e pacotes ficam em `data/`; no Render sem disco persistente, eles podem ser apagados durante reinícios.

O handler ignora eventos históricos (`append`) e mensagens com mais de cinco minutos. A sessão fica em `auth_info/`; mantenha esse diretório privado e fora de backups públicos.

## Comandos

### Figurinhas

`!s`/`!fig` (imagem, vídeo, GIF ou link público), `!figfull`, `!figaudio`, `!take`/`!roubar`, `!toimg`, `!togif`, `!ttp`/`!figtexto`, `!attp`, `!brat`, `!bratanimado`, `!bratbranco`, `!bratrosa`, `!bratpreto`, `!bratvinho`, `!bratazul`, `!sfundo`, `!redonda`, `!emojimix 😀+🔥`, `!qc`, `!pacote`, `!addpacote`, `!limparpacote`, `!wasted`, `!preso`, `!rip`, `!procurado`, `!desfoque`, `!pixel`, `!inverter`, `!cinza`, `!sepia`, `!espelho`, `!triste`, `!brilho` e `!contraste`.

Para o pacote: responda a uma figurinha com `!addpacote`, repita para guardar outras e use `!pacote` para receber um ZIP com as imagens WebP. `!sfundo` requer uma chave remove.bg.

### Áudio, vídeo e utilidades

`!tomp3`, `!bass`, `!estourado`, `!esquilo`, `!baixar link`, `!play nome ou link`, `!playvideo nome ou link`, `!ytsearch termo`, `!falar texto`, `!transcrever` (responda a um áudio/vídeo), `!moedas`, `!converter 100 USD BRL`, `!clima cidade`, `!cep 01001000`, `!ddd 81`, `!feriados`, `!wiki termo`, `!encurtar link`, `!calc (2+3)*4`, `!signo 25/12`, `!fazernick nome`, `!tagme`, `!wame`, `!notas add texto`, `!notas`, `!notas del 1`, `!afk motivo`, `!niver 25/12`, `!aniversarios`, `!lembrete amanhã 9h texto`, `!lembretes`, `!cancelarlembrete 1`, `!lista nome`, `!vou`, `!naovou`, `!fecharlista`, `!antiapagar on|off` e `!antieditar on|off`.

Downloads dependem do `yt-dlp` e aceitam domínios públicos suportados. `!transcrever` exige `OPENAI_API_KEY`; `!falar` depende do `espeak-ng`. Os comandos de transcrição e remoção de fundo são opcionais e precisam de chaves externas.

### Informações e comandos do dono

`!menu`/`!ajuda`, `!ping`, `!bots`, `!suporte`, `!premium`, `!apoiar` e `!conectar`. `SUPPORT_NUMBER`, `PREMIUM_URL` e `DONATION_PIX_KEY` são opcionais; sem configuração, o bot explica que a instalação pessoal não oferece esses serviços. Os controles existentes do dono são `!ban`, `!unban`, `!grupos` e `!broadcast texto`.

## Observações técnicas

- `fluent-ffmpeg` foi mantido por requisito, mas o projeto original foi arquivado e não é mantido. Se começar a falhar com uma versão recente de FFmpeg, troque a camada em `src/utils/media.js` por chamadas diretas ao executável.
- `!figaudio` tenta o envelope experimental do [repositório whatsapp-figurinhas-com-som](https://github.com/coelhobugado/whatsapp-figurinhas-com-som): faz upload do WebP animado e do Ogg/Opus, calcula `streamingSidecar` e adapta `proto.Message.encode` para escrever os campos protobuf 134/26 que ainda não existem no schema do Baileys. Isso é engenharia reversa e pode parar de funcionar após mudanças do WhatsApp; em caso de erro, o bot envia a figurinha e a nota de voz separadamente.
- Figurinhas sonoras usam até os primeiros 10 segundos e tentam comprimir o WebP animado para até 500 KB. As demais figurinhas continuam usando `MAX_STICKER_SECONDS`.
- A autenticação usa `useMultiFileAuthState`, adequada para um bot simples. Para operação de produção com maior volume, substitua por armazenamento persistente próprio.
- O handler reconhece os JIDs alternativos LID/telefone do Baileys v7 quando vêm na mensagem e consulta o mapa local de LIDs para checar dono e bloqueios.
- Baileys é uma biblioteca não oficial baseada no protocolo WhatsApp Web. Evite automação em massa ou mensagens sem consentimento; o broadcast deste exemplo é limitado aos grupos em que o bot recebeu comandos.
