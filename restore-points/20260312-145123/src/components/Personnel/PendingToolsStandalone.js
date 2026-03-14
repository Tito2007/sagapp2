import React, { useEffect, useState } from 'react';
import { getPendingLoansWithUsers } from '../../services/getPendingLoansWithUsers';

const getColorByHours = (hours) => {
  if (hours < 4) return 'bg-green-200';
  if (hours > 8) return 'bg-red-200';
  if (hours > 6) return 'bg-yellow-200';
  return 'bg-green-200';
};

export default function PendingToolsStandalone() {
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

  useEffect(() => {
    document.title = 'Herramientas Pendientes';
    // Eliminar cualquier scroll/margen del body para proyección
    document.body.style.margin = '0';
    document.body.style.background = '#f8fafc';
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.margin = '';
      document.body.style.background = '';
      document.body.style.overflow = '';
    };
  }, []);

  if (loading) return <div style={{padding: 32, fontSize: 24, textAlign: 'center'}}>Cargando...</div>;

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start' }}>
      <div style={{ width: '100%', maxWidth: 900, margin: '0 auto', padding: 0 }}>
        {pending.length === 0 ? (
          <div style={{textAlign: 'center', fontSize: 28, marginTop: 48}}>No hay herramientas pendientes.</div>
        ) : (
          <div style={{marginTop: 24}}>
            {pending.map(({ user, loans }) => (
              <div key={user.id} style={{border: '1px solid #e5e7eb', borderRadius: 12, background: '#fff', boxShadow: '0 2px 8px #0001', marginBottom: 24, padding: 24}}>
                <div style={{fontWeight: 600, fontSize: 22, marginBottom: 12}}>{user.name} ({user.payroll || user.nomina || user.id})</div>
                <div style={{display: 'flex', flexDirection: 'column', gap: 8}}>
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
                    let bg;
                    if (hours < 4) bg = '#bbf7d0';
                    else if (hours > 8) bg = '#fecaca';
                    else if (hours > 6) bg = '#fef08a';
                    else bg = '#bbf7d0';
                    return (
                      <div key={loan.id} style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 8, background: bg, fontSize: 18}}>
                        <span>{loan.toolName} ({loan.toolId})</span>
                        <span style={{fontSize: 16}}>{hours.toFixed(1)} h</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
