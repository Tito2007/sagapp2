import React, { useState } from 'react';

export default function MaintenanceForm({ tool, onSave }) {
  const [form, setForm] = useState({
    technician: '',
    materials: '',
    issue: '',
    fixed: 'sí',
    finalState: '',
    photo: null,
    photoUrl: '',
  });
  const [preview, setPreview] = useState('');

  const handleChange = (e) => {
    const { name, value, files } = e.target;
    if (name === 'photo' && files[0]) {
      setForm(f => ({ ...f, photo: files[0] }));
      setPreview(URL.createObjectURL(files[0]));
    } else {
      setForm(f => ({ ...f, [name]: value }));
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.technician || !form.issue || !form.finalState) {
      alert('Completa todos los campos obligatorios');
      return;
    }
    onSave(form);
  };

  return (
    <form className="bg-white p-6 rounded shadow max-w-xl mx-auto" onSubmit={handleSubmit}>
      <h2 className="text-xl font-bold mb-4">Ficha de Mantenimiento</h2>
      <div className="mb-2">
        <label className="block font-semibold">Foto de la herramienta *</label>
        <input type="file" name="photo" accept="image/*" onChange={handleChange} required />
        {preview && <img src={preview} alt="preview" className="mt-2 max-h-40" />}
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Modelo</label>
        <input type="text" value={tool?.model || ''} disabled className="form-input" />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Marca</label>
        <input type="text" value={tool?.brand || ''} disabled className="form-input" />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Serie</label>
        <input type="text" value={tool?.serialNumber || ''} disabled className="form-input" />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Técnico responsable *</label>
        <input type="text" name="technician" value={form.technician} onChange={handleChange} className="form-input" required />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Materiales/Insumos usados</label>
        <input type="text" name="materials" value={form.materials} onChange={handleChange} className="form-input" />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Fallo/Problema *</label>
        <textarea name="issue" value={form.issue} onChange={handleChange} className="form-input" required />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">¿Se arregló?</label>
        <select name="fixed" value={form.fixed} onChange={handleChange} className="form-input">
          <option value="sí">Sí</option>
          <option value="no">No</option>
        </select>
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Estado final *</label>
        <input type="text" name="finalState" value={form.finalState} onChange={handleChange} className="form-input" required />
      </div>
      <button type="submit" className="bg-green-600 text-white px-4 py-2 rounded mt-4">Guardar ficha</button>
    </form>
  );
}
