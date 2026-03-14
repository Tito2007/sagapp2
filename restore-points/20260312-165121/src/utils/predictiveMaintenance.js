/**
 * Escudo de Prevención — Motor de predicción de mantenimiento
 *
 * Algoritmo:
 *  1. Extrae todos los eventos de mantenimiento del historial de cada herramienta.
 *  2. Calcula el intervalo promedio entre mantenimientos (en días).
 *  3. Calcula cuántos días han pasado desde el último mantenimiento.
 *  4. Si la ratio (días_transcurridos / promedio_intervalo) >= 0.75, genera una alerta.
 *
 * Severidades:
 *  - 'info'     : ratio >= 0.75  (verde/aviso suave)
 *  - 'warning'  : ratio >= 0.85  (naranja — se recomienda revisión preventiva)
 *  - 'critical' : ratio >= 1.00  (rojo — ciclo superado, revisión urgente)
 */

export function computePredictiveAlerts(tools) {
  const alerts = [];

  for (const tool of tools) {
    // Los kits no se analizan directamente
    if (tool.isKit || tool.itemType === 'kit') continue;

    const history = Array.isArray(tool.history) ? tool.history : [];

    // Solo entradas de mantenimiento con fecha válida
    const maintenanceEvents = history
      .filter(h => h.type === 'maintenance')
      .map(h => {
        const raw = h.createdAt;
        if (!raw) return null;
        // Firestore Timestamp tiene .toDate(), o puede ser string/ms
        const date = raw?.toDate ? raw.toDate() : new Date(raw);
        return Number.isNaN(date.getTime()) ? null : date;
      })
      .filter(Boolean)
      .sort((a, b) => a - b);

    // Se necesitan al menos 2 eventos para calcular un intervalo promedio
    if (maintenanceEvents.length < 2) continue;

    // Intervalos en ms entre eventos consecutivos
    const intervals = [];
    for (let i = 1; i < maintenanceEvents.length; i++) {
      intervals.push(maintenanceEvents[i] - maintenanceEvents[i - 1]);
    }
    const avgIntervalMs = intervals.reduce((s, v) => s + v, 0) / intervals.length;
    const avgIntervalDays = avgIntervalMs / (1000 * 60 * 60 * 24);

    // Días desde el último mantenimiento
    const lastMaintenance = maintenanceEvents[maintenanceEvents.length - 1];
    const daysSinceLast = (Date.now() - lastMaintenance) / (1000 * 60 * 60 * 24);

    const ratio = daysSinceLast / avgIntervalDays;

    if (ratio < 0.75) continue;

    const severity = ratio >= 1.0 ? 'critical' : ratio >= 0.85 ? 'warning' : 'info';

    const roundedDays = Math.round(daysSinceLast);
    const roundedAvg = Math.round(avgIntervalDays);
    const pct = Math.min(Math.round(ratio * 100), 150); // cap visual en 150%

    let message;
    if (severity === 'critical') {
      message = `${tool.name || 'Herramienta'} superó su ciclo de mantenimiento. Lleva ${roundedDays} días sin revisión (ciclo promedio: ~${roundedAvg} días). Revisión urgente.`;
    } else if (severity === 'warning') {
      message = `${tool.name || 'Herramienta'} lleva ${roundedDays} días sin mantenimiento. Se recomienda revisión preventiva (ciclo promedio: ~${roundedAvg} días).`;
    } else {
      message = `${tool.name || 'Herramienta'} se acerca a su próximo ciclo de mantenimiento (${roundedDays}/${roundedAvg} días).`;
    }

    alerts.push({
      tool,
      ratio,
      pct,
      daysSinceLast: roundedDays,
      avgIntervalDays: roundedAvg,
      maintenanceCount: maintenanceEvents.length,
      lastMaintenance,
      severity,
      message,
    });
  }

  // Ordenar por urgencia descendente
  return alerts.sort((a, b) => b.ratio - a.ratio);
}
