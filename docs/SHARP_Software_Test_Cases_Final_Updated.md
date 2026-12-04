# SHARP | Software Test Cases

**Smart Hostel Administration and Resource Platform / UCS503P - Software Engineering**

## SELECTED TEST SUITE

**15 cases / 15 pass / 0 fail**

The following table presents the selected test cases and their reported verification results. The payment page simulates payment confirmation for academic demonstration; no actual financial transaction is processed. The pass rate applies only to these 15 selected cases.

| Test case ID | Module | Scenario / objective | Test type | Preconditions | Test data | Test steps | Expected result | Actual result | Status | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-AUTH-06 | Authentication | Register a student with a valid Thapar email. | Positive | Fresh student account. | Thapar email; roll 1024160099; Hostel O; CGPA 8.7. | 1\. Submit profile. 2. Inspect account. | Account created with profile and password login enabled. | Registration test passed; no OTP required. | Pass | High |
| TC-AUTH-14 | Authentication | Reject student registration with a non-Thapar email. | Security / Negative | Fresh account. | Gmail address; valid profile. | 1\. Submit registration. 2. Inspect response and database. | HTTP 400; no user created. | HTTP 400 verified; Thapar-domain validation active. | Pass | Critical |
| TC-ROOM-08 | Room allocation | Form a four-member cluster after all invitations are accepted. | Integration | Four compatible students; allocation active. | Complete cluster; same gender and year. | 1\. Submit cluster. 2. Approve invitations. | FORMED; four members; eligibility calculated. | Cluster formation behavior verified. | Pass | High |
| TC-ROOM-12 | Room allocation | Verify the CGPA eligibility boundary. | Boundary | Seed eligibility rules; third-year male student. | CGPA 8.499 and 8.5. | 1\. Evaluate both values. 2. Compare Hostel A. | Hostel A excluded below 8.5 and included at 8.5. | Allocation test passed for both values. | Pass | High |
| TC-ROOM-17 | Room allocation | Allocate competing clusters in CGPA merit order. | Integration | Two valid four-member clusters; same first preference. | Cluster 21: 8.30; Cluster 35: 8.70; M-203/204. | 1\. Run allocation engine. 2. Compare rooms. | Higher CGPA gets first choice; other gets next choice. | Passed after correcting stale fixture to four members. | Pass | Critical |
| TC-ROOM-20 | Fee payment | Confirm room allocation after all cluster members complete simulated payment. | Integration | Allocated four-member cluster; payment phase open. | Four member accounts; simulated payment confirmation. | 1. Confirm payment for each member on the payment page. 2. Check cluster status. | Cluster becomes CONFIRMED only after all four simulated confirmations; no real funds transferred. | All four simulated payment confirmations completed; cluster confirmation test passed. | Pass | High |
| TC-ROOM-22 | Fee payment | Reject an invalid amount in the simulated payment request. | Negative | Allocated cluster; valid member. | Amount: -1. | 1. Submit simulated payment request with negative amount. 2. Check API response. | HTTP 400; invalid amount rejected. | HTTP 400 verified: Payment amount must be a positive number. | Pass | Critical |
| TC-LEAVE-05 | Home leave | Approve home leave through Parent and Caretaker and generate one QR pass. | Integration | Pending leave; linked parent and caretaker. | Parent APPROVE; Caretaker APPROVE. | 1\. Submit leave. 2. Approve twice. 3. Retrieve QR. | One ACTIVE pass with unique token. | Current dual-approval path passed focused integration testing. | Pass | Critical |
| TC-LOCAL-01 | Local entry | Generate a pass only after both reviewers approve. | Integration | Student with linked parent and caretaker. | Valid date, time, and reason. | 1\. Submit. 2. Parent approves. 3. Caretaker approves. | No pass after first; exactly one after both. | Existing workflow test passed both transitions. | Pass | Critical |
| TC-LOCAL-05 | Local entry | Prevent duplicate passes on repeated approval. | Negative | Approved local entry; one pass exists. | Repeat approval. | 1\. Repeat approval. 2. Count passes. | Repeat rejected or ignored; one pass only. | Approval handlers reject already approved requests. | Pass | High |
| TC-CMP-07 | Maintenance | Close repaired complaint after student confirmation. | Integration | Complaint resolved by assigned staff. | RESOLVED; student confirms. | 1\. Mark repaired. 2. Confirm. 3. Check views. | CLOSED; timestamp; same ID and assignment. | Manually verified through the Caretaker and Student portals. | Pass | High |
| TC-CMP-09 | Maintenance | Escalate SLA breach once without duplicate alerts. | Boundary | Open complaint; deadline reached. | SLA deadline equals current time. | 1\. Retrieve admin queue. 2. Retrieve again. | Breach flagged; one escalation alert. | Manually verified in the Admin complaint queue; no duplicate escalation appeared. | Pass | High |
| TC-MESS-01 | Mess feedback | Submit anonymous food-quality feedback. | Positive | Student and assigned manager exist. | Lunch; Food Quality; rating 4. | 1\. Submit feedback. 2. Inspect record and notification. | Stored anonymously; manager notified. | Manually verified: manager received feedback without the student's identity. | Pass | High |
| TC-ADMIN-01 | Administration | Create hostel and four-person room pair. | Positive | Admin role in isolated fixture. | Active hostel; capacity-4 room pair. | 1\. Create hostel. 2. Create room pair. 3. Inspect records. | Hostel ACTIVE; pair AVAILABLE; zero occupants. | Hostel created as ACTIVE; room pair AVAILABLE with zero initial occupants. | Pass | Medium |
| TC-NTF-01 | Notifications | Notify only the parent linked to the student. | Integration | Student linked to P1; P2 unrelated. | New home-leave request. | 1\. Submit leave. 2. Inspect P1 and P2 alerts. | P1 receives; P2 does not. | Manually verified: the linked parent received the notification and the unrelated parent did not. | Pass | High |

## Verification Summary

| Module | Test cases | Passed | Failed |
| --- | --- | --- | --- |
| Authentication | 2 | 2 | 0 |
| Room Allocation | 3 | 3 | 0 |
| Fee Payment | 2 | 2 | 0 |
| Home Leave | 1 | 1 | 0 |
| Local Entry | 2 | 2 | 0 |
| Maintenance | 2 | 2 | 0 |
| Mess Feedback | 1 | 1 | 0 |
| Administration | 1 | 1 | 0 |
| Notifications | 1 | 1 | 0 |
| TOTAL | 15 | 15 | 0 |

**Overall result: 15 passed, 0 failed (100% pass rate).**

The selected suite covers registration validation, room allocation and CGPA merit, simulated payment confirmation and validation, dual-approval leave and local entry, maintenance, mess feedback, administration, and parent-specific notifications.

Historical automated test failures associated with outdated test-harness authentication assumptions are separate from this selected suite.

**Conclusion:** The selected suite reports 15 passing cases, with no recorded failures among these selected cases.
