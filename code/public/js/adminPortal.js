// public/js/adminPortal.js
import { renderPortalShell, attachPortalShellEvents } from './portalLayout.js';
export class AdminPortal {
  constructor(app, user) {
    this.app = app;
    this.user = user;
    this.activeTab = 'rules';
    this.users = [];
    this.hostels = [];
    this.roomPairs = [];
    this.rules = [];
    this.semesters = [];
    this.config = {};
    this.complaints = [];
    this.caretakers = [];
    this.pendingHomeLeaves = [];
    this.allocationStatusData = null;
  }

  async init() {
    await this.fetchAllData();
    this.render();
    this.attachEvents();
  }

  async fetchAllData() {
    try {
      const [uRes, hRes, rpRes, rRes, sRes, cRes, complaintsRes, leavesRes, allocationRes] = await Promise.all([
        fetch('/api/admin/users'),
        fetch('/api/admin/hostels'),
        fetch('/api/admin/room-pairs'),
        fetch('/api/admin/eligibility-rules'),
        fetch('/api/admin/semesters'),
        fetch('/api/admin/config'),
        fetch('/api/complaints/admin/queue'),
        fetch('/api/leaves/admin/home-leaves'),
        fetch('/api/allocation/status')
      ]);

      const uData = await uRes.json();
      const hData = await hRes.json();
      const rpData = await rpRes.json();
      const rData = await rRes.json();
      const sData = await sRes.json();
      const cData = await cRes.json();
      const complaintData = await complaintsRes.json();
      const leaveData = await leavesRes.json();
      this.allocationStatusData = allocationRes.ok ? await allocationRes.json() : null;

      this.users = uData.users || [];
      this.hostels = hData.hostels || [];
      this.roomPairs = rpData.roomPairs || [];
      this.rules = rData.rules || [];
      this.semesters = sData.semesters || [];
      this.config = cData.config || {};
      this.complaints = complaintData?.complaints || [];
      this.caretakers = complaintData?.caretakers || [];
      this.pendingHomeLeaves = leaveData.requests || [];
    } catch (err) {
      console.error('Failed to load admin data:', err);
    }
  }

  render() {
    const mount = document.getElementById('portal-mount-point');
    if (!mount) return;

    const navItems = [
      { id: 'rules', icon: 'fa-scale-balanced', label: 'Eligibility Rules' },
      { id: 'config', icon: 'fa-sliders', label: 'Allocation Config' },
      { id: 'semesters', icon: 'fa-calendar-days', label: 'Semester Management' },
      { id: 'hostels', icon: 'fa-building', label: 'Hostels & Room Suites' },
      { id: 'users', icon: 'fa-users-gear', label: 'User Directory & CGPA' },
      { id: 'complaints', icon: 'fa-triangle-exclamation', label: 'Complaints & SLA' }
    ];

    const contentHtml = `
      <!-- Panes -->
      <div class="portal-pane ${this.activeTab === 'rules' ? 'active' : ''}" id="adm-pane-rules">
        ${this.renderRulesSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'config' ? 'active' : ''}" id="adm-pane-config">
        ${this.renderConfigSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'semesters' ? 'active' : ''}" id="adm-pane-semesters">
        ${this.renderSemestersSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'hostels' ? 'active' : ''}" id="adm-pane-hostels">
        ${this.renderHostelsSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'users' ? 'active' : ''}" id="adm-pane-users">
        ${this.renderUsersSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'complaints' ? 'active' : ''}" id="adm-pane-complaints">
        ${this.renderComplaintsSection()}
      </div>
      <div class="portal-pane ${this.activeTab === 'leaves' ? 'active' : ''}" id="adm-pane-leaves">
        ${this.renderLeaveApprovalsSection()}
      </div>
    `;

    mount.innerHTML = renderPortalShell({
      roleTitle: 'Admin Board Portal',
      roleIcon: 'fa-user-shield',
      userName: this.user.fullName,
      userSubtitle: this.user.department || 'Hostel Management Board',
      navItems,
      activeTab: this.activeTab,
      rightActionsHtml: `<span class="badge badge-warning" style="font-size:0.75rem; font-weight:700;"><i class="fa-solid fa-lock"></i> Central Admin</span>`,
      contentHtml
    });
  }

  // Section 23, 46, 49: Dynamic Eligibility Rules (Stored as Data, Not Hard-coded)
  renderRulesSection() {
    return `
      <div class="rules-layout" style="margin-bottom: 24px;">
        <div class="card rules-builder-card">
          <div class="card-header">
            <div>
              <h3 class="card-title"><i class="fa-solid fa-plus-circle"></i> Add Eligibility Rule</h3>
              <p class="card-subtitle">Define who can access each hostel based on year, gender, and CGPA.</p>
            </div>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Academic Year</label>
              <select id="rule-year" class="form-select">
                <option value="2">2nd Year</option>
                <option value="3" selected>3rd Year</option>
                <option value="4">4th Year</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Gender</label>
              <select id="rule-gender" class="form-select">
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>
            </div>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Min CGPA</label>
              <input type="number" step="0.01" id="rule-min-cgpa" class="form-input" value="8.50">
            </div>
            <div class="form-group">
              <label class="form-label">Max CGPA</label>
              <input type="number" step="0.01" id="rule-max-cgpa" class="form-input" value="10.00">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Eligible Hostels <span class="form-hint">Select multiple with Ctrl/Cmd</span></label>
            <select id="rule-hostels" class="form-select" multiple style="height: 100px;">
              ${this.hostels.map(h => `<option value="${h.name}">${h.name} (${h.gender})</option>`).join('')}
            </select>
          </div>

          <button class="btn btn-primary" id="btn-create-rule" style="width: 100%;">
            Add Dynamic Rule
          </button>
        </div>

        <!-- Current Rules Table -->
        <div class="card rules-list-card">
          <div class="card-header">
            <div>
              <h3 class="card-title"><i class="fa-solid fa-list-ol"></i> Active Rules</h3>
              <p class="card-subtitle">Current hostel eligibility configuration</p>
            </div>
            <span class="status-pill success">${this.rules.length} active</span>
          </div>

          <div class="table-wrapper">
            <table class="table rules-table">
              <thead>
                <tr>
                  <th>Target</th>
                  <th>CGPA Range</th>
                  <th>Eligible Hostels</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${this.rules.map(r => `
                  <tr>
                    <td><strong>Year ${r.academicYear} ${r.gender}</strong></td>
                    <td>${r.minCgpa.toFixed(2)} - ${r.maxCgpa.toFixed(2)}</td>
                    <td>
                      <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                        ${r.eligibleHostels.map(h => `<span class="status-pill info" style="font-size: 0.65rem;" title="${h}">${h.replace(/\s*\([^)]*\)/, '')}</span>`).join('')}
                      </div>
                    </td>
                    <td>
                      <button class="btn btn-danger btn-sm btn-delete-rule" data-id="${r.id}" style="padding: 2px 6px;">
                        <i class="fa-solid fa-trash"></i>
                      </button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  // Section 48: Allocation Configuration
  renderConfigSection() {
    return `
      <div class="card" style="max-width: 800px; margin: 0 auto;">
        <div class="card-header">
          <h3 class="card-title"><i class="fa-solid fa-sliders"></i> Hostel Allocation Configuration</h3>
          <span class="status-pill info">Section 48</span>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Students per Cluster (Default: 4)</label>
            <input type="number" id="cfg-students-cluster" class="form-input" value="${this.config.studentsPerCluster || 4}">
          </div>
          <div class="form-group">
            <label class="form-label">Room Preferences Required (Default: 3)</label>
            <input type="number" id="cfg-prefs-required" class="form-input" value="${this.config.preferencesRequired || 3}">
          </div>
          <div class="form-group">
            <label class="form-label">CGPA Conflict Tie-Breaking Method (Section 29)</label>
            <select id="cfg-tie-breaker" class="form-select">
              <option value="lottery" ${this.config.tieBreakingMethod === 'lottery' ? 'selected' : ''}>Randomized Lottery</option>
              <option value="random_number" ${this.config.tieBreakingMethod === 'random_number' ? 'selected' : ''}>System-Generated Random Number</option>
              <option value="previous_priority" ${this.config.tieBreakingMethod === 'previous_priority' ? 'selected' : ''}>Previous Allocation Priority</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Auto-Assign First-Year Students (Section 13)</label>
            <select id="cfg-auto-first-years" class="form-select">
              <option value="true" ${this.config.autoAssignFirstYears ? 'selected' : ''}>Enabled (Assigned by College)</option>
              <option value="false" ${!this.config.autoAssignFirstYears ? 'selected' : ''}>Disabled</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Room Suite Architecture Model</label>
          <input type="text" class="form-input" value="1 Cluster = 4 Students = 2 Rooms = 1 Shared Washroom" disabled>
        </div>

        <button class="btn btn-primary" id="btn-save-config">Save Allocation Parameters</button>
      </div>
    `;
  }

  // Section 47: Semester Management
  renderSemestersSection() {
    const sem = this.semesters[0] || {};
    const allocationClusters = this.allocationStatusData?.clusters || [];
    const hasSubmittedPreferences = allocationClusters.some(cluster =>
      cluster.status === 'PREFERENCES_SUBMITTED' && cluster.preferences?.length > 0
    );
    const hasMissingPreferences = allocationClusters.some(cluster =>
      cluster.status === 'FORMED' && !cluster.preferences?.length
    );
    const canRunAllocation = sem.allotmentStatus === 'ACTIVE' &&
      (sem.activePhase === 5 || hasSubmittedPreferences) &&
      (!hasMissingPreferences || sem.preferenceWindowClosed);
    return `
      <div class="card semester-management-card">
        <div class="card-header">
          <div>
            <h3 class="card-title"><i class="fa-solid fa-calendar-check"></i> Academic Semester</h3>
            <p class="card-subtitle">Set the current term, phase, and important allocation deadlines.</p>
          </div>
        </div>

        <div class="semester-section-label">Semester settings</div>
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Academic Term Name</label>
            <input type="text" id="sem-name" class="form-input" value="${sem.name || '2026–27 Semester 1'}">
          </div>
          <div class="form-group">
            <label class="form-label">Active Allocation Phase (1-8)</label>
            <select id="sem-phase" class="form-select">
              <option value="1" ${sem.activePhase === 1 ? 'selected' : ''}>Phase 1 — Pre-Allocation</option>
              <option value="2" ${sem.activePhase === 2 ? 'selected' : ''}>Phase 2 — Cluster Formation</option>
              <option value="3" ${sem.activePhase === 3 ? 'selected' : ''}>Phase 3 — Cluster Eligibility</option>
              <option value="4" ${sem.activePhase === 4 ? 'selected' : ''}>Phase 4 — Actual Room Allocation</option>
              <option value="5" ${sem.activePhase === 5 ? 'selected' : ''}>Phase 5 — Conflict Resolution</option>
              <option value="6" ${sem.activePhase === 6 ? 'selected' : ''}>Phase 6 — Final Allocation</option>
              <option value="7" ${sem.activePhase === 7 ? 'selected' : ''}>Phase 7 — Fee Payment</option>
              <option value="8" ${sem.activePhase === 8 ? 'selected' : ''}>Phase 8 — Final Confirmation</option>
            </select>
          </div>
        </div>

        <div class="semester-section-label" style="margin-top: 8px;">Allocation deadlines</div>
        <div class="grid-3">
          <div class="form-group">
            <label class="form-label">Pre-Allocation Deadline</label>
            <input type="date" id="sem-pre-deadline" class="form-input" value="${sem.preAllocationDeadline?.split('T')[0] || '2026-09-20'}">
          </div>
          <div class="form-group">
            <label class="form-label">Room-Selection Deadline</label>
            <input type="date" id="sem-sel-deadline" class="form-input" value="${sem.roomSelectionDeadline?.split('T')[0] || '2026-09-25'}">
          </div>
          <div class="form-group">
            <label class="form-label">Payment Deadline</label>
            <input type="date" id="sem-pay-deadline" class="form-input" value="${sem.paymentDeadline?.split('T')[0] || '2026-09-30'}">
          </div>
        </div>

        <div class="semester-action-area">
          <div class="semester-action-group">
            <div class="semester-action-label">Save changes</div>
            <button class="btn btn-primary" id="btn-save-semester">Update Semester Settings</button>
          </div>
          <div class="semester-action-group">
            <div class="semester-action-label">Workflow actions</div>
            <div class="semester-action-row">
              ${sem.allotmentStatus !== 'ACTIVE' ? `<button class="btn btn-primary" id="btn-start-allotment">Start Global Allotment</button>` : (sem.preferenceWindowClosed ? `<button class="btn btn-primary" id="btn-reopen-preferences"><i class="fa-solid fa-lock-open"></i> Reopen Window</button>` : `<button class="btn btn-primary" id="btn-close-preferences"><i class="fa-solid fa-lock"></i> End Window</button>`)}
              <button class="btn btn-primary" id="btn-form-clusters">Form Eligible Clusters</button>
              ${sem.allotmentStatus === 'ACTIVE' ? `<button class="btn btn-primary" id="btn-run-allocation" ${!canRunAllocation ? 'disabled title="Submit room preferences for at least one formed cluster first"' : ''}>Run Allocation Engine</button>` : ''}
            </div>
          </div>
          <div class="semester-action-group semester-reset-group">
            <div class="semester-action-label">Reset</div>
            <div class="semester-action-row">
              <button class="btn btn-primary" id="btn-reset-allotment">Reset to Not Started</button>
              <button class="btn btn-primary" id="btn-reset-demo-cycle"><i class="fa-solid fa-rotate"></i> Reset Test Cycle</button>
            </div>
          </div>
        </div>
        <p class="semester-help-text">These controls apply to the global room-allotment cycle across all hostels. Workflow actions advance phases automatically.</p>
      </div>
    `;
  }

  // Section 45: Hostels & Rooms
  renderHostelsSection() {
    return `
      <div class="card hostel-management-card" style="margin-bottom: 20px;">
        <div class="card-header">
          <div>
            <h3 class="card-title"><i class="fa-solid fa-hotel"></i> Add Hostel</h3>
            <p class="card-subtitle">Create a hostel and choose which academic years may be assigned to it.</p>
          </div>
        </div>
        <div class="grid-3">
          <div class="form-group">
            <label class="form-label">Hostel Name *</label>
            <input id="new-hostel-name" class="form-input" type="text">
          </div>
          <div class="form-group">
            <label class="form-label">Gender *</label>
            <select id="new-hostel-gender" class="form-select">
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Capacity *</label>
            <input id="new-hostel-capacity" class="form-input" type="number" min="1" value="120">
          </div>
        </div>
        <div class="grid-3">
          <div class="form-group">
            <label class="form-label">Total Floors</label>
            <input id="new-hostel-floors" class="form-input" type="number" min="1" value="3">
          </div>
          <div class="form-group" style="grid-column: span 2;">
            <label class="form-label">Eligible Academic Years *</label>
            <div class="hostel-year-options" style="display:flex;gap:16px;flex-wrap:wrap;padding-top:8px;">
              ${[1, 2, 3, 4].map(year => `<label style="display:flex;align-items:center;gap:7px;font-size:.88rem;"><input type="checkbox" class="new-hostel-year" value="${year}"> Year ${year}</label>`).join('')}
            </div>
          </div>
        </div>
        <button class="btn btn-primary" id="btn-add-hostel"><i class="fa-solid fa-plus"></i> Add Hostel</button>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-hotel"></i> Campus Hostels</h3>
          </div>
          <div class="table-wrapper">
            <table class="table">
              <thead>
                <tr>
                  <th>Hostel Name</th>
                  <th>Gender</th>
                  <th>Eligible Years</th>
                  <th>Capacity</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${this.hostels.map(h => `
                  <tr>
                    <td><strong>${h.name}</strong></td>
                    <td>${h.gender}</td>
                    <td>
                      <div style="display:flex;gap:8px;flex-wrap:wrap;min-width:170px;">
                        ${[1, 2, 3, 4].map(year => `<label style="display:flex;align-items:center;gap:4px;font-size:.78rem;white-space:nowrap;"><input type="checkbox" class="existing-hostel-year" data-hostel-id="${h.id}" value="${year}" ${h.eligibleYears?.map(Number).includes(year) ? 'checked' : ''}> Y${year}</label>`).join('')}
                      </div>
                    </td>
                    <td>${h.capacity} beds</td>
                    <td><button class="btn btn-secondary btn-sm btn-save-hostel-years" data-id="${h.id}">Save</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-door-open"></i> Configured Room Pairs</h3>
            <span class="status-pill info">${this.roomPairs.length} Suites</span>
          </div>
          <div class="table-wrapper">
            <table class="table">
              <thead>
                <tr>
                  <th>Pair Number</th>
                  <th>Hostel</th>
                  <th>Washroom</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${this.roomPairs.map(rp => `
                  <tr>
                    <td><strong>${rp.pairNumber}</strong></td>
                    <td>${rp.hostelName} (Fl ${rp.floor})</td>
                    <td style="font-size: 0.75rem;">${rp.sharedWashroom}</td>
                    <td><span class="status-pill ${rp.status === 'AVAILABLE' ? 'success' : 'danger'}">${rp.status}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }


  renderLeaveApprovalsSection() {
    return `<div class="card"><div class="card-header"><h3 class="card-title">Home Leave Approvals</h3><button class="btn btn-secondary btn-sm" id="btn-refresh-admin-leaves">Refresh</button></div>
      ${this.pendingHomeLeaves.length ? this.pendingHomeLeaves.map(request => `<div style="padding:14px;border-bottom:1px solid var(--border-color);display:flex;justify-content:space-between;gap:12px;align-items:center;"><div><strong>${request.studentName}</strong><div style="font-size:.82rem;color:var(--text-secondary);">${request.fromDate} to ${request.toDate} · ${request.reason}</div></div><div><button class="btn btn-primary btn-sm btn-admin-leave-action" data-id="${request.id}" data-action="APPROVE">Approve & issue pass</button> <button class="btn btn-secondary btn-sm btn-admin-leave-action" data-id="${request.id}" data-action="REJECT">Reject</button></div></div>`).join('') : '<div class="empty-state">No home leave requests are awaiting approval.</div>'}</div>`;
  }

  renderComplaintsSection() {
    const open = this.complaints.filter(item => item.status !== 'CLOSED');
    const breached = open.filter(item => item.slaBreached);
    return `
      <div class="grid-3" style="margin-bottom: 18px;">
        <div class="stat-widget"><div class="stat-content"><span class="stat-label">Open complaints</span><span class="stat-value">${open.length}</span></div></div>
        <div class="stat-widget"><div class="stat-content"><span class="stat-label">SLA breached</span><span class="stat-value" style="color: var(--danger);">${breached.length}</span></div></div>
        <div class="stat-widget"><div class="stat-content"><span class="stat-label">Closed</span><span class="stat-value">${this.complaints.length - open.length}</span></div></div>
      </div>
      <div class="card">
        <div class="card-header"><h3 class="card-title"><i class="fa-solid fa-screwdriver-wrench"></i> Complaint Oversight</h3>
          <button class="btn btn-secondary btn-sm" id="btn-refresh-admin-complaints"><i class="fa-solid fa-rotate"></i> Refresh</button>
        </div>
        <div class="table-wrapper"><table class="table"><thead><tr><th>Issue</th><th>Student / Hostel</th><th>Status</th><th>SLA</th><th>Assigned caretaker</th><th>Action</th></tr></thead><tbody>
          ${this.complaints.map(item => `
            <tr>
              <td><strong>${item.category}</strong><div style="font-size:.78rem;color:var(--text-secondary);">${item.type} · ${item.description}</div></td>
              <td>${item.studentName || item.parentName || '—'}<div style="font-size:.78rem;color:var(--text-secondary);">${item.hostelName || '—'} · Room ${item.roomNumber || '—'}</div></td>
              <td><span class="status-pill ${item.status === 'CLOSED' ? 'success' : (item.slaBreached ? 'danger' : 'warning')}">${item.status.replaceAll('_', ' ')}</span></td>
              <td>${item.slaBreached ? '<span class="status-pill danger">Overdue</span>' : (item.status === 'CLOSED' ? 'Resolved' : (item.slaDeadline ? new Date(item.slaDeadline).toLocaleString() : 'No deadline'))}</td>
              <td>${item.caretaker?.fullName || 'Unassigned'}</td>
              <td>${item.status === 'CLOSED' ? '—' : `
                <select class="form-select admin-complaint-caretaker" data-id="${item.id}" style="min-width:150px;">
                  <option value="">Select caretaker</option>
                  ${this.caretakers.filter(c => (c.hostelName || '').trim().toLowerCase() === (item.hostelName || '').trim().toLowerCase()).map(c => `<option value="${c.id}" ${item.caretakerId === c.id ? 'selected' : ''}>${c.fullName}</option>`).join('')}
                </select>
                <button class="btn btn-secondary btn-sm btn-assign-complaint" data-id="${item.id}" style="margin-top:5px;">Assign</button>
              `}</td>
            </tr>
          `).join('') || '<tr><td colspan="6">No complaints have been submitted.</td></tr>'}
        </tbody></table></div>
        <p style="font-size:.78rem;color:var(--text-muted);margin-top:12px;">Open complaints have a 72-hour SLA. Overdue complaints are escalated once to administrator notifications.</p>
      </div>
    `;
  }

  renderUsersSection() {
    return `
      <div class="card">
        <div class="card-header" style="gap: 12px; flex-wrap: wrap;">
          <h3 class="card-title"><i class="fa-solid fa-users"></i> User Directory & Academic Verification</h3>
          <button class="btn btn-danger btn-sm" id="btn-delete-all-non-admin-users">
            <i class="fa-solid fa-user-slash"></i> Delete All Non-Admin Users
          </button>
        </div>
        <p style="color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 16px;">
          Section 5 Invariant: "The student's academic information, such as CGPA, should ideally be maintained/verified by the Admin rather than allowing students to modify it themselves."
        </p>

        <div class="table-wrapper">
          <table class="table">
            <thead>
              <tr>
                <th>Role</th>
                <th>Full Name</th>
                <th>Roll / Email</th>
                <th>CGPA (Verified)</th>
                <th>Hostel / Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${this.users.map(u => `
                <tr>
                  <td><span class="status-pill primary">${u.role}</span></td>
                  <td><strong>${u.fullName}</strong></td>
                  <td style="font-size: 0.8rem;">${u.rollNumber || u.email}</td>
                  <td>
                    ${u.role === 'student' ? `
                      <div style="display: flex; gap: 6px; align-items: center;">
                        <input type="number" step="0.01" class="form-input adm-user-cgpa" data-uid="${u.id}" value="${u.cgpa?.toFixed(2) || '0.00'}" style="width: 75px; padding: 4px 6px; font-size: 0.8rem;">
                        <button class="btn btn-secondary btn-sm btn-save-user-cgpa" data-uid="${u.id}" style="padding: 4px 6px;">Save</button>
                      </div>
                    ` : '—'}
                  </td>
                  <td style="font-size: 0.8rem;">${u.currentHostel || u.hostelName || 'General'}</td>
                  <td style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                    <span class="status-pill ${u.verified ? 'success' : 'warning'}">${u.verified ? 'Verified' : 'Unverified'}</span>
                    ${u.role !== 'admin' ? `<button class="btn btn-danger btn-sm btn-delete-user" data-uid="${u.id}" data-name="${u.fullName}"><i class="fa-solid fa-trash"></i> Delete</button>` : '<span class="status-pill info">Protected</span>'}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  attachEvents() {
    attachPortalShellEvents();

    document.querySelectorAll('.portal-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab');
        this.activeTab = tab;
        this.render();
        this.attachEvents();
      });
    });

    // Add Dynamic Rule
    const btnCreateRule = document.getElementById('btn-create-rule');
    if (btnCreateRule) {
      btnCreateRule.addEventListener('click', async () => {
        const academicYear = document.getElementById('rule-year').value;
        const gender = document.getElementById('rule-gender').value;
        const minCgpa = document.getElementById('rule-min-cgpa').value;
        const maxCgpa = document.getElementById('rule-max-cgpa').value;
        const selectedHostels = Array.from(document.getElementById('rule-hostels').selectedOptions).map(o => o.value);

        if (selectedHostels.length === 0) {
          this.app.toast('Please select at least one eligible hostel', 'warning');
          return;
        }

        try {
          const res = await fetch('/api/admin/eligibility-rules', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              academicYear,
              gender,
              minCgpa,
              maxCgpa,
              eligibleHostels: selectedHostels
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast('Dynamic eligibility rule created!', 'success');
          await this.fetchAllData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }

    // Delete Rule
    document.querySelectorAll('.btn-delete-rule').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        try {
          await fetch(`/api/admin/eligibility-rules/${id}`, { method: 'DELETE' });
          this.app.toast('Rule removed', 'success');
          await this.fetchAllData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    });

    // Add Hostel with academic-year distribution
    const btnAddHostel = document.getElementById('btn-add-hostel');
    btnAddHostel?.addEventListener('click', async () => {
      const name = document.getElementById('new-hostel-name').value.trim();
      const gender = document.getElementById('new-hostel-gender').value;
      const capacity = Number(document.getElementById('new-hostel-capacity').value);
      const totalFloors = Number(document.getElementById('new-hostel-floors').value);
      const eligibleYears = Array.from(document.querySelectorAll('.new-hostel-year:checked')).map(input => Number(input.value));
      if (!name || !capacity || !totalFloors || eligibleYears.length === 0) {
        this.app.toast('Enter the hostel details and select at least one eligible year.', 'warning');
        return;
      }
      try {
        const res = await fetch('/api/admin/hostels', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, gender, capacity, totalFloors, eligibleYears })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not add hostel');
        this.app.toast('Hostel added with academic-year eligibility.', 'success');
        await this.fetchAllData();
        this.render();
        this.attachEvents();
      } catch (err) {
        this.app.toast(err.message, 'danger');
      }
    });

    // Update academic-year eligibility for existing hostels
    document.querySelectorAll('.btn-save-hostel-years').forEach(button => {
      button.addEventListener('click', async () => {
        const hostelId = button.dataset.id;
        const eligibleYears = Array.from(document.querySelectorAll(`.existing-hostel-year[data-hostel-id="${hostelId}"]:checked`)).map(input => Number(input.value));
        if (eligibleYears.length === 0) {
          this.app.toast('Select at least one eligible academic year.', 'warning');
          return;
        }
        try {
          const res = await fetch(`/api/admin/hostels/${hostelId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ eligibleYears })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not update hostel years');
          this.app.toast('Hostel academic-year eligibility updated.', 'success');
          await this.fetchAllData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    });

    // Save Config
    const btnSaveConfig = document.getElementById('btn-save-config');
    if (btnSaveConfig) {
      btnSaveConfig.addEventListener('click', async () => {
        const studentsPerCluster = Number(document.getElementById('cfg-students-cluster').value);
        const preferencesRequired = Number(document.getElementById('cfg-prefs-required').value);
        const tieBreakingMethod = document.getElementById('cfg-tie-breaker').value;
        const autoAssignFirstYears = document.getElementById('cfg-auto-first-years').value === 'true';

        try {
          const res = await fetch('/api/admin/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              studentsPerCluster,
              preferencesRequired,
              tieBreakingMethod,
              autoAssignFirstYears
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast('Allocation parameters updated!', 'success');
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }

    // Save Semester & Phase
    const btnSaveSem = document.getElementById('btn-save-semester');
    if (btnSaveSem) {
      btnSaveSem.addEventListener('click', async () => {
        const sem = this.semesters[0];
        const phase = Number(document.getElementById('sem-phase').value);
        const name = document.getElementById('sem-name').value;
        const preAllocationDeadline = document.getElementById('sem-pre-deadline').value;
        const roomSelectionDeadline = document.getElementById('sem-sel-deadline').value;
        const paymentDeadline = document.getElementById('sem-pay-deadline').value;

        try {
          const res = await fetch('/api/admin/semesters/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: sem.id,
              updates: {
                name,
                activePhase: phase,
                preAllocationDeadline,
                roomSelectionDeadline,
                paymentDeadline
              }
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast(`Semester updated to Phase ${phase}!`, 'success');
          this.app.refreshHeaderBadge();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }


    document.getElementById('btn-refresh-admin-leaves')?.addEventListener('click', async () => { await this.fetchAllData(); this.render(); this.attachEvents(); });
    document.querySelectorAll('.btn-admin-leave-action').forEach(btn => btn.addEventListener('click', async () => {
      try { const res = await fetch('/api/leaves/home-leave/admin-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: btn.dataset.id, action: btn.dataset.action, adminName: this.user.fullName }) }); const data = await res.json(); if (!res.ok) throw new Error(data.error); this.app.toast(btn.dataset.action === 'APPROVE' ? 'Leave approved and pass issued.' : 'Leave rejected.', 'success'); await this.fetchAllData(); this.render(); this.attachEvents(); } catch (err) { this.app.toast(err.message, 'danger'); }
    }));

    const refreshComplaintQueue = async () => {
      const res = await fetch('/api/complaints/admin/queue');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load complaint queue');
      this.complaints = data.complaints || [];
      this.caretakers = data.caretakers || [];
      this.render();
      this.attachEvents();
    };

    document.getElementById('btn-refresh-admin-complaints')?.addEventListener('click', async () => {
      try { await refreshComplaintQueue(); } catch (err) { this.app.toast(err.message, 'danger'); }
    });

    document.querySelectorAll('.btn-assign-complaint').forEach(btn => {
      btn.addEventListener('click', async () => {
        const select = document.querySelector(`.admin-complaint-caretaker[data-id="${btn.dataset.id}"]`);
        if (!select?.value) { this.app.toast('Select a caretaker first.', 'warning'); return; }
        try {
          const res = await fetch('/api/complaints/admin/assign', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ complaintId: btn.dataset.id, caretakerId: select.value })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not assign complaint');
          this.app.toast('Complaint assigned to caretaker.', 'success');
          await refreshComplaintQueue();
        } catch (err) { this.app.toast(err.message, 'danger'); }
      });
    });

    const updateAllotmentLifecycle = async (endpoint, body = {}) => {
      try {
        const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not update allotment lifecycle');
        this.app.toast(data.message || 'Allotment lifecycle updated.', 'success');
        await this.fetchAllData(); this.render(); this.attachEvents(); this.app.refreshHeaderBadge();
      } catch (error) { this.app.toast(error.message, 'danger'); }
    };
    document.getElementById('btn-start-allotment')?.addEventListener('click', () => updateAllotmentLifecycle('/api/allocation/start-phase', { phase: Number(document.getElementById('sem-phase')?.value || 1) }));
    document.getElementById('btn-close-preferences')?.addEventListener('click', async () => {
      if (!confirm('End the preference window? Students without submitted room preferences will miss this allocation opportunity.')) return;
      try {
        const res = await fetch('/api/allocation/close-preferences', { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not close the preference window');
        this.app.toast(data.message, 'success');
        await this.fetchAllData(); this.render(); this.attachEvents(); this.app.refreshHeaderBadge();
      } catch (error) { this.app.toast(error.message, 'danger'); }
    });
    document.getElementById('btn-reopen-preferences')?.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/allocation/reopen-preferences', { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not reopen the preference window');
        this.app.toast(data.message, 'success');
        await this.fetchAllData(); this.render(); this.attachEvents(); this.app.refreshHeaderBadge();
      } catch (error) { this.app.toast(error.message, 'danger'); }
    });
    document.getElementById('btn-form-clusters')?.addEventListener('click', () => updateAllotmentLifecycle('/api/allocation/form-clusters'));
    document.getElementById('btn-run-allocation')?.addEventListener('click', () => updateAllotmentLifecycle('/api/allocation/run-engine'));
    document.getElementById('btn-end-allotment')?.addEventListener('click', () => updateAllotmentLifecycle('/api/allocation/end-phase'));
    document.getElementById('btn-reset-allotment')?.addEventListener('click', () => updateAllotmentLifecycle('/api/allocation/reset-phase'));
    document.getElementById('btn-reset-demo-cycle')?.addEventListener('click', async () => {
      if (!confirm('Reset the allocation demo cycle? This clears clusters, preferences, room assignments, and allocation notifications, but preserves all user accounts and configuration.')) return;
      const phrase = prompt('Type RESET_DEMO_ALLOCATION_CYCLE to confirm:');
      if (phrase !== 'RESET_DEMO_ALLOCATION_CYCLE') return;
      try {
        const res = await fetch('/api/allocation/reset-demo-cycle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmation: phrase })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not reset the demo cycle');
        this.app.toast(data.message, 'success');
        await this.fetchAllData(); this.render(); this.attachEvents(); this.app.refreshHeaderBadge();
      } catch (error) { this.app.toast(error.message, 'danger'); }
    });

    document.getElementById('btn-delete-all-non-admin-users')?.addEventListener('click', async () => {
      const confirmed = confirm('This will permanently delete every non-admin user and all user-generated requests, complaints, passes, notifications, feedback, clusters, and allocations. Continue?');
      if (!confirmed) return;
      const phrase = prompt('Type DELETE ALL NON-ADMIN USERS to confirm:');
      if (phrase !== 'DELETE ALL NON-ADMIN USERS') return;
      try {
        const res = await fetch('/api/admin/users/delete-all-non-admin', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmation: 'DELETE_ALL_NON_ADMIN_USERS' })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not delete users');
        this.app.toast(data.message, 'success');
        await this.fetchAllData(); this.render(); this.attachEvents();
      } catch (error) { this.app.toast(error.message, 'danger'); }
    });

    document.querySelectorAll('.btn-delete-user').forEach(btn => {
      btn.addEventListener('click', async () => {
        const name = btn.dataset.name;
        if (!confirm(`Delete ${name} and their owned workflow data? This cannot be undone.`)) return;
        try {
          const res = await fetch(`/api/admin/users/${encodeURIComponent(btn.dataset.uid)}`, { method: 'DELETE' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not delete user');
          this.app.toast(data.message, 'success');
          await this.fetchAllData(); this.render(); this.attachEvents();
        } catch (error) { this.app.toast(error.message, 'danger'); }
      });
    });

    // Save User CGPA
    document.querySelectorAll('.btn-save-user-cgpa').forEach(btn => {
      btn.addEventListener('click', async () => {
        const uid = btn.getAttribute('data-uid');
        const cgpaInput = document.querySelector(`.adm-user-cgpa[data-uid="${uid}"]`);
        const cgpa = Number(cgpaInput?.value);

        try {
          const res = await fetch('/api/admin/users/update-cgpa', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: uid, cgpa })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast('CGPA verified and updated in database!', 'success');
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    });
  }
}
