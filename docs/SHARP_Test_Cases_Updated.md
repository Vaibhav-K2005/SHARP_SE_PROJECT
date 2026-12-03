# SHARP Software Test Cases

**System:** Smart Hostel Administration and Resource Platform (SHARP)  
**Version:** Current implementation  
**Execution model:** Isolated test database per test or test suite; authenticated API requests; browser smoke tests for UI-only behavior.

## Important corrections to the supplied test document

- Student OTP verification is no longer part of registration. Students must use a Thapar email address, but the email is not OTP-verified. The old OTP-positive and OTP-negative cases were replaced.
- Student login uses **roll number + password**. Other roles use **email + password**.
- Negative payment amounts must be rejected before a receipt or payment record is created.
- Home-leave approval is **Parent + Caretaker**, not Parent + Admin.
- Local-entry approval is **Parent + Caretaker**.
- QR rendering should be tested through the authenticated QR endpoint, not marked blocked because it was not tested in an isolated handler run.
- Tests must not share or mutate the production `db.json`; each test must reset or inject isolated state.

## Revised test suite

| ID | Module | Scenario | Type | Expected result | Priority |
|---|---|---|---|---|---|
| TC-AUTH-01 | Authentication | Register a student with a valid Thapar email and password | Positive | Account is created with the selected profile, gender, academic year, and hostel | Critical |
| TC-AUTH-02 | Authentication | Reject a student email outside `@thapar.edu`, a Thapar subdomain, or `@thapar.ac.in` | Negative | Registration returns `400`; no user is created | Critical |
| TC-AUTH-03 | Authentication | Register without OTP/email verification | Positive | Registration succeeds; no verification step is required | High |
| TC-AUTH-04 | Authentication | Student login using roll number and password | Integration | Correct student session is created | Critical |
| TC-AUTH-05 | Authentication | Non-student login using email and password | Integration | Parent, caretaker, mess manager, laundry staff, and admin login successfully by email | Critical |
| TC-AUTH-06 | Authentication | Reject incorrect student roll number or password | Negative | `401`; no session is created | Critical |
| TC-AUTH-07 | Authentication | Reject weak registration password | Negative | Password shorter than 8 characters is rejected | High |
| TC-HOSTEL-01 | Registration | Filter hostels by selected student gender | UI / Security | Only hostels matching the selected gender are shown and accepted by the API | Critical |
| TC-HOSTEL-02 | Registration | Filter hostels by selected academic year | UI / Security | Only hostels containing the selected year in `eligibleYears` are shown and accepted | Critical |
| TC-HOSTEL-03 | Admin | Add a hostel with gender and eligible academic years | Integration | Hostel is saved as active with the selected years | High |
| TC-HOSTEL-04 | Admin | Update eligible years for an existing hostel | Integration | Existing hostel year distribution is updated and reflected in new registrations | High |
| TC-ROOM-01 | Room allocation | Form a four-member cluster after all invitations are accepted | Integration | Cluster becomes `FORMED` with four members and calculated eligibility | Critical |
| TC-ROOM-02 | Room allocation | Reject a cluster containing mixed genders | Negative / Security | Request returns `400`; no cluster is created | Critical |
| TC-ROOM-03 | Room allocation | Reject a cluster containing different academic years | Negative / Security | Request returns `400`; no cluster is created | Critical |
| TC-ROOM-04 | Room allocation | Automatic allocation groups only compatible students | Integration | Generated clusters contain the same gender and academic year | Critical |
| TC-ROOM-05 | Room allocation | Apply CGPA eligibility boundary | Boundary | A CGPA of `8.499` does not meet an `8.50` minimum; `8.50` does | High |
| TC-ROOM-06 | Room allocation | Allocate competing clusters by CGPA merit order | Integration | Higher-ranked cluster receives the preferred room pair | Critical |
| TC-ROOM-07 | Fee payment | Reject a zero, negative, NaN, or non-numeric amount | Negative | `400`; no payment record, receipt, or confirmation is created | Critical |
| TC-ROOM-08 | Fee payment | Require every cluster member to pay | Integration | First payment leaves cluster `ALLOCATED`; final member payment confirms the cluster | Critical |
| TC-ROOM-09 | Fee payment | Reject repeated payment by the same member | Negative | Request is rejected; only one payment record exists for that member | High |
| TC-LEAVE-01 | Home leave | Submit valid home leave dates | Positive | Return date equal to or later than departure date is accepted | High |
| TC-LEAVE-02 | Home leave | Reject return date before departure date | Negative | UI prevents selection and API returns `400` | Critical |
| TC-LEAVE-03 | Home leave | Complete Parent + Caretaker approval | Integration | No pass after one approval; one active QR pass after both approvals | Critical |
| TC-LEAVE-04 | Local entry | Complete Parent + Caretaker approval | Integration | No pass after one approval; one active pass after both approvals | Critical |
| TC-LEAVE-05 | Local entry | Repeat approval after pass generation | Negative | Request is rejected or safely ignored; no duplicate pass is created | High |
| TC-CMP-01 | Complaints | Resolve maintenance complaint after student confirmation | Integration | Complaint becomes `CLOSED` and retains its ID and assignment | High |
| TC-CMP-02 | Complaints | Escalate an SLA breach once | Boundary | Breach is flagged and repeated queue retrieval does not create duplicate alerts | High |
| TC-LDRY-01 | Laundry | Submit laundry complaint with image | Integration | Multipart upload is stored and a valid image URL is returned | High |
| TC-LDRY-02 | Laundry | Resolve laundry complaint after student confirmation | Integration | Staff resolution waits for student confirmation, then becomes `CLOSED` | High |
| TC-MESS-01 | Mess | Submit anonymous food feedback | Positive | Feedback omits reporter identity and notifies the assigned manager | High |
| TC-NTF-01 | Notifications | Notify only the linked parent for a leave request | Security | Linked parent receives the notification; unrelated parents do not | High |
| TC-ADMIN-01 | Administration | Create hostel and room pair | Positive | Hostel is `ACTIVE`; room pair is `AVAILABLE` with zero occupants | Medium |
| TC-ADMIN-02 | Administration | Remove Verify Digital Pass from Admin Portal | UI regression | Admin navigation and content contain no digital-pass verification section | Low |
| TC-UI-01 | Theme | Toggle light and dark Apple-style themes | UI regression | Text, icons, buttons, cards, and inputs remain readable in both themes | Medium |

## Required execution evidence

For every executed case, record:

- Test case ID
- Date and environment
- Authenticated role and test account ID
- Request URL or UI path
- Sanitized request data
- HTTP status and response summary
- Database assertions
- Screenshot or log evidence for UI cases
- Pass, fail, blocked, or not executed
- Defect ID for failures

## Test-environment rules

1. Use a disposable database state for every test run.
2. Do not run tests against the deployed production database.
3. Authenticate protected routes with a test session or helper login before making requests.
4. Use deterministic IDs and timestamps where duplicate-pass behavior is tested.
5. Do not include passwords, session secrets, MongoDB URIs, or personal email addresses in evidence.
6. Treat a blocked test as not executed, not as a pass.

## Current implementation finding addressed

The supplied `TC-ROOM-22` exposed that negative payment amounts could be saved as successful payments. Payment processing now rejects amounts that are not finite positive numbers. This case should be rerun in an isolated test environment before being marked passed.
