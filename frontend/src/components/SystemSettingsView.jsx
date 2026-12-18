import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';

export default function SystemSettingsView({ currentUser, notify }) {
  const canEditSettings = hasPerm(currentUser, 'admin.settings', 'admin.departments');
  const [settings, setSettings] = useState({});
  const [departments, setDepartments] = useState([]);
  const [deptForm, setDeptForm] = useState({ name: '', code: '' });

  async function loadAll() {
    try {
      const [s, d] = await Promise.all([apiFetch('/api/settings'), apiFetch('/api/departments')]);
      setSettings(s);
      setDepartments(d);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function saveSettings(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(settings) });
      notify('Clinic settings saved');
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function addDepartment(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/departments', { method: 'POST', body: JSON.stringify(deptForm) });
      notify('Department added');
      setDeptForm({ name: '', code: '' });
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <>
      {canEditSettings && (
        <div className="card">
          <div className="card-header"><h3>Facility Details</h3></div>
          <form onSubmit={saveSettings}>
            <div className="form-grid-3">
              <div className="form-field"><label>Clinic Name</label><input className="input" value={settings.clinic_name || ''} onChange={(e) => setSettings({ ...settings, clinic_name: e.target.value })} /></div>
              <div className="form-field"><label>Tagline</label><input className="input" value={settings.tagline || ''} onChange={(e) => setSettings({ ...settings, tagline: e.target.value })} /></div>
              <div className="form-field"><label>Currency</label><input className="input" value={settings.currency || ''} onChange={(e) => setSettings({ ...settings, currency: e.target.value })} /></div>
              <div className="form-field"><label>Address</label><input className="input" value={settings.address || ''} onChange={(e) => setSettings({ ...settings, address: e.target.value })} /></div>
              <div className="form-field"><label>Phone</label><input className="input" value={settings.phone || ''} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} /></div>
              <div className="form-field"><label>MRN Prefix</label><input className="input" value={settings.mrn_prefix || ''} onChange={(e) => setSettings({ ...settings, mrn_prefix: e.target.value })} /></div>
            </div>
            <div style={{ marginTop: 12 }}><button className="btn btn-primary" type="submit">Save Configuration</button></div>
          </form>
        </div>
      )}

      {canEditSettings && (
        <div className="card">
          <div className="card-header"><h3>Hospital Departments</h3></div>
          <form onSubmit={addDepartment} className="toolbar" style={{ marginBottom: 12 }}>
            <input className="input input-md-col" placeholder="Department Name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} required />
            <input className="input input-sm-col" placeholder="Code (e.g. ENT)" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} required />
            <button className="btn btn-primary" type="submit">+ Add Department</button>
          </form>
          <div className="toolbar" style={{ gap: 6 }}>
            {departments.map((d) => <span key={d.id} className="badge badge-info">{d.code} — {d.name}</span>)}
          </div>
        </div>
      )}

    </>
  );
}
