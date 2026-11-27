const DEFAULT_TIMEOUT_MS = 15_000;

export async function fetchText(url, { timeoutMs = DEFAULT_TIMEOUT_MS, headers = {}, maxBytes = 1_000_000 } = {}) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'BotFig/1.0 (+WhatsApp media utilities)', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Serviço externo respondeu HTTP ${response.status}.`);
  const announcedSize = Number(response.headers.get('content-length') || 0);
  if (announcedSize > maxBytes) throw new Error('A resposta do serviço externo é grande demais.');
  const body = await response.arrayBuffer();
  if (body.byteLength > maxBytes) throw new Error('A resposta do serviço externo é grande demais.');
  return new TextDecoder().decode(body);
}

export async function fetchJson(url, options = {}) {
  const text = await fetchText(url, {
    ...options,
    headers: { accept: 'application/json', ...options.headers },
  });
  try { return JSON.parse(text); } catch { throw new Error('O serviço externo devolveu uma resposta inválida.'); }
}

export function validatePublicUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Envie um link válido começando com https://.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('O link precisa usar HTTP/HTTPS e não pode conter credenciais.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const allowed = [
    'youtube.com', 'youtu.be', 'youtube-nocookie.com',
    'tiktok.com', 'instagram.com', 'facebook.com', 'fb.watch',
    'x.com', 'twitter.com', 'pinterest.com', 'pin.it', 'kwai.com', 'threads.net',
  ];
  if (!allowed.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
    throw new Error('Esse domínio não está liberado para download. Use YouTube, TikTok, Instagram, Facebook, X, Pinterest, Kwai ou Threads.');
  }
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[::1\])/i.test(host)) {
    throw new Error('Links para endereços locais não são aceitos.');
  }
  url.hash = '';
  return url;
}
