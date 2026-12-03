// public/js/app.js
// Main Controller, Role Switcher, State Management & Portal Routing

import { StudentPortal } from './studentPortal.js';
import { ParentPortal } from './parentPortal.js';
import { CaretakerPortal } from './caretakerPortal.js';
import { AdminPortal } from './adminPortal.js';
import { MessManagerPortal } from './messManagerPortal.js';
import { LaundryPortal } from './laundryPortal.js';

class SharpApp {
  constructor() {
    this.currentUser = null;
    this.demoUsers = null;
    this.currentPortalInstance = null;
    this.notifications = [];
    this.notificationTimer = null;
  }

  async init() {
    this.initTheme();
    this.initModal();
    this.attachHeaderEvents();
    this.renderHomePage();

    await this.fetchDemoUsers();
    await this.refreshHeaderBadge();
    this.renderDemoRolePills();

    // Always start on the login dashboard. The top debug switcher can still
    // impersonate users quickly without preserving a portal session on refresh.
    localStorage.removeItem('sharp-currentUser');
    this.renderHomePage();
    this.renderDemoRolePills();
  }

  initTheme() {
    let savedTheme = localStorage.getItem('sharp-theme');
    // If first time or set to legacy theme-dark default without explicit user toggle, default to theme-light
    if (!savedTheme || (savedTheme === 'theme-dark' && !localStorage.getItem('sharp-theme-user-set'))) {
      savedTheme = 'theme-light';
      localStorage.setItem('sharp-theme', 'theme-light');
    }
    document.body.className = savedTheme;

    const btnToggle = document.getElementById('btn-toggle-theme');
    const syncThemeToggle = (theme) => {
      if (!btnToggle) return;
      const isDark = theme === 'theme-dark';
      btnToggle.innerHTML = isDark
        ? '<i class="fa-solid fa-sun"></i> Switch to Light Theme'
        : '<i class="fa-solid fa-moon"></i> Switch to Dark Theme';
      btnToggle.title = isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme';
    };

    if (btnToggle) {
      syncThemeToggle(savedTheme);
      btnToggle.addEventListener('click', () => {
        const isDark = document.body.classList.contains('theme-dark');
        const nextTheme = isDark ? 'theme-light' : 'theme-dark';
        document.body.className = nextTheme;
        localStorage.setItem('sharp-theme', nextTheme);
        localStorage.setItem('sharp-theme-user-set', 'true');
        syncThemeToggle(nextTheme);
      });
    }
  }

  async fetchDemoUsers() {
    try {
      const res = await fetch('/api/auth/demo-users');
      this.demoUsers = await res.json();
    } catch (err) {
      console.error('Failed to load users:', err);
    }
  }

  async refreshHeaderBadge() {
    try {
      const res = await fetch('/api/allocation/status');
      const data = await res.json();
      const sem = data.semester || {};
      const semBadge = document.getElementById('header-semester-badge');
      const phaseChip = document.getElementById('header-phase-chip');

      if (semBadge && phaseChip) {
        if (sem.allotmentStatus === 'NOT_STARTED') {
          phaseChip.innerText = `Allotment: Not Started`;
          phaseChip.style.background = 'var(--warning-bg)';
          phaseChip.style.borderColor = 'var(--warning-border)';
          phaseChip.style.color = 'var(--warning)';
        } else if (sem.allotmentStatus === 'ENDED') {
          phaseChip.innerText = `Allotment: Ended`;
          phaseChip.style.background = 'var(--danger-bg)';
          phaseChip.style.borderColor = 'var(--danger-border)';
          phaseChip.style.color = 'var(--danger)';
        } else {
          phaseChip.innerText = `Phase ${sem.activePhase || 1}: ${this.getPhaseName(sem.activePhase || 1)}`;
          phaseChip.style.background = '';
          phaseChip.style.borderColor = '';
          phaseChip.style.color = '';
        }
      }
    } catch (err) {
      console.error('Failed to refresh semester badge:', err);
    }
  }

  getPhaseName(p) {
    const map = {
      1: 'Pre-Allocation',
      2: 'Cluster Formation',
      3: 'Eligibility Check',
      4: 'Room Selection',
      5: 'Conflict Resolution',
      6: 'Final Allocation',
      7: 'Fee Payment',
      8: 'Confirmed'
    };
    return map[p] || 'Allocation';
  }

  renderDemoRolePills() {
    const mount = document.getElementById('demo-role-pills');
    if (!mount || !this.demoUsers) return;

    const students = this.demoUsers.students || [];
    const parents = this.demoUsers.parents || [];
    const caretakers = this.demoUsers.caretakers || [];
    const messManagers = this.demoUsers.messManagers || [];
    const laundryStaff = this.demoUsers.laundryStaff || [];
    const admins = this.demoUsers.admins || [];

    const pills = [];

    // Add admins
    admins.forEach(a => {
      pills.push({ label: `Admin (${a.fullName.split(' ')[0]})`, user: a, icon: 'fa-user-shield' });
    });

    // Add registered caretakers
    caretakers.forEach(c => {
      pills.push({ label: `Caretaker (${c.hostelName?.split(' ')[0] || c.fullName.split(' ')[0]})`, user: c, icon: 'fa-building-user' });
    });

    // Add registered mess managers
    messManagers.forEach(m => {
      pills.push({ label: `Mess Manager (${m.messName?.split(' ')[0] || m.fullName.split(' ')[0]})`, user: m, icon: 'fa-utensils' });
    });

    laundryStaff.forEach(staff => {
      pills.push({ label: `Laundry Staff (${staff.hostelName?.split(' ')[0] || staff.fullName.split(' ')[0]})`, user: staff, icon: 'fa-shirt' });
    });

    // Add registered students
    students.forEach(s => {
      pills.push({ label: `Student (${s.fullName.split(' ')[0]})`, user: s, icon: 'fa-user-graduate' });
    });

    // Add registered parents
    parents.forEach(p => {
      pills.push({ label: `Parent (${p.fullName.split(' ')[0]})`, user: p, icon: 'fa-people-roof' });
    });

    if (pills.length === 0) {
      mount.innerHTML = `<span style="font-size: 0.72rem; color: var(--text-muted); padding: 4px 8px;">No debug accounts available yet. Register or reset seed data to add accounts.</span>`;
      return;
    }

    const activeIndex = pills.findIndex(p => p.user?.id === this.currentUser?.id);
    const activePill = activeIndex >= 0 ? pills[activeIndex] : null;

    mount.innerHTML = `
      <div class="demo-debug-dropdown" id="demo-debug-dropdown">
        <button class="demo-debug-trigger" id="btn-debug-switcher" title="Quick account switcher">
          <span><i class="fa-solid fa-bolt"></i> Quick Account</span>
          <strong>${activePill ? activePill.label : 'Select account'}</strong>
          <i class="fa-solid fa-chevron-down"></i>
        </button>
        <div class="demo-debug-menu" id="demo-debug-menu">
          ${pills.map((p, idx) => `
            <button class="demo-role-btn ${this.currentUser?.id === p.user?.id ? 'active' : ''}" data-idx="${idx}" title="Sign in as ${p.user.email}">
              <span>${p.label}</span>
              <small>${p.user.email}</small>
            </button>
          `).join('')}
        </div>
      </div>
    `;

    const dropdown = mount.querySelector('#demo-debug-dropdown');
    const trigger = mount.querySelector('#btn-debug-switcher');
    trigger?.addEventListener('click', (event) => {
      event.stopPropagation();
      const willShow = !dropdown?.classList.contains('show');
      dropdown?.classList.toggle('show', willShow);
      if (willShow) {
        setTimeout(() => {
          document.addEventListener('click', () => dropdown?.classList.remove('show'), { once: true });
        }, 0);
      }
    });

    mount.querySelectorAll('.demo-role-btn').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation();
        const idx = Number(btn.getAttribute('data-idx'));
        const selected = pills[idx]?.user;
        if (!selected) return;
        try {
          const res = await fetch('/api/auth/demo-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: selected.id }) });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Quick sign-in is unavailable');
          this.switchUser(data.user);
          this.renderDemoRolePills();
        } catch (error) { this.toast(error.message, 'danger'); }
      });
    });

  }

  // ═══════════════════════════════════════════════════════
  // HOME / LANDING PAGE
  // ═══════════════════════════════════════════════════════
  renderHomePage() {
    this.currentUser = null;
    localStorage.removeItem('sharp-currentUser');

    // Update Header
    const guestAuth = document.getElementById('header-auth-guest');
    const userAuth = document.getElementById('header-auth-user');
    if (guestAuth) guestAuth.style.display = 'flex';
    if (userAuth) userAuth.style.display = 'none';

    const mount = document.getElementById('portal-mount-point');
    if (!mount) return;

    mount.innerHTML = `
      <div class="home-container">
        <!-- Hero Section -->
        <div class="home-hero">
          <div class="hero-institute-tag">
            <i class="fa-solid fa-right-to-bracket"></i> SHARP Login Dashboard
          </div>
          <h1 class="hero-title">
            Sign in to your <br>
            <span class="hero-gradient-text">Hostel Portal</span>
          </h1>
          <p class="hero-desc">
            Choose a role to sign in or create an account. The quick account switcher in the top bar is available for testing and bypasses manual login.
          </p>
          <div class="hero-actions">
            <button class="hero-btn-primary" id="btn-hero-login">
              <i class="fa-solid fa-arrow-right-to-bracket"></i> Sign In
            </button>
            <button class="hero-btn-secondary" id="btn-hero-register">
              <i class="fa-solid fa-user-plus"></i> Register New User
            </button>
          </div>
        </div>

        <!-- Campus Scale Stats Ribbon -->
        <div class="home-stats-ribbon">
          <div class="stat-ribbon-item">
            <div class="stat-ribbon-icon"><i class="fa-solid fa-building"></i></div>
            <div class="stat-ribbon-text">
              <span class="stat-ribbon-val">11</span>
              <span class="stat-ribbon-lbl">Campus Hostels</span>
            </div>
          </div>
          <div class="stat-ribbon-item">
            <div class="stat-ribbon-icon"><i class="fa-solid fa-layer-group"></i></div>
            <div class="stat-ribbon-text">
              <span class="stat-ribbon-val">8</span>
              <span class="stat-ribbon-lbl">Floors per Hostel</span>
            </div>
          </div>
          <div class="stat-ribbon-item">
            <div class="stat-ribbon-icon"><i class="fa-solid fa-door-open"></i></div>
            <div class="stat-ribbon-text">
              <span class="stat-ribbon-val">50</span>
              <span class="stat-ribbon-lbl">Rooms per Floor</span>
            </div>
          </div>
          <div class="stat-ribbon-item">
            <div class="stat-ribbon-icon"><i class="fa-solid fa-cubes"></i></div>
            <div class="stat-ribbon-text">
              <span class="stat-ribbon-val">2,200</span>
              <span class="stat-ribbon-lbl">Room Suites (4,400 Rms)</span>
            </div>
          </div>
          <div class="stat-ribbon-item">
            <div class="stat-ribbon-icon"><i class="fa-solid fa-users"></i></div>
            <div class="stat-ribbon-text">
              <span class="stat-ribbon-val">8,800</span>
              <span class="stat-ribbon-lbl">Total Bed Capacity</span>
            </div>
          </div>
        </div>

        <!-- 4 Portals Overview Grid -->
        <div>
          <h2 class="home-portals-section-title">
            <i class="fa-solid fa-shapes"></i> Select Your Resident Portal
          </h2>
          <div class="home-portals-grid" style="margin-top: 16px;">
            
            <!-- 1. Student Portal Card -->
            <div class="home-portal-card">
              <div class="portal-card-header">
                <div class="portal-card-icon student"><i class="fa-solid fa-user-graduate"></i></div>
                <span class="portal-card-role-badge student">Student</span>
              </div>
              <h3 class="portal-card-title">Student Portal</h3>
              <p class="portal-card-desc">
                Register with your email and password. Enter your 10-digit roll number to auto-derive academic year, choose pre-allocation roommate preferences, pick suites on the airline-style seat map, and download digital QR gate passes.
              </p>
              <div class="portal-card-features">
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Secure Email and Password Login</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> 8-Floor Airline-Style Room Selection</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Digital QR Gate Passes & Maintenance Desk</div>
              </div>
              <div class="portal-card-actions">
                <button class="portal-card-btn-reg" id="btn-card-reg-student">
                  <i class="fa-solid fa-user-plus"></i> Register
                </button>
                <button class="portal-card-btn-login" id="btn-card-login-student">
                  Sign In
                </button>
              </div>
            </div>

            <!-- 2. Parent Portal Card -->
            <div class="home-portal-card">
              <div class="portal-card-header">
                <div class="portal-card-icon parent"><i class="fa-solid fa-people-roof"></i></div>
                <span class="portal-card-role-badge parent">Parent</span>
              </div>
              <h3 class="portal-card-title">Parent Portal</h3>
              <p class="portal-card-desc">
                Link to your child's account using their official 10-digit Roll Number and your email. Review and approve home leave requests with 1-click, authorize local late entries, and track digital passes.
              </p>
              <div class="portal-card-features">
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Student Roll Number Linking</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> 1-Click Home Leave & Outing Approvals</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Dual-Authority Local Entry Security</div>
              </div>
              <div class="portal-card-actions">
                <button class="portal-card-btn-reg" id="btn-card-reg-parent">
                  <i class="fa-solid fa-user-plus"></i> Register
                </button>
                <button class="portal-card-btn-login" id="btn-card-login-parent">
                  Sign In
                </button>
              </div>
            </div>

            <!-- 3. Caretaker Portal Card -->
            <div class="home-portal-card">
              <div class="portal-card-header">
                <div class="portal-card-icon caretaker"><i class="fa-solid fa-building-user"></i></div>
                <span class="portal-card-role-badge caretaker">Caretaker</span>
              </div>
              <h3 class="portal-card-title">Caretaker Portal</h3>
              <p class="portal-card-desc">
                Register as caretaker for any of the 11 campus hostels (Agira Hall, Anantam Hall, Hostel O, B, J, etc.). Monitor live 8-floor suite occupancy, execute cluster formation, run conflict resolution, and triage maintenance.
              </p>
              <div class="portal-card-features">
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> 11 Hostels 8-Floor Live Blueprint</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Cluster Formation & Conflict Resolver</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Local Entry Approvals & Complaint Desk</div>
              </div>
              <div class="portal-card-actions">
                <button class="portal-card-btn-reg" id="btn-card-reg-caretaker">
                  <i class="fa-solid fa-user-plus"></i> Register
                </button>
                <button class="portal-card-btn-login" id="btn-card-login-caretaker">
                  Sign In
                </button>
              </div>
            </div>

            <!-- 4. Administrator Portal Card -->
            <div class="home-portal-card">
              <div class="portal-card-header">
                <div class="portal-card-icon admin"><i class="fa-solid fa-user-shield"></i></div>
                <span class="portal-card-role-badge admin">Administrator</span>
              </div>
              <h3 class="portal-card-title">Hostel Board Admin</h3>
              <p class="portal-card-desc">
                Configure campus-wide allocation parameters, adjust academic year CGPA eligibility rules, manage semester deadlines, and oversee university-wide housing operations and audit trails.
              </p>
              <div class="portal-card-features">
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Dynamic Year/Gender/CGPA Rule Builder</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Universal Allocation Parameters</div>
                <div class="portal-card-feature-item"><i class="fa-solid fa-check"></i> Official College Admin Access</div>
              </div>
              <div class="portal-card-actions">
                <button class="portal-card-btn-reg" id="btn-card-login-admin" style="background: var(--info-bg); border-color: var(--info-border); color: var(--info);">
                  <i class="fa-solid fa-lock"></i> Admin Sign In
                </button>
              </div>
            </div>

          </div>
        </div>
      </div>
    `;

    // Attach Home Page Listeners
    document.getElementById('btn-hero-register')?.addEventListener('click', () => this.openRegisterModal('student'));
    document.getElementById('btn-hero-login')?.addEventListener('click', () => this.openLoginModal('student'));
    
    document.getElementById('btn-card-reg-student')?.addEventListener('click', () => this.openRegisterModal('student'));
    document.getElementById('btn-card-login-student')?.addEventListener('click', () => this.openLoginModal('student'));

    document.getElementById('btn-card-reg-parent')?.addEventListener('click', () => this.openRegisterModal('parent'));
    document.getElementById('btn-card-login-parent')?.addEventListener('click', () => this.openLoginModal('parent'));

    document.getElementById('btn-card-reg-caretaker')?.addEventListener('click', () => this.openRegisterModal('caretaker'));
    document.getElementById('btn-card-login-caretaker')?.addEventListener('click', () => this.openLoginModal('caretaker'));

    document.getElementById('btn-card-login-admin')?.addEventListener('click', () => this.openLoginModal('admin'));
  }

  switchUser(user) {
    if (!user) return;
    if (this.notificationTimer) clearInterval(this.notificationTimer);
    this.currentUser = user;
    localStorage.setItem('sharp-currentUser', JSON.stringify(user));

    // Update Header
    const guestAuth = document.getElementById('header-auth-guest');
    const userAuth = document.getElementById('header-auth-user');
    if (guestAuth) guestAuth.style.display = 'none';
    if (userAuth) userAuth.style.display = 'flex';

    const nameEl = document.getElementById('header-user-name');
    const roleEl = document.getElementById('header-user-role');
    const avatarEl = document.getElementById('header-user-avatar');
    const dropName = document.getElementById('dropdown-user-name');
    const dropEmail = document.getElementById('dropdown-user-email');

    const initials = (user.fullName || 'User').split(' ').map(n => n[0]).join('').slice(0, 2);

    if (nameEl) nameEl.innerText = user.fullName;
    if (roleEl) roleEl.innerText = user.role.toUpperCase();
    if (avatarEl) avatarEl.innerText = initials;
    if (dropName) dropName.innerText = user.fullName;
    if (dropEmail) dropEmail.innerText = user.email;

    this.toast(`Signed in as ${user.fullName} (${user.role.toUpperCase()})`, 'info');

    // Mount respective portal
    this.routePortal(user);
    this.loadNotifications();
    this.notificationTimer = setInterval(() => this.loadNotifications(), 10000);
    this.renderDemoRolePills();
  }

  routePortal(user) {
    if (user.role === 'student') {
      this.currentPortalInstance = new StudentPortal(this, user);
    } else if (user.role === 'parent') {
      this.currentPortalInstance = new ParentPortal(this, user);
    } else if (user.role === 'caretaker') {
      this.currentPortalInstance = new CaretakerPortal(this, user);
    } else if (user.role === 'admin') {
      this.currentPortalInstance = new AdminPortal(this, user);
    } else if (user.role === 'mess_manager') {
      this.currentPortalInstance = new MessManagerPortal(this, user);
    } else if (user.role === 'laundry_staff') {
      this.currentPortalInstance = new LaundryPortal(this, user);
    }

    if (this.currentPortalInstance) {
      this.currentPortalInstance.init();
    }
  }

  logout() {
    fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    if (this.notificationTimer) clearInterval(this.notificationTimer);
    this.notificationTimer = null;
    this.currentUser = null;
    this.notifications = [];
    localStorage.removeItem('sharp-currentUser');
    this.toast('You have logged out of your resident portal', 'info');
    this.renderHomePage();
    this.renderDemoRolePills();
  }

  async loadNotifications() {
    if (!this.currentUser) return;
    try {
      const { role, id } = this.currentUser;
      const res = await fetch(`/api/notifications/${encodeURIComponent(role)}/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(`Notification request failed (${res.status})`);
      const data = await res.json();
      this.notifications = Array.isArray(data) ? data : (data.notifications || []);
      const badge = document.getElementById('notif-badge');
      const list = document.getElementById('notif-list');

      const unreadCount = this.notifications.filter(n => !n.read).length;
      if (badge) {
        badge.innerText = unreadCount;
        badge.style.display = unreadCount > 0 ? 'block' : 'none';
      }

      if (list) {
        if (this.notifications.length === 0) {
          list.innerHTML = `<div class="empty-state">No notifications right now</div>`;
        } else {
          list.innerHTML = this.notifications.map(n => `
            <div class="notif-item ${n.read ? '' : 'unread'}">
              <div class="notif-msg">${n.message}</div>
              <div class="notif-time">${new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            </div>
          `).join('');
        }
      }
    } catch (err) {
      console.error('Failed to load notifications:', err);
    }
  }

  attachHeaderEvents() {
    // Reset Data
    const btnReset = document.getElementById('btn-reset-data');
    if (btnReset) {
      btnReset.addEventListener('click', async () => {
        if (confirm('Reset system data to initial clean database state?')) {
          await fetch('/api/admin/reset-data', { method: 'POST' });
          this.toast('Database restored to its initial state.', 'success');
          await this.fetchDemoUsers();
          await this.refreshHeaderBadge();
          this.renderHomePage();
          this.renderDemoRolePills();
        }
      });
    }

    // Brand Logo Click -> Go Home
    const btnGoHome = document.getElementById('btn-go-home');
    if (btnGoHome) {
      btnGoHome.addEventListener('click', () => {
        this.renderHomePage();
      });
    }

    // Header Guest Auth Buttons
    document.getElementById('btn-header-login')?.addEventListener('click', () => this.openLoginModal());
    document.getElementById('btn-header-register')?.addEventListener('click', () => this.openRegisterModal());

    // Header Logout Button
    document.getElementById('btn-logout')?.addEventListener('click', () => this.logout());

    // Notifications Dropdown Toggle
    const btnNotif = document.getElementById('btn-notif-bell');
    const notifDropdown = document.getElementById('notif-dropdown');
    if (btnNotif && notifDropdown) {
      btnNotif.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = notifDropdown.classList.toggle('show');
        document.getElementById('profile-dropdown')?.classList.remove('show');
        if (isOpen) this.loadNotifications();
      });
    }

    // Mark All Read
    const btnMarkRead = document.getElementById('btn-mark-all-read');
    if (btnMarkRead) {
      btnMarkRead.addEventListener('click', async (event) => {
        event.stopPropagation();
        if (!this.currentUser) return;
        try {
          const res = await fetch('/api/notifications/read-all', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: this.currentUser.role, userId: this.currentUser.id })
          });
          if (!res.ok) throw new Error(`Could not mark notifications read (${res.status})`);
          await this.loadNotifications();
        } catch (err) {
          console.error('Failed to mark notifications read:', err);
          this.toast('Could not mark notifications as read. Please try again.', 'danger');
        }
      });
    }

    // User Profile Dropdown Toggle
    const btnProfile = document.getElementById('btn-user-profile');
    const profileDropdown = document.getElementById('profile-dropdown');
    if (btnProfile && profileDropdown) {
      btnProfile.addEventListener('click', (e) => {
        e.stopPropagation();
        profileDropdown.classList.toggle('show');
        notifDropdown?.classList.remove('show');
      });
    }

    // Close Dropdowns on Click Outside
    document.addEventListener('click', () => {
      notifDropdown?.classList.remove('show');
      profileDropdown?.classList.remove('show');
    });

    // Login & Register Modals in Profile Menu
    document.getElementById('btn-open-login')?.addEventListener('click', () => this.openLoginModal());
    document.getElementById('btn-open-register')?.addEventListener('click', () => this.openRegisterModal());
  }

  // ═══════════════════════════════════════════════════════
  // LOGIN MODAL
  // ═══════════════════════════════════════════════════════
  openLoginModal(initialRole = 'student') {
    const students = this.demoUsers?.students || [];
    const parents = this.demoUsers?.parents || [];
    const caretakers = this.demoUsers?.caretakers || [];
    const messManagers = this.demoUsers?.messManagers || [];
    const laundryStaff = this.demoUsers?.laundryStaff || [];
    const admins = this.demoUsers?.admins || [];

    const allUsers = [...admins, ...caretakers, ...messManagers, ...laundryStaff, ...students, ...parents];

    let quickPicksHtml = '';
    if (allUsers.length > 0) {
      quickPicksHtml = `
        <div style="margin-top: 14px; padding-top: 14px; border-top: 1px dashed var(--border-color);">
          <span style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">
            Registered Accounts in Real Database:
          </span>
          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px;">
            ${allUsers.map(u => `
              <button class="btn btn-secondary btn-sm btn-quick-login" data-role="${u.role}" data-identifier="${u.role === 'student' ? u.rollNumber : u.email}" style="font-size: 0.72rem; padding: 3px 8px;">
                <strong>${u.fullName}</strong> (${u.role.toUpperCase()})
              </button>
            `).join('')}
          </div>
        </div>
      `;
    }

    const defaultIdentifier = initialRole === 'student'
      ? (allUsers.find(u => u.role === 'student')?.rollNumber || '')
      : (initialRole === 'admin' ? 'admin@thapar.edu' : (allUsers.find(u => u.role === initialRole)?.email || '')); 

    const modalBody = `
      <div class="form-group">
        <label class="form-label">Select Your Role</label>
        <select id="login-role" class="form-select">
          <option value="student" ${initialRole === 'student' ? 'selected' : ''}>Student</option>
          <option value="parent" ${initialRole === 'parent' ? 'selected' : ''}>Parent</option>
          <option value="caretaker" ${initialRole === 'caretaker' ? 'selected' : ''}>Hostel Caretaker</option>
          <option value="mess_manager" ${initialRole === 'mess_manager' ? 'selected' : ''}>Mess Manager</option>
          <option value="laundry_staff" ${initialRole === 'laundry_staff' ? 'selected' : ''}>Laundry Staff</option>
          <option value="admin" ${initialRole === 'admin' ? 'selected' : ''}>Administrator (Board)</option>
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" id="login-identifier-label">${initialRole === 'student' ? 'Roll Number' : 'Registered Email Address'}</label>
        <input type="text" id="login-identifier" class="form-input" value="${defaultIdentifier}">
      </div>
      <div class="form-group"><label class="form-label">Password</label><input type="password" id="login-password" class="form-input" autocomplete="current-password"></div>

      ${quickPicksHtml}
    `;

    this.openModal('Sign In to SHARP', modalBody, [
      {
        label: 'Sign In',
        class: 'btn-primary',
        onClick: async () => {
          const role = document.getElementById('login-role').value;
          const identifier = document.getElementById('login-identifier').value.trim();
          const password = document.getElementById('login-password').value;

          if (!identifier || !password) {
            this.toast(`Please enter your ${role === 'student' ? 'roll number' : 'email address'} and password`, 'warning');
            return;
          }

          try {
            const res = await fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role, identifier, password })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);

            this.closeModal();
            this.switchUser(data.user);
          } catch (err) {
            this.toast(err.message, 'danger');
          }
        }
      }
    ]);

    document.getElementById('login-role')?.addEventListener('change', event => {
      const label = document.getElementById('login-identifier-label');
      const input = document.getElementById('login-identifier');
      const role = event.target.value;
      if (label) label.textContent = role === 'student' ? 'Roll Number' : 'Registered Email Address';
      if (input) {
        input.type = role === 'student' ? 'text' : 'email';
        input.value = role === 'student'
          ? (students[0]?.rollNumber || '')
          : (role === 'admin' ? 'admin@thapar.edu' : (allUsers.find(user => user.role === role)?.email || ''));
      }
    });

    // Attach quick login clicks
    setTimeout(() => {
      document.querySelectorAll('.btn-quick-login').forEach(btn => {
        btn.addEventListener('click', () => {
          const role = btn.getAttribute('data-role');
          const identifier = btn.getAttribute('data-identifier');
          const sel = document.getElementById('login-role');
          const inp = document.getElementById('login-identifier');
          const label = document.getElementById('login-identifier-label');
          if (sel) sel.value = role;
          if (inp) inp.value = identifier;
          if (label) label.textContent = role === 'student' ? 'Roll Number' : 'Registered Email Address';
        });
      });
    }, 50);
  }

  // ═══════════════════════════════════════════════════════
  // REGISTRATION MODAL (Student, Parent, Caretaker)
  // ═══════════════════════════════════════════════════════
  openRegisterModal(initialRole = 'student') {
    let selectedRole = initialRole;

    const modalBody = `
      <!-- Role Switcher Tabs -->
      <div style="display: flex; gap: 8px; margin-bottom: 20px; background: var(--bg-secondary); border: 1px solid var(--border-color); padding: 4px; border-radius: var(--radius-md);">
        <button id="tab-reg-student" class="btn btn-sm ${initialRole === 'student' ? 'btn-primary' : 'btn-secondary'}" style="flex: 1;">
          <i class="fa-solid fa-graduation-cap"></i> Student
        </button>
        <button id="tab-reg-parent" class="btn btn-sm ${initialRole === 'parent' ? 'btn-primary' : 'btn-secondary'}" style="flex: 1;">
          <i class="fa-solid fa-people-roof"></i> Parent
        </button>
        <button id="tab-reg-caretaker" class="btn btn-sm ${initialRole === 'caretaker' ? 'btn-primary' : 'btn-secondary'}" style="flex: 1;">
          <i class="fa-solid fa-building-user"></i> Caretaker
        </button>
        <button id="tab-reg-mess-manager" class="btn btn-sm ${initialRole === 'mess_manager' ? 'btn-primary' : 'btn-secondary'}" style="flex: 1;">
          <i class="fa-solid fa-utensils"></i> Mess Manager
        </button>
        <button id="tab-reg-laundry" class="btn btn-sm ${initialRole === 'laundry_staff' ? 'btn-primary' : 'btn-secondary'}" style="flex: 1;">
          <i class="fa-solid fa-shirt"></i> Laundry Staff
        </button>
      </div>
      <div class="form-group"><label class="form-label">Create Password *</label><input type="password" id="register-password" class="form-input" minlength="8" autocomplete="new-password"><p style="font-size:.75rem;color:var(--text-muted);margin:6px 0 0;">Use at least 8 characters.</p></div>

      <!-- ================= 1. STUDENT REGISTRATION WORKFLOW ================= -->
      <div id="section-student-reg" style="display: ${initialRole === 'student' ? 'block' : 'none'};">
        <!-- Student account email and profile details -->
        <div id="step-student-details" style="display: block; background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 18px;">
          <div class="form-group">
            <label class="form-label">Email Address *</label>
            <input type="email" id="student-thapar-email" class="form-input" autocomplete="email">
            <small style="color: var(--text-muted);">Use this email together with your password to sign in.</small>
          </div>
          <div style="margin-bottom: 14px;">
            <strong style="font-size: 0.95rem; color: var(--success);">
              <i class="fa-solid fa-id-card"></i> Step 2: Complete Student Profile & Parent Details
            </strong>
          </div>

          <!-- Student Profile -->
          <div style="background: var(--bg-surface); border: 1px solid var(--border-color); padding: 12px; border-radius: var(--radius-sm); margin-bottom: 16px;">
            <span style="font-size: 0.75rem; font-weight: 700; color: var(--primary); text-transform: uppercase;">
              Student Academic Profile
            </span>
            <div class="grid-2" style="margin-top: 10px;">
              <div class="form-group">
                <label class="form-label">Student Full Name *</label>
                <input type="text" id="stu-fullname" class="form-input">
              </div>
              <div class="form-group">
                <label class="form-label">10-Digit Roll Number *</label>
                <input type="text" id="stu-rollno" class="form-input" style="font-family: var(--font-mono);">

              </div>
            </div>

            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">Academic Year *</label>
                <select id="stu-year" class="form-select">
                  <option value="1">1st Year (College Automated Allotment)</option>
                  <option value="2">2nd Year</option>
                  <option value="3" selected>3rd Year (Cluster Allocation)</option>
                  <option value="4">4th Year (Cluster Allocation)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Course / Branch *</label>
                <input type="text" id="stu-course" class="form-input" value="B.Tech Computer Science">
              </div>
            </div>

            <div class="grid-3">
              <div class="form-group">
                <label class="form-label">Gender *</label>
                <select id="stu-gender" class="form-select">
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Current Living Hostel *</label>
                <select id="stu-hostel" class="form-select">
                  <option value="Hostel A (Agira Hall)" data-gender="Male" data-years="3,4">Hostel A (Agira Hall)</option>
                  <option value="Hostel M (Anantam Hall)" data-gender="Male" data-years="3,4">Hostel M (Anantam Hall)</option>
                  <option value="Hostel O" data-gender="Male" data-years="2,3,4" selected>Hostel O</option>
                  <option value="Hostel B" data-gender="Male" data-years="2,3,4">Hostel B</option>
                  <option value="Hostel J" data-gender="Male" data-years="2,3,4">Hostel J</option>
                  <option value="Hostel H" data-gender="Male" data-years="2,3,4">Hostel H</option>
                  <option value="Hostel Q" data-gender="Female" data-years="2,3,4">Hostel Q (Girls)</option>
                  <option value="Hostel N" data-gender="Female" data-years="2,3,4">Hostel N (Girls)</option>
                  <option value="Hostel E" data-gender="Female" data-years="2,3,4">Hostel E (Girls)</option>
                  <option value="Hostel F" data-gender="Male" data-years="1">Hostel F (First Year)</option>
                  <option value="Hostel G" data-gender="Female" data-years="1">Hostel G (First Year)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Room Number</label>
                <input type="text" id="stu-room" class="form-input" value="101">
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Current Academic CGPA</label>
              <input type="number" step="0.01" id="stu-cgpa" class="form-input" value="8.50">
            </div>
          </div>

          <!-- Parent Details -->
          <div style="background: var(--bg-surface); border: 1px solid var(--border-glow); padding: 12px; border-radius: var(--radius-sm); margin-bottom: 16px;">
            <span style="font-size: 0.75rem; font-weight: 700; color: var(--primary); text-transform: uppercase;">
              <i class="fa-solid fa-users"></i> Parent & Guardian Details
            </span>
            <div class="grid-2" style="margin-top: 10px;">
              <div class="form-group">
                <label class="form-label">Parent / Guardian Full Name *</label>
                <input type="text" id="stu-parent-name" class="form-input">
              </div>
              <div class="form-group">
                <label class="form-label">Parent Email Address *</label>
                <input type="email" id="stu-parent-email" class="form-input">
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Parent Contact Phone *</label>
              <input type="text" id="stu-parent-phone" class="form-input">
            </div>
          </div>

          <!-- Contact & Address -->
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Student Phone Number</label>
              <input type="text" id="stu-phone" class="form-input">
            </div>
            <div class="form-group">
              <label class="form-label">Home Address</label>
              <input type="text" id="stu-address" class="form-input">
            </div>
          </div>

          <button class="btn btn-primary" id="btn-student-submit-final" style="width: 100%; margin-top: 10px;">
            <i class="fa-solid fa-check"></i> Complete Registration & Launch Student Portal
          </button>
        </div>
      </div>

      <!-- ================= 2. PARENT REGISTRATION WORKFLOW ================= -->
      <div id="section-parent-reg" style="display: ${initialRole === 'parent' ? 'block' : 'none'};">
        <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 18px; margin-bottom: 18px;">
          <strong style="font-size: 0.95rem; color: var(--primary); display: block; margin-bottom: 4px;">
            <i class="fa-solid fa-link"></i> Connect to Your Child's Account
          </strong>
          <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 14px;">
            Parents register by verifying their student's official Roll Number and their own email ID.
          </p>

          <div class="form-group">
            <label class="form-label">Student's Official Roll Number *</label>
            <div style="display: flex; gap: 8px;">
              <input type="text" id="parent-student-roll" class="form-input" style="font-family: var(--font-mono); text-transform: uppercase;">
              <button class="btn btn-secondary btn-sm" id="btn-parent-lookup-student" style="white-space: nowrap;">
                <i class="fa-solid fa-magnifying-glass"></i> Verify Student
              </button>
            </div>
          </div>

          <!-- Student Lookup Live Result Card -->
          <div id="parent-student-lookup-card" style="display: none; margin-bottom: 14px;">
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Parent Full Name *</label>
              <input type="text" id="parent-fullname" class="form-input">
            </div>
            <div class="form-group">
              <label class="form-label">Parent Email ID *</label>
              <input type="email" id="parent-email" class="form-input">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Parent Contact Phone</label>
            <input type="text" id="parent-phone" class="form-input">
          </div>

          <button class="btn btn-primary" id="btn-parent-submit-final" style="width: 100%; margin-top: 10px;">
            <i class="fa-solid fa-user-plus"></i> Register Parent & Connect to Student
          </button>
        </div>
      </div>

      <!-- ================= 3. CARETAKER REGISTRATION WORKFLOW ================= -->
      <div id="section-caretaker-reg" style="display: ${initialRole === 'caretaker' ? 'block' : 'none'};">
        <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 18px; margin-bottom: 18px;">
          <strong style="font-size: 0.95rem; color: var(--warning); display: block; margin-bottom: 4px;">
            <i class="fa-solid fa-building-user"></i> Hostel Caretaker Registration
          </strong>
          <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 14px;">
            Register as hostel caretaker to oversee floor plans, cluster formation, room conflict resolution, and resident gate passes.
          </p>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Caretaker Full Name *</label>
              <input type="text" id="caretaker-fullname" class="form-input">
            </div>
            <div class="form-group">
              <label class="form-label">Official Email ID *</label>
              <input type="email" id="caretaker-email" class="form-input">
            </div>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Assigned Campus Hostel *</label>
              <select id="caretaker-hostel" class="form-select">
                <option value="Hostel M (Anantam Hall)" selected>Hostel M (Anantam Hall)</option>
                <option value="Hostel A (Agira Hall)">Hostel A (Agira Hall)</option>
                <option value="Hostel O">Hostel O</option>
                <option value="Hostel B">Hostel B</option>
                <option value="Hostel J">Hostel J</option>
                <option value="Hostel H">Hostel H</option>
                <option value="Hostel Q">Hostel Q (Girls)</option>
                <option value="Hostel N">Hostel N (Girls)</option>
                <option value="Hostel E">Hostel E (Girls)</option>
                <option value="Hostel F (First Year Boys)">Hostel F (First Year Boys)</option>
                <option value="Hostel G (First Year Girls)">Hostel G (First Year Girls)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Contact Phone Number</label>
              <input type="text" id="caretaker-phone" class="form-input">
            </div>
          </div>

          <button class="btn btn-primary" id="btn-caretaker-submit-final" style="width: 100%; margin-top: 10px; font-weight: 800;">
            <i class="fa-solid fa-building-user"></i> Register Caretaker & Open Hostel Dashboard
          </button>
        </div>
      </div>

      <!-- ================= 4. MESS MANAGER REGISTRATION WORKFLOW ================= -->
      <div id="section-mess-manager-reg" style="display: ${initialRole === 'mess_manager' ? 'block' : 'none'};">
        <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 18px; margin-bottom: 18px;">
          <strong style="font-size: 0.95rem; color: var(--primary); display: block; margin-bottom: 4px;">
            <i class="fa-solid fa-utensils"></i> Mess Manager Registration
          </strong>
          <p style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 14px;">Register for the mess you are responsible for to manage feedback and meal service.</p>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Full Name *</label>
              <input type="text" id="mess-manager-fullname" class="form-input">
            </div>
            <div class="form-group">
              <label class="form-label">Official Email ID *</label>
              <input type="email" id="mess-manager-email" class="form-input">
            </div>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Assigned Mess *</label>
              <select id="mess-manager-mess" class="form-select">
                <option value="Hostel M (Anantam Hall) Mess">Hostel M (Anantam Hall) Mess</option>
                <option value="Hostel A (Agira Hall) Mess">Hostel A (Agira Hall) Mess</option>
                <option value="Hostel O Mess">Hostel O Mess</option>
                <option value="Hostel B Mess">Hostel B Mess</option>
                <option value="Hostel J Mess">Hostel J Mess</option>
                <option value="Hostel H Mess">Hostel H Mess</option>
                <option value="Hostel Q Mess">Hostel Q Mess</option>
                <option value="Hostel N Mess">Hostel N Mess</option>
                <option value="Hostel E Mess">Hostel E Mess</option>
                <option value="Hostel F (First Year Boys) Mess">Hostel F (First Year Boys) Mess</option>
                <option value="Hostel G (First Year Girls) Mess">Hostel G (First Year Girls) Mess</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Contact Phone Number</label>
              <input type="text" id="mess-manager-phone" class="form-input">
            </div>
          </div>
          <button class="btn btn-primary" id="btn-mess-manager-submit" style="width: 100%; margin-top: 10px;">
            <i class="fa-solid fa-utensils"></i> Register & Open Mess Manager Portal
          </button>
        </div>
      </div>

      <div id="section-laundry-reg" style="display: ${initialRole === 'laundry_staff' ? 'block' : 'none'};">
        <div style="background: var(--bg-surface); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 18px;">
          <strong style="font-size: .95rem; color: var(--primary); display: block; margin-bottom: 12px;"><i class="fa-solid fa-shirt"></i> Laundry Staff Registration</strong>
          <div class="form-group"><label class="form-label">Full Name *</label><input type="text" id="laundry-staff-fullname" class="form-input"></div>
          <div class="form-group"><label class="form-label">Email *</label><input type="email" id="laundry-staff-email" class="form-input"></div>
          <div class="form-group"><label class="form-label">Assigned Hostel</label><select id="laundry-staff-hostel" class="form-select">
            <option value="">Select hostel</option>
            <option value="Hostel A (Agira Hall)">A</option>
            <option value="Hostel B">B</option>
            <option value="Hostel E">E</option>
            <option value="Hostel F (First Year Boys)">F</option>
            <option value="Hostel G">G</option>
            <option value="Hostel H">H</option>
            <option value="Hostel J">J</option>
            <option value="Hostel M (Anantam Hall)">M</option>
            <option value="Hostel N">N</option>
            <option value="Hostel O">O</option>
            <option value="Hostel Q">Q</option>
          </select></div>
          <div class="form-group"><label class="form-label">Phone</label><input type="text" id="laundry-staff-phone" class="form-input"></div>
        </div>
        <button class="btn btn-primary" id="btn-laundry-staff-submit" style="width:100%;margin-top:10px;"><i class="fa-solid fa-shirt"></i> Register & Open Laundry Portal</button>
      </div>
    `;

    this.openModal('Register for SHARP', modalBody);

    // Tab Toggling
    const tabStu = document.getElementById('tab-reg-student');
    const tabPar = document.getElementById('tab-reg-parent');
    const tabCar = document.getElementById('tab-reg-caretaker');
    const tabMessManager = document.getElementById('tab-reg-mess-manager');
    const tabLaundry = document.getElementById('tab-reg-laundry');
    const secMessManager = document.getElementById('section-mess-manager-reg');
    const secLaundry = document.getElementById('section-laundry-reg');
    const secStu = document.getElementById('section-student-reg');
    const secPar = document.getElementById('section-parent-reg');
    const secCar = document.getElementById('section-caretaker-reg');

    const selectTab = (role) => {
      selectedRole = role;
      tabStu.className = role === 'student' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
      tabPar.className = role === 'parent' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
      tabCar.className = role === 'caretaker' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
      tabMessManager.className = role === 'mess_manager' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';
      tabLaundry.className = role === 'laundry_staff' ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-secondary';

      secStu.style.display = role === 'student' ? 'block' : 'none';
      secPar.style.display = role === 'parent' ? 'block' : 'none';
      secCar.style.display = role === 'caretaker' ? 'block' : 'none';
      secMessManager.style.display = role === 'mess_manager' ? 'block' : 'none';
      secLaundry.style.display = role === 'laundry_staff' ? 'block' : 'none';
    };

    tabStu?.addEventListener('click', () => selectTab('student'));
    tabPar?.addEventListener('click', () => selectTab('parent'));
    tabCar?.addEventListener('click', () => selectTab('caretaker'));
    tabMessManager?.addEventListener('click', () => selectTab('mess_manager'));
    tabLaundry?.addEventListener('click', () => selectTab('laundry_staff'));

    // Dynamic Roll Number Admission Year Detection
    const stuRollInput = document.getElementById('stu-rollno');

    const stuYearSelect = document.getElementById('stu-year');
    const stuGenderSelect = document.getElementById('stu-gender');
    const stuHostelSelect = document.getElementById('stu-hostel');
    let allStudentHostelOptions = Array.from(stuHostelSelect?.options || []).map(option => option.cloneNode(true));
    const updateStudentHostels = () => {
      if (!stuGenderSelect || !stuHostelSelect) return;
      const gender = stuGenderSelect.value;
      const academicYear = stuYearSelect?.value;
      const previousValue = stuHostelSelect.value;
      const allowedOptions = allStudentHostelOptions
        .filter(option => option.dataset.gender === gender)
        .filter(option => !option.dataset.years || option.dataset.years.split(',').includes(academicYear))
        .map(option => option.cloneNode(true));
      stuHostelSelect.replaceChildren(...allowedOptions);
      stuHostelSelect.value = allowedOptions.some(option => option.value === previousValue)
        ? previousValue
        : (allowedOptions[0]?.value || '');
    };
    stuGenderSelect?.addEventListener('change', updateStudentHostels);
    stuYearSelect?.addEventListener('change', updateStudentHostels);
    updateStudentHostels();
    fetch('/api/auth/hostels')
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!data?.hostels?.length || !stuHostelSelect) return;
        allStudentHostelOptions = data.hostels.map(hostel => {
          const option = document.createElement('option');
          option.value = hostel.name;
          option.textContent = hostel.name;
          option.dataset.gender = hostel.gender;
          option.dataset.years = (hostel.eligibleYears || []).join(',');
          return option;
        });
        updateStudentHostels();
      })
      .catch(() => {});

    stuRollInput?.addEventListener('input', () => {
      const val = stuRollInput.value.trim();
      if (/^\d{10}$/.test(val)) {
        const yearDigit = parseInt(val.substring(2, 4), 10);
        const admYear = 2000 + yearDigit;
        const currentSession = 2026;
        const computedYear = Math.max(1, Math.min(5, currentSession - admYear + 1));

        if (stuYearSelect) {
          stuYearSelect.value = computedYear.toString();
        }
      }
    });

    // Submit Student Registration
    const btnStudentSubmit = document.getElementById('btn-student-submit-final');
    btnStudentSubmit?.addEventListener('click', async () => {

      const studentEmail = document.getElementById('student-thapar-email')?.value.trim().toLowerCase();
      const fullName = document.getElementById('stu-fullname')?.value.trim();
      const rollNumber = document.getElementById('stu-rollno')?.value.trim();
      const academicYear = Number(document.getElementById('stu-year')?.value);
      const course = document.getElementById('stu-course')?.value.trim();
      const gender = document.getElementById('stu-gender')?.value;
      const currentHostel = document.getElementById('stu-hostel')?.value;
      const currentRoom = document.getElementById('stu-room')?.value.trim();
      const cgpa = document.getElementById('stu-cgpa')?.value;

      const parentName = document.getElementById('stu-parent-name')?.value.trim();
      const parentEmail = document.getElementById('stu-parent-email')?.value.trim();
      const parentPhone = document.getElementById('stu-parent-phone')?.value.trim();

      const phone = document.getElementById('stu-phone')?.value.trim();
      const address = document.getElementById('stu-address')?.value.trim();

      if (!studentEmail || !/(^|\\.)thapar\\.(edu|ac\\.in)$/.test(studentEmail.split('@')[1] || '')) {
        this.toast('Please use a valid Thapar email address (@thapar.edu)', 'warning');
        return;
      }
      if (!fullName || !rollNumber || !currentHostel) {
        this.toast('Please fill in all required student details (Full Name, Roll Number, Hostel)', 'warning');
        return;
      }

      if (!parentName || !parentEmail) {
        this.toast('Please fill in parent / guardian name and email address', 'warning');
        return;
      }

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: 'student',
            password: document.getElementById('register-password')?.value,
            email: studentEmail,
            fullName,
            rollNumber,
            academicYear,
            course,
            gender,
            currentHostel,
            currentRoom,
            cgpa,
            parentName,
            parentEmail,
            parentPhone,
            phone,
            address
          })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        this.toast('Student account successfully registered!', 'success');
        this.closeModal();

        await this.fetchDemoUsers();
        this.switchUser(data.user);
      } catch (err) {
        this.toast(err.message, 'danger');
      }
    });

    // 4. Parent Student Roll Number Live Lookup
    const btnParentLookup = document.getElementById('btn-parent-lookup-student');
    btnParentLookup?.addEventListener('click', async () => {
      const roll = document.getElementById('parent-student-roll')?.value.trim();
      const card = document.getElementById('parent-student-lookup-card');

      if (!roll) {
        this.toast('Please enter the student roll number to verify', 'warning');
        return;
      }

      try {
        const res = await fetch(`/api/auth/lookup-student/${encodeURIComponent(roll)}`);
        const data = await res.json();

        if (!data.found) {
          card.style.display = 'block';
          card.innerHTML = `
            <div style="background: var(--danger-bg); border: 1px solid var(--danger-border); padding: 10px 14px; border-radius: var(--radius-sm); color: var(--danger); font-size: 0.82rem; font-weight: 600;">
              <i class="fa-solid fa-triangle-exclamation"></i> ${data.message}
            </div>
          `;
          return;
        }

        const s = data.student;
        card.style.display = 'block';
        card.innerHTML = `
          <div style="background: var(--success-bg); border: 1px solid var(--success-border); padding: 12px 14px; border-radius: var(--radius-sm); color: var(--text-primary); font-size: 0.85rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <strong><i class="fa-solid fa-circle-check" style="color: var(--success);"></i> Student Found: ${s.fullName}</strong>
              <span class="status-pill success">${s.academicYear}${s.academicYear === 1 ? 'st' : s.academicYear === 2 ? 'nd' : s.academicYear === 3 ? 'rd' : 'th'} Year</span>
            </div>
            <div style="font-size: 0.78rem; color: var(--text-secondary);">
              Roll: <strong>${s.rollNumber}</strong> | Branch: ${s.course} | Hostel: ${s.currentHostel} Room ${s.currentRoom}
            </div>
          </div>
        `;

        if (s.parentEmail && !document.getElementById('parent-email').value) {
          document.getElementById('parent-email').value = s.parentEmail;
        }
        if (s.parentName && !document.getElementById('parent-fullname').value) {
          document.getElementById('parent-fullname').value = s.parentName;
        }

        this.toast(`Verified student ${s.fullName}!`, 'success');
      } catch (err) {
        this.toast(err.message, 'danger');
      }
    });

    // 5. Submit Parent Registration
    const btnParentSubmit = document.getElementById('btn-parent-submit-final');
    btnParentSubmit?.addEventListener('click', async () => {
      const studentRollNumber = document.getElementById('parent-student-roll')?.value.trim();
      const fullName = document.getElementById('parent-fullname')?.value.trim();
      const email = document.getElementById('parent-email')?.value.trim().toLowerCase();
      const phone = document.getElementById('parent-phone')?.value.trim();

      if (!studentRollNumber) {
        this.toast('Please enter the student roll number', 'warning');
        return;
      }
      if (!fullName || !email) {
        this.toast('Please provide parent full name and email address', 'warning');
        return;
      }

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: 'parent',
            password: document.getElementById('register-password')?.value,
            studentRollNumber,
            fullName,
            email,
            phone
          })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        this.toast(data.message || 'Parent registered successfully!', 'success');
        this.closeModal();

        await this.fetchDemoUsers();
        this.switchUser(data.user);
      } catch (err) {
        this.toast(err.message, 'danger');
      }
    });

    // 6. Submit Caretaker Registration
    const btnCaretakerSubmit = document.getElementById('btn-caretaker-submit-final');
    btnCaretakerSubmit?.addEventListener('click', async () => {
      const fullName = document.getElementById('caretaker-fullname')?.value.trim();
      const email = document.getElementById('caretaker-email')?.value.trim().toLowerCase();
      const hostelName = document.getElementById('caretaker-hostel')?.value;
      const phone = document.getElementById('caretaker-phone')?.value.trim();

      if (!fullName || !email || !hostelName) {
        this.toast('Please provide caretaker name, official email, and assigned hostel', 'warning');
        return;
      }

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role: 'caretaker',
            password: document.getElementById('register-password')?.value,
            fullName,
            email,
            hostelName,
            phone
          })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        this.toast(data.message || 'Caretaker registered successfully!', 'success');
        this.closeModal();

        await this.fetchDemoUsers();
        this.switchUser(data.user);
      } catch (err) {
        this.toast(err.message, 'danger');
      }
    });

    // 7. Submit Mess Manager Registration
    document.getElementById('btn-mess-manager-submit')?.addEventListener('click', async () => {
      const fullName = document.getElementById('mess-manager-fullname')?.value.trim();
      const email = document.getElementById('mess-manager-email')?.value.trim().toLowerCase();
      const messName = document.getElementById('mess-manager-mess')?.value;
      const phone = document.getElementById('mess-manager-phone')?.value.trim();

      if (!fullName || !email || !messName) {
        this.toast('Please provide your name, official email, and assigned mess', 'warning');
        return;
      }

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'mess_manager', password: document.getElementById('register-password')?.value, fullName, email, messName, phone })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);

        this.toast(data.message || 'Mess Manager registered successfully!', 'success');
        this.closeModal();
        await this.fetchDemoUsers();
        this.switchUser(data.user);
      } catch (err) {
        this.toast(err.message, 'danger');
      }
    });

    document.getElementById('btn-laundry-staff-submit')?.addEventListener('click', async () => {
      const fullName = document.getElementById('laundry-staff-fullname')?.value.trim();
      const email = document.getElementById('laundry-staff-email')?.value.trim().toLowerCase();
      const hostelName = document.getElementById('laundry-staff-hostel')?.value.trim();
      const phone = document.getElementById('laundry-staff-phone')?.value.trim();
      const password = document.getElementById('register-password')?.value;
      if (!fullName || !email || !password || !hostelName) {
        this.toast('Please provide your name, email, password, and assigned hostel', 'warning');
        return;
      }
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'laundry_staff', password, fullName, email, hostelName, phone })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        this.toast(data.message || 'Laundry Staff registered successfully!', 'success');
        this.closeModal();
        await this.fetchDemoUsers();
        this.switchUser(data.user);
      } catch (err) { this.toast(err.message, 'danger'); }
    });
  }

  // ═══════════════════════════════════════════════════════
  // MODAL CONTROLLER
  // ═══════════════════════════════════════════════════════
  initModal() {
    this.modalOverlay = document.getElementById('modal-overlay') || document.getElementById('app-modal-overlay');
    this.modalTitle = document.getElementById('modal-title');
    this.modalBody = document.getElementById('modal-body');
    this.modalFooter = document.getElementById('modal-footer');
    this.modalClose = document.getElementById('modal-close') || document.getElementById('btn-modal-close');

    if (this.modalClose) {
      this.modalClose.addEventListener('click', () => this.closeModal());
    }

    if (this.modalOverlay) {
      this.modalOverlay.addEventListener('click', (e) => {
        if (e.target === this.modalOverlay) this.closeModal();
      });
    }
  }

  openModal(title, bodyHtml, actions = []) {
    if (!this.modalOverlay) return;
    this.modalTitle.innerText = title;
    this.modalBody.innerHTML = bodyHtml;

    if (actions.length > 0) {
      this.modalFooter.style.display = 'flex';
      this.modalFooter.innerHTML = actions.map((act, idx) => `
        <button class="btn ${act.class || 'btn-secondary'}" data-action-idx="${idx}">
          ${act.label}
        </button>
      `).join('');

      this.modalFooter.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-action-idx'));
          if (actions[idx]?.onClick) actions[idx].onClick();
        });
      });
    } else {
      this.modalFooter.style.display = 'none';
      this.modalFooter.innerHTML = '';
    }

    this.modalOverlay.classList.add('show');
  }

  closeModal() {
    if (this.modalOverlay) {
      this.modalOverlay.classList.remove('show');
    }
  }

  toast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    const iconMap = {
      success: 'fa-circle-check',
      danger: 'fa-circle-xmark',
      warning: 'fa-triangle-exclamation',
      info: 'fa-circle-info'
    };

    toast.innerHTML = `
      <i class="fa-solid ${iconMap[type] || 'fa-circle-info'}"></i>
      <span>${message}</span>
    `;

    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-10px)';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }
}

// Bootstrap SHARP on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  window.sharpApp = new SharpApp();
  window.sharpApp.init();
});
