# 🔊 Bot de figurinhas com som

Bot de WhatsApp baseado no projeto [`whatsapp-figurinhas-com-som`](https://github.com/coelhobugado/whatsapp-figurinhas-com-som), com o Web Service e a página de QR deste repositório.

Este guia explica como configurar, publicar no Render, conectar o WhatsApp e enviar o primeiro comando.

## ✨ O que o bot faz

- Cria figurinha animada com som a partir de vídeo ou GIF.
- Cria figurinha comum a partir de foto, vídeo ou GIF.
- Aceita comando na legenda ou como resposta a uma mensagem com mídia/link.
- Permite escolher um trecho do vídeo, com até 10 segundos.
- Conecta ao WhatsApp por QR Code na página protegida `/pair`.
- Processa um pedido por vez e limita a quantidade de pedidos na fila.
- Mostra o estado HTTP em `/health`.

> O formato de figurinha com som usa um protocolo experimental. Se o WhatsApp não aceitar o som, o bot tenta enviar a figurinha sem som e explica o motivo.

## 📋 Comandos

| Comando | Resultado |
| --- | --- |
| `!som` ou `!fs` | Figurinha animada com som, quando a mídia tem áudio e o WhatsApp aceita o formato. |
| `!figsom` | Apelido de `!som`. |
| `!som 0:42` | Usa até 10 segundos a partir de 42 segundos. |
| `!som 0:42-0:47` | Usa somente o trecho entre 42 e 47 segundos. |
| `!som inteiro` | Enquadra o vídeo inteiro; pode deixar bordas transparentes. |
| `!fig`, `!figurinha`, `!f` ou `!s` | Figurinha comum, sem áudio. |
| `!fig link` ou `!som link` | Cria figurinha a partir de link público compatível do YouTube, TikTok ou Instagram. |
| `!ajuda`, `!help` ou `!comandos` | Mostra a ajuda dentro do WhatsApp. |

### Exemplos para enviar no WhatsApp

Você pode escrever o comando na legenda da mídia ou responder à mensagem que contém a mídia:

```text
Vídeo com som:
!som

Trecho de um vídeo:
!som 0:42-0:47

Vídeo sem corte para preencher o quadrado:
!som inteiro

Figurinha comum de uma foto:
!fig

Link público:
!som https://youtube.com/...
```

O padrão `!som` usa os primeiros 10 segundos. Para indicar um início, use segundos (`42`), minutos e segundos (`0:42`) ou horas, minutos e segundos (`1:02:03`). O limite de vídeo enviado pelo WhatsApp é 16 MB; para vídeos maiores, tente um link público compatível. Links podem deixar de funcionar quando uma plataforma muda o formato ou restringe o conteúdo.

## 🚀 Colocar para funcionar no Render

O deploy deste bot é um **Web Service com runtime Docker**. O `Dockerfile` instala FFmpeg e `yt-dlp`, inicia o bot e o servidor HTTP. O Render fornece `PORT`; o projeto já escuta nessa porta em `0.0.0.0` e usa `/health` para a verificação HTTP. Para esse caminho, use **Web Service** no painel do Render. Consulte a documentação oficial de [Web Services](https://render.com/docs/web-services) e [Docker](https://render.com/docs/docker).

### 1. Confira o repositório e a branch

O código fica em [`txlaele/bot-whatsapp-figurinhas-com-som`](https://github.com/txlaele/bot-whatsapp-figurinhas-com-som), na branch `main`.

**Se o serviço já existe no seu Render, não crie outro serviço para a mesma sessão do WhatsApp.** Um segundo bot conectado com a mesma sessão pode derrubar a conexão. Abra o serviço que você já usa e confirme que ele está ligado a esse repositório e à branch `main`.

Se ainda não existe um serviço:

1. Entre no [Render Dashboard](https://dashboard.render.com/) e escolha **+ New → Web Service**.
2. Conecte o GitHub, se o Render pedir, e selecione o repositório `txlaele/bot-whatsapp-figurinhas-com-som`.
3. Selecione a branch `main`.
4. Na configuração do serviço, escolha **Docker** como runtime/linguagem e deixe o Dockerfile como `./Dockerfile`.
5. Escolha um nome e uma região. Se quiser usar o plano gratuito, selecione **Free**.
6. Em **Advanced**, configure o health check path como `/health`.
7. Antes do deploy, adicione as variáveis da seção seguinte e clique em **Deploy Web Service**.

O Render detecta o `Dockerfile` e usa o comando `CMD` dele (`npm start`). Não precisa preencher Build Command ou Start Command personalizados. Variáveis sensíveis são configuradas no serviço, não no GitHub. Veja o fluxo oficial de [criação de Web Service](https://render.com/docs/web-services) e [deploy Docker](https://render.com/docs/docker).

### 2. Configure as variáveis do serviço

No Render, abra o serviço e acesse **Environment**. Configure estas variáveis:

| Variável | O que preencher |
| --- | --- |
| `QR_VIEW_USER` | Um nome de usuário para abrir `/pair`. |
| `QR_VIEW_PASSWORD` | Uma senha forte e exclusiva para `/pair`. |
| `OWNER_NUMBER` | Seu número com DDI e DDD, somente dígitos. Serve como lista permitida padrão se `ALLOWED_NUMBERS` estiver vazio. |
| `ALLOWED_NUMBERS` | Opcional. Números autorizados separados por vírgula. Deixe vazio para usar `OWNER_NUMBER`. |
| `AUTH_DIR` | Use `auth_info`, como no serviço atual. |
| `MAX_PENDING` | Limite de pedidos aguardando na fila. Use `5` para o padrão. |

Exemplo de formato para os números: `55` + DDD + número, sem `+`, espaços ou traços. Não coloque seus números ou senhas neste README, em mensagens públicas ou no GitHub.

Se `ALLOWED_NUMBERS` e `OWNER_NUMBER` ficarem vazios, qualquer pessoa que mandar comando para a conta conectada poderá usar o bot. Mensagens que você enviar pela própria conta, inclusive na conversa “Você”, são aceitas.

**Não defina `PORT` manualmente.** O Render fornece esse valor. O `Dockerfile` já inicia o bot e o servidor; `/health` é o caminho de verificação HTTP.

### 3. Faça o deploy

1. Salve as variáveis.
2. Abra a aba **Events** ou **Deploys** do serviço.
3. Aguarde o build da imagem Docker e o deploy terminarem.
4. Abra os logs. O servidor HTTP registra `Servidor HTTP pronto`; depois do QR ser aceito, o bot registra `Bot conectado`.

Quando o GitHub está ligado ao serviço e o auto deploy está ativo, um push para `main` inicia um novo deploy. Se não iniciar, use a opção de deploy manual no serviço do Render.

### 4. Confira o servidor HTTP

Abra no navegador:

```text
https://NOME-DO-SERVICO.onrender.com/health
```

Uma resposta parecida com `{"ok":true,"service":"bot-fig-whatsapp"}` confirma que o servidor HTTP está no ar. **Ela não confirma que o WhatsApp conectou**; para isso, veja a página `/pair` e os logs.

### 5. Escaneie o QR Code

1. Abra `https://NOME-DO-SERVICO.onrender.com/pair`.
2. Digite o usuário e a senha definidos em `QR_VIEW_USER` e `QR_VIEW_PASSWORD`.
3. No celular da conta que será conectada, abra **WhatsApp → Aparelhos conectados → Conectar um aparelho**.
4. Escaneie o QR exibido na página.
5. Aguarde a página mostrar **WhatsApp conectado**.

A página atualiza enquanto o QR está disponível e o esconde depois da conexão. Não compartilhe o QR nem as credenciais da página: quem escanear o QR pode vincular um dispositivo à sua conta.

### 6. Envie o primeiro comando

Abra a conversa “Você” no WhatsApp e envie uma foto com a legenda `!fig` ou um vídeo com a legenda `!som`. Você também pode responder ao vídeo com `!som`. O bot responde na mesma conversa.

Se estiver conectado mas não responder, mande uma mensagem nova depois do deploy. Mensagens antigas recebidas durante sincronização são ignoradas.

## 💻 Rodar no próprio computador

O computador precisa continuar ligado enquanto o bot estiver rodando. Para usar o Render, siga a seção anterior; não precisa instalar Node ou FFmpeg no computador.

### Requisitos

- Node.js **22.12 ou superior** ([download oficial](https://nodejs.org/)).
- FFmpeg e ffprobe com os encoders `libwebp_anim`, `libwebp`, `libopus` e `libx264`.
- Uma conta do WhatsApp para conectar.

### Windows

1. Instale Node.js 22.12 ou superior e abra um terminal novo.
2. Instale uma build completa do FFmpeg. Uma opção é abrir o PowerShell como usuário normal e executar:

   ```powershell
   winget install Gyan.FFmpeg
   ```

3. Feche e abra o terminal para atualizar o `PATH`.
4. Entre na pasta do projeto pelo terminal. Por exemplo:

   ```powershell
   cd "$HOME\OneDrive\Documentos\Bot fig"
   ```

5. Instale as dependências, crie o arquivo `.env` e abra-o para preencher as configurações:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   notepad .env
   ```

6. Preencha pelo menos `QR_VIEW_USER` e `QR_VIEW_PASSWORD` para abrir a página local. Se quiser restringir quem pode usar o bot, preencha `OWNER_NUMBER` ou `ALLOWED_NUMBERS`.
7. Inicie:

   ```powershell
   npm start
   ```

8. Abra `http://localhost:10000/pair`, entre com as credenciais e escaneie o QR. Um QR também aparece no terminal.

### Ubuntu/Debian

1. Instale Node.js 22.12 ou superior pela [página oficial do Node.js](https://nodejs.org/) ou por um gerenciador que forneça essa versão. Confirme no terminal:

   ```bash
   node --version
   ```

2. Instale FFmpeg e ffprobe:

   ```bash
   sudo apt update
   sudo apt install -y ffmpeg
   ```

3. Entre na pasta do projeto, instale as dependências e crie a configuração:

   ```bash
   cd /caminho/para/bot-figurinhas
   npm ci
   cp .env.example .env
   nano .env
   ```

4. Preencha `QR_VIEW_USER` e `QR_VIEW_PASSWORD`; opcionalmente, defina `OWNER_NUMBER` ou `ALLOWED_NUMBERS`.
5. Inicie o bot:

   ```bash
   npm start
   ```

6. Abra `http://localhost:10000/pair` no navegador e escaneie o QR com o celular.

Para parar o bot, pressione `Ctrl+C` no terminal. Nas próximas vezes, entre na pasta do projeto e rode `npm start` novamente.

### Conferir o FFmpeg

Se o bot disser que falta um encoder, confirme se a instalação contém os encoders exigidos:

```bash
ffmpeg -hide_banner -encoders
ffprobe -version
```

No Windows, use `findstr` para filtrar a lista:

```powershell
ffmpeg -hide_banner -encoders | findstr "libwebp libopus libx264"
```

Se FFmpeg não estiver no `PATH`, defina `FFMPEG_PATH` e `FFPROBE_PATH` no `.env` com o caminho completo dos executáveis.

## ⚙️ Variáveis de configuração

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `ALLOWED_NUMBERS` | vazio | Lista de números que podem usar o bot. Separe por vírgula. |
| `OWNER_NUMBER` | vazio | Lista permitida de compatibilidade quando `ALLOWED_NUMBERS` está vazio. |
| `STICKER_PACK_NAME` | `Figurinhas com som` | Nome exibido nos metadados da figurinha. |
| `STICKER_PUBLISHER` | vazio | Autor opcional dos metadados. |
| `AUTH_DIR` | `auth_info` no exemplo | Pasta da sessão do WhatsApp. Proteja-a como uma senha. |
| `QR_VIEW_USER` | vazio | Usuário da autenticação HTTP da página `/pair`. |
| `QR_VIEW_PASSWORD` | vazio | Senha da página `/pair`. Necessária para exibir o QR nessa página. |
| `MAX_PENDING` | `5` | Número máximo de pedidos na fila. |
| `FFMPEG_PATH` | `ffmpeg` no `PATH` | Caminho opcional para FFmpeg. |
| `FFPROBE_PATH` | `ffprobe` no `PATH` | Caminho opcional para ffprobe. |
| `YTDLP_PATH` | `yt-dlp` no `PATH` | Baixador opcional usado como alternativa para links. O Dockerfile instala `yt-dlp`. |
| `DEBUG` | `false` | Registra os tipos e tempos das mensagens sem imprimir o texto delas. |
| `LOG_LEVEL` | `info` no exemplo | Nível dos logs do Baileys e do servidor. |

O arquivo `.env.example` é um modelo. Em uso local, copie-o para `.env`; no Render, configure os valores em **Environment**. O `.env` real, `auth_info/` e `sessao/` são ignorados pelo Git e não devem ser publicados.

## 💤 Limites do plano gratuito do Render

Serviços gratuitos podem suspender após 15 minutos sem tráfego e levar cerca de um minuto para acordar quando chegam novas requisições. Um monitor externo consultando `/health` periodicamente pode reduzir a suspensão por inatividade, mas não evita reinícios nem garante conexão contínua com o WhatsApp. Veja os limites atuais na documentação do [plano gratuito do Render](https://render.com/docs/free).

### Manter o serviço ativo com UptimeRobot

O UptimeRobot pode consultar a rota pública `/health` em intervalos regulares. O plano gratuito do UptimeRobot verifica a cada 5 minutos; como o Render gratuito suspende serviços após 15 minutos sem tráfego de entrada, essas consultas podem evitar a suspensão por inatividade enquanto o monitor estiver ativo. Isso não impede reinícios do Render, limites de uso, deploys ou quedas do WhatsApp. A verificação também confirma apenas que o servidor HTTP respondeu — **não confirma que o WhatsApp está conectado**. Consulte o [guia oficial de monitores](https://help.uptimerobot.com/en/articles/11358364-how-to-create-your-first-monitor-on-uptimerobot-quick-setup-guide) e os [intervalos por plano](https://help.uptimerobot.com/en/articles/11360876-what-is-a-monitoring-interval-in-uptimerobot).

1. Abra [uptimerobot.com](https://uptimerobot.com/) e crie uma conta ou entre na sua.
2. No painel, clique em **+ Add New Monitor**.
3. Escolha o tipo **HTTP(s)**.
4. Preencha os campos:

   | Campo | Valor |
   | --- | --- |
   | Friendly Name | `Bot Fig - Render` |
   | URL | `https://NOME-DO-SERVICO.onrender.com/health` |
   | Monitoring Interval | `5 minutes` (intervalo do plano gratuito) |
   | Alert Contacts | Seu e-mail, se quiser receber avisos de queda e recuperação. |

   Troque `NOME-DO-SERVICO` pelo subdomínio real do seu Web Service. Use a rota `/health`; ela é pública e não precisa de usuário ou senha. Não use `/pair` como monitor: essa página exige autenticação.

5. Clique em **Create Monitor** e aguarde a primeira checagem. O estado esperado é **UP**.
6. Se aparecer **DOWN** logo após o serviço ter dormido, espere aproximadamente um minuto para o Render acordar e confira de novo.
7. Para confirmar a conexão do WhatsApp, abra separadamente `https://NOME-DO-SERVICO.onrender.com/pair` e veja se aparece **WhatsApp conectado**.

O sistema de arquivos do serviço gratuito é temporário: um reinício, suspensão ou novo deploy pode apagar `auth_info/`. Se isso acontecer, abra `/pair` e faça o pareamento novamente. Serviços gratuitos não aceitam disco persistente; planos compatíveis podem montar um disco em `/var/data` e usar `AUTH_DIR=/var/data/auth_info`. Veja a documentação de [discos persistentes](https://render.com/docs/disks).

## 🧰 Problemas comuns

| Problema | O que conferir |
| --- | --- |
| `/health` abre, mas o bot não responde | `/health` verifica só o servidor. Abra `/pair` e confirme **WhatsApp conectado**; confira também os logs. |
| `/pair` mostra erro 503 ou configuração ausente | Preencha `QR_VIEW_USER` e `QR_VIEW_PASSWORD` no serviço e reinicie o deploy. |
| `/pair` pede senha e não aceita | Use exatamente os valores atuais de `QR_VIEW_USER` e `QR_VIEW_PASSWORD`. Se o navegador guardou credenciais antigas, abra uma janela privada. |
| Página mostra “Aguardando QR” | Aguarde o Baileys iniciar e veja os logs. Se a sessão já estiver conectada, a página deve mostrar o estado conectado. |
| QR foi recusado ou expirou | Atualize `/pair` e escaneie o QR mais recente. |
| Bot conecta, mas ignora meu comando | Envie uma mensagem nova usando `!som`, `!fig` ou `!ajuda`. Verifique se `OWNER_NUMBER`/`ALLOWED_NUMBERS` permitem o remetente. |
| Figurinha chega sem som | O vídeo pode não ter áudio audível ou o WhatsApp pode ter recusado o formato experimental; o bot tenta mandar a figurinha comum como alternativa. |
| Link não funciona | Confira se o post é público e se veio do YouTube, TikTok ou Instagram. Tente enviar o vídeo diretamente se a plataforma tiver mudado. |
| Erro de arquivo grande | Vídeos enviados pelo WhatsApp precisam ter até 16 MB. Tente um trecho menor ou um link público. |
| Erro de encoder/FFmpeg | Instale uma build completa do FFmpeg com `libwebp_anim`, `libwebp`, `libopus` e `libx264`; consulte os logs do deploy. |
| Desconectou depois de um deploy no Render gratuito | O armazenamento pode ter sido apagado. Abra `/pair` e conecte a conta outra vez. |

## 🔐 Privacidade e avisos

- `auth_info/` contém a sessão do WhatsApp. Não envie essa pasta a ninguém nem a publique no GitHub.
- Proteja `/pair` com usuário e senha; a página mostra um QR que autoriza um aparelho conectado.
- O cliente Baileys não é oficial do WhatsApp. O formato de figurinha com som é experimental e pode mudar.
- O projeto-base informa que uma alternativa para alguns links do TikTok pode consultar o serviço SSSTik. Prefira enviar o arquivo diretamente se não quiser usar um fallback externo.
- O projeto não promete disponibilidade contínua no plano gratuito do Render.

## 📁 Estrutura do projeto

```text
├── Dockerfile             imagem do Render com Node.js, FFmpeg e yt-dlp
├── .env.example           modelo das variáveis locais
├── src/
│   ├── bot.ts             conexão, comandos, fila e reconexão
│   ├── commands.ts        aliases, menu e leitura das mensagens
│   ├── convert.ts         conversão de mídia e extração de áudio
│   ├── ffmpeg.ts          validação e execução do FFmpeg/ffprobe
│   ├── link-download.ts   obtenção de vídeos por link
│   ├── queue.ts           limite e fila de pedidos
│   ├── qr-page.ts         estado do QR
│   ├── server.ts          /health e página autenticada /pair
│   ├── sound-sticker.ts   envio experimental da figurinha com som
│   ├── webp.ts            validação e metadados EXIF
│   └── cli.ts             conversão local sem conectar ao WhatsApp
└── scripts/
    └── bench.ts           medição local da conversão
```

O projeto derivado mantém a licença MIT do repositório-base; consulte [LICENSE](LICENSE) e [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
