// QR Scanner Utilities
// Este módulo maneja la lectura de códigos QR desde el dispositivo USB

export class QRScanner {
  constructor() {
    this.buffer = '';
    this.timeout = null;
    this.isListening = false;
  }

  start(onDetected) {
    if (this.isListening) return;

    this.isListening = true;
    document.addEventListener('keydown', (e) => {
      this.handleKeyDown(e, onDetected);
    });
  }

  stop() {
    this.isListening = false;
    document.removeEventListener('keydown', this.handleKeyDown);
  }

  handleKeyDown(event, onDetected) {
    const char = event.key;

    // Alt + S = Reset del scanner
    if (event.altKey && event.key === 's') {
      this.buffer = '';
      event.preventDefault();
      return;
    }

    // Ignorar si no es un carácter normal
    if (!char || char.length !== 1 || event.ctrlKey || event.metaKey) {
      return;
    }

    this.buffer += char;

    // Limpiar timeout anterior
    if (this.timeout) {
      clearTimeout(this.timeout);
    }

    // Si llega Enter, procesar el QR
    if (char === 'Enter' || event.code === 'Enter') {
      const qrCode = this.buffer.slice(0, -1).trim();
      if (qrCode) {
        onDetected(qrCode);
      }
      this.buffer = '';
      event.preventDefault();
      return;
    }

    // Timeout para limpiar buffer si no hay lectura en 3 segundos
    this.timeout = setTimeout(() => {
      this.buffer = '';
    }, 3000);
  }

  getBuffer() {
    return this.buffer;
  }

  clearBuffer() {
    this.buffer = '';
    if (this.timeout) {
      clearTimeout(this.timeout);
    }
  }
}

export default QRScanner;
