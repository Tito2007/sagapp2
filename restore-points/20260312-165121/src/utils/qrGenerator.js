import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';

/**
 * Genera un código QR en formato imagen
 * @param {string} text - Texto o ID para encodificar
 * @param {object} options - Opciones de configuración del QR
 * @returns {Promise<string>} - Data URL de la imagen QR
 */
export async function generateQRCode(text, options = {}) {
  try {
    const defaultOptions = {
      errorCorrectionLevel: 'H',
      type: 'image/png',
      quality: 0.95,
      margin: 1,
      width: 300,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
      ...options,
    };

    const qrDataUrl = await QRCode.toDataURL(text, defaultOptions);
    return qrDataUrl;
  } catch (error) {
    console.error('Error generando QR:', error);
    throw error;
  }
}

/**
 * Genera QR para impresora térmica (formato optimizado)
 * @param {string} text - Texto a encodificar
 * @returns {Promise<string>} - Data URL optimizado para impresión
 */
export async function generatePrintableQR(text) {
  return generateQRCode(text, {
    width: 400,
    margin: 2,
    errorCorrectionLevel: 'H',
  });
}

/**
 * Descarga un QR como imagen PNG
 * @param {string} text - Texto del QR
 * @param {string} filename - Nombre del archivo
 */
export async function downloadQRCode(text, filename = 'qr-code.png') {
  try {
    const qrImage = await generateQRCode(text);
    const link = document.createElement('a');
    link.href = qrImage;
    link.download = filename;
    link.click();
  } catch (error) {
    console.error('Error descargando QR:', error);
  }
}

/**
 * Imprime un QR directamente
 * @param {string} text - Texto del QR
 * @param {string} label - Etiqueta para imprimir debajo del QR
 */
export async function printQRCode(text, label = '') {
  try {
    const qrImage = await generatePrintableQR(text);
    const printWindow = window.open('', '', 'width=300,height=400');
    printWindow.document.write(`
      <html>
        <head>
          <title>Imprimir QR</title>
          <style>
            body { margin: 10px; text-align: center; }
            img { width: 200px; height: 200px; }
            p { margin: 10px 0; font-weight: bold; font-size: 12px; }
          </style>
        </head>
        <body>
          <img src="${qrImage}" />
          <p>${label}</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  } catch (error) {
    console.error('Error imprimiendo QR:', error);
  }
}

function generateBarcodeDataUrl(text) {
  const value = String(text || '').trim();
  if (!value) {
    throw new Error('Codigo de barras vacio');
  }

  const canvas = document.createElement('canvas');
  JsBarcode(canvas, value, {
    format: 'CODE128',
    width: 2,
    height: 90,
    displayValue: true,
    fontSize: 16,
    margin: 8,
  });

  return canvas.toDataURL('image/png');
}

export async function downloadBarcode(text, filename = 'barcode.png') {
  try {
    const barcodeImage = generateBarcodeDataUrl(text);
    const link = document.createElement('a');
    link.href = barcodeImage;
    link.download = filename;
    link.click();
  } catch (error) {
    console.error('Error descargando codigo de barras:', error);
  }
}

export async function printBarcode(text, label = '') {
  try {
    const barcodeImage = generateBarcodeDataUrl(text);
    const printWindow = window.open('', '', 'width=420,height=320');
    if (!printWindow) {
      return;
    }

    printWindow.document.write(`
      <html>
        <head>
          <title>Imprimir Codigo de Barras</title>
          <style>
            body { margin: 10px; text-align: center; font-family: Arial, sans-serif; }
            img { width: 360px; height: auto; }
            p { margin: 10px 0; font-weight: bold; font-size: 12px; }
          </style>
        </head>
        <body>
          <img src="${barcodeImage}" />
          <p>${label}</p>
        </body>
      </html>
    `);

    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  } catch (error) {
    console.error('Error imprimiendo codigo de barras:', error);
  }
}
