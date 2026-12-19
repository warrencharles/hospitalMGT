import { useEffect, useState } from 'react';
import { apiFetch, clearAuth, getSavedUser, getToken, hasPerm, saveAuth } from './api.js';
import { useRealtimeSync } from './useRealtimeSync.js';
import Modal from './Modal.jsx';
import LoginView from './components/LoginView.jsx';
import DashboardView from './components/DashboardView.jsx';
import RegistrationVisitsView from './components/RegistrationVisitsView.jsx';
import BillingView from './components/BillingView.jsx';
import NursingView from './components/NursingView.jsx';
import ConsultationView from './components/ConsultationView.jsx';
import LaboratoryView from './components/LaboratoryView.jsx';
import RadiologyView from './components/RadiologyView.jsx';
import PharmacyView from './components/PharmacyView.jsx';
import ReportsView from './components/ReportsView.jsx';
import UsersView from './components/UsersView.jsx';
import AuditTrailView from './components/AuditTrailView.jsx';
import SystemSettingsView from './components/SystemSettingsView.jsx';
import MyAccountView from './components/MyAccountView.jsx';
import SystemOverviewView from './components/SystemOverviewView.jsx';
import SecurityView from './components/SecurityView.jsx';
import BackupView from './components/BackupView.jsx';
import ApprovalsView from './components/ApprovalsView.jsx';
import { useConfirm } from './confirm.jsx';

const ICONS = {
  dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  registration: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  billing: 'M3 7h18v12H3zM3 11h18M7 15h4',
  nursing: 'M12 21s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z',
  consultation: 'M6 3v6a4 4 0 0 0 8 0V3M10 13v3a4 4 0 0 0 8 0v-2M18 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  laboratory: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3',
  radiology: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5',
  pharmacy: 'M10.5 20.5l-7-7a4.9 4.9 0 0 1 7-7l7 7a4.9 4.9 0 0 1-7 7zM8.5 8.5l7 7',
  reports: 'M5 21V10M12 21V4M19 21v-8',
  approvals: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9',
  audit: 'M9 12l2 2 4-4M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  users: 'M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  security: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z',
  backup: 'M4 7c0-2 3.6-3 8-3s8 1 8 3-3.6 3-8 3-8-1-8-3zM4 7v10c0 2 3.6 3 8 3s8-1 8-3V7M4 12c0 2 3.6 3 8 3s8-1 8-3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  account: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
};

function Icon({ name }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

const ROLE_LABELS = {
  system_admin: 'System Administrator',
  hospital_admin: 'Hospital Administrator',
  receptionist: 'Receptionist',
  cashier: 'Cashier',
  nurse: 'Nurse',
  doctor: 'Doctor',
  lab_tech: 'Laboratory Technician',
  radiologist: 'Radiology Personnel',
  pharmacist: 'Pharmacist',
  accountant: 'Accountant',
  auditor: 'Auditor',
};

const NAV_GROUPS = [
  { title: null, items: [{ id: 'dashboard', label: 'Dashboard', perms: ['dashboard.view'] }] },
  {
    title: 'Patient Care',
    items: [
      { id: 'registration', label: 'Patients & Visits', perms: ['patients.view', 'visits.view'] },
      { id: 'nursing', label: 'Nursing & Triage', perms: ['nursing.view'] },
      { id: 'consultation', label: 'Consultation', perms: ['consultation.view'] },
      { id: 'laboratory', label: 'Laboratory', perms: ['lab.view'] },
      { id: 'radiology', label: 'Radiology', perms: ['radiology.view'] },
      { id: 'pharmacy', label: 'Pharmacy', perms: ['pharmacy.dispense', 'pharmacy.stock', 'pharmacy.approve_adjustment', 'audit.findings'] },
    ],
  },
  {
    title: 'Finance, Reports & Audit',
    items: [
      { id: 'approvals', label: 'Approvals', perms: ['billing.approve_adjustment', 'pharmacy.approve_adjustment', 'admin.access_approve', 'patients.approve_merge'] },
      { id: 'billing', label: 'Billing & Payments', perms: ['billing.create_invoice', 'billing.collect_payment', 'billing.claims_pay', 'billing.approve_adjustment', 'services.manage', 'reports.reconciliation'] },
      { id: 'reports', label: 'Reports', perms: ['reports.operational', 'reports.clinical', 'reports.financial', 'billing.personal_report'] },
      { id: 'audit', label: 'Audit Trail', perms: ['audit.view'] },
    ],
  },
  {
    title: 'Administration',
    items: [
      { id: 'users', label: 'Users & Access', perms: ['admin.users'] },
      { id: 'security', label: 'Security', perms: ['admin.security', 'audit.view'] },
      { id: 'backup', label: 'Backup & Recovery', perms: ['admin.backup', 'admin.backup_status'] },
      { id: 'settings', label: 'Configuration', perms: ['admin.settings', 'admin.departments'] },
    ],
  },
];

const ACCOUNT_ITEM = { id: 'account', label: 'My Account', perms: null };

export default function App() {
  const confirm = useConfirm();
  const [user, setUser] = useState(() => (getToken() ? getSavedUser() : null));
  const [activeTab, setActiveTab] = useState('dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [emModal, setEmModal] = useState(false);
  const [emReason, setEmReason] = useState('');
  const [clinicInfo, setClinicInfo] = useState({
    clinic_name: 'JUPITER POLYCLINIC',
    tagline: 'Hospital Information Management System',
    currency: 'TZS',
  });
  const [notifications, setNotifications] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState(0);

  function loadClinicAndAlerts() {
    apiFetch('/api/health')
      .then((h) => {
        if (h?.clinic_name) setClinicInfo(h);
      })
      .catch(() => {});
    if (getToken()) {
      apiFetch('/api/notifications')
        .then((n) => setNotifications(Array.isArray(n) ? n : []))
        .catch(() => {});
      apiFetch('/api/approvals')
        .then((c) => setPendingApprovals(Object.values(c || {}).reduce((a, b) => a + b, 0)))
        .catch(() => {});
    }
  }

  useEffect(() => {
    loadClinicAndAlerts();
    if (!getToken()) return;
    apiFetch('/api/me')
      .then((res) => {
        if (res?.user) {
          const updated = {
            id: res.user.uid,
            username: res.user.username,
            full_name: res.user.full_name,
            role: res.user.role,
            permissions: res.user.permissions || [],
          };
          saveAuth(getToken(), updated);
          setUser(updated);
        }
      })
      .catch(() => {
        clearAuth();
        setUser(null);
      });
  }, []);

  useRealtimeSync(loadClinicAndAlerts, 1500);

  function notify(msg) {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? '' : curr));
    }, 3400);
  }

  function handleLogin(token, loggedUser) {
    saveAuth(token, loggedUser);
    setUser(loggedUser);
    setActiveTab('dashboard');
    loadClinicAndAlerts();
  }

  async function handleLogout() {
    const ok = await confirm({ title: 'Sign out?', message: 'Any unsaved entries on this screen will be lost.', confirmLabel: 'Sign out' });
    if (!ok) return;
    try {
      await apiFetch('/api/logout', { method: 'POST', body: '{}' });
    } catch {
      // ignore
    }
    clearAuth();
    setUser(null);
  }

  async function requestEmergencyAccess(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/emergency-access', { method: 'POST', body: JSON.stringify({ reason: emReason }) });
      const me = await apiFetch('/api/me');
      if (me?.user) {
        const updated = {
          id: me.user.uid,
          username: me.user.username,
          full_name: me.user.full_name,
          role: me.user.role,
          permissions: me.user.permissions || [],
          emergency_active: me.user.emergency_active,
        };
        saveAuth(getToken(), updated);
        setUser(updated);
      }
      notify('Emergency clinical access granted for 60 minutes (Audited)');
      setEmModal(false);
      setEmReason('');
    } catch (err) {
      notify(err.message);
    }
  }

  function selectTab(tabId) {
    setActiveTab(tabId);
    setMenuOpen(false);
  }

  if (!user) {
    return <LoginView onLogin={handleLogin} />;
  }

  const visibleGroups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((item) => !item.perms || hasPerm(user, ...item.perms)) }))
    .filter((g) => g.items.length > 0);
  const registrar = hasPerm(user, 'patients.create');
  const allItems = [...visibleGroups.flatMap((g) => g.items), ACCOUNT_ITEM];
  const currentLabel = (activeTab === 'registration' && !registrar ? 'Patient Records' : allItems.find((n) => n.id === activeTab)?.label) || 'Dashboard';
  const isSystemAdmin = user.role === 'system_admin';
  const initials = user.full_name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="app-layout">
      <div className={`sidebar-backdrop ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)} />

      <aside className={`sidebar no-print ${menuOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">JP</div>
          <div>
            <h2>{clinicInfo.clinic_name}</h2>
            <small>HMIS</small>
          </div>
        </div>

        <nav className="nav-list">
          {visibleGroups.map((g) => (
            <div key={g.title || 'main'} className="nav-group">
              {g.title && <div className="nav-group-title">{g.title}</div>}
              {g.items.map((item) => (
                <button key={item.id} className={`nav-item ${activeTab === item.id ? 'active' : ''}`} onClick={() => selectTab(item.id)}>
                  <Icon name={item.id} />
                  {item.id === 'registration' && !registrar ? 'Patient Records' : item.label}
                  {item.id === 'approvals' && pendingApprovals > 0 && <span className="count-pill" style={{ marginLeft: 'auto' }}>{pendingApprovals}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className={`nav-item ${activeTab === 'account' ? 'active' : ''}`} onClick={() => selectTab('account')}>
            <Icon name="account" />
            My Account
          </button>
          <div className="user-chip">
            <div className="avatar">{initials}</div>
            <div className="user-chip-text">
              <strong>{user.full_name}</strong>
              <small>{ROLE_LABELS[user.role] || user.role}</small>
            </div>
          </div>
          <button className="btn btn-secondary btn-sm" style={{ width: '100%' }} onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar no-print">
          <div className="topbar-left">
            <button className="btn btn-secondary btn-sm mobile-menu-btn" onClick={() => setMenuOpen(true)}>
              Menu
            </button>
            <div>
              <h1>{currentLabel}</h1>
              <div className="topbar-sub">{today}</div>
            </div>
          </div>

          <div className="toolbar">
            {hasPerm(user, 'nursing.record', 'consultation.write') && !user.emergency_active && (
              <button className="btn btn-danger btn-sm" onClick={() => setEmModal(true)}>
                Emergency Access
              </button>
            )}
            {user.emergency_active && (
              <span className="badge badge-danger">Emergency Access Active</span>
            )}
            <div className="notif-popover">
              <button className="btn btn-secondary btn-sm" onClick={() => setNotifOpen((o) => !o)}>
                Alerts{notifications.length > 0 && <span className="count-pill">{notifications.length}</span>}
              </button>
              {notifOpen && (
                <div className="notif-menu">
                  <strong style={{ display: 'block', marginBottom: 8 }}>Operational Alerts</strong>
                  {notifications.length === 0 ? (
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}>No active alerts.</div>
                  ) : (
                    notifications.map((n, idx) => (
                      <div key={idx} className={n.type === 'danger' ? 'alert-error' : 'alert-warning'} style={{ marginBottom: 8 }}>
                        <strong>{n.category}:</strong> {n.message}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="content">
          {activeTab === 'dashboard' && isSystemAdmin && (
            <SystemOverviewView user={user} notify={notify} goTo={selectTab} />
          )}
          {activeTab === 'dashboard' && !isSystemAdmin && (
            <DashboardView user={user} currency={clinicInfo.currency} notify={notify} goTo={selectTab} />
          )}
          {activeTab === 'registration' && <RegistrationVisitsView user={user} notify={notify} />}
          {activeTab === 'billing' && (
            <BillingView user={user} currency={clinicInfo.currency} clinicName={clinicInfo.clinic_name} notify={notify} />
          )}
          {activeTab === 'nursing' && <NursingView user={user} notify={notify} />}
          {activeTab === 'consultation' && <ConsultationView user={user} notify={notify} />}
          {activeTab === 'laboratory' && <LaboratoryView user={user} clinicName={clinicInfo.clinic_name} notify={notify} />}
          {activeTab === 'radiology' && <RadiologyView user={user} clinicName={clinicInfo.clinic_name} notify={notify} />}
          {activeTab === 'pharmacy' && <PharmacyView user={user} currency={clinicInfo.currency} notify={notify} />}
          {activeTab === 'reports' && <ReportsView currency={clinicInfo.currency} clinicName={clinicInfo.clinic_name} notify={notify} />}
          {activeTab === 'users' && <UsersView currentUser={user} notify={notify} />}
          {activeTab === 'audit' && <AuditTrailView currentUser={user} notify={notify} />}
          {activeTab === 'approvals' && <ApprovalsView user={user} currency={clinicInfo.currency} notify={notify} onChange={loadClinicAndAlerts} />}
          {activeTab === 'security' && <SecurityView currentUser={user} notify={notify} />}
          {activeTab === 'backup' && <BackupView currentUser={user} notify={notify} />}
          {activeTab === 'settings' && <SystemSettingsView currentUser={user} notify={notify} />}
          {activeTab === 'account' && <MyAccountView currentUser={user} notify={notify} />}
        </main>
      </div>

      <Modal isOpen={emModal} onClose={() => setEmModal(false)} title="Audited Emergency Clinical Access" maxWidth={440}>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0 }}>
          Grants temporary 60-minute cross-department clinical access. This action is logged in the immutable audit trail.
        </p>
        <form onSubmit={requestEmergencyAccess}>
          <div className="form-field">
            <label>Clinical Emergency Reason *</label>
            <textarea className="textarea" rows="2" value={emReason} onChange={(e) => setEmReason(e.target.value)} required />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setEmModal(false)}>Cancel</button>
            <button type="submit" className="btn btn-danger">Activate Emergency Access</button>
          </div>
        </form>
      </Modal>

      {toast && <div className="toast no-print">{toast}</div>}
    </div>
  );
}
