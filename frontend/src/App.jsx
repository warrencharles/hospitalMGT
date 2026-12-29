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
  nursing: 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7zM3.2 12h6.3l.5-1 2 4.5 2-7 1.5 3.5h5.3',
  consultation: 'M6 3v6a4 4 0 0 0 8 0V3M10 13v3a4 4 0 0 0 8 0v-2M18 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  laboratory: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3',
  radiology: 'M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10',
  pharmacy: 'M10.5 20.5l-7-7a4.9 4.9 0 0 1 7-7l7 7a4.9 4.9 0 0 1-7 7zM8.5 8.5l7 7',
  reports: 'M5 21V10M12 21V4M19 21v-8',
  approvals: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9',
  audit: 'M9 12l2 2 4-4M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  users: 'M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  security: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z',
  backup: 'M4 7c0-2 3.6-3 8-3s8 1 8 3-3.6 3-8 3-8-1-8-3zM4 7v10c0 2 3.6 3 8 3s8-1 8-3V7M4 12c0 2 3.6 3 8 3s8-1 8-3',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  sos: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v5M12 16h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  close: 'M6 6l12 12M18 6L6 18',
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
  const [nowSec, setNowSec] = useState(Math.floor(Date.now() / 1000));
  const [emConfirmEnd, setEmConfirmEnd] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [pendingConsultVisitId, setPendingConsultVisitId] = useState(null);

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
            emergency_active: res.user.emergency_active,
            emergency_expires: res.user.emergency_expires || 0,
          };
          saveAuth(getToken(), updated);
          setUser(updated);
        }
      })
      .catch(() => {
        // A 401 already cleared the stored token (api.js). Network blips must not sign anyone out.
        if (!getToken()) setUser(null);
      });
  }, []);

  useEffect(() => {
    if (!notifOpen) return undefined;
    const outside = (e) => { if (!e.target.closest?.('.notif-popover')) setNotifOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setNotifOpen(false); };
    document.addEventListener('mousedown', outside);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', outside); window.removeEventListener('keydown', esc); };
  }, [notifOpen]);

  useEffect(() => {
    const ended = () => {
      setUser(null);
      setToast('Your session ended. Please sign in again.');
    };
    window.addEventListener('hms:session-ended', ended);
    return () => window.removeEventListener('hms:session-ended', ended);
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
    reloadMe().catch(() => {});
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

  async function reloadMe() {
    const me = await apiFetch('/api/me');
    if (me?.user) {
      const updated = {
        id: me.user.uid,
        username: me.user.username,
        full_name: me.user.full_name,
        role: me.user.role,
        permissions: me.user.permissions || [],
        emergency_active: me.user.emergency_active,
        emergency_expires: me.user.emergency_expires || 0,
      };
      saveAuth(getToken(), updated);
      setUser(updated);
    }
  }

  async function requestEmergencyAccess(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/emergency-access', { method: 'POST', body: JSON.stringify({ reason: emReason }) });
      await reloadMe();
      notify('Emergency access is on for 60 minutes. Everything you open is recorded.');
      setEmModal(false);
      setEmReason('');
    } catch (err) {
      notify(err.message);
    }
  }

  async function endEmergencyAccess() {
    const ok = await confirm({ title: 'End emergency access?', message: 'You will go back to your normal permissions straight away.', confirmLabel: 'End emergency access' });
    if (!ok) return;
    try {
      await apiFetch('/api/emergency-access', { method: 'DELETE' });
      await reloadMe();
      notify('Emergency access ended');
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    const t = setInterval(() => {
      const n = Math.floor(Date.now() / 1000);
      setNowSec(n);
    }, 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (user?.emergency_active && user.emergency_expires && user.emergency_expires <= nowSec) reloadMe().catch(() => {});
  }, [nowSec]);

  // Phones: turn every table into stacked cards by labelling each cell with its column title.
  useEffect(() => {
    let timer;
    const enhance = () => {
      document.querySelectorAll('.table-wrap table').forEach((t) => {
        const heads = [...t.querySelectorAll('thead th')].map((h) => h.innerText.trim());
        t.querySelectorAll('tbody tr').forEach((tr) => {
          [...tr.children].forEach((td, i) => {
            if (td.tagName !== 'TD' || td.hasAttribute('colspan')) return;
            const label = heads[i] ?? '';
            if (td.dataset.label !== label) td.dataset.label = label;
            const multi = !td.querySelector('.action-cell') && (td.childElementCount > 1 || !!td.querySelector('div, br, table'));
            if (multi && td.dataset.multi !== '1') td.dataset.multi = '1';
            if (!multi && td.dataset.multi) delete td.dataset.multi;
          });
        });
      });
    };
    const mo = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(enhance, 60); });
    mo.observe(document.body, { childList: true, subtree: true });
    enhance();
    return () => { mo.disconnect(); clearTimeout(timer); };
  }, []);

  async function resolveAlert(n) {
    try {
      await apiFetch('/api/notifications/resolve', {
        method: 'POST',
        body: JSON.stringify({
          category: n.category,
          ref_type: n.ref_type || '',
          ref_id: n.ref_id || 0,
          alert_key: n.alert_key || '',
        }),
      });
      loadClinicAndAlerts();
    } catch (err) {
      notify(err.message);
    }
  }

  function alertTarget(n) {
    const can = (...p) => hasPerm(user, ...p);
    const first = (...pairs) => pairs.find(([perm]) => can(perm))?.[1] || null;
    switch (n.category) {
      case 'Low Stock': case 'Expiry Alert': return first(['pharmacy.view', 'pharmacy']);
      case 'Critical Lab': return first(['consultation.view', 'consultation'], ['lab.view', 'laboratory']);
      case 'Critical Imaging': return first(['consultation.view', 'consultation'], ['radiology.view', 'radiology']);
      case 'Approvals': return first(['billing.approve_adjustment', 'approvals'], ['pharmacy.approve_adjustment', 'approvals'], ['admin.access_approve', 'approvals'], ['patients.approve_merge', 'approvals']);
      case 'Locked Accounts': case 'Failed Sign-ins': return first(['admin.security', 'security']);
      case 'Backup Overdue': return first(['admin.backup', 'backup']);
      case 'New message':
        if (n.ref_type === 'lab') return first(['lab.process', 'laboratory'], ['consultation.view', 'consultation']);
        if (n.ref_type === 'radiology') return first(['radiology.process', 'radiology'], ['consultation.view', 'consultation']);
        if (n.ref_type === 'prescription') return first(['pharmacy.dispense', 'pharmacy'], ['consultation.view', 'consultation']);
        return first(['nursing.record', 'nursing'], ['consultation.view', 'consultation'], ['visits.view', 'registration']);
      default: return null;
    }
  }

  function selectTab(tabId) {
    setActiveTab(tabId);
    setMenuOpen(false);
  }

  function openConsultForVisit(visitId) {
    setPendingConsultVisitId(visitId);
    selectTab('consultation');
  }

  if (!user) {
    return <LoginView onLogin={handleLogin} />;
  }

  const visibleGroups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((item) => !item.perms || hasPerm(user, ...item.perms)) }))
    .filter((g) => g.items.length > 0);
  const registrar = hasPerm(user, 'patients.create');
  const emLeftMin = user.emergency_expires ? Math.min(60, Math.max(0, Math.ceil((user.emergency_expires - nowSec) / 60))) : 0;
  const allItems = [...visibleGroups.flatMap((g) => g.items), ACCOUNT_ITEM];
  const currentLabel = (activeTab === 'registration' && !registrar ? 'Patient Records' : allItems.find((n) => n.id === activeTab)?.label) || 'Dashboard';
  const isSystemAdmin = user.role === 'system_admin';
  const SHORT = { 'Patients & Visits': 'Patients', 'Patient Records': 'Patients', 'Nursing & Triage': 'Triage', 'Billing & Payments': 'Billing', 'Backup & Recovery': 'Backup', 'Users & Access': 'Users', Consultation: 'Consult', 'Audit Trail': 'Audit', Configuration: 'Setup', Laboratory: 'Lab' };
  const tabPool = visibleGroups.flatMap((g) => g.items);
  const primaryTabs = tabPool.slice(0, 4);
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
          <button type="button" className="icon-btn sidebar-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}><Icon name="close" /></button>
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
          {hasPerm(user, 'nursing.record', 'consultation.write', 'lab.process', 'radiology.process', 'pharmacy.dispense') && !user.emergency_active && (
            <button type="button" className="btn-emergency in-menu" onClick={() => { setMenuOpen(false); setEmModal(true); }}>
              <Icon name="sos" /><span>Emergency access</span>
            </button>
          )}
          <button className="btn btn-secondary btn-sm" style={{ width: '100%' }} onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </aside>

      <nav className="bottom-nav no-print" aria-label="Main">
        {primaryTabs.map((item) => (
          <button key={item.id} type="button" className={`bottom-tab ${activeTab === item.id ? 'active' : ''}`} onClick={() => selectTab(item.id)}>
            <span className="bt-icon"><Icon name={item.id} />{item.id === 'approvals' && pendingApprovals > 0 && <span className="bt-dot" />}</span>
            <span className="bt-label">{SHORT[item.label] || item.label}</span>
          </button>
        ))}
        <button type="button" className={`bottom-tab ${menuOpen || !primaryTabs.some((t) => t.id === activeTab) ? 'active' : ''}`} onClick={() => setMenuOpen(true)}>
          <span className="bt-icon"><Icon name="more" /></span>
          <span className="bt-label">More</span>
        </button>
      </nav>

      <div className="main-area">
        <header className="topbar no-print">
          <div className="topbar-left">
            <button type="button" className="icon-btn mobile-menu-btn" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
              <Icon name="menu" />
            </button>
            <div className="topbar-title">
              <h1>{currentLabel}</h1>
              <div className="topbar-sub">{today}</div>
            </div>
          </div>

          <div className="topbar-actions">
            {hasPerm(user, 'nursing.record', 'consultation.write', 'lab.process', 'radiology.process', 'pharmacy.dispense') && !user.emergency_active && (
              <button type="button" className="btn-emergency" aria-label="Emergency access" onClick={() => setEmModal(true)}>
                <Icon name="sos" /><span className="em-label">Emergency access</span><span className="em-short">SOS</span>
              </button>
            )}
            <div className="notif-popover">
              <button type="button" className="btn btn-secondary btn-sm alerts-btn" aria-label="Alerts" onClick={() => setNotifOpen((o) => !o)}>
                <Icon name="bell" /><span className="alerts-label">Alerts</span>{notifications.length > 0 && <span className="count-pill">{notifications.length}</span>}
              </button>
              {notifOpen && (
                <div className="notif-menu">
                  <strong style={{ display: 'block', marginBottom: 8 }}>Operational Alerts</strong>
                  {notifications.length === 0 ? (
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}>No active alerts.</div>
                  ) : (
                    notifications.map((n, idx) => {
                      const target = alertTarget(n);
                      return (
                        <div key={idx} className={`notif-item ${n.type === 'danger' ? 'alert-error' : n.type === 'info' ? 'alert-info' : 'alert-warning'}`}>
                          <button
                            type="button"
                            className="notif-main"
                            disabled={!target}
                            onClick={() => {
                              if (n.category === 'New message') resolveAlert(n);
                              if (target) { selectTab(target); setNotifOpen(false); }
                            }}
                          >
                            <strong>{n.category}</strong>
                            <span>{n.message}</span>
                            {target && <small>Open ›</small>}
                          </button>
                          {n.resolvable && (
                            <button
                              type="button"
                              className="link-btn"
                              style={{ alignSelf: 'flex-end', padding: '2px 0 0' }}
                              onClick={(e) => { e.stopPropagation(); resolveAlert(n); }}
                            >
                              {n.category === 'New message' ? 'Mark read' : 'Mark solved'}
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {user.emergency_active && (
          <div className="em-banner no-print" role="status">
            <div className="em-banner-text">
              <strong><Icon name="sos" /> Emergency access is ON{emLeftMin > 0 ? `, ${emLeftMin} min left` : ''}</strong>
              <span>You can open any patient&apos;s full clinical history, and nurses and doctors can treat unpaid patients now (billed later). Everything is recorded with your reason and shown to management.</span>
            </div>
            <button type="button" className="btn btn-danger btn-sm" onClick={endEmergencyAccess}>End now</button>
          </div>
        )}

        <main className="content">
          {activeTab === 'dashboard' && isSystemAdmin && (
            <SystemOverviewView user={user} notify={notify} goTo={selectTab} />
          )}
          {activeTab === 'dashboard' && !isSystemAdmin && (
            <DashboardView user={user} currency={clinicInfo.currency} notify={notify} goTo={selectTab} />
          )}
          {activeTab === 'registration' && <RegistrationVisitsView user={user} notify={notify} goTo={selectTab} onOpenConsultation={openConsultForVisit} />}
          {activeTab === 'billing' && (
            <BillingView user={user} currency={clinicInfo.currency} clinicName={clinicInfo.clinic_name} notify={notify} />
          )}
          {activeTab === 'nursing' && <NursingView user={user} notify={notify} goTo={selectTab} onOpenConsultation={openConsultForVisit} />}
          {activeTab === 'consultation' && <ConsultationView user={user} notify={notify} pendingVisitId={pendingConsultVisitId} onClearPendingVisit={() => setPendingConsultVisitId(null)} />}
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

      <Modal isOpen={emModal} onClose={() => setEmModal(false)} title="Emergency clinical access" maxWidth={460}>
        <div className="em-explain">
          <div><strong>What it does</strong><span>Opens any patient&apos;s full clinical history. Nurses and doctors can also treat an unpaid patient straight away; the charges stay open for the cashier.</span></div>
          <div><strong>How long</strong><span>60 minutes. You can end it sooner from the red bar at the top.</span></div>
          <div><strong>Who is told</strong><span>Your reason is saved in the audit trail and shown to the Hospital Administrator and the Auditor.</span></div>
        </div>
        <form onSubmit={requestEmergencyAccess}>
          <div className="chips">
            {['Unconscious patient', 'Cardiac arrest', 'Severe bleeding', 'Difficulty breathing', 'Trauma'].map((r) => (
              <button type="button" key={r} className={`chip ${emReason === r ? 'on' : ''}`} onClick={() => setEmReason(r)}>{r}</button>
            ))}
          </div>
          <div className="form-field">
            <label>Reason for emergency access *</label>
            <textarea className="textarea" rows="2" minLength={5} value={emReason} onChange={(e) => setEmReason(e.target.value)} placeholder="Choose above or write the reason" required />
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setEmModal(false)}>Cancel</button>
            <button type="submit" className="btn btn-danger">Turn on emergency access</button>
          </div>
        </form>
      </Modal>

      {toast && <div className="toast no-print">{toast}</div>}
    </div>
  );
}
