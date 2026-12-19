import { useEffect, useState } from 'react';
import { useConfirm } from '../confirm.jsx';
import { apiFetch, hasPerm } from '../api.js';
import Modal from '../Modal.jsx';

const ROLES = [
  ['system_admin', 'System Administrator'],
  ['hospital_admin', 'Hospital Administrator'],
  ['receptionist', 'Receptionist'],
  ['cashier', 'Cashier'],
  ['nurse', 'Nurse'],
  ['doctor', 'Doctor'],
  ['lab_tech', 'Laboratory Technician'],
  ['radiologist', 'Radiology Personnel'],
  ['pharmacist', 'Pharmacist'],
  ['accountant', 'Accountant'],
  ['auditor', 'Auditor'],
];

const DEPARTMENTS = [
  'All Departments',
  'Administration',
  'General Outpatient',
  'Nursing & Triage',
  'Laboratory',
  'Radiology',
  'Pharmacy',
  'Billing & Accounts',
];

export default function UsersView({ currentUser, notify }) {
  const confirm = useConfirm();
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [rolesMatrix, setRolesMatrix] = useState([]);
  const [allPerms, setAllPerms] = useState([]);
  const [accessReqs, setAccessReqs] = useState([]);

  const [newUser, setNewUser] = useState({ username: '', full_name: '', password: '', role: 'receptionist', department: 'General Outpatient' });
  const [editUser, setEditUser] = useState(null);
  const [selectedRoles, setSelectedRoles] = useState([]);
  const [editDept, setEditDept] = useState('General Outpatient');
  const [grantPerm, setGrantPerm] = useState({ permission: '', expires_at: '', reason: '' });

  const canManageUsers = hasPerm(currentUser, 'admin.users');

  async function loadData() {
    try {
      const [u, r, ar] = await Promise.all([
        canManageUsers ? apiFetch('/api/users') : Promise.resolve([]),
        apiFetch('/api/roles'),
        apiFetch('/api/access-requests'),
      ]);
      setUsers(u);
      setRolesMatrix(r.roles || []);
      setAllPerms(r.all_permissions || []);
      setAccessReqs(ar);
      if (r.all_permissions?.[0] && !grantPerm.permission) {
        setGrantPerm((g) => ({ ...g, permission: r.all_permissions[0] }));
      }
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function createUser(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({ ...newUser, roles: [newUser.role] }),
      });
      notify('User account created');
      setNewUser({ username: '', full_name: '', password: '', role: 'receptionist', department: 'General Outpatient' });
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function toggleUserActive(u) {
    const ok = await confirm({
      title: u.is_active ? `Suspend ${u.full_name}?` : `Reactivate ${u.full_name}?`,
      message: u.is_active ? 'They will be signed out and unable to sign in until reactivated.' : 'They will be able to sign in again.',
      confirmLabel: u.is_active ? 'Suspend account' : 'Reactivate',
      tone: u.is_active ? 'danger' : 'primary',
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: u.is_active ? 0 : 1 }),
      });
      notify(`Account ${u.username} updated`);
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  function openEditAccess(u) {
    setEditUser(u);
    setSelectedRoles(u.roles || [u.role]);
    setEditDept(u.department || 'All Departments');
  }

  async function saveRolesAndDept(e) {
    e.preventDefault();
    if (selectedRoles.length === 0) {
      notify('Select at least one role');
      return;
    }
    try {
      await apiFetch(`/api/users/${editUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ roles: selectedRoles, department: editDept }),
      });
      notify(`Updated roles & department for ${editUser.username}`);
      setEditUser(null);
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function addGranularPerm(e) {
    e.preventDefault();
    try {
      await apiFetch(`/api/users/${editUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          grant_permission: grantPerm.permission,
          expires_at: grantPerm.expires_at ? grantPerm.expires_at.replace('T', ' ') + ':00' : '',
          reason: grantPerm.reason || 'Authorized grant',
        }),
      });
      notify(`Granted ${grantPerm.permission} to ${editUser.username}`);
      setGrantPerm({ ...grantPerm, expires_at: '', reason: '' });
      setEditUser(null);
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function revokeExtraPerm(userId, permId) {
    try {
      await apiFetch(`/api/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ revoke_permission_id: permId }),
      });
      notify('Permission revoked');
      setEditUser(null);
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function decideAccessReq(id, status) {
    try {
      await apiFetch(`/api/access-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(`Access request ${status.toLowerCase()}`);
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <>
      <div className="tabs">
        {canManageUsers && (
          <button className={`tab-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
            Staff Accounts ({users.length})
          </button>
        )}
        <button className={`tab-btn ${tab === 'roles' ? 'active' : ''}`} onClick={() => setTab('roles')}>
          Role Permission Bundles
        </button>
        <button className={`tab-btn ${tab === 'requests' ? 'active' : ''}`} onClick={() => setTab('requests')}>
          Access &amp; Suspension Requests ({accessReqs.filter((a) => a.status === 'Pending').length})
        </button>
      </div>

      {tab === 'users' && canManageUsers && (
        <div className="card">
          <div className="card-header"><h3>Staff Accounts (Multi-Role &amp; Granular Access)</h3></div>
          <form onSubmit={createUser} className="toolbar" style={{ marginBottom: 14 }}>
            <input className="input input-sm-col" placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} required />
            <input className="input input-md-col" placeholder="Full Name" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} required />
            <input type="password" className="input input-sm-col" placeholder="Password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} required />
            <select className="select input-md-col" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
              {ROLES.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
            </select>
            <select className="select input-md-col" value={newUser.department} onChange={(e) => setNewUser({ ...newUser, department: e.target.value })}>
              {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <button className="btn btn-primary" type="submit">+ Add User</button>
          </form>

          <div className="table-wrap">
            <table>
              <thead><tr><th>Username</th><th>Full Name</th><th>Roles</th><th>Department</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.username}</strong></td>
                    <td>{u.full_name}</td>
                    <td>
                      <div className="toolbar" style={{ gap: 4 }}>
                        {(u.roles || [u.role]).map((r) => <span key={r} className="badge badge-info">{r}</span>)}
                        {(u.extra_permissions || []).map((ep) => (
                          <span key={ep.id} className="badge badge-warning" title={ep.expires_at ? `Expires: ${ep.expires_at}` : 'Permanent'}>
                            +{ep.permission}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>{u.department || 'All Departments'}</td>
                    <td><span className={`badge ${u.is_active ? 'badge-success' : 'badge-danger'}`}>{u.is_active ? 'Active' : 'Suspended'}</span></td>
                    <td>
                      {u.id !== currentUser.id && (
                        <div className="toolbar">
                          <button className="btn btn-primary btn-sm" onClick={() => openEditAccess(u)}>Roles / Perms</button>
                          <button className="btn btn-secondary btn-sm" onClick={() => toggleUserActive(u)}>
                            {u.is_active ? 'Suspend' : 'Activate'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="card">
          <div className="card-header"><h3>Role Permission Bundles</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Role</th><th>Assigned Permissions</th></tr></thead>
              <tbody>
                {rolesMatrix.map((r) => (
                  <tr key={r.role}>
                    <td style={{ whiteSpace: 'nowrap' }}><strong>{r.label}</strong> <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.role}</div></td>
                    <td>
                      <div className="toolbar" style={{ gap: 4 }}>
                        {r.permissions.map((p) => <span key={p} className="badge badge-muted">{p}</span>)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'requests' && (
        <div className="card">
          <div className="card-header"><h3>Account Suspension &amp; Access Requests</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Target User</th><th>Request Type</th><th>Details</th><th>Requested By</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {accessReqs.length === 0 ? (
                  <tr><td colSpan="6" style={{ color: 'var(--muted)' }}>No access requests.</td></tr>
                ) : (
                  accessReqs.map((ar) => (
                    <tr key={ar.id}>
                      <td><strong>{ar.target_name}</strong> ({ar.target_username})</td>
                      <td>{ar.request_type}</td>
                      <td>{ar.details}</td>
                      <td>{ar.requested_by_name}</td>
                      <td><span className={`badge ${ar.status === 'Approved' ? 'badge-success' : ar.status === 'Rejected' ? 'badge-danger' : 'badge-warning'}`}>{ar.status}</span></td>
                      <td>
                        {ar.status === 'Pending' && canManageUsers && ar.requested_by !== currentUser.id && (
                          <div className="toolbar">
                            <button className="btn btn-primary btn-sm" onClick={() => decideAccessReq(ar.id, 'Approved')}>Approve</button>
                            <button className="btn btn-danger btn-sm" onClick={() => decideAccessReq(ar.id, 'Rejected')}>Reject</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        isOpen={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={editUser ? `Manage Access — ${editUser.full_name} (${editUser.username})` : ''}
      >
        {editUser && (
          <>
            <form onSubmit={saveRolesAndDept}>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Department Restriction</label>
                <select className="select" value={editDept} onChange={(e) => setEditDept(e.target.value)}>
                  {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Assigned Roles (Multi-Role Supported)</label>
                <div className="toolbar" style={{ gap: 8 }}>
                  {ROLES.map(([val, label]) => (
                    <label key={val} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5 }}>
                      <input
                        type="checkbox"
                        checked={selectedRoles.includes(val)}
                        onChange={(e) => {
                          setSelectedRoles((prev) =>
                            e.target.checked ? [...prev, val] : prev.filter((r) => r !== val)
                          );
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-sm">Save Roles &amp; Department</button>
            </form>

            <hr style={{ margin: '16px 0' }} />

            <form onSubmit={addGranularPerm}>
              <h4 style={{ margin: '0 0 8px' }}>Grant Granular / Temporary Permission</h4>
              <div className="form-grid">
                <div className="form-field">
                  <label>Permission</label>
                  <select className="select" value={grantPerm.permission} onChange={(e) => setGrantPerm({ ...grantPerm, permission: e.target.value })}>
                    {allPerms.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div className="form-field">
                  <label>Expires At (leave blank = permanent)</label>
                  <input type="datetime-local" className="input" value={grantPerm.expires_at} onChange={(e) => setGrantPerm({ ...grantPerm, expires_at: e.target.value })} />
                </div>
                <div className="form-field full">
                  <label>Reason</label>
                  <input className="input" placeholder="e.g., Weekend coverage" value={grantPerm.reason} onChange={(e) => setGrantPerm({ ...grantPerm, reason: e.target.value })} />
                </div>
              </div>
              <button type="submit" className="btn btn-accent btn-sm" style={{ marginTop: 10 }}>+ Grant Permission</button>
            </form>

            {(editUser.extra_permissions || []).length > 0 && (
              <div style={{ marginTop: 12 }}>
                <strong style={{ fontSize: 12 }}>Active Extra Permissions:</strong>
                <div className="toolbar" style={{ marginTop: 6 }}>
                  {editUser.extra_permissions.map((ep) => (
                    <button key={ep.id} type="button" className="btn btn-danger btn-sm" onClick={() => revokeExtraPerm(editUser.id, ep.id)}>
                      Revoke {ep.permission} {ep.expires_at ? `(exp ${ep.expires_at})` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditUser(null)}>Close</button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
