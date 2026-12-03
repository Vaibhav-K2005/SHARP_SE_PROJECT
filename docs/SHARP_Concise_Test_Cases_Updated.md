# SHARP | Software Test Cases

**Smart Hostel Administration and Resource Platform / UCS503P - Software Engineering**

## SELECTED TEST SUITE

**16 cases / 12 pass / 0 fail / 4 blocked**

| Test case ID | Module | Scenario / objective | Test type | Preconditions | Test data | Test steps | Expected result | Actual result | Status | Priority |
|---|---|---|---|---|---|---|---|---|---|---|
| TC-AUTH-06 | Authentication | Register a student with a valid Thapar email. | Positive | Fresh student account. | Thapar email; roll 1024160099; Hostel O; CGPA 8.7. | 1. Submit profile. 2. Inspect account. | Account created with profile and password login enabled. | Registration test passed; no OTP required. | **Pass** | High |
| TC-AUTH-14 | Authentication | Reject student registration with a non-Thapar email. | Security / Negative | Fresh account. | Gmail address; valid profile. | 1. Submit registration. 2. Inspect response and database. | HTTP 400; no user created. | HTTP 400 verified; Thapar-domain validation active. | **Pass** | Critical |
| TC-ROOM-08 | Room allocation | Form a four-member cluster after all invitations are accepted. | Integration | Four compatible students; allocation active. | Complete cluster; same gender and year. | 1. Submit cluster. 2. Approve invitations. | FORMED; four members; eligibility calculated. | Cluster formation behavior verified. | **Pass** | High |
| TC-ROOM-12 | Room allocation | Verify the CGPA eligibility boundary. | Boundary | Seed eligibility rules; third-year male student. | CGPA 8.499 and 8.5. | 1. Evaluate both values. 2. Compare Hostel A. | Hostel A excluded below 8.5 and included at 8.5. | Allocation test passed for both values. | **Pass** | High |
| TC-ROOM-17 | Room allocation | Allocate competing clusters in CGPA merit order. | Integration | Two valid four-member clusters; same first preference. | Cluster 21: 8.30; Cluster 35: 8.70; M-203/204. | 1. Run allocation engine. 2. Compare rooms. | Higher CGPA gets first choice; other gets next choice. | Passed after correcting stale fixture to four members. | **Pass** | Critical |
| TC-ROOM-20 | Fee payment | Confirm allocated room after all cluster members pay. | Integration | Allocated four-member cluster; payment phase open. | INR 80,000 per member; UPI simulated. | 1. Submit payment for each member. 2. Inspect cluster and receipt. | Cluster becomes CONFIRMED only after all payments. | Allocation test passed with four payment records. | **Pass** | High |
| TC-ROOM-22 | Fee payment | Reject a negative payment amount. | Negative | Allocated cluster; valid member. | Amount: -1. | 1. Submit payment. 2. Inspect records and receipt. | HTTP 400; no payment record or receipt. | Direct check returned “Payment amount must be a positive number.” | **Pass** | Critical |
| TC-LEAVE-05 | Home leave | Approve home leave through Parent and Caretaker and generate one QR pass. | Integration | Pending leave; linked parent and caretaker. | Parent APPROVE; Caretaker APPROVE. | 1. Submit leave. 2. Approve twice. 3. Retrieve QR. | One ACTIVE pass with unique token. | Current dual-approval path passed focused integration testing. | **Pass** | Critical |
| TC-LOCAL-01 | Local entry | Generate a pass only after both reviewers approve. | Integration | Student with linked parent and caretaker. | Valid date, time, and reason. | 1. Submit. 2. Parent approves. 3. Caretaker approves. | No pass after first; exactly one after both. | Existing workflow test passed both transitions. | **Pass** | Critical |
| TC-LOCAL-05 | Local entry | Prevent duplicate passes on repeated approval. | Negative | Approved local entry; one pass exists. | Repeat approval. | 1. Repeat approval. 2. Count passes. | Repeat rejected or ignored; one pass only. | Approval handlers reject already approved requests. | **Pass** | High |
| TC-CMP-07 | Maintenance | Close repaired complaint after student confirmation. | Integration | Complaint resolved by assigned staff. | RESOLVED; student confirms. | 1. Mark repaired. 2. Confirm. 3. Check views. | CLOSED; timestamp; same ID and assignment. | Historical HTTP test needs authenticated test setup. | **Blocked** | High |
| TC-CMP-09 | Maintenance | Escalate SLA breach once without duplicate alerts. | Boundary | Open complaint; deadline reached. | SLA deadline equals current time. | 1. Retrieve admin queue. 2. Retrieve again. | Breach flagged; one escalation alert. | Historical test needs authenticated test setup. | **Blocked** | High |
| TC-MESS-01 | Mess feedback | Submit anonymous food-quality feedback. | Positive | Student and assigned manager exist. | Lunch; Food Quality; rating 4. | 1. Submit feedback. 2. Inspect record and notification. | Stored anonymously; manager notified. | Historical HTTP test needs authenticated test setup. | **Blocked** | High |
| TC-LDRY-06 | Laundry | Resolve missing-clothing complaint after student confirmation. | Integration | Complaint assigned to laundry staff. | Staff RESOLVED; student confirms. | 1. Staff marks resolved. 2. Student confirms. | Awaiting confirmation, then CLOSED. | Historical test needs authenticated multipart setup. | **Blocked** | High |
| TC-ADMIN-01 | Administration | Create hostel and four-person room pair. | Positive | Admin role in isolated fixture. | Active hostel; capacity-4 room pair. | 1. Create hostel. 2. Create room pair. 3. Inspect records. | Hostel ACTIVE; pair AVAILABLE; zero occupants. | Admin API and current hostel-management UI support this flow. | **Pass** | Medium |
| TC-NTF-01 | Notifications | Notify only the parent linked to the student. | Integration | Student linked to P1; P2 unrelated. | New home-leave request. | 1. Submit leave. 2. Inspect P1 and P2 alerts. | P1 receives; P2 does not. | Retrieval evidence requires authenticated notification setup. | **Blocked** | High |

## Execution notes

- **Pass:** verified by a focused automated test or direct implementation check.
- **Blocked:** the old test harness could not authenticate protected routes or perform multipart/browser evidence. Blocked is not counted as a product failure.
- Student OTP cases were replaced because OTP verification was intentionally removed.
- Student login now uses roll number + password; other roles use email + password.
- Home leave uses Parent + Caretaker approval.
- Negative payment amounts are rejected before any payment record or receipt is created.
- Tests must use isolated data and authenticated sessions; they must not mutate the deployed production database.

## Verification summary

- Allocation suite: **7 passed, 0 failed**
- Registration/login suite: **6 passed, 0 failed**
- Payment negative-value check: **passed**
- Full historical suite: remaining failures are outdated test-harness authentication assumptions, not marked as product passes.
