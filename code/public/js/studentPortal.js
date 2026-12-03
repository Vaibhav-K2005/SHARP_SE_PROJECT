// public/js/studentPortal.js
import { HostelMap } from './hostelMap.js';
import { renderPortalShell, attachPortalShellEvents } from './portalLayout.js';

function parseDisplayDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value || '').trim());
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  return date.getTime();
}

function formatDisplayDate(value) {
  const raw = String(value || '').trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) return raw;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : raw;
}

export class StudentPortal {
  constructor(app, user) {
    this.app = app;
    this.user = user;
    this.activeTab = 'dashboard';
    this.clusterData = null;
    this.hostelMapInstance = null;
    this.selectedPreferences = [];
    this.clusterInvitations = [];
    this.roommateInvitations = [];
  }

  async init() {
    await this.fetchStudentData();
    this.render();
    this.attachEvents();
  }

  async fetchStudentData() {
    try {
      // Refresh the signed-in student's own profile without exposing the user directory.
      const meRes = await fetch('/api/auth/me');
      if (meRes.ok) {
        const { user } = await meRes.json();
        if (user) this.user = user;
      }

      // Fetch allocation status & existing submitted preferences
      const statusRes = await fetch('/api/allocation/status');
      if (statusRes.ok) {
        this.allocationStatusData = await statusRes.json();
        const prefs = this.allocationStatusData.studentPreferences || [];
        const cleanRoll = this.user.rollNumber?.toUpperCase();
        this.submittedPref = prefs.find(p => p.rollNumber?.toUpperCase() === cleanRoll) || null;
      }

      const [invitationRes, roommateInvitationRes] = await Promise.all([
        fetch(`/api/allocation/cluster-invitations/${this.user.id}`),
        fetch('/api/allocation/roommate-invitations')
      ]);
      if (invitationRes.ok) {
        const invitationData = await invitationRes.json();
        this.clusterInvitations = invitationData.invitations || [];
      }
      if (roommateInvitationRes.ok) {
        const invitationData = await roommateInvitationRes.json();
        this.roommateInvitations = invitationData.invitations || [];
      }

      // Fetch cluster data if clustered
      if (this.user.clusterId) {
        const cRes = await fetch(`/api/allocation/cluster/${this.user.clusterId}`);
        if (cRes.ok) {
          this.clusterData = await cRes.json();
        } else {
          this.clusterData = null;
        }
      } else {
        this.clusterData = null;
      }
    } catch (err) {
      console.error('Failed to fetch student data:', err);
    }
  }

  render() {
    const mount = document.getElementById('portal-mount-point');
    if (!mount) return;

    const navItems = [
      { id: 'dashboard', icon: 'fa-gauge', label: 'Dashboard' },
      { id: 'profile', icon: 'fa-user', label: 'Profile' },
      { id: 'allocation', icon: 'fa-sitemap', label: 'Room Allocation', badge: this.getPhaseBadge() },
      { id: 'hostel-info', icon: 'fa-hotel', label: 'Room & Hostel Info' },
      { id: 'requests', icon: 'fa-plane-departure', label: 'Leave Requests' },
      { id: 'passes', icon: 'fa-ticket', label: 'Digital Passes' },
      { id: 'complaints', icon: 'fa-screwdriver-wrench', label: 'Complaints' },
      { id: 'laundry', icon: 'fa-shirt', label: 'Laundry Issues' },
      { id: 'mess', icon: 'fa-utensils', label: 'Mess Feedback' }
    ];

    if (!navItems.some(item => item.id === this.activeTab)) {
      this.activeTab = 'dashboard';
    }

    const contentHtml = `
      <!-- Content Panes -->
      <div class="portal-pane ${this.activeTab === 'dashboard' ? 'active' : ''}" id="pane-dashboard">
        ${this.renderDashboard()}
      </div>

      <div class="portal-pane ${this.activeTab === 'profile' ? 'active' : ''}" id="pane-profile">
        ${this.renderProfile()}
      </div>

      <div class="portal-pane ${this.activeTab === 'allocation' ? 'active' : ''}" id="pane-allocation">
        ${this.renderAllocationSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'hostel-info' ? 'active' : ''}" id="pane-hostel-info">
        ${this.renderHostelInfoSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'requests' ? 'active' : ''}" id="pane-requests">
        ${this.renderRequestsSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'passes' ? 'active' : ''}" id="pane-passes">
        ${this.renderPassesSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'complaints' ? 'active' : ''}" id="pane-complaints">
        ${this.renderComplaintsSection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'laundry' ? 'active' : ''}" id="pane-laundry">
        ${this.renderLaundrySection()}
      </div>

      <div class="portal-pane ${this.activeTab === 'mess' ? 'active' : ''}" id="pane-mess">
        ${this.renderMessSection()}
      </div>
    `;

    mount.innerHTML = renderPortalShell({
      roleTitle: 'Student Portal',
      roleIcon: 'fa-graduation-cap',
      userName: this.user.fullName,
      userSubtitle: `${this.user.rollNumber || 'Student'} \u2022 ${this.user.currentHostel || 'Hostel'}`,
      navItems,
      activeTab: this.activeTab,
      rightActionsHtml: `<span class="badge badge-info" style="font-size:0.75rem; font-weight:700;"><i class="fa-solid fa-graduation-cap"></i> ${this.user.academicYear ? 'Year ' + this.user.academicYear : 'B.Tech'}</span>`,
      contentHtml
    });

    // Load active hostel map if on allocation tab
    if (this.activeTab === 'allocation') {
      this.initHostelMap();
    }
  }

  getPhaseBadge() {
    if (this.user.academicYear === 1) return 'Year 1';
    const allotmentStatus = this.allocationStatusData?.semester?.allotmentStatus || 'NOT_STARTED';
    if (allotmentStatus === 'NOT_STARTED') return 'Closed';
    if (allotmentStatus === 'ENDED') return 'Ended';
    if (!this.clusterData) return 'P1: Pre-Alloc';
    if (this.clusterData.cluster.status === 'CONFIRMED') return 'P8: Confirmed';
    if (this.clusterData.cluster.status === 'ALLOCATED') return 'P7: Payment';
    if (this.clusterData.cluster.status === 'PREFERENCES_SUBMITTED') return 'P5: Pending';
    return 'P4: Select';
  }

  // 1. Dashboard View
  renderDashboard() {
    return `
      <div class="grid-3" style="margin-bottom: 28px;">
        <div class="stat-widget">
          <div class="stat-icon info"><i class="fa-solid fa-hotel"></i></div>
          <div class="stat-content">
            <span class="stat-label">Current Room</span>
            <span class="stat-value" style="font-size: 1.2rem;">${this.user.currentHostel} - ${this.user.currentRoom}</span>
          </div>
        </div>

        <div class="stat-widget">
          <div class="stat-icon primary"><i class="fa-solid fa-user-check"></i></div>
          <div class="stat-content">
            <span class="stat-label">Resident</span>
            <span class="stat-value" style="font-size: 1.15rem;">${this.user.rollNumber || 'Verified'}</span>
          </div>
        </div>

        <div class="stat-widget">
          <div class="stat-icon success"><i class="fa-solid fa-layer-group"></i></div>
          <div class="stat-content">
            <span class="stat-label">Allocation Status</span>
            <span class="stat-value" style="font-size: 1rem;">${this.getPhaseBadge()}</span>
          </div>
        </div>
      </div>

      <div class="card demo-focus-card">
        <div class="card-header">
          <div>
            <h3 class="card-title"><i class="fa-solid fa-bed"></i> Room Actions</h3>
            <p class="card-subtitle">Track room information, submit complaints, and share anonymous feedback with your mess.</p>
          </div>
        </div>
        <div class="demo-action-grid two-up">
          <button class="btn btn-secondary btn-large-action" id="btn-goto-alloc">
            <i class="fa-solid fa-sitemap" style="color: var(--primary);"></i>
            <span>Open Room Allocation</span>
          </button>
          <button class="btn btn-secondary btn-large-action" id="btn-goto-hostel-info">
            <i class="fa-solid fa-hotel" style="color: var(--info);"></i>
            <span>View Room & Hostel Info</span>
          </button>
          <button class="btn btn-secondary btn-large-action" id="btn-goto-complaints">
            <i class="fa-solid fa-screwdriver-wrench" style="color: var(--warning);"></i>
            <span>File or Track a Complaint</span>
          </button>
          <button class="btn btn-secondary btn-large-action" id="btn-goto-mess">
            <i class="fa-solid fa-utensils" style="color: var(--primary);"></i>
            <span>Give Mess Feedback</span>
          </button>
        </div>
      </div>
    `;
  }

  // 2. Profile View (Section 5)
  renderProfile() {
    return `
      <div class="card" style="max-width: 800px; margin: 0 auto;">
        <div class="card-header">
          <h3 class="card-title"><i class="fa-solid fa-address-card"></i> Student Resident Profile</h3>
          <span class="status-pill success"><i class="fa-solid fa-badge-check"></i> Verified Resident</span>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Full Name</label>
            <input type="text" class="form-input" value="${this.user.fullName}" disabled>
          </div>
          <div class="form-group">
            <label class="form-label">Roll Number</label>
            <input type="text" class="form-input" value="${this.user.rollNumber}" disabled>
          </div>
          <div class="form-group">
            <label class="form-label">Student Email</label>
            <input type="email" class="form-input" value="${this.user.email}" disabled>
          </div>
          <div class="form-group">
            <label class="form-label">Academic Year & Program</label>
            <input type="text" class="form-input" value="Year ${this.user.academicYear} \u2014 ${this.user.course}" disabled>
          </div>
          <div class="form-group">
            <label class="form-label">Gender</label>
            <input type="text" class="form-input" value="${this.user.gender}" disabled>
          </div>
          <div class="form-group">
            <label class="form-label">Academic CGPA (Verified by Admin)</label>
            <div style="display: flex; gap: 8px;">
              <input type="text" class="form-input" value="${this.user.cgpa?.toFixed(2)}" disabled>
              <span class="status-pill success" style="align-self: center;">Verified</span>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Current Living Hostel</label>
            <input type="text" class="form-input" value="${this.user.currentHostel} (Room ${this.user.currentRoom})" disabled>
          </div>
          <div class="form-group">
            <label class="form-label">Linked Parent Email</label>
            <input type="email" class="form-input" value="${this.user.parentEmail}" disabled>
          </div>
        </div>

        <hr style="border: none; border-top: 1px solid var(--border-color); margin: 20px 0;">
        <h4 style="margin-bottom: 14px; font-size: 0.95rem;"><i class="fa-solid fa-pen-to-square"></i> Contact & Address Details</h4>
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Contact Phone</label>
            <input type="text" id="prof-phone" class="form-input" value="${this.user.phone || ''}">
          </div>
          <div class="form-group">
            <label class="form-label">Home Address</label>
            <input type="text" id="prof-address" class="form-input" value="${this.user.address || ''}">
          </div>
        </div>
        <button class="btn btn-primary" id="btn-save-profile">Save Contact Changes</button>
      </div>
    `;
  }

  // 3. Room Allocation Workflow View (Section 14-32)
  renderAllocationSection() {
    // Check Rule 13: First-Year Students
    if (this.user.academicYear === 1) {
      return `
        <div class="card" style="text-align: center; padding: 48px 24px;">
          <div style="font-size: 3rem; color: var(--warning); margin-bottom: 16px;">
            <i class="fa-solid fa-building-user"></i>
          </div>
          <h2 style="margin-bottom: 10px;">First-Year Hostel Allocation Notice</h2>
          <p style="color: var(--text-secondary); max-width: 600px; margin: 0 auto 20px;">
            Per university regulation <strong>(Section 13)</strong>, first-year students do not participate in the student-driven cluster allocation system.
            First-year students are assigned their hostel automatically by the college administration.
          </p>
          <div class="status-pill info" style="font-size: 0.9rem; padding: 8px 16px;">
            Current Assigned Accommodation: ${this.user.currentHostel} - Room ${this.user.currentRoom}
          </div>
        </div>
      `;
    }

    const cluster = this.clusterData?.cluster;
    const isLeader = cluster && cluster.leaderId === this.user.id;
    const pendingInvitation = this.clusterInvitations?.[0];
    const pendingRoommateInvitation = this.roommateInvitations?.[0];
    const sem = this.allocationStatusData?.semester || {};
    const allotmentStatus = sem.allotmentStatus || 'NOT_STARTED';

    // Check if allotment window has not started yet
    if (allotmentStatus === 'NOT_STARTED') {
      return `
        <div class="card" style="text-align: center; padding: 48px 24px; max-width: 680px; margin: 30px auto;">
          <div style="font-size: 3.5rem; color: var(--warning); margin-bottom: 16px;">
            <i class="fa-solid fa-hourglass-start"></i>
          </div>
          <h2 style="margin-bottom: 10px;">Room Allotment Phase Not Started</h2>
          <p style="color: var(--text-secondary); max-width: 520px; margin: 0 auto 20px; line-height: 1.6; font-size: 0.95rem;">
            The allotment window for <strong>${sem.name || 'this semester'}</strong> is not open yet. Cluster and room preferences will be available when it begins.
          </p>
          <div style="display: inline-flex; align-items: center; gap: 8px; background: var(--warning-bg); border: 1px solid var(--warning-border); color: var(--warning); padding: 8px 18px; border-radius: 999px; font-size: 0.85rem;">
            <i class="fa-solid fa-circle-pause"></i> Window closed
          </div>
        </div>
      `;
    }

    // Check if allotment window is ended
    if (allotmentStatus === 'ENDED') {
      return `
        <div class="card" style="text-align: center; padding: 48px 24px; max-width: 680px; margin: 30px auto;">
          <div style="font-size: 3.5rem; color: var(--danger); margin-bottom: 16px;">
            <i class="fa-solid fa-lock"></i>
          </div>
          <h2 style="margin-bottom: 10px;">Room Allotment Concluded</h2>
          <p style="color: var(--text-secondary); max-width: 520px; margin: 0 auto 20px; line-height: 1.6; font-size: 0.95rem;">
            The room allotment window for ${sem.name || 'this semester'} has officially closed.
            All finalized allocations are locked. If you require emergency room changes, please contact your hostel caretaker directly.
          </p>
          <div style="display: inline-flex; align-items: center; gap: 8px; background: var(--danger-bg); border: 1px solid var(--danger-border); color: var(--danger); padding: 8px 18px; border-radius: 999px; font-size: 0.85rem;">
            <i class="fa-solid fa-lock"></i> Window Status: Ended / Locked
          </div>
        </div>
      `;
    }

    return `
      <!-- 8-Phase Stepper Tracker -->
      <div class="allocation-stepper">
        <div class="stepper-header">
          <h3>Semester Room Allocation Lifecycle</h3>
          <span class="status-pill primary">Current global phase: ${sem.activePhase || 1} of 8</span>
        </div>
        <div class="stepper-track">
          <div class="step-item ${cluster ? 'completed' : 'active'}">
            <div class="step-circle"><i class="fa-solid ${cluster ? 'fa-check' : 'fa-1'}"></i></div>
            <span class="step-title">1. Pre-Alloc</span>
          </div>
          <div class="step-item ${cluster ? 'completed' : ''}">
            <div class="step-circle"><i class="fa-solid ${cluster ? 'fa-check' : 'fa-2'}"></i></div>
            <span class="step-title">2. Cluster Formed</span>
          </div>
          <div class="step-item ${cluster ? 'completed' : ''}">
            <div class="step-circle"><i class="fa-solid ${cluster ? 'fa-check' : 'fa-3'}"></i></div>
            <span class="step-title">3. Eligibility</span>
          </div>
          <div class="step-item ${cluster?.preferences?.length ? 'completed' : (cluster ? 'active' : '')}">
            <div class="step-circle"><i class="fa-solid ${cluster?.preferences?.length ? 'fa-check' : 'fa-4'}"></i></div>
            <span class="step-title">4. Preferences</span>
          </div>
          <div class="step-item ${cluster?.status === 'ALLOCATED' || cluster?.status === 'CONFIRMED' ? 'completed' : ''}">
            <div class="step-circle"><i class="fa-solid ${cluster?.status === 'ALLOCATED' || cluster?.status === 'CONFIRMED' ? 'fa-check' : 'fa-5'}"></i></div>
            <span class="step-title">5. Resolution</span>
          </div>
          <div class="step-item ${cluster?.status === 'ALLOCATED' || cluster?.status === 'CONFIRMED' ? 'completed' : ''}">
            <div class="step-circle"><i class="fa-solid ${cluster?.status === 'ALLOCATED' || cluster?.status === 'CONFIRMED' ? 'fa-check' : 'fa-6'}"></i></div>
            <span class="step-title">6. Allotted</span>
          </div>
          <div class="step-item ${cluster?.paymentStatus === 'PAID' ? 'completed' : (cluster?.status === 'ALLOCATED' ? 'active' : '')}">
            <div class="step-circle"><i class="fa-solid ${cluster?.paymentStatus === 'PAID' ? 'fa-check' : 'fa-7'}"></i></div>
            <span class="step-title">7. Payment</span>
          </div>
          <div class="step-item ${cluster?.status === 'CONFIRMED' ? 'completed' : ''}">
            <div class="step-circle"><i class="fa-solid ${cluster?.status === 'CONFIRMED' ? 'fa-check' : 'fa-8'}"></i></div>
            <span class="step-title">8. Confirmed</span>
          </div>
        </div>
      </div>

      ${pendingRoommateInvitation ? this.renderRoommateInvitationPrompt(pendingRoommateInvitation) : ''}
      ${pendingInvitation ? this.renderClusterInvitationPrompt(pendingInvitation) : ''}
      ${cluster ? 
        this.renderFormedClusterWorkflow(cluster, isLeader) : 
        (this.submittedPref ? 
          this.renderSubmittedPreferenceCard(this.submittedPref) : 
          this.renderPreAllocationPreferenceForm())}
    `;
  }

  // Pre-Allocation Preference Form
  renderPreAllocationPreferenceForm() {
    return `
      <div class="card" style="max-width: 760px; margin: 0 auto;">
        <div class="card-header">
          <h3 class="card-title"><i class="fa-solid fa-users-viewfinder"></i> Phase 1: Pre-Allocation Preference</h3>
          <span class="status-pill warning">Selection Open</span>
        </div>

        <p style="color: var(--text-secondary); margin-bottom: 20px; font-size: 0.88rem;">
          Choose how you want to form your room-allocation group.
        </p>

        <div class="form-group">
          <label class="form-label">Grouping Method</label>
          <div style="display: flex; flex-direction: column; gap: 12px;">
            <label style="display: flex; align-items: flex-start; gap: 12px; background: var(--bg-card-hover); border: 1px solid var(--border-color); padding: 14px; border-radius: var(--radius-md); cursor: pointer;">
              <input type="radio" name="alloc-option" value="OPTION_A" checked style="margin-top: 4px;">
              <div>
                <strong>Random Allocation</strong>
                <div style="font-size: 0.78rem; color: var(--text-secondary);">
                  We will group you with compatible students.
                </div>
              </div>
            </label>

            <label style="display: flex; align-items: flex-start; gap: 12px; background: var(--bg-card-hover); border: 1px solid var(--border-color); padding: 14px; border-radius: var(--radius-md); cursor: pointer;">
              <input type="radio" name="alloc-option" value="OPTION_B" style="margin-top: 4px;">
              <div>
                <strong>Select One Roommate</strong>
                <div style="font-size: 0.78rem; color: var(--text-secondary);">
                  Send one roommate request. They must approve it before pairing.
                </div>
              </div>
            </label>

            <label style="display: flex; align-items: flex-start; gap: 12px; background: var(--bg-card-hover); border: 1px solid var(--border-color); padding: 14px; border-radius: var(--radius-md); cursor: pointer;">
              <input type="radio" name="alloc-option" value="OPTION_C" style="margin-top: 4px;">
              <div>
                <strong>Complete Cluster (4 Students)</strong>
                <div style="font-size: 0.78rem; color: var(--text-secondary);">
                  Enter four roll numbers. All invited students must approve.
                </div>
              </div>
            </label>
          </div>
        </div>

        <div id="option-c-fields" style="display: none;">
          <div class="form-group">
            <label class="form-label">Cluster Members' Roll Numbers (Including Yours)</label>
            <div class="grid-2">
              <input type="text" id="roll-1" class="form-input" value="${this.user.rollNumber}" disabled>
              <input type="text" id="roll-2" class="form-input" placeholder="Roll 2 (e.g. 1024260002)">
              <input type="text" id="roll-3" class="form-input" placeholder="Roll 3 (e.g. 1024260003)">
              <input type="text" id="roll-4" class="form-input" placeholder="Roll 4 (e.g. 1024260004)">
            </div>
            <span style="font-size: 0.75rem; color: var(--text-muted); margin-top: 4px; display: block;">
              Entering 4 distinct registered roll numbers will send approval requests to the invited students.
            </span>
          </div>
        </div>

        <div id="option-b-fields" style="display: none;">
          <div class="form-group">
            <label class="form-label">Preferred Roommate's Roll Number</label>
            <input type="text" id="partner-roll" class="form-input" placeholder="e.g. 1024260002">
          </div>
        </div>

        <button class="btn btn-primary" id="btn-submit-alloc-pref" style="width: 100%;">
          Submit Pre-Allocation Preference
        </button>
      </div>
    `;
  }

  // Submitted Preference Card
  renderSubmittedPreferenceCard(pref) {
    const isOptionB = pref.preferenceOption === 'OPTION_B';
    const isOptionA = pref.preferenceOption === 'OPTION_A';

    return `
      <div class="card" style="max-width: 720px; margin: 0 auto;">
        <div class="card-header">
          <h3 class="card-title"><i class="fa-solid fa-clock-rotate-left"></i> Pre-Allocation Preference Registered</h3>
          <span class="status-pill info">Awaiting Cluster Formation</span>
        </div>

        <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 18px; margin-bottom: 20px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
            <span style="font-size: 0.85rem; color: var(--text-secondary);">Registered Grouping Method:</span>
            <strong style="color: var(--primary); font-size: 0.95rem;">
              ${isOptionB ? 'Select One Roommate' : (isOptionA ? 'Random Allocation' : 'Complete Cluster (4 Students)')}
            </strong>
          </div>

          ${isOptionB ? `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 0.85rem; color: var(--text-secondary);">Preferred Partner Roll Number:</span>
              <strong style="color: var(--text-primary); font-size: 1rem; letter-spacing: 0.5px;">${pref.partnerRollNumber || 'N/A'}</strong>
            </div>
            <p style="font-size: 0.8rem; color: var(--text-muted); margin: 8px 0 0 0;">
              Your partner must approve this request. If they have not registered yet, it will appear automatically after they create an account and sign in. You can belong to different current hostels; eligibility is determined for the final cluster.
            </p>
          ` : `
            <p style="font-size: 0.8rem; color: var(--text-muted); margin: 0;">
              You have chosen random allocation. The Caretaker and hostel allocation system will automatically group you with 3 compatible students sharing your year and gender during Phase 2.
            </p>
          `}
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 10px; border-top: 1px solid var(--border-color);">
          <span style="font-size: 0.8rem; color: var(--text-secondary);">
            Submitted at: ${new Date(pref.submittedAt || Date.now()).toLocaleString()}
          </span>
          <button class="btn btn-secondary btn-sm" id="btn-change-preference">
            <i class="fa-solid fa-pen-to-square"></i> Change / Re-submit Preference
          </button>
        </div>
      </div>
    `;
  }

  renderRoommateInvitationPrompt(invitation) {
    return `
      <div class="card" style="margin-bottom: 24px; border-left: 4px solid var(--warning);">
        <div class="card-header">
          <div>
            <h3 class="card-title"><i class="fa-solid fa-user-check"></i> Roommate Request Pending</h3>
            <p class="card-subtitle">${invitation.fromStudentName} (${invitation.fromRollNumber}) wants to be your roommate. Approve only if you want to be retained as a pair during cluster formation.</p>
          </div>
          <span class="status-pill warning">Action Required</span>
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <button class="btn btn-success btn-roommate-invite-response" data-invitation-id="${invitation.id}" data-decision="APPROVED">Approve request</button>
          <button class="btn btn-danger btn-roommate-invite-response" data-invitation-id="${invitation.id}" data-decision="DENIED">Decline request</button>
        </div>
      </div>
    `;
  }

  renderClusterInvitationPrompt(cluster) {
    const leaderName = cluster.pendingMembers?.find(m => m.studentId === cluster.leaderId)?.fullName || 'Cluster leader';
    return `
      <div class="card" style="margin-bottom: 24px; border-left: 4px solid var(--warning);">
        <div class="card-header">
          <div>
            <h3 class="card-title"><i class="fa-solid fa-user-check"></i> Cluster Invitation Pending</h3>
            <p class="card-subtitle">${leaderName} invited you to Cluster #${cluster.clusterNumber}. Approve to join or deny so the leader can invite another student.</p>
          </div>
          <span class="status-pill warning">Action Required</span>
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <button class="btn btn-success btn-cluster-invite-response" data-cluster-id="${cluster.id}" data-decision="APPROVED">
            <i class="fa-solid fa-check"></i> Approve Invitation
          </button>
          <button class="btn btn-danger btn-cluster-invite-response" data-cluster-id="${cluster.id}" data-decision="DENIED">
            <i class="fa-solid fa-xmark"></i> Deny Invitation
          </button>
        </div>
      </div>
    `;
  }

  renderClusterApprovalStatus(cluster, isLeader) {
    const pendingMembers = cluster.pendingMembers || [];
    if (pendingMembers.length === 0) return '';
    return `
      <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); padding: 12px; border-radius: var(--radius-md); margin-bottom: 16px;">
        <span style="font-size: 0.78rem; font-weight: 700; color: var(--text-secondary); text-transform: uppercase;">
          Cluster Approval Status
        </span>
        <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 10px;">
          ${pendingMembers.map(member => `
            <div style="display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: center;">
              <div>
                <strong>${member.fullName}</strong>
                <span style="color: var(--text-muted); font-size: 0.78rem;">${member.rollNumber}</span>
              </div>
              <div style="display: flex; align-items: center; gap: 8px;">
                <span class="status-pill ${member.status === 'APPROVED' ? 'success' : (member.status === 'DENIED' ? 'danger' : 'warning')}">${member.status}</span>
                ${isLeader && member.studentId !== cluster.leaderId && member.status !== 'APPROVED' ? `
                  <input type="text" class="form-input cluster-replacement-roll" data-old-roll="${member.rollNumber}" placeholder="Replacement roll" style="width: 150px; padding: 6px 8px; font-family: var(--font-mono);">
                  <button class="btn btn-secondary btn-sm btn-replace-cluster-member" data-old-roll="${member.rollNumber}">Replace</button>
                ` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Formed Cluster Workflow (Phases 2 through 8)
  renderFormedClusterWorkflow(cluster, isLeader) {
    const leader = this.clusterData?.leader;
    const members = this.clusterData?.members || [];
    const paymentRecords = cluster.paymentRecords || [];
    const currentStudentPaid = paymentRecords.some(record => record.studentId === this.user.id);
    const paidMemberCount = paymentRecords.length;

    return `
      <div class="grid-2" style="margin-bottom: 24px;">
        <!-- Cluster Card -->
        <div class="card">
          <div class="card-header">
            <div style="display: flex; align-items: center; gap: 10px;">
              <h3 class="card-title" style="margin: 0;">
                <i class="fa-solid fa-users"></i> Cluster #${cluster.clusterNumber}
              </h3>
              <span class="status-pill success">${cluster.status}</span>
            </div>
            ${isLeader && !['ALLOCATED', 'CONFIRMED'].includes(cluster.status) ? `
              <button class="btn btn-secondary btn-sm" id="btn-dissolve-cluster" style="padding: 4px 10px; font-size: 0.75rem; color: var(--danger); border-color: var(--danger-border);" title="Dissolve this cluster and re-form if needed">
                <i class="fa-solid fa-user-xmark"></i> Dissolve Cluster
              </button>
            ` : ''}
          </div>

          <div style="margin-bottom: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 0.85rem; color: var(--text-secondary);">Cluster Average CGPA (Section 20):</span>
              <strong style="font-size: 1.2rem; color: var(--primary);">${cluster.averageCgpa.toFixed(3)}</strong>
            </div>
            <div style="font-size: 0.75rem; color: var(--text-muted);">
              Calculated as average of all 4 members. CGPA is never used to separate cluster members!
            </div>
          </div>

          ${this.renderClusterApprovalStatus(cluster, isLeader)}

          <!-- Eligible Hostels (Section 21-22) -->
          ${cluster.status === 'FORMED' || cluster.eligibleHostels?.length ? `
          <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); padding: 12px; border-radius: var(--radius-md); margin-bottom: 16px;">
            <span style="font-size: 0.78rem; font-weight: 700; color: var(--text-secondary); text-transform: uppercase;">
              Cluster-Level Eligible Hostels:
            </span>
            <div style="display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap;">
              ${cluster.eligibleHostels.map(h => `<span class="status-pill info">${h}</span>`).join('')}
            </div>
          </div>
          ` : `
            <div style="background: var(--warning-bg); border: 1px solid var(--warning-border); color: var(--warning); padding: 12px; border-radius: var(--radius-md); margin-bottom: 16px; font-size: 0.86rem;">
              <i class="fa-solid fa-hourglass-half"></i> Eligible hostels unlock after every invited student approves the cluster.
            </div>
          `}

          <!-- Cluster Members Table -->
          <div class="table-wrapper">
            <table class="table">
              <thead>
                <tr>
                  <th>Roll No</th>
                  <th>Name</th>
                  <th>CGPA</th>
                  <th>Role</th>
                </tr>
              </thead>
              <tbody>
                ${members.map(m => `
                  <tr>
                    <td><strong>${m.rollNumber}</strong></td>
                    <td>${m.fullName}</td>
                    <td>${m.cgpa.toFixed(2)}</td>
                    <td>
                      ${m.id === cluster.leaderId ? 
                        `<span class="status-pill warning"><i class="fa-solid fa-crown"></i> Leader</span>` : 
                        `<span style="color: var(--text-muted); font-size: 0.75rem;">Member</span>`}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <!-- Leader Hand-off / Change (Section 26) -->
          <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 0.78rem; color: var(--text-secondary);">
              Current Leader: <strong>${leader?.fullName || 'Assigned'}</strong>
            </span>
            ${isLeader ? `
              <button class="btn btn-secondary btn-sm" id="btn-change-leader-modal">
                <i class="fa-solid fa-arrows-rotate"></i> Change Leader
              </button>
            ` : ''}
          </div>
        </div>

        <!-- Allocation Outcome & Payment Card -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-door-open"></i> Allocation Outcome & Status</h3>
            <span class="status-pill ${cluster.status === 'CONFIRMED' ? 'success' : (cluster.status === 'ALLOCATED' ? 'warning' : 'info')}">
              ${cluster.status}
            </span>
          </div>

          ${cluster.status === 'CONFIRMED' ? `
            <div style="background: var(--success-bg); border: 1px solid var(--success-border); padding: 18px; border-radius: var(--radius-md); margin-bottom: 16px;">
              <div style="display: flex; align-items: center; gap: 10px; color: var(--success); font-weight: 700; margin-bottom: 6px;">
                <i class="fa-solid fa-circle-check fa-lg"></i> Allocation Confirmed!
              </div>
              <p style="font-size: 0.85rem; color: var(--text-primary); margin: 0 0 10px;">
                Your cluster has finalized room pair <strong>${cluster.assignedRoomPairNumber}</strong> in <strong>${cluster.assignedHostel}</strong>.
              </p>
              <div style="font-size: 0.78rem; color: var(--text-secondary);">
                Receipt No: <code>${cluster.paymentReceipt?.receiptNumber}</code> (Paid via ${cluster.paymentReceipt?.method})
              </div>
            </div>
          ` : cluster.status === 'ALLOCATED' ? `
            <div style="background: rgba(245, 158, 11, 0.1); border: 1px solid var(--warning-border); padding: 18px; border-radius: var(--radius-md); margin-bottom: 16px;">
              <div style="display: flex; align-items: center; gap: 10px; color: var(--warning); font-weight: 700; margin-bottom: 6px;">
                <i class="fa-solid fa-hourglass-half fa-lg"></i> Room Pair Allocated \u2014 Pending Fee Payment
              </div>
              <p style="font-size: 0.85rem; color: var(--text-primary); margin: 0 0 10px;">
                Your cluster has been allotted Room Pair <strong>${cluster.assignedRoomPairNumber}</strong> in <strong>${cluster.assignedHostel}</strong>!
                To confirm this allotment into your permanent residency record, every cluster member must complete the semester hostel & mess fee payment.
              </p>
              <p style="font-size:.8rem;color:var(--text-secondary);margin:0 0 12px;">Payments completed: <strong>${paidMemberCount} of ${cluster.memberIds?.length || 4}</strong></p>
              ${currentStudentPaid ? `
                <span class="status-pill success"><i class="fa-solid fa-check"></i> Your payment is complete. Waiting for the remaining cluster members.</span>
              ` : `
                <button class="btn btn-success" id="btn-pay-fees-modal">
                  <i class="fa-solid fa-credit-card"></i> Pay Hostel & Mess Fees (\u20b980,000)
                </button>
              `}
            </div>
          ` : `
            <div style="color: var(--text-secondary); font-size: 0.88rem; margin-bottom: 16px;">
              ${cluster.preferences?.length > 0 ? 
                `<p>Preferences submitted! Awaiting caretaker to trigger conflict resolution and allocation.</p>` : 
                `<p>Your cluster leader must select 3 room-pair preferences on the visual hostel map below.</p>`}
            </div>
          `}

          <!-- Submitted Preferences List -->
          <div style="margin-top: 14px;">
            <h4 style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 8px;">Submitted Room Preferences:</h4>
            ${cluster.preferences?.length > 0 ? `
              <div style="display: flex; flex-direction: column; gap: 6px;">
                ${cluster.preferences.map(p => `
                  <div style="display: flex; justify-content: space-between; background: var(--bg-card-hover); padding: 8px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color);">
                    <span><strong>Pref #${p.rank}:</strong> ${p.roomPairNumber} (${p.hostelName})</span>
                    ${cluster.assignedRoomPairNumber === p.roomPairNumber ? 
                      `<span class="status-pill success">Allotted</span>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : `<div style="font-size: 0.8rem; color: var(--text-muted);">No preferences submitted yet.</div>`}
          </div>
        </div>
      </div>

      ${cluster.status === 'FORMED' || cluster.status === 'ALLOCATED' || cluster.status === 'CONFIRMED' || cluster.preferences?.length ? `
      <!-- Phase 4: Visual Hostel Map & Room Selection -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title"><i class="fa-solid fa-map-location-dot"></i> Phase 4: Interactive Visual Hostel Map</h3>
          <div style="display: flex; gap: 12px; align-items: center;">
            <label class="form-label" style="margin: 0;">Select Eligible Hostel:</label>
            <select id="map-hostel-select" class="form-select" style="width: auto;">
              ${cluster.eligibleHostels.map(h => `<option value="${h}">${h}</option>`).join('')}
            </select>
          </div>
        </div>

        <p style="color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 16px;">
          ${isLeader ? 
            `<strong>You are the Cluster Leader.</strong> Click on room-pair blocks to pick your cluster's 1st, 2nd, and 3rd preferences, then submit.` : 
            `<strong>You are viewing the hostel map.</strong> Only Cluster Leader <em>(${leader?.fullName})</em> can submit preferences.`}
        </p>

        <!-- Container where HostelMap mounts -->
        <div id="student-hostel-map-mount"></div>

        ${isLeader ? `
          <div style="margin-top: 20px; display: flex; justify-content: flex-end;">
            <button class="btn btn-primary" id="btn-submit-room-prefs">
              <i class="fa-solid fa-paper-plane"></i> Save & Submit 3 Room Preferences
            </button>
          </div>
        ` : ''}
      </div>
      ` : `
        <div class="card" style="text-align: center; padding: 28px;">
          <div style="font-size: 2rem; color: var(--warning); margin-bottom: 10px;"><i class="fa-solid fa-user-clock"></i></div>
          <h3 style="margin-bottom: 8px;">Waiting for Cluster Approvals</h3>
          <p style="color: var(--text-secondary); max-width: 560px; margin: 0 auto; font-size: 0.9rem;">
            Room selection is locked until every invited student approves the cluster. The group leader can replace denied or pending invitees above.
          </p>
        </div>
      `}
    `;
  }

  initHostelMap() {
    const mount = document.getElementById('student-hostel-map-mount');
    const select = document.getElementById('map-hostel-select');
    if (!mount || !select || !this.clusterData) return;

    const cluster = this.clusterData.cluster;
    const isLeader = cluster.leaderId === this.user.id;

    this.selectedPreferences = cluster.preferences ? [...cluster.preferences] : [];

    this.hostelMapInstance = new HostelMap(mount, {
      interactive: isLeader && cluster.status === 'FORMED',
      maxPreferences: 3,
      selectedPreferences: this.selectedPreferences,
      onPreferencesChange: (prefs) => {
        this.selectedPreferences = prefs;
      }
    });

    const initialHostel = select.value || cluster.eligibleHostels[0];
    this.hostelMapInstance.loadHostel(initialHostel);

    select.addEventListener('change', () => {
      this.hostelMapInstance.loadHostel(select.value);
    });
  }

  // 4. Digital Passes View (Section 11)
  renderPassesSection() {
    return `
      <div class="card" style="margin-bottom: 24px;">
        <div class="card-header">
          <h3 class="card-title"><i class="fa-solid fa-ticket"></i> Active Digital Passes</h3>
          <button class="btn btn-secondary btn-sm" id="btn-request-pass-quick">
            <i class="fa-solid fa-plus"></i> Request Leave / Entry
          </button>
        </div>
        <p style="color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 20px;">
          Approved leaves and late returns automatically generate tamper-evident digital passes with QR verification and approval stamps.
        </p>

        <div id="passes-grid" class="grid-2">
          <div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i></div>
        </div>
      </div>
    `;
  }

  async loadPasses() {
    const grid = document.getElementById('passes-grid');
    if (!grid) return;
    try {
      const res = await fetch(`/api/leaves/student/${this.user.id}`);
      const data = await res.json();
      const passes = data.passes || [];

      if (passes.length === 0) {
        grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1; padding: 40px; text-align: center; color: var(--text-muted);">No active passes generated yet. Request a leave or local entry to get started.</div>`;
        return;
      }

      grid.innerHTML = passes.map(p => `
        <div class="digital-pass-card">
          <div class="pass-header">
            <div>
              <div style="font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--primary);">
                ${p.passType === 'LOCAL_ENTRY' ? 'LOCAL ENTRY / LATE RETURN PASS' : 'HOME LEAVE PASS'}
              </div>
              <h3 style="font-size: 1.2rem; margin-top: 2px;">${p.id}</h3>
            </div>
            <span class="pass-badge"><i class="fa-solid fa-shield-check"></i> ${p.status}</span>
          </div>

          <div class="pass-body">
            <div>
              <div class="pass-field">
                <span class="pass-field-label">Student Name & Roll No</span>
                <div class="pass-field-value">${p.studentName} (${p.studentRollNumber})</div>
              </div>
              <div class="pass-field">
                <span class="pass-field-label">Hostel & Room</span>
                <div class="pass-field-value">${p.hostel} - Room ${p.roomNumber}</div>
              </div>
              <div class="pass-field">
                <span class="pass-field-label">Valid Timings / Dates</span>
                <div class="pass-field-value">${p.date} (${p.startTime} \u2014 ${p.endTime})</div>
              </div>
              <div class="pass-field">
                <span class="pass-field-label">Purpose</span>
                <div class="pass-field-value" style="font-size: 0.85rem; font-weight: 500;">${p.purpose}</div>
              </div>
            </div>

            <div class="pass-qr-box">
              <img class="pass-qr-image" src="/api/leaves/passes/${encodeURIComponent(p.id)}/qr" alt="Scannable QR code for ${p.id}">
              <span class="qr-label">${p.qrToken.slice(-10)}</span>
            </div>
          </div>

          <div class="pass-footer">
            <div class="pass-stamps">
              <span class="approval-stamp"><i class="fa-solid fa-check-double"></i> ${p.parentApproval}</span>
              <span class="approval-stamp"><i class="fa-solid fa-check-double"></i> ${p.adminApproval || p.caretakerApproval}</span>
            </div>
            <button class="btn btn-secondary btn-sm" onclick="window.print()" style="font-size: 0.72rem; padding: 3px 8px;">
              <i class="fa-solid fa-print"></i> Print
            </button>
          </div>
        </div>
      `).join('');
    } catch (err) {
      grid.innerHTML = `<div class="error-msg">Failed to load passes: ${err.message}</div>`;
    }
  }

  // 5. Leave & Local Entry Requests View (Section 9 & 10)
  renderRequestsSection() {
    return `
      <div class="grid-2">
        <!-- New Request Card -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-plus-circle"></i> Create New Request</h3>
          </div>
          <div class="form-group">
            <label class="form-label">Request Type</label>
            <select id="req-type" class="form-select">
              <option value="LOCAL_ENTRY">Local Entry / Late Return</option>
              <option value="HOME_LEAVE">Home Leave</option>
            </select>
          </div>

          <!-- Local Entry Fields -->
          <div id="local-entry-fields">
            <div class="form-group">
              <label class="form-label">Date</label>
              <input type="text" id="local-date" class="form-input" placeholder="DD/MM/YYYY" value="12/09/2026" inputmode="numeric" maxlength="10">
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">Out Time</label>
                <input type="time" id="local-start-time" class="form-input" value="18:00">
              </div>
              <div class="form-group">
                <label class="form-label">Return Time (After Hostel Hours)</label>
                <input type="time" id="local-end-time" class="form-input" value="22:30">
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Reason</label>
              <input type="text" id="local-reason" class="form-input" placeholder="e.g. Group study at central library">
            </div>
          </div>

          <!-- Home Leave Fields -->
          <div id="home-leave-fields" style="display: none;">
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">Departure Date</label>
                <input type="text" id="home-from-date" class="form-input" placeholder="DD/MM/YYYY" value="15/09/2026" inputmode="numeric" maxlength="10">
              </div>
              <div class="form-group">
                <label class="form-label">Return Date</label>
                <input type="text" id="home-to-date" class="form-input" placeholder="DD/MM/YYYY" value="18/09/2026" inputmode="numeric" maxlength="10">
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Reason for Home Leave</label>
              <input type="text" id="home-reason" class="form-input" placeholder="e.g. Family function">
            </div>
          </div>

          <button class="btn btn-primary" id="btn-submit-request" style="width: 100%;">
            Submit Request
          </button>
        </div>

        <!-- Request Status Tracker (Section 10 Dual-Approval Flow) -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-list-check"></i> Request Status & History</h3>
          </div>
          <div id="requests-history-mount">
            <div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i></div>
          </div>
        </div>
      </div>
    `;
  }

  async loadRequestsHistory() {
    const mount = document.getElementById('requests-history-mount');
    if (!mount) return;

    try {
      const res = await fetch(`/api/leaves/student/${this.user.id}`);
      const data = await res.json();
      const localEntries = data.localEntries || [];
      const homeLeaves = data.homeLeaves || [];

      let html = '';

      if (localEntries.length === 0 && homeLeaves.length === 0) {
        mount.innerHTML = `<div class="empty-state">No requests submitted yet.</div>`;
        return;
      }

      html += `<div style="display: flex; flex-direction: column; gap: 12px;">`;

      localEntries.forEach(e => {
        html += `
          <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <strong><i class="fa-solid fa-clock"></i> Local Entry (${formatDisplayDate(e.date)})</strong>
              <span class="status-pill ${e.status === 'APPROVED' ? 'success' : (e.status === 'REJECTED' ? 'danger' : 'warning')}">${e.status}</span>
            </div>
            <div style="font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 8px;">
              Return Time: ${e.endTime} | Reason: ${e.reason}
            </div>
            <div style="display: flex; gap: 10px; font-size: 0.75rem;">
              <span>Parent: <strong style="color: ${e.parentApproval === 'APPROVED' ? 'var(--success)' : 'var(--warning)'};">${e.parentApproval}</strong></span>
              <span>Caretaker: <strong style="color: ${e.caretakerApproval === 'APPROVED' ? 'var(--success)' : 'var(--warning)'};">${e.caretakerApproval}</strong></span>
            </div>
          </div>
        `;
      });

      homeLeaves.forEach(h => {
        html += `
          <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <strong><i class="fa-solid fa-house"></i> Home Leave (${formatDisplayDate(h.fromDate)} to ${formatDisplayDate(h.toDate)})</strong>
              <span class="status-pill ${h.status === 'APPROVED' ? 'success' : (h.status === 'REJECTED' ? 'danger' : 'warning')}">${h.status}</span>
            </div>
            <div style="font-size: 0.8rem; color: var(--text-secondary);">
              Reason: ${h.reason} | Parent: <strong>${h.parentApproval}</strong> · Caretaker: <strong>${h.caretakerApproval || 'PENDING'}</strong>
            </div>
          </div>
        `;
      });

      html += `</div>`;
      mount.innerHTML = html;
    } catch (err) {
      mount.innerHTML = `<div class="error-msg">${err.message}</div>`;
    }
  }

  // 6. Complaints View (Section 7 & 8)
  renderComplaintsSection() {
    return `
      <div class="grid-2">
        <!-- Maintenance Complaint Form -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-wrench"></i> Lodge Hostel Complaint</h3>
          </div>
          <div class="form-group">
            <label class="form-label">Complaint Type</label>
            <select id="comp-type" class="form-select">
              <option value="MAINTENANCE">Hostel Maintenance Complaint</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Issue Category</label>
            <select id="comp-category" class="form-select">
              <option value="Electrical problems" data-type="MAINTENANCE">Electrical problems (fan, lights, socket)</option>
              <option value="Plumbing issues" data-type="MAINTENANCE">Plumbing issues (taps, flush, leakage)</option>
              <option value="Fan/AC problems" data-type="MAINTENANCE">Fan/AC cooling issues</option>
              <option value="Furniture damage" data-type="MAINTENANCE">Furniture damage (table, bed, cupboard)</option>
              <option value="Bathroom problems" data-type="MAINTENANCE">Bathroom problems</option>
              <option value="Room problems" data-type="MAINTENANCE">Room problems (doors, windows)</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Problem Description</label>
            <textarea id="comp-desc" class="form-textarea" placeholder="Detailed description of the problem..."></textarea>
          </div>

          <button class="btn btn-primary" id="btn-submit-complaint" style="width: 100%;">
            Submit Complaint to Caretaker
          </button>
        </div>

        <!-- Complaint History -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title"><i class="fa-solid fa-timeline"></i> Complaint History & Status</h3>
              <p class="card-subtitle">Confirm completed repairs, reopen unresolved issues, or remind the caretaker after 3 days without progress.</p>
            </div>
          </div>
          <div id="complaints-list-mount">
            <div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i></div>
          </div>
        </div>
      </div>
    `;
  }

  renderLaundrySection() {
    return `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Report a Laundry Issue</h3></div>
          <p style="color:var(--text-secondary);font-size:.85rem;margin-bottom:16px;">Report missing, damaged, stained, incorrect, or delayed laundry. Your issue is sent to Laundry Staff.</p>
          <div class="form-group"><label class="form-label">Issue category</label><select id="laundry-category" class="form-select"><option value="Missing clothing item">Missing clothing item</option><option value="Damaged clothes">Damaged or stained clothes</option><option value="Incorrect laundry">Incorrect laundry received</option><option value="Delayed laundry">Delayed laundry</option><option value="Other laundry issue">Other issue</option></select></div>
          <div class="form-group"><label class="form-label">Description</label><textarea id="laundry-description" class="form-textarea" placeholder="Describe the item, collection date, and issue..."></textarea></div>
          <div class="form-group"><label class="form-label">Photo evidence (optional)</label><div style="display:flex;gap:8px;flex-wrap:wrap;"><label class="btn btn-secondary btn-sm" for="laundry-photo-file">Upload photo<input id="laundry-photo-file" type="file" accept="image/jpeg,image/png,image/webp" hidden></label><button type="button" class="btn btn-secondary btn-sm" id="btn-laundry-camera">Use camera</button><input id="laundry-photo-camera" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden><span id="laundry-photo-name" style="font-size:.78rem;color:var(--text-muted);align-self:center;">No photo selected</span></div><p style="font-size:.72rem;color:var(--text-muted);margin:7px 0 0;">JPEG, PNG, or WebP up to 5 MB.</p></div>
          <button class="btn btn-primary" id="btn-submit-laundry" style="width:100%;">Submit Laundry Issue</button>
        </div>
        <div class="card"><div class="card-header"><div><h3 class="card-title">Laundry Issue History</h3><p class="card-subtitle">Track updates from Laundry Staff and confirm when resolved.</p></div></div><div id="laundry-issues-list"><div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i></div></div></div>
      </div>`;
  }

  async loadLaundryIssues() {
    const mount = document.getElementById('laundry-issues-list');
    if (!mount) return;
    try {
      const res = await fetch(`/api/complaints/student/${this.user.id}`);
      const data = await res.json();
      const issues = (data.complaints || []).filter(item => item.type === 'LAUNDRY');
      if (!issues.length) { mount.innerHTML = '<div class="empty-state">No laundry issues reported yet.</div>'; return; }
      mount.innerHTML = issues.map(issue => {
        const awaiting = ['AWAITING_STUDENT_CONFIRMATION', 'RESOLVED'].includes(issue.status);
        return `<div style="background:var(--bg-card-hover);border:1px solid var(--border-color);border-radius:var(--radius-md);padding:14px;margin-bottom:12px;"><div style="display:flex;justify-content:space-between;gap:8px;"><strong>${issue.category}</strong><span class="status-pill ${issue.status === 'CLOSED' ? 'success' : 'warning'}">${awaiting ? 'Awaiting confirmation' : issue.status.replaceAll('_', ' ')}</span></div><p style="font-size:.84rem;margin:8px 0;">${issue.description}</p>${issue.photoUrl ? `<a href="${issue.photoUrl}" target="_blank" rel="noopener"><img src="${issue.photoUrl}" alt="Photo submitted with laundry issue" style="width:92px;height:92px;object-fit:cover;border-radius:var(--radius-sm);border:1px solid var(--border-color);"></a>` : ''}${issue.caretakerNotes ? `<div style="font-size:.78rem;color:var(--text-secondary);">Laundry Staff: ${issue.caretakerNotes}</div>` : ''}${awaiting ? `<div style="display:flex;gap:8px;margin-top:10px;"><button class="btn btn-success btn-sm btn-laundry-confirm" data-id="${issue.id}">Confirm resolved</button><button class="btn btn-secondary btn-sm btn-laundry-reopen" data-id="${issue.id}">Still unresolved</button></div>` : ''}</div>`;
      }).join('');
      mount.querySelectorAll('.btn-laundry-confirm').forEach(button => button.addEventListener('click', () => this.respondToLaundryIssue(button.dataset.id, true)));
      mount.querySelectorAll('.btn-laundry-reopen').forEach(button => button.addEventListener('click', () => this.respondToLaundryIssue(button.dataset.id, false)));
    } catch (error) { mount.innerHTML = `<div class="error-msg">${error.message}</div>`; }
  }

  async respondToLaundryIssue(complaintId, resolved) {
    try {
      const res = await fetch('/api/complaints/student-resolution', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ complaintId, studentId: this.user.id, resolved }) });
      const data = await this.parseComplaintResponse(res); if (!res.ok) throw new Error(data.error || 'Could not update laundry issue');
      this.app.toast(resolved ? 'Laundry issue marked resolved.' : 'Laundry issue reopened.', 'success'); await this.loadLaundryIssues();
    } catch (error) { this.app.toast(error.message, 'danger'); }
  }

  async openLaundryCamera(onCapture) {
    if (!navigator.mediaDevices?.getUserMedia) {
      document.getElementById('laundry-photo-camera')?.click();
      return;
    }

    let stream;
    const stopCamera = () => stream?.getTracks().forEach(track => track.stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      this.app.openModal('Take Laundry Issue Photo', `
        <p style="font-size:.84rem;color:var(--text-secondary);margin-bottom:12px;">Position the issue clearly in the camera frame, then capture the photo.</p>
        <video id="laundry-camera-preview" autoplay playsinline style="width:100%;border-radius:var(--radius-md);background:#111;"></video>
      `, [
        { label: 'Capture photo', class: 'btn-primary', onClick: () => {
          const video = document.getElementById('laundry-camera-preview');
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth; canvas.height = video.videoHeight;
          canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(blob => {
            if (!blob) { this.app.toast('Could not capture the photo. Please try again.', 'danger'); return; }
            onCapture(new File([blob], `laundry-photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
            stopCamera(); this.app.closeModal();
          }, 'image/jpeg', 0.9);
        } },
        { label: 'Cancel', class: 'btn-secondary', onClick: () => { stopCamera(); this.app.closeModal(); } }
      ]);
      const video = document.getElementById('laundry-camera-preview');
      video.srcObject = stream;
      this.app.modalClose?.addEventListener('click', stopCamera, { once: true });
      this.app.modalOverlay?.addEventListener('click', event => { if (event.target === this.app.modalOverlay) stopCamera(); }, { once: true });
    } catch (error) {
      stopCamera();
      this.app.toast('Camera access was unavailable. Check browser permission, then try again.', 'warning');
    }
  }

  canRemindCaretaker(complaint) {
    if (['CLOSED', 'RESOLVED', 'AWAITING_STUDENT_CONFIRMATION'].includes(complaint.status)) return false;
    const lastActivity = Date.parse(complaint.updatedAt || complaint.createdAt);
    if (!Number.isFinite(lastActivity) || Date.now() - lastActivity < 3 * 24 * 60 * 60 * 1000) return false;
    const lastReminder = complaint.lastReminderAt ? Date.parse(complaint.lastReminderAt) : 0;
    return !lastReminder || Date.now() - lastReminder >= 24 * 60 * 60 * 1000;
  }

  async loadComplaints() {
    const mount = document.getElementById('complaints-list-mount');
    if (!mount) return;

    try {
      const res = await fetch(`/api/complaints/student/${this.user.id}`);
      const data = await res.json();
      const complaints = (data.complaints || []).filter(complaint => complaint.type !== 'LAUNDRY');

      if (complaints.length === 0) {
        mount.innerHTML = `<div class="empty-state">No complaints registered.</div>`;
        return;
      }

      mount.innerHTML = complaints.map(c => {
        const awaitingConfirmation = ['AWAITING_STUDENT_CONFIRMATION', 'RESOLVED'].includes(c.status);
        const isClosed = c.status === 'CLOSED';
        const displayStatus = awaitingConfirmation ? 'Awaiting your confirmation' : (isClosed ? 'Resolved by you' : c.status.replaceAll('_', ' '));
        const statusClass = isClosed ? 'success' : (c.status === 'IN_PROGRESS' ? 'info' : 'warning');
        const reminderCoolingDown = c.lastReminderAt && Date.now() - Date.parse(c.lastReminderAt) < 24 * 60 * 60 * 1000;

        return `
          <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 14px; margin-bottom: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <strong>${c.category}</strong>
              <span class="status-pill ${statusClass}">${displayStatus}</span>
            </div>
            <p style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 8px;">${c.description}</p>
            ${c.caretakerNotes ? `
              <div style="font-size: 0.75rem; color: var(--primary); background: var(--primary-glow); padding: 6px 10px; border-radius: var(--radius-sm);">
                <i class="fa-solid fa-comment-dots"></i> Caretaker Note: ${c.caretakerNotes}
              </div>
            ` : ''}
            <div style="font-size: 0.7rem; color: var(--text-muted); margin-top: 6px;">
              Lodged: ${new Date(c.createdAt).toLocaleString()}
            </div>
            ${awaitingConfirmation ? `
              <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px;">
                <button class="btn btn-success btn-sm btn-confirm-complaint" data-id="${c.id}">Confirm resolved</button>
                <button class="btn btn-secondary btn-sm btn-reopen-complaint" data-id="${c.id}">Still unresolved</button>
              </div>
            ` : ''}
            ${!isClosed && !awaitingConfirmation && !reminderCoolingDown ? `
              <button class="btn btn-secondary btn-sm btn-remind-caretaker" data-id="${c.id}" style="margin-top: 12px;" ${this.canRemindCaretaker(c) ? '' : 'disabled title="Available after three days without a caretaker update"'}>
                <i class="fa-regular fa-bell"></i> Remind caretaker${this.canRemindCaretaker(c) ? '' : ' (available after 3 days)'}
              </button>
            ` : (reminderCoolingDown && !isClosed && !awaitingConfirmation ? `
              <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 10px;">Reminder sent. You can remind the caretaker again after 24 hours.</div>
            ` : '')}
          </div>
        `;
      }).join('');

      mount.querySelectorAll('.btn-confirm-complaint').forEach(button => {
        button.addEventListener('click', () => this.respondToComplaint(button.dataset.id, true));
      });
      mount.querySelectorAll('.btn-reopen-complaint').forEach(button => {
        button.addEventListener('click', () => this.respondToComplaint(button.dataset.id, false));
      });
      mount.querySelectorAll('.btn-remind-caretaker').forEach(button => {
        button.addEventListener('click', () => this.remindCaretaker(button.dataset.id));
      });
    } catch (err) {
      mount.innerHTML = `<div class="error-msg">${err.message}</div>`;
    }
  }

  async parseComplaintResponse(res) {
    try {
      return await res.json();
    } catch {
      throw new Error('The complaint service returned an invalid response. Stop and restart the server with `npm run dev` to load the latest complaint routes.');
    }
  }

  async respondToComplaint(complaintId, resolved) {
    try {
      const res = await fetch('/api/complaints/student-resolution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ complaintId, studentId: this.user.id, resolved })
      });
      const data = await this.parseComplaintResponse(res);
      if (!res.ok) throw new Error(data.error || 'Could not update complaint resolution');

      this.app.toast(resolved ? 'Complaint marked resolved.' : 'Complaint reopened for caretaker follow-up.', 'success');
      await this.loadComplaints();
    } catch (err) {
      this.app.toast(err.message, 'danger');
    }
  }

  async remindCaretaker(complaintId) {
    try {
      const res = await fetch('/api/complaints/remind-caretaker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ complaintId, studentId: this.user.id })
      });
      const data = await this.parseComplaintResponse(res);
      if (!res.ok) throw new Error(data.error || 'Could not remind caretaker');

      this.app.toast(data.message, 'success');
      await this.loadComplaints();
    } catch (err) {
      this.app.toast(err.message, 'danger');
    }
  }

  // 7. Room & Hostel Information (Section 12)
  renderHostelInfoSection() {
    return `
      <div class="card" style="max-width: 800px; margin: 0 auto;">
        <div class="card-header">
          <h3 class="card-title"><i class="fa-solid fa-hotel"></i> Resident Accommodation Information</h3>
          <span class="status-pill info">Section 12</span>
        </div>

        <div class="grid-2" style="margin-bottom: 24px;">
          <div class="stat-widget">
            <div class="stat-icon primary"><i class="fa-solid fa-door-open"></i></div>
            <div class="stat-content">
              <span class="stat-label">Current Living Hostel</span>
              <span class="stat-value" style="font-size: 1.3rem;">${this.user.currentHostel}</span>
            </div>
          </div>

          <div class="stat-widget">
            <div class="stat-icon success"><i class="fa-solid fa-key"></i></div>
            <div class="stat-content">
              <span class="stat-label">Room Number</span>
              <span class="stat-value" style="font-size: 1.3rem;">Room ${this.user.currentRoom}</span>
            </div>
          </div>
        </div>

        <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 16px; margin-bottom: 16px;">
          <h4 style="font-size: 0.9rem; margin-bottom: 8px;">Roommates in Current Room</h4>
          <ul style="padding-left: 20px; font-size: 0.85rem; color: var(--text-secondary);">
            ${this.user.currentRoommates?.length ? 
              this.user.currentRoommates.map(r => `<li>${r}</li>`).join('') : 
              `<li>No roommates assigned</li>`}
          </ul>
        </div>

      </div>
    `;
  }

  // 8. Mess Feedback View (Section 6)
  renderMessSection() {
    return `
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-star"></i> Submit Categorized Mess Feedback</h3>
          </div>
          <p style="color: var(--text-secondary); font-size: 0.85rem; margin-bottom: 16px;">
            Feedback is anonymous to mess staff to ensure honest reviews, while tracked internally to maintain accountability.
          </p>

          <div class="form-group">
            <label class="form-label">Meal Type</label>
            <select id="mess-meal" class="form-select">
              <option value="Breakfast">Breakfast</option>
              <option value="Lunch">Lunch</option>
              <option value="Snacks">Evening Snacks</option>
              <option value="Dinner" selected>Dinner</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Category</label>
            <select id="mess-cat" class="form-select">
              <option value="Food Quality">Food Quality & Freshness</option>
              <option value="Hygiene">Hygiene & Cleanliness</option>
              <option value="Quantity">Portion / Quantity</option>
              <option value="Timing & Service">Timing & Staff Service</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" id="mess-rating-title">Your rating</label>
            <input type="hidden" id="mess-rating" value="">
            <div class="mess-star-rating" role="radiogroup" aria-labelledby="mess-rating-title">
              ${[1, 2, 3, 4, 5].map(value => `
                <button type="button" class="mess-star-button" data-rating="${value}" role="radio" aria-checked="false" aria-label="${value} out of 5 stars">
                  <i class="fa-solid fa-star" aria-hidden="true"></i>
                </button>
              `).join('')}
            </div>

          </div>

          <div class="form-group">
            <label class="form-label">Comments</label>
            <textarea id="mess-comments" class="form-textarea" placeholder="Provide specific feedback on food items..."></textarea>
          </div>

          <button class="btn btn-primary" id="btn-submit-mess" style="width: 100%;">
            Submit Anonymous Feedback
          </button>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title"><i class="fa-solid fa-utensils"></i> Recent Mess Reviews</h3>
          </div>
          <div id="mess-feedback-list">
            <div class="loading-spinner"><i class="fa-solid fa-circle-notch fa-spin"></i></div>
          </div>
        </div>
      </div>
    `;
  }

  async loadMessFeedback() {
    const mount = document.getElementById('mess-feedback-list');
    if (!mount) return;

    try {
      const messName = this.user.currentHostel ? `${this.user.currentHostel} Mess` : 'Main Mess';
      const res = await fetch(`/api/complaints/mess-feedback?hostelName=${encodeURIComponent(messName)}`);
      const data = await res.json();
      const feedback = data.feedback || [];

      if (feedback.length === 0) {
        mount.innerHTML = `<div class="empty-state">No feedback logged yet.</div>`;
        return;
      }

      mount.innerHTML = feedback.slice(0, 5).map(f => `
        <div style="background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 12px; margin-bottom: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
            <strong>${f.mealType} \u2014 ${f.category}</strong>
            <span style="color: var(--warning); font-size: 0.85rem;">${'\u2605'.repeat(f.rating)}${'\u2606'.repeat(5 - f.rating)}</span>
          </div>
          <p style="font-size: 0.8rem; color: var(--text-secondary); margin: 0 0 6px;">"${f.comments}"</p>
          <div style="font-size: 0.7rem; color: var(--text-muted); display: flex; justify-content: space-between;">
            <span><i class="fa-solid fa-user-secret"></i> Anonymous Student</span>
            <span>${f.date}</span>
          </div>
        </div>
      `).join('');
    } catch (err) {
      mount.innerHTML = `<div class="error-msg">${err.message}</div>`;
    }
  }

  // Attach Event Handlers
  attachEvents() {
    attachPortalShellEvents();

    // Navigation Tabs
    document.querySelectorAll('.portal-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab');
        this.activeTab = tab;
        this.render();
        this.attachEvents();

        if (tab === 'requests') this.loadRequestsHistory();
        if (tab === 'passes') this.loadPasses();
        if (tab === 'complaints') this.loadComplaints();
        if (tab === 'laundry') this.loadLaundryIssues();
        if (tab === 'mess') this.loadMessFeedback();
      });
    });

    // Quick buttons from dashboard
    const btnGotoAlloc = document.getElementById('btn-goto-alloc');
    if (btnGotoAlloc) {
      btnGotoAlloc.addEventListener('click', () => {
        this.activeTab = 'allocation';
        this.render();
        this.attachEvents();
      });
    }

    const btnGotoHostelInfo = document.getElementById('btn-goto-hostel-info');
    if (btnGotoHostelInfo) {
      btnGotoHostelInfo.addEventListener('click', () => {
        this.activeTab = 'hostel-info';
        this.render();
        this.attachEvents();
      });
    }

    const btnGotoComplaints = document.getElementById('btn-goto-complaints');
    if (btnGotoComplaints) {
      btnGotoComplaints.addEventListener('click', () => {
        this.activeTab = 'complaints';
        this.render();
        this.attachEvents();
        this.loadComplaints();
      });
    }

    const btnGotoMess = document.getElementById('btn-goto-mess');
    if (btnGotoMess) {
      btnGotoMess.addEventListener('click', () => {
        this.activeTab = 'mess';
        this.render();
        this.attachEvents();
        this.loadMessFeedback();
      });
    }

    // Toggle Allocation Options Radio
    document.querySelectorAll('input[name="alloc-option"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        const opt = e.target.value;
        const optC = document.getElementById('option-c-fields');
        const optB = document.getElementById('option-b-fields');
        if (opt === 'OPTION_C') {
          if (optC) optC.style.display = 'block';
          if (optB) optB.style.display = 'none';
        } else if (opt === 'OPTION_B') {
          if (optC) optC.style.display = 'none';
          if (optB) optB.style.display = 'block';
        } else {
          if (optC) optC.style.display = 'none';
          if (optB) optB.style.display = 'none';
        }
      });
    });

    const btnSaveProfile = document.getElementById('btn-save-profile');
    if (btnSaveProfile) {
      btnSaveProfile.addEventListener('click', async () => {
        try {
          const res = await fetch('/api/auth/profile', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone: document.getElementById('prof-phone')?.value || '',
              address: document.getElementById('prof-address')?.value || ''
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not save profile');
          this.user = data.user;
          this.app.toast('Contact details saved.', 'success');
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }

    // Submit Pre-Allocation Preference
    const btnSubmitAllocPref = document.getElementById('btn-submit-alloc-pref');
    if (btnSubmitAllocPref) {
      btnSubmitAllocPref.addEventListener('click', async () => {
        const option = document.querySelector('input[name="alloc-option"]:checked')?.value;
        let partnerRoll = null;
        let clusterRolls = null;

        if (option === 'OPTION_B') {
          partnerRoll = document.getElementById('partner-roll')?.value.trim();
          if (!partnerRoll) {
            this.app.toast('Please enter your partner\'s roll number', 'warning');
            return;
          }
        }

        if (option === 'OPTION_C') {
          const r1 = this.user.rollNumber;
          const r2 = document.getElementById('roll-2')?.value.trim();
          const r3 = document.getElementById('roll-3')?.value.trim();
          const r4 = document.getElementById('roll-4')?.value.trim();
          if (!r2 || !r3 || !r4) {
            this.app.toast('Please enter all 4 cluster roll numbers', 'warning');
            return;
          }
          clusterRolls = [r1, r2, r3, r4];
        }

        try {
          const res = await fetch('/api/allocation/preference', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              studentId: this.user.id,
              rollNumber: this.user.rollNumber,
              preferenceOption: option,
              partnerRollNumber: partnerRoll,
              clusterRollNumbers: clusterRolls
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast(data.message || 'Preference saved successfully!', 'success');
          await this.fetchStudentData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }

    // Change / Re-submit Preference
    const btnChangePref = document.getElementById('btn-change-preference');
    if (btnChangePref) {
      btnChangePref.addEventListener('click', () => {
        this.submittedPref = null;
        this.render();
        this.attachEvents();
      });
    }

    document.querySelectorAll('.btn-roommate-invite-response').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          const res = await fetch('/api/allocation/roommate-invitations/respond', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              invitationId: btn.getAttribute('data-invitation-id'),
              decision: btn.getAttribute('data-decision')
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          this.app.toast(data.message, 'success');
          await this.fetchStudentData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    });

    document.querySelectorAll('.btn-cluster-invite-response').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          const res = await fetch('/api/allocation/cluster-invitations/respond', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clusterId: btn.getAttribute('data-cluster-id'),
              studentId: this.user.id,
              decision: btn.getAttribute('data-decision')
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          this.app.toast(data.message, 'success');
          await this.fetchStudentData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    });

    document.querySelectorAll('.btn-replace-cluster-member').forEach(btn => {
      btn.addEventListener('click', async () => {
        const oldRoll = btn.getAttribute('data-old-roll');
        const input = document.querySelector(`.cluster-replacement-roll[data-old-roll="${oldRoll}"]`);
        const newRoll = input?.value.trim();
        if (!newRoll) {
          this.app.toast('Enter a replacement student roll number', 'warning');
          return;
        }
        try {
          const res = await fetch('/api/allocation/cluster-invitations/replace-member', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clusterId: this.clusterData.cluster.id,
              leaderId: this.user.id,
              oldRollNumber: oldRoll,
              newRollNumber: newRoll
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);
          this.app.toast(data.message, 'success');
          await this.fetchStudentData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    });

    // Dissolve Cluster (Leader)
    const btnDissolveCluster = document.getElementById('btn-dissolve-cluster');
    if (btnDissolveCluster) {
      btnDissolveCluster.addEventListener('click', async () => {
        if (!confirm('Are you sure you want to dissolve Cluster #' + (this.clusterData?.cluster?.clusterNumber || '') + '? All 4 members will be released and you can re-form.')) {
          return;
        }
        try {
          const res = await fetch('/api/allocation/dissolve-cluster', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clusterId: this.clusterData.cluster.id,
              studentId: this.user.id
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast(data.message || 'Cluster dissolved successfully.', 'success');
          this.clusterData = null;
          this.submittedPref = null;
          await this.fetchStudentData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }

    // Submit Room Preferences (Leader)
    const btnSubmitRoomPrefs = document.getElementById('btn-submit-room-prefs');
    if (btnSubmitRoomPrefs) {
      btnSubmitRoomPrefs.addEventListener('click', async () => {
        if (!this.selectedPreferences || this.selectedPreferences.length === 0) {
          this.app.toast('Please select at least 1 room-pair preference on the map', 'warning');
          return;
        }

        try {
          const res = await fetch('/api/allocation/submit-preferences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              clusterId: this.clusterData.cluster.id,
              leaderId: this.user.id,
              preferences: this.selectedPreferences
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast('Room preferences submitted successfully!', 'success');
          await this.fetchStudentData();
          this.render();
          this.attachEvents();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }

    // Change Leader Modal Trigger
    const btnChangeLeader = document.getElementById('btn-change-leader-modal');
    if (btnChangeLeader) {
      btnChangeLeader.addEventListener('click', () => {
        this.openChangeLeaderModal();
      });
    }

    // Pay Fees Modal Trigger
    const btnPayFees = document.getElementById('btn-pay-fees-modal');
    if (btnPayFees) {
      btnPayFees.addEventListener('click', () => {
        this.openPaymentGatewayModal();
      });
    }

    document.getElementById('btn-request-pass-quick')?.addEventListener('click', () => {
      this.activeTab = 'requests';
      this.render();
      this.attachEvents();
      this.loadRequestsHistory();
    });

    // Toggle Request Type
    const reqTypeSelect = document.getElementById('req-type');
    const homeFromDate = document.getElementById('home-from-date');
    const homeToDate = document.getElementById('home-to-date');
    const syncHomeLeaveDates = () => {
      if (!homeFromDate || !homeToDate) return;
      const fromTimestamp = parseDisplayDate(homeFromDate.value);
      const toTimestamp = parseDisplayDate(homeToDate.value);
      if (fromTimestamp && toTimestamp && toTimestamp < fromTimestamp) {
        homeToDate.value = homeFromDate.value;
      }
    };
    homeFromDate?.addEventListener('change', syncHomeLeaveDates);
    syncHomeLeaveDates();
    if (reqTypeSelect) {
      reqTypeSelect.addEventListener('change', (e) => {
        const isLocal = e.target.value === 'LOCAL_ENTRY';
        document.getElementById('local-entry-fields').style.display = isLocal ? 'block' : 'none';
        document.getElementById('home-leave-fields').style.display = isLocal ? 'none' : 'block';
        if (!isLocal) syncHomeLeaveDates();
      });
    }

    // Submit Leave/Entry Request
    const btnSubmitReq = document.getElementById('btn-submit-request');
    if (btnSubmitReq) {
      btnSubmitReq.addEventListener('click', async () => {
        const type = document.getElementById('req-type').value;

        if (type === 'LOCAL_ENTRY') {
          const date = document.getElementById('local-date').value.trim();
          const startTime = document.getElementById('local-start-time').value;
          const endTime = document.getElementById('local-end-time').value;
          const reason = document.getElementById('local-reason').value.trim();

          if (!parseDisplayDate(date)) {
            this.app.toast('Use the date format DD/MM/YYYY', 'warning');
            return;
          }
          if (!reason) {
            this.app.toast('Please specify a reason for local entry', 'warning');
            return;
          }

          try {
            const res = await fetch('/api/leaves/local-entry', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                studentId: this.user.id,
                date,
                startTime,
                endTime,
                reason
              })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);

            this.app.toast('Local entry request submitted! Dual approval initiated.', 'success');
            document.getElementById('local-reason').value = '';
            this.loadRequestsHistory();
          } catch (err) {
            this.app.toast(err.message, 'danger');
          }
        } else {
          const fromDate = document.getElementById('home-from-date').value.trim();
          const toDate = document.getElementById('home-to-date').value.trim();
          const reason = document.getElementById('home-reason').value.trim();

          if (!fromDate || !toDate) {
            this.app.toast('Please select both departure and return dates', 'warning');
            return;
          }
          const fromTimestamp = parseDisplayDate(fromDate);
          const toTimestamp = parseDisplayDate(toDate);
          if (!fromTimestamp || !toTimestamp) {
            this.app.toast('Use dates in DD/MM/YYYY format', 'warning');
            return;
          }
          if (toTimestamp < fromTimestamp) {
            this.app.toast('Return date cannot be before departure date', 'warning');
            syncHomeLeaveDates();
            return;
          }
          if (!reason) {
            this.app.toast('Please specify reason for home leave', 'warning');
            return;
          }

          try {
            const res = await fetch('/api/leaves/home-leave', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                studentId: this.user.id,
                fromDate,
                toDate,
                reason
              })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);

            this.app.toast('Home leave request submitted to Parent Portal.', 'success');
            document.getElementById('home-reason').value = '';
            this.loadRequestsHistory();
          } catch (err) {
            this.app.toast(err.message, 'danger');
          }
        }
      });
    }

    // Keep complaint categories relevant to the selected service.
    const complaintType = document.getElementById('comp-type');
    const complaintCategory = document.getElementById('comp-category');
    const allComplaintCategories = Array.from(complaintCategory?.options || []);
    const updateComplaintCategories = () => {
      if (!complaintCategory) return;
      const allowed = allComplaintCategories.filter(option => option.dataset.type === complaintType.value);
      complaintCategory.replaceChildren(...allowed);
    };
    complaintType?.addEventListener('change', updateComplaintCategories);
    updateComplaintCategories();

    // Submit Complaint
    const btnSubmitComp = document.getElementById('btn-submit-complaint');
    if (btnSubmitComp) {
      btnSubmitComp.addEventListener('click', async () => {
        const type = document.getElementById('comp-type').value;
        const category = document.getElementById('comp-category').value;
        const description = document.getElementById('comp-desc').value.trim();

        if (!description) {
          this.app.toast('Please enter complaint description', 'warning');
          return;
        }

        const endpoint = type === 'LAUNDRY' ? '/api/complaints/laundry' : '/api/complaints/maintenance';

        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              studentId: this.user.id,
              category,
              description
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast('Complaint submitted to caretaker!', 'success');
          document.getElementById('comp-desc').value = '';
          this.loadComplaints();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }

    const messRatingInput = document.getElementById('mess-rating');
    const messStarButtons = Array.from(document.querySelectorAll('.mess-star-button'));
    const setMessRating = rating => {
      if (!messRatingInput) return;
      messRatingInput.value = rating ? String(rating) : '';
      messStarButtons.forEach(button => {
        const selected = Number(button.dataset.rating) <= rating;
        button.classList.toggle('selected', selected);
        button.setAttribute('aria-checked', Number(button.dataset.rating) === rating ? 'true' : 'false');
        button.tabIndex = Number(button.dataset.rating) === (rating || 1) ? 0 : -1;
      });

    };
    messStarButtons.forEach(button => {
      button.addEventListener('click', () => setMessRating(Number(button.dataset.rating)));
      button.addEventListener('keydown', event => {
        const current = Number(button.dataset.rating);
        let next = current;
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(5, current + 1);
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(1, current - 1);
        else if (event.key === 'Home') next = 1;
        else if (event.key === 'End') next = 5;
        else return;
        event.preventDefault();
        setMessRating(next);
        messStarButtons[next - 1].focus();
      });
    });
    setMessRating(Number(messRatingInput?.value) || 0);

    const laundryPhotoInputs = [document.getElementById('laundry-photo-file'), document.getElementById('laundry-photo-camera')];
    let laundryPhoto = null;
    const selectLaundryPhoto = photo => {
      laundryPhoto = photo;
      document.getElementById('laundry-photo-name').textContent = photo.name;
      laundryPhotoInputs.forEach(input => { if (input) input.value = ''; });
    };
    laundryPhotoInputs.forEach(input => input?.addEventListener('change', () => {
      if (input.files?.[0]) selectLaundryPhoto(input.files[0]);
    }));
    document.getElementById('btn-laundry-camera')?.addEventListener('click', () => this.openLaundryCamera(selectLaundryPhoto));
    document.getElementById('btn-submit-laundry')?.addEventListener('click', async () => {
      const category = document.getElementById('laundry-category')?.value;
      const description = document.getElementById('laundry-description')?.value.trim();
      if (!description) { this.app.toast('Please describe the laundry issue', 'warning'); return; }
      if (laundryPhoto && laundryPhoto.size > 5 * 1024 * 1024) { this.app.toast('Photo must be 5 MB or smaller', 'warning'); return; }
      try {
        const formData = new FormData();
        formData.append('studentId', this.user.id); formData.append('studentEmail', this.user.email || ''); formData.append('category', category); formData.append('description', description);
        if (laundryPhoto) formData.append('photo', laundryPhoto);
        const res = await fetch('/api/complaints/laundry', { method: 'POST', body: formData });
        const data = await res.json(); if (!res.ok) throw new Error(data.error);
        if (data.complaint.studentId !== this.user.id) {
          this.user = { ...this.user, id: data.complaint.studentId };
          this.app.currentUser = this.user;
          localStorage.setItem('sharp-currentUser', JSON.stringify(this.user));
        }
        this.app.toast(data.complaint.laundryStaffId ? 'Laundry issue sent to Laundry Staff.' : 'Laundry issue submitted. Staff assignment is pending.', 'success');
        document.getElementById('laundry-description').value = ''; laundryPhoto = null; laundryPhotoInputs.forEach(input => { if (input) input.value = ''; }); document.getElementById('laundry-photo-name').textContent = 'No photo selected'; await this.loadLaundryIssues();
      } catch (error) { this.app.toast(error.message, 'danger'); }
    });

    // Submit Mess Feedback
    const btnSubmitMess = document.getElementById('btn-submit-mess');
    if (btnSubmitMess) {
      btnSubmitMess.addEventListener('click', async () => {
        const mealType = document.getElementById('mess-meal').value;
        const category = document.getElementById('mess-cat').value;
        const rating = Number(document.getElementById('mess-rating').value);
        const comments = document.getElementById('mess-comments').value.trim();

        if (!rating) {
          this.app.toast('Please select a star rating', 'warning');
          return;
        }
        if (!comments) {
          this.app.toast('Please write a brief comment', 'warning');
          return;
        }

        try {
          const res = await fetch('/api/complaints/mess-feedback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mealType,
              category,
              rating,
              studentId: this.user.id,
              comments,
              anonymous: true
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error);

          this.app.toast('Mess feedback submitted anonymously!', 'success');
          document.getElementById('mess-comments').value = '';
          setMessRating(0);
          this.loadMessFeedback();
        } catch (err) {
          this.app.toast(err.message, 'danger');
        }
      });
    }
  }

  // Change Cluster Leader Modal (Section 26)
  openChangeLeaderModal() {
    const members = this.clusterData?.members || [];
    const modalBody = `
      <p style="color: var(--text-secondary); font-size: 0.88rem; margin-bottom: 16px;">
        Every cluster has one designated leader responsible for submitting room preferences. Another member can be designated leader if needed (Section 26).
      </p>
      <div class=\"form-group\">
        <label class=\"form-label\">Select New Cluster Leader</label>
        <select id=\"modal-select-new-leader\" class=\"form-select\">
          ${members.map(m => `
            <option value=\"${m.id}\" ${m.id === this.clusterData.cluster.leaderId ? 'selected' : ''}>
              ${m.fullName} (${m.rollNumber}) ${m.id === this.clusterData.cluster.leaderId ? '\u2014 [Current Leader]' : ''}
            </option>
          `).join('')}
        </select>
      </div>
    `;

    this.app.openModal('Change Cluster Leader', modalBody, [
      {
        label: 'Confirm New Leader',
        class: 'btn-primary',
        onClick: async () => {
          const newLeaderId = document.getElementById('modal-select-new-leader').value;
          try {
            const res = await fetch('/api/allocation/change-leader', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                clusterId: this.clusterData.cluster.id,
                newLeaderId
              })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);

            this.app.closeModal();
            this.app.toast('Cluster leader updated successfully!', 'success');
            await this.fetchStudentData();
            this.render();
            this.attachEvents();
          } catch (err) {
            this.app.toast(err.message, 'danger');
          }
        }
      }
    ]);
  }

  // Payment Gateway Simulation Modal (Section 32)
  openPaymentGatewayModal() {
    const cluster = this.clusterData.cluster;
    const modalBody = `
      <div style=\"background: rgba(16, 185, 129, 0.1); border: 1px solid var(--success-border); padding: 14px; border-radius: var(--radius-md); margin-bottom: 18px;\">
        <h4 style=\"color: var(--success); margin-bottom: 4px;\">Hostel Allotment Secured</h4>
        <p style=\"font-size: 0.82rem; color: var(--text-secondary); margin: 0;\">
          Room Pair <strong>${cluster.assignedRoomPairNumber}</strong> (${cluster.assignedHostel}).
        </p>
      </div>

      <div style=\"background: var(--bg-card-hover); border: 1px solid var(--border-color); border-radius: var(--radius-md); padding: 14px; margin-bottom: 18px;\">
        <div style=\"display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 0.88rem;\">
          <span>Semester Hostel Accommodation Fee:</span>
          <strong>\u20b955,000</strong>
        </div>
        <div style=\"display: flex; justify-content: space-between; margin-bottom: 12px; font-size: 0.88rem;\">
          <span>Semester Mess Advance Fee:</span>
          <strong>\u20b925,000</strong>
        </div>
        <hr style=\"border: none; border-top: 1px solid var(--border-color); margin: 8px 0;\">
        <div style=\"display: flex; justify-content: space-between; font-size: 1.05rem; font-weight: 700;\">
          <span>Total Payable:</span>
          <span style=\"color: var(--primary);\">\u20b980,000</span>
        </div>
      </div>

      <div class=\"form-group\">
        <label class=\"form-label\">Payment Method</label>
        <select id=\"pay-method\" class=\"form-select\">
          <option value=\"UPI / QR (Instant)\">UPI / QR (Instant Confirmation)</option>
          <option value=\"Net Banking (HDFC/SBI/ICICI)\">Net Banking</option>
          <option value=\"Debit/Credit Card\">Debit / Credit Card</option>
        </select>
      </div>
    `;

    this.app.openModal('Hostel & Mess Fee Checkout', modalBody, [
      {
        label: 'Complete Payment (\u20b980,000)',
        class: 'btn-success',
        onClick: async () => {
          const method = document.getElementById('pay-method').value;
          try {
            const res = await fetch('/api/allocation/pay-fees', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                clusterId: cluster.id,
                studentId: this.user.id,
                amount: 80000,
                method
              })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);

            this.app.closeModal();
            this.app.toast('Payment confirmed! Room allocation officially finalized.', 'success');
            await this.fetchStudentData();
            this.render();
            this.attachEvents();
          } catch (err) {
            this.app.toast(err.message, 'danger');
          }
        }
      }
    ]);
  }
}
