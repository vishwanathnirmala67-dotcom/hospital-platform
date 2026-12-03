import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { isEmail } from '../validators.js';
import { Field, Alert, errorInfo } from '../components/ui.jsx';

export default function Hospitals() {
  const [list, setList] = useState([]);
  const [h, setH] = useState({ name: '', totalBeds: '' });
  const [a, setA] = useState({ name: '', email: '', password: '', hospitalId: '' });
  const [hErrs, setHErrs] = useState({});
  const [aErrs, setAErrs] = useState({});
  const [msg, setMsg] = useState({ kind: 'error', text: '' });

  const load = () => api('/api/admin/hospitals').then((r) => setList(r.data)).catch((e) => setMsg({ kind: 'error', text: e.message }));
  useEffect(() => { load(); }, []);

  const addHospital = async (e) => {
    e.preventDefault();
    const v = {};
    if (h.name.trim().length < 3) v.name = 'Enter the hospital name';
    if (!(Number(h.totalBeds) >= 1)) v.totalBeds = 'Enter the number of beds';
    setHErrs(v); if (Object.keys(v).length) return;
    try {
      await api('/api/admin/hospitals', { method: 'POST', body: { name: h.name, totalBeds: Number(h.totalBeds) } });
      setH({ name: '', totalBeds: '' }); setMsg({ kind: 'ok', text: 'Hospital added.' }); load();
    } catch (err) { const i = errorInfo(err); setHErrs(i.fields); setMsg({ kind: 'error', text: i.message }); }
  };

  const addAdmin = async (e) => {
    e.preventDefault();
    const v = {};
    if (a.name.trim().length < 2) v.name = 'Enter a name';
    if (!isEmail(a.email)) v.email = 'Enter a valid email';
    if (a.password.length < 8 || !/\d/.test(a.password) || !/[A-Za-z]/.test(a.password)) v.password = '8+ characters with letters and a digit';
    if (!a.hospitalId) v.hospitalId = 'Choose a hospital';
    setAErrs(v); if (Object.keys(v).length) return;
    try {
      await api('/api/admin/hospital-admins', { method: 'POST', body: { ...a, hospitalId: Number(a.hospitalId) } });
      setA({ name: '', email: '', password: '', hospitalId: '' }); setMsg({ kind: 'ok', text: 'Hospital admin created. They can sign in with that email and password.' });
    } catch (err) { const i = errorInfo(err); setAErrs(i.fields); setMsg({ kind: 'error', text: i.message }); }
  };

  return (
    <>
      <h1>Hospitals</h1>
      <Alert kind={msg.kind}>{msg.text}</Alert>
      <form className="card grid" onSubmit={addHospital} noValidate>
        <h2>Add hospital</h2>
        <Field label="Name" error={hErrs.name}><input value={h.name} onChange={(e) => setH({ ...h, name: e.target.value })} /></Field>
        <Field label="Total beds" error={hErrs.totalBeds}><input inputMode="numeric" value={h.totalBeds} onChange={(e) => setH({ ...h, totalBeds: e.target.value })} /></Field>
        <button type="submit">Add hospital</button>
      </form>
      <form className="card grid" onSubmit={addAdmin} noValidate>
        <h2>Create hospital admin login</h2>
        <p className="muted" style={{ gridColumn: '1 / -1', margin: 0 }}>A hospital admin sees only their own hospital's dashboard, doctors and appointments - never patient records or prescriptions.</p>
        <Field label="Name" error={aErrs.name}><input value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} /></Field>
        <Field label="Hospital" error={aErrs.hospitalId}>
          <select value={a.hospitalId} onChange={(e) => setA({ ...a, hospitalId: e.target.value })}>
            <option value="">Select…</option>
            {list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="Login email" error={aErrs.email}><input type="email" value={a.email} onChange={(e) => setA({ ...a, email: e.target.value })} /></Field>
        <Field label="Temporary password" error={aErrs.password}><input type="password" autoComplete="new-password" value={a.password} onChange={(e) => setA({ ...a, password: e.target.value })} /></Field>
        <button type="submit">Create login</button>
      </form>
      <div className="card table-wrap">
        <table><thead><tr><th>ID</th><th>Hospital</th><th>Beds</th></tr></thead>
          <tbody>{list.map((x) => <tr key={x.id}><td>{x.id}</td><td>{x.name}</td><td>{x.totalBeds}</td></tr>)}</tbody></table>
      </div>
    </>
  );
}
