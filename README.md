# Bot de figurinhas com som

Este projeto agora usa como núcleo o [whatsapp-figurinhas-com-som](https://github.com/coelhobugado/whatsapp-figurinhas-com-som). Mantive o Web Service do Render deste repositório: `/health`, a página protegida `/pair` e a conexão por QR com sessão em `auth_info/` via `useMultiFileAuthState`.

O bot atende aos comandos enviados no número conectado. Para falar consigo mesmo, abra a conversa “Você” do WhatsApp e envie o comando junto com a mídia ou responda à mídia com o comando.

## Comandos

| Comando | Uso |
| --- | --- |
| `!som` (`!fs`, `!figsom`) | Vídeo/GIF vira figurinha animada com som, quando o protocolo é aceito pelo WhatsApp. |
| `!som 0:42` | Usa até 10 segundos a partir do segundo indicado. |
| `!som 0:42-0:47` | Usa só o trecho indicado. |
| `!som inteiro` | Mantém o vídeo inteiro no quadro, com bordas transparentes; por padrão corta o centro. |
| `!fig` (`!figurinha`, `!f`, `!s`) | Cria figurinha comum de foto, vídeo ou GIF. |
| `!fig link` / `!som link` | Cria a figurinha a partir de link compatível do YouTube, TikTok ou Instagram. |
| `!ajuda` (`!help`, `!comandos`) | Mostra o menu. |

- Os comandos funcionam na legenda da mídia ou como resposta à mensagem que contém a mídia/link.
- Limites do projeto-base: vídeo enviado de até 16 MB; figurinha animada de até 10 segundos e 500 KB.
- Reações: ⏳ processando, 🔊 figurinha enviada com som, ✅ figurinha comum/fallback, ❌ erro.
- Se o áudio não puder ser extraído ou o WhatsApp recusar o formato sonoro, o bot tenta mandar a figurinha sem som e informa o motivo.

## Deploy no Render

O `render.yaml` cria um Web Service Docker no plano gratuito. O servidor escuta o `PORT` fornecido pelo Render e mantém estas rotas:

- `https://SEU-SERVICO.onrender.com/health` — status HTTP.
- `https://SEU-SERVICO.onrender.com/pair` — página com QR para parear o WhatsApp.

1. Faça push deste repositório para o GitHub e conecte-o ao Render como Blueprint.
2. Configure `QR_VIEW_USER` e `QR_VIEW_PASSWORD` nas variáveis do serviço. Para restringir o bot ao seu número, preencha `ALLOWED_NUMBERS` ou mantenha o `OWNER_NUMBER` que já estava configurado.
3. Aguarde o deploy e abra `/pair` no navegador. Entre com essas credenciais e escaneie o QR em *WhatsApp → Aparelhos conectados → Conectar um aparelho*.
4. Depois de conectar, a página informa que o WhatsApp está conectado e esconde o QR.

O Render gratuito usa armazenamento efêmero: um redeploy ou reinício pode apagar `auth_info/`, exigindo novo pareamento. Se o plano permitir disco persistente, monte-o e configure `AUTH_DIR=/var/data/auth_info`. Nunca publique nem compartilhe essa pasta: ela contém a sessão do WhatsApp.

## Configuração

Copie `.env.example` para `.env` em uso local. No Render, configure os mesmos valores na área **Environment**. Variáveis principais:

| Variável | Para quê |
| --- | --- |
| `QR_VIEW_USER`, `QR_VIEW_PASSWORD` | Protegem a página `/pair`. |
| `AUTH_DIR` | Pasta da sessão Baileys; no Render, use o caminho do disco persistente se houver. |
| `ALLOWED_NUMBERS` | Lista opcional de números autorizados, com DDI e DDD, só dígitos e separados por vírgula. Vazia usa `OWNER_NUMBER` se existir; sem ambos, permite todos. |
| `STICKER_PACK_NAME`, `STICKER_PUBLISHER` | Metadados das figurinhas. |
| `MAX_PENDING` | Máximo de pedidos na fila. |
| `FFMPEG_PATH`, `FFPROBE_PATH` | Caminhos opcionais dos executáveis. |
| `YTDLP_PATH` | Caminho opcional para `yt-dlp`, usado como reserva nos links. |
| `DEBUG`, `LOG_LEVEL` | Detalhes de diagnóstico e nível dos logs. |

O Render injeta `PORT`; não defina essa variável manualmente.

## Rodar localmente

Requisitos: Node.js 22.12 ou superior e FFmpeg/ffprobe com os encoders `libwebp_anim`, `libwebp`, `libopus` e `libx264`.

No Windows, instale uma build completa do FFmpeg, por exemplo `winget install Gyan.FFmpeg`. No Ubuntu/Debian:

```bash
sudo apt update
sudo apt install -y ffmpeg
```

Depois, no terminal aberto na pasta do projeto:

```bash
npm ci
cp .env.example .env
npm start
```

No PowerShell, copie a configuração com `Copy-Item .env.example .env`. Preencha `QR_VIEW_USER` e `QR_VIEW_PASSWORD`, inicie o bot e abra `http://localhost:10000/pair`. Também aparece um QR no terminal.

## Arquitetura

```text
src/
├── bot.ts            conexão Baileys, comandos, fila e reconexão
├── commands.ts       aliases, menu e localização de mídias/links
├── convert.ts        vídeo/foto para WebP e extração de áudio
├── ffmpeg.ts         chamadas seguras ao FFmpeg/ffprobe e validação
├── link-download.ts  obtenção de vídeos por link
├── queue.ts          controle de concorrência e limite por remetente
├── qr-page.ts        estado do QR mostrado pelo servidor web
├── server.ts         /health e página autenticada /pair
├── sound-sticker.ts  montagem do formato experimental com áudio
├── webp.ts           validação e metadados EXIF
└── cli.ts            conversão local para depuração
```

O benchmark de conversão fica em `scripts/bench.ts`.

O protocolo de figurinha com som é experimental e baseado em engenharia reversa; uma mudança no WhatsApp pode impedir o som. O cliente Baileys também não é oficial. Para alguns links de TikTok, o baixador do projeto-base pode recorrer ao serviço SSSTik, conforme a documentação do [repositório original](https://github.com/coelhobugado/whatsapp-figurinhas-com-som).

O projeto derivado está sob MIT; veja [LICENSE](LICENSE) e [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
