import { createServer } from 'node:http';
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

export function startHttpServer() {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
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
