import React, { useEffect } from 'react';
import './QRFlash.css';

/**
 * Flash de pantalla completa durante 1 segundo al escanear QR.
 * result: 'success' | 'error' | 'warning' | null
 * message: texto a mostrar
 * onDone: callback al terminar
 */
function QRFlash({ result, message, onDone }) {
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => {
      onDone && onDone();
    }, 1000);
    return () => clearTimeout(timer);
  }, [result, onDone]);

  if (!result) return null;

  return (
    <div className={`qr-flash qr-flash--${result}`}>
      <div className="qr-flash-icon">
        {result === 'success' && '✓'}
        {result === 'error' && '✗'}
        {result === 'warning' && '⚠'}
      </div>
      {message && <div className="qr-flash-message">{message}</div>}
    </div>
  );
}

export default QRFlash;
