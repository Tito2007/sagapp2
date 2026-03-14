import React, { useEffect, useState } from 'react';
import { getPendingLoansWithUsers } from '../../services/getPendingLoansWithUsers';

const getColorByHours = (hours) => {
  if (hours < 4) return 'bg-green-200';
  if (hours > 8) return 'bg-red-200';
  if (hours > 6) return 'bg-yellow-200';
  return 'bg-green-200';
};

export default function PendingToolsPanel() {
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsub;
    setLoading(true);
    getPendingLoansWithUsers((data, unsubscribe) => {
      setPending(data);
      setLoading(false);
      unsub = unsubscribe;
    });
    return () => unsub && unsub();
  }, []);

  if (loading) return <div className="p-8">Cargando...</div>;

  const handleOpenStandalone = () => {
    if (window.electron && window.electron.openStandalonePendientes) {
      window.electron.openStandalonePendientes();
    } else {
      window.open('/standalone-pendientes', '_blank', 'width=900,height=900');
    }
  };

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-bold">Herramientas pendientes por empleado</h2>
        <button
          className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded shadow"
          onClick={handleOpenStandalone}
        >
          Abrir en otra ventana
        </button>
      </div>
      {pending.length === 0 ? (
        <div>No hay herramientas pendientes.</div>
      ) : (
        <div className="space-y-6">
          {pending.map(({ user, loans }) => (
            <div key={user.id} className="border rounded p-4 bg-white shadow">
              <div className="font-semibold text-lg mb-2">{user.name} ({user.payroll || user.id})</div>
              <div className="space-y-2">
                {loans.map((loan) => {
                  let loanDate = loan.loanDate;
                  if (loanDate && typeof loanDate.toMillis === 'function') {
                    loanDate = loanDate.toMillis();
                  } else if (loanDate instanceof Date) {
                    loanDate = loanDate.getTime();
                  } else if (typeof loanDate === 'number') {
                    // ya es timestamp
                  } else {
                    loanDate = Date.now();
                  }
                  const hours = (Date.now() - loanDate) / 3600000;
                  return (
                    <div key={loan.id} className={`flex items-center justify-between p-2 rounded ${getColorByHours(hours)}`}>
                      <span>{loan.toolName} ({loan.toolId})</span>
                      <span className="text-sm">{hours.toFixed(1)} h</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
