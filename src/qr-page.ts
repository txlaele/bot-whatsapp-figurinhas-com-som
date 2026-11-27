import QRCode from 'qrcode';

let currentQr: string | undefined;
let currentQrSvg: string | undefined;
let connectionStatus = 'starting';

/** Guarda o QR atual e prepara o SVG consumido pela página protegida do Web Service. */
export function setQr(qr: string): void {
  currentQr = qr;
  currentQrSvg = undefined;
  connectionStatus = 'waiting_qr';

  void QRCode.toString(qr, {
    type: 'svg',
    errorCorrectionLevel: 'H',
    margin: 4,
    width: 420,
  }).then(svg => {
    if (currentQr === qr) currentQrSvg = svg;
  }).catch(error => {
    console.error('Não foi possível preparar a imagem do QR:', error);
  });
}

export function markConnected(): void {
  currentQr = undefined;
  currentQrSvg = undefined;
  connectionStatus = 'connected';
}

export function markDisconnected(status = 'reconnecting'): void {
  currentQr = undefined;
  currentQrSvg = undefined;
  connectionStatus = status;
}

export function getPairingQrSvg(): string | undefined {
  return currentQrSvg;
}

export function getWhatsAppStatus(): string {
  return connectionStatus;
}
