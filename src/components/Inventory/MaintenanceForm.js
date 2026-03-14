import React, { useState } from 'react';

export default function MaintenanceForm({ tool, employees = [], onSave, onMarkOutOfMaintenance }) {
  const [form, setForm] = useState({
    technicianId: '',
    issue: '',
    photo: null,
    photoUrl: '',
  });
  const [preview, setPreview] = useState('');
  const [loading, setLoading] = useState(false);
  const [started, setStarted] = useState(false);

  const eligibleEmployees = employees.filter(
    emp => emp.role === 'admin' || emp.role === 'operador'
  );

  const handleChange = (e) => {
    const { name, value, files } = e.target;
    if (name === 'photo' && files[0]) {
      setForm(f => ({ ...f, photo: files[0] }));
      setPreview(URL.createObjectURL(files[0]));
    } else {
      setForm(f => ({ ...f, [name]: value }));
    }
  };

  const handleStart = async (e) => {
    e.preventDefault();
    if (!form.technicianId || !form.issue.trim()) {
      alert('Selecciona un técnico responsable y describe el problema.');
      return;
    }
    const operator = employees.find(emp => (emp.firestoreDocId || emp.id) === form.technicianId);
    setLoading(true);
    const ok = await onSave({
      technician: operator?.name || form.technicianId,
      technicianId: form.technicianId,
      technicianPhone: operator?.phone || '',
      issue: form.issue,
      photo: form.photo,
    });
    setLoading(false);
    if (ok) {
      setStarted(true);
    }
  };

  return (
    <form className="bg-white p-6 rounded shadow max-w-xl mx-auto" onSubmit={handleStart}>
      <h2 className="text-xl font-bold mb-4">Mantenimiento: {tool?.name || 'Herramienta'}</h2>

      {/* Info de la herramienta (solo lectura) */}
      <div className="mb-2">
        <label className="block font-semibold">Herramienta</label>
        <input type="text" value={tool?.name || ''} disabled className="form-input" />
      </div>
      {tool?.model && (
        <div className="mb-2">
          <label className="block font-semibold">Modelo</label>
          <input type="text" value={tool.model} disabled className="form-input" />
        </div>
      )}
      {tool?.brand && (
        <div className="mb-2">
          <label className="block font-semibold">Marca</label>
          <input type="text" value={tool.brand} disabled className="form-input" />
        </div>
      )}
      {tool?.serialNumber && (
        <div className="mb-2">
          <label className="block font-semibold">Serie</label>
          <input type="text" value={tool.serialNumber} disabled className="form-input" />
        </div>
      )}

      {/* Técnico responsable: dropdown */}
      <div className="mb-2">
        <label className="block font-semibold">Técnico Responsable *</label>
        <select
          name="technicianId"
          value={form.technicianId}
          onChange={handleChange}
          className="form-input"
          required
        >
          <option value="">— Selecciona un técnico —</option>
          {eligibleEmployees.map(emp => (
            <option key={emp.firestoreDocId || emp.id} value={emp.firestoreDocId || emp.id}>
              {emp.name}{emp.nomina ? ` (${emp.nomina})` : ''}{emp.role === 'admin' ? ' 🔑' : ''}
            </option>
          ))}
        </select>
      </div>

      {/* Foto (opcional) */}
      <div className="mb-2">
        <label className="block font-semibold">Foto de la herramienta (opcional)</label>
        <input type="file" name="photo" accept="image/*" onChange={handleChange} />
        {preview && <img src={preview} alt="preview" className="mt-2 max-h-40" />}
      </div>

      {/* Descripción del problema */}
      <div className="mb-4">
        <label className="block font-semibold">Problema / Notas técnicas *</label>
        <textarea
          name="issue"
          value={form.issue}
          onChange={handleChange}
          className="form-input"
          rows={3}
          placeholder="Describe qué se va a reparar o revisar…"
          required
        />
      </div>

      <div className="flex gap-2 flex-wrap">
        {!started && (
          <button
            type="submit"
            className="bg-amber-500 text-white px-4 py-2 rounded font-semibold"
            disabled={loading}
          >
            {loading ? '⏳ Enviando…' : '🛠️ Empezar mantenimiento'}
          </button>
        )}
        {started && onMarkOutOfMaintenance && (
          <button
            type="button"
            className="bg-green-600 text-white px-4 py-2 rounded font-semibold"
            onClick={onMarkOutOfMaintenance}
            disabled={loading}
          >
            ✅ Fuera de mantenimiento
          </button>
        )}
        {started && (
          <p className="text-sm text-green-700 font-medium self-center">
            ✔ Mantenimiento iniciado. Cuando termines, presiona "Fuera de mantenimiento".
          </p>
        )}
      </div>
    </form>
  );
}

