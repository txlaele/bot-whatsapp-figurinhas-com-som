import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { logger } from './utils/logger.js';

function sendJson(response, statusCode, data, headOnly = false) {
  const body = JSON.stringify(data);
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(headOnly ? undefined : body);
}

function sendHtml(response, statusCode, html, headers = {}) {
  response.writeHead(statusCode, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store, no-cache, must-revalidate',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    ...headers,
  });
  response.end(html);
}

function hasValidBasicAuth(request, username, password) {
  const authorization = request.headers.authorization || '';
  const match = /^Basic\s+([A-Za-z0-9+/]+=*)$/i.exec(authorization);
  if (!match) return false;

  const expected = Buffer.from(`${username}:${password}`);
  const supplied = Buffer.from(match[1], 'base64');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function pairingPage(qrSvg, whatsappStatus) {
  const content = qrSvg
    ? `<h1>Conecte o WhatsApp</h1><p>Abra Aparelhos conectados no celular e escaneie este QR.</p><div class="qr">${qrSvg}</div><p class="hint">A página atualiza automaticamente enquanto o QR estiver ativo.</p>`
    : whatsappStatus === 'connected'
      ? '<h1>WhatsApp conectado</h1><p>O QR foi ocultado porque a sessão já está ativa.</p>'
      : whatsappStatus === 'configuration_missing'
        ? '<h1>Configure o acesso ao QR</h1><p>Defina QR_VIEW_USER e QR_VIEW_PASSWORD nas variáveis de ambiente do serviço.</p>'
      : '<h1>Aguardando QR</h1><p>O bot ainda não recebeu um QR do WhatsApp. Esta página tentará novamente em alguns segundos.</p>';

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="5">
  <title>Conectar Bot Fig</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #101820; color: #f4f7f9; font: 16px system-ui, sans-serif; }
    main { width: min(92vw, 520px); box-sizing: border-box; padding: 28px; text-align: center; }
    h1 { margin: 0 0 12px; font-size: 1.5rem; }
    p { line-height: 1.5; }
    .qr { display: inline-block; max-width: 100%; padding: 14px; background: #fff; border-radius: 12px; }
    .qr svg { display: block; width: min(78vw, 420px); height: auto; }
    .hint { color: #bac6ce; font-size: .9rem; }
  </style>
</head>
<body><main>${content}</main></body>
</html>`;
}

export function startHttpServer({ getPairingQrSvg, getWhatsAppStatus }) {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/pair') {
      if (request.method !== 'GET') {
        sendJson(response, 405, { error: 'method_not_allowed' }, request.method === 'HEAD');
        return;
      }

      const username = process.env.QR_VIEW_USER;
      const password = process.env.QR_VIEW_PASSWORD;
      if (!username || !password) {
        sendHtml(response, 503, pairingPage(null, 'configuration_missing'));
        return;
      }

      if (!hasValidBasicAuth(request, username, password)) {
        response.writeHead(401, {
          'www-authenticate': 'Basic realm="Bot Fig QR", charset="UTF-8"',
          'cache-control': 'no-store',
          'content-length': '0',
        });
        response.end();
        return;
      }

      sendHtml(response, 200, pairingPage(getPairingQrSvg(), getWhatsAppStatus()));
      return;
    }

    const isHealthRoute = pathname === '/' || pathname === '/health';
    if ((request.method !== 'GET' && request.method !== 'HEAD') || !isHealthRoute) {
      sendJson(response, 404, { error: 'not_found' }, request.method === 'HEAD');
      return;
    }

    sendJson(response, 200, {
      ok: true,
      service: 'bot-fig-whatsapp',
    }, request.method === 'HEAD');
  });

  const port = Number(process.env.PORT || 10000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT deve ser um inteiro entre 1 e 65535.');
  }

  server.listen(port, '0.0.0.0', () => {
    logger.info({ port }, 'Servidor HTTP pronto');
  });
  server.on('error', (error) => logger.error({ error }, 'Erro no servidor HTTP'));
  return server;
}
