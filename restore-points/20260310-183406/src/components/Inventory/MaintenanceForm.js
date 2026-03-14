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

  const buildMaintenanceHtml = (record) => {
    const title = `Ficha de mantenimiento - ${tool?.name || 'Herramienta'}`;
    return `
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${title}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 20px; color: #0f172a; }
            h1 { font-size: 20px; margin-bottom: 16px; }
            .block { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
            .row { margin: 6px 0; }
            .label { font-weight: 700; }
            img { max-width: 260px; border-radius: 8px; margin-top: 8px; }
          </style>
        </head>
        <body>
          <h1>${title}</h1>
          <div class="block">
            <div class="row"><span class="label">Herramienta:</span> ${tool?.name || 'N/A'}</div>
            <div class="row"><span class="label">Serie:</span> ${tool?.serialNumber || tool?.serie || 'N/A'}</div>
            <div class="row"><span class="label">Modelo:</span> ${tool?.model || tool?.modelo || 'N/A'}</div>
            <div class="row"><span class="label">Marca:</span> ${tool?.brand || tool?.marca || 'N/A'}</div>
          </div>
          <div class="block">
            <div class="row"><span class="label">Técnico:</span> ${record.technician}</div>
            <div class="row"><span class="label">Materiales:</span> ${record.materials || 'N/A'}</div>
            <div class="row"><span class="label">Falla:</span> ${record.issue}</div>
            <div class="row"><span class="label">¿Se arregló?:</span> ${record.fixed}</div>
            <div class="row"><span class="label">Estado final:</span> ${record.finalState}</div>
            ${preview ? `<div class="row"><span class="label">Foto:</span><br/><img src="${preview}" /></div>` : ''}
          </div>
        </body>
      </html>
    `;
  };

  const printRecord = (record) => {
    const html = buildMaintenanceHtml(record);
    const printWindow = window.open('', '', 'width=900,height=700');
    if (!printWindow) return;
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const downloadRecord = (record) => {
    const html = buildMaintenanceHtml(record);
    const safeName = (tool?.name || 'herramienta').replace(/\s+/g, '-').toLowerCase();
    const fileDate = new Date().toISOString().slice(0, 10);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ficha-mantenimiento-${safeName}-${fileDate}.html`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleChange = (e) => {
    const { name, value, files } = e.target;
    if (name === 'photo' && files[0]) {
      setForm(f => ({ ...f, photo: files[0] }));
      setPreview(URL.createObjectURL(files[0]));
    } else {
      setForm(f => ({ ...f, [name]: value }));
    }
  };

  const handleSubmit = async (e, action = 'save') => {
    if (e) e.preventDefault();

    if (!form.technician || !form.issue || !form.finalState) {
      alert('Completa todos los campos obligatorios');
      return;
    }

    const saved = await onSave(form);
    if (!saved) {
      return;
    }

    if (action === 'print') {
      printRecord(form);
    }

    if (action === 'download') {
      downloadRecord(form);
    }
  };

  return (
    <form className="bg-white p-6 rounded shadow max-w-xl mx-auto" onSubmit={handleSubmit}>
      <h2 className="text-xl font-bold mb-4">Ficha de Mantenimiento</h2>
      <div className="mb-2">
        <label className="block font-semibold">Nombre de la herramienta</label>
        <input type="text" value={tool?.name || ''} disabled className="form-input" />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Foto de la herramienta *</label>
        <input type="file" name="photo" accept="image/*" onChange={handleChange} required />
        {preview && <img src={preview} alt="preview" className="mt-2 max-h-40" />}
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Modelo</label>
        <input type="text" value={tool?.model || tool?.modelo || ''} disabled className="form-input" />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Marca</label>
        <input type="text" value={tool?.brand || tool?.marca || ''} disabled className="form-input" />
      </div>
      <div className="mb-2">
        <label className="block font-semibold">Serie</label>
        <input type="text" value={tool?.serialNumber || tool?.serie || ''} disabled className="form-input" />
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
      <div className="mt-4 flex gap-2 flex-wrap">
        <button type="submit" className="bg-green-600 text-white px-4 py-2 rounded">Guardar ficha</button>
        <button type="button" onClick={(e) => handleSubmit(e, 'print')} className="bg-blue-600 text-white px-4 py-2 rounded">Guardar e imprimir</button>
        <button type="button" onClick={(e) => handleSubmit(e, 'download')} className="bg-slate-700 text-white px-4 py-2 rounded">Guardar y descargar</button>
      </div>
    </form>
  );
}
