# Named scenarios (UAT test cases)

Each scenario is a fixture in `src/mocks/fixtures/edgeCases.ts` with a fixed Reference ID (the merchant's reference)
and a fixed Verification ID, so deep links stay stable (the `260901` date part is fixed on purpose; see MOCK-05). Case URLs
use the Verification ID (`/verifications/vrf_…`, DEC-114): open scenarios from the UAT page (Dev menu), or type the
Verification ID or the Reference ID in the header search. Default users: **Ali Bin Ahmad (ali.ahmad@atoz.example)** and
**Siti Aminah Binti Yusof (siti.yusof@atoz.example)**, both Members with the Reviewer role in Atoz Software Tech's Default
project (Project › Members); the Owner **Tan Mei Ling (meiling.tan@atoz.example)** sees every Atoz project. The super admin **Lim Wei Jie (weijie.lim@ekyc-platform.example)** can do everything in every merchant, cases
included (DEC-75); every case he opens is audited.

Thresholds come from each case's flow revision and the presets (OQ-02). Atoz "Malaysian onboarding" (W4-R2):
face match reject < 85 / approve ≥ 95, liveness reject < 70 / approve ≥ 85, 3 retries per phase (Document, Selfie on W1,
Liveness; up to 4 submissions each, DEC-108). A result below approve sends the user to retry; when retries run out, the last
submission decides (DEC-15, DEC-16); a document, or a W1 selfie when none was usable, that still fails ends **Unsuccessful**
(DEC-112).

One verification is one workflow execution: its retries are its attempts. When the same Reference ID comes back after a
Rejected or Unsuccessful verification and its cooldown, the new session is a **new verification** with its own Verification ID;
the earlier one keeps its status (DEC-113). Cooldowns are per flow: after Rejected and after Unsuccessful, default 0 (DEC-26).
The mock has no button for it: S30–S32 are Reference IDs with several verifications (search the Reference ID to see them all),
S34 and S35 the same Reference ID in two projects, and the refusals (cooldown, still in progress) are rules in `caseSessions.ts`.

Claim-timed scenarios (S07, S08, S09) and cooldowns (S18, S33) are relative to the moment the data was seeded. Use **Reset
demo data** before a UAT run.

## Access scenarios (DEC-74, DEC-76, DEC-77, DEC-104, DEC-109)

Where things are (DEC-109): **Users** and **Roles** (and the merchant's Billing and Audit log) are tabs of **Merchant
settings**, the ⚙ on the merchant's row of the Merchants page. **Platform Users** (platform staff, platform roles and the
super admin, read-only) and **Workflow Registry** are in the Merchants page's menu. Project screens (Verifications, Flows, Project
Settings, dashboards) open after **Go to project** on a project card.

| # | As | Do | Expected |
|---|---|---|---|
| A1 | Tan Mei Ling (`?as=meiling.tan@atoz.example`) | Users › New user | Merchant role list: Owner, Admin, Billing, Auditor, Member, User Coordinator (no project roles); Member by default with the help text; listed as Pending, Merchant role "Member" |
| A2 | Tan Mei Ling | New user, merchant role Auditor | Preview: the case list and audit log "in every project (including new ones)", merchant reports for the whole merchant; Merchant role "Auditor" (no scope) |
| A3 | Tan Mei Ling | Default › Members: remove Ali's Reviewer | Ali's claim on S07 is released (audited); Default leaves his project switcher |
| A4 | Lim Wei Jie (`?as=weijie.lim@ekyc-platform.example`) | Users › Tan Mei Ling: Change role, or Suspend | Both disabled: at least one active Owner is required |
| A5 | Hafiz (`?as=hafiz.rahman@atoz.example`) | SME app › Members: add Siti as Reviewer | Project role list: Project Admin, Reviewer, Developer, Viewer, Release Tester (SME app's roles only); Tan Mei Ling and Lee Jia Hui listed inherited · read-only |
| A6 | Tan Mei Ling | Users › Ali | Merchant role Member with Change role; Project access lists Reviewer · Default and Viewer · SME app (read-only, managed in Members) |
| A7 | Tan Mei Ling | Roles; then New role | Merchant roles only (Owner … Member, User Coordinator), System Default read-only; New role shows every module; ticking Approve / reject ticks Claim / release, View details and View list |
| A8 | Tan Mei Ling | Users › Ali › Effective access, choose SME app | View list, View details, Flows View and reports, each "Comes from" Viewer · SME app |
| A9 | Muthu (`?as=muthu.rajan@atoz.example`) | Go to project Default | Billing role: lands on Billing (no Overview tab); no Verifications or Flows in the menu |
| A10 | Lim Wei Jie | Platform › Platform Users | Lim is the first row, "Super admin", marked Created at setup · can’t be changed; his row opens nothing; there is no Super admins screen (`/admins` and `/platform-staff` go to Platform Users) (DEC-110) |
| A11 | Lim Wei Jie | Merchants › New merchant: Malaysia, registration no `1312525-A` | "Malaysian registration numbers have 12 digits"; with `202101012345` it is created as Onboarding, with its Default project and a Pending Owner |
| A12 | Lim Wei Jie | Merchants › Tesla ⚙ › General › Change status › Suspended, with a reason | Tesla shows Suspended; Wong Kah Heng can no longer be picked in Switch user; its API keys show "Stopped"; the audit log has the reason |
| A13 | Tan Mei Ling | Roles › New role (save it); then ⋮ on Reviewer and on the new role | The dialog opens with a generated Role ID (read-only), one Permissions table (no sections) and a Status field; Reviewer's Deactivate is disabled with the reason; the new role (nobody holds it) can be deactivated and activated again |
| A14 | Lim Wei Jie | Platform Users › Roles › New role | Type Platform (internal); no Merchant field; one Permissions table of 15 rows: the platform modules plus every merchant module (Projects, Users, Roles … Project roles) with the same wording |
| A15 | Lim Wei Jie | Platform Users › New platform user | Type Platform; name, company email and one Platform role (Platform Admin, Support, Implementation, Finance); no merchant scope; a non-company email is refused |
| A16 | Daniel Tan (`?as=daniel.tan@ekyc-platform.example`) | Go to project on any card; open any case; Flows › a flow › Integration | Lands on Verifications (Support has no dashboards); the full case page, no masking, audited; flows and keys read-only; no Platform staff or New merchant |
| A17 | Tan Mei Ling | Merchant settings › Users; Roles; try `/platform-users` | No platform users or platform roles anywhere; Platform Users is "No access" |
| A18 | Tan Mei Ling | SME app › Roles; then Default › Roles | SME app: Project Admin, Reviewer, Developer, Viewer, Release Tester; Default has Fraud Checker instead. New role shows project modules only (no Users, Roles, Billing) |
| A19 | Tan Mei Ling | SME app › Roles › Duplicate from another project › Default › Fraud Checker | "Copy of Fraud Checker" opens with its permissions; saved, it exists in SME app only |
| A20 | Grace Lim (`?as=grace.lim@atoz.example`) | Verifications in Default, then in SME app | Auditor + Viewer in SME app: both lists show the project's cases; Reference IDs link only in SME app |
| A22 | Rizal Hakim (`?as=rizal.hakim@ekyc-platform.example`) | Vantage ⚙ › Users; Roles; Vantage Default › Members | Platform Admin: manages Vantage's users, merchant roles, project roles and members; Daniel (Support) has none of these |
| A21 | Aaron Teoh (`?as=aaron.teoh@atoz.example`) | Users › New user | User Coordinator: he can invite, giving only Member or his own User Coordinator role (nothing he doesn't hold, DEC-74); no Change role or Suspend on other users |
| A23 | Tan Mei Ling, project Default | Project Settings › Review operations › Decision reasons | System Default reasons have no Edit and only a switch; "Other" is always on; Atoz's own "Customer on internal watchlist" (Reject, note required) and "Identity confirmed by video call" (Approve) can be edited. Turn off "Below minimum age" → it is no longer offered on S10; audited as a project setting (DEC-106) |
| A24 | Ali Bin Ahmad (`?as=ali.ahmad@atoz.example`) | S10: Assign to me, then Decision | Reject: reasons by group, one or more; Confirm Manual Pass: exactly one reason; choosing "Other" makes the note required. On Vantage cases (Kavitha) "Nationality or residency not accepted" is not offered (turned off there) (DEC-106) |
| A25 | Lim Wei Jie (`?as=weijie.lim@ekyc-platform.example`) | Platform › Workflow Registry; expand W1; add a W7 definition to `src/mocks/ballerine.ts` and reload; open W5's ⋯ menu | Each version shows its steps and what is tunable, read from its workflow JSON in Ballerine; W1's Definition (JSON) is shown with Copy. There is no Register version and no Edit (DEC-119): W7 appears by itself as **Draft**, "Updated" by SYSTEM, audited "Workflow registered" by SYSTEM; definitions are never changed once in Ballerine (a new workflow gets a new code). W5 is **Limited release** (1 merchant: Atoz; ⋯ › Merchant access…, disabled with the reason on other statuses) and W6 **Internal testing**; Change status offers every other status. As Tan Mei Ling, New flow offers W5 but not W6; as Kavitha (Vantage), neither; as the super admin, both in any project (DEC-56) |
| A26 | Lim Wei Jie, then Tan Mei Ling | Atoz › Default: Flows; Verifications (all statuses); Billing | The super admin sees **Next engine trial** (W6, Internal testing) and its test session S26 (0 tokens); Tan Mei Ling sees neither, and S26's link is "not found" for her (DEC-56) |
| A27 | Hafiz (`?as=hafiz.rahman@atoz.example`), then Aaron Teoh (`?as=aaron.teoh@atoz.example`) | SME app › Members: a new email + Reviewer → Add → dialog: Full name → Send invitation; then an existing Atoz user's email; then a typo (`siti.yusuf@atoz.example`) → Back; then `kavitha.s@vantage.example` | Hafiz: the dialog "Invite a new person to Atoz Software Tech?" says what happens; the new person is listed here as Reviewer, Pending; on the Users screen as Member, Pending, with "Reviewer · SME app" under Project access; the Audit Log has `USER_INVITED` and `USER_ACCESS_ADDED`. An existing Atoz user's email: added at once, no dialog. The typo opens the dialog ("isn't a user … yet"); Back keeps the email. Another merchant's user: refused under the field, no dialog. Aaron (Users › Invite only): no suggestions, "No role you can give" (he holds no project permissions); an existing user's email is refused (DEC-77, OQ-27) |

| ID | Reference ID | Project › Flow | Scenario | Expected behaviour |
|---|---|---|---|---|
| S01 | KYC-260901-900001 | Vantage Default › Standard onboarding (W1) | Both checks ≥ Auto-Pass | APPROVED · SYSTEM; no risk panel |
| S02 | KYC-260901-900002 | Atoz Default › Malaysian onboarding (W4) | Checks pass, High risk | PENDING_REVIEW, reason "Risk Assessment: high risk"; every category below the fixed minimum 50 (EXIF 32, Noise 18, Email Validity 20, OSINT 10) (DEC-107) |
| S03 | KYC-260901-900003 | Atoz Default › Malaysian onboarding (W4) | Face match 80.4 → 82.1 → 84.0 → 88.5 | PENDING_REVIEW, "Liveness face does not match ID face (Retry Not Allowed)" |
| S04 | KYC-260901-900004 | Atoz Default › Malaysian onboarding (W4) | Liveness below Auto-Reject on all 4 submissions | REJECTED · SYSTEM, "Face not live (Retry Not Allowed)" |
| S05 | KYC-260901-900005 | Atoz Default › Malaysian onboarding (W4) | Stopped at ID capture, no submission yet | PROCESSING; read-only; ID capture shows why: image 300 × 240 and Address not read (both fail) |
| S06 | KYC-260901-900006 | Atoz Default › Malaysian onboarding (W4) | Liveness retries used up, last 74.5 (review band) | PENDING_REVIEW, "Face not live (Retry Not Allowed)"; 4 submissions, same Ref |
| S07 | KYC-260901-900007 | Atoz Default › Malaysian onboarding (W4) | Claimed by Ali, ~2 min left | As Ali: decision enabled + warning. As Siti: disabled "Claimed by Ali Bin Ahmad" |
| S08 | KYC-260901-900008 | Atoz Default › Malaysian onboarding (W4) | Claimed by Ali, expires mid-review | Time-warp past expiry → decision disables and a toast warns. To prove the **service-side** check: Dev → *Skip UI claim checks*, fill the form, time-warp, save → refused; claim timeout and blocked decision audited |
| S09 | KYC-260901-900009 | Atoz Default › Malaysian onboarding (W4) | Claimed by Siti | As Ali: view allowed, decision disabled "Claimed by Siti Aminah Binti Yusof" |
| S10 | KYC-260901-900010 | Atoz Default › Malaysian onboarding (W4) | Unclaimed; two reviewers click Assign | Two browser tabs as Ali and Siti (`?as=`). First wins; second gets "Already claimed by …"; the other tab refreshes live |
| S11 | KYC-260901-900011 | Atoz Default › Malaysian onboarding (W4) | Manually approved | APPROVED · "Ali Bin Ahmad"; decision is final |
| S12 | KYC-260901-900012 | Atoz Default › Malaysian onboarding (W4) | Started on W4-R1; R2 saved 2 h ago | PROCESSING; still evaluated with R1 (DEC-52); retry pending |
| S13 | KYC-260901-900013 | Vantage Default › Standard onboarding (W1) | Liveness 55.0 → 66.2 → 90.1 | APPROVED · SYSTEM; 2 retries counted |
| S14 | — | Empty Demo Merchant | Merchant with 0 records / filter with no results | Empty state |
| S15 | KYC-260901-900015 | Vantage Default › Standard onboarding (W1) | Passport (non-MyKad) | OCR panel shows passport fields; no NRIC |
| S16 | KYC-260901-900016 | Atoz SME app › SME director check (W3) | Liveness retries used up (2 retries), last 72.3 | PENDING_REVIEW. Ali is a **Viewer** in SME app: may view, may not claim; Nurul Huda (Reviewer) may claim, with SME app's 45-min claim timeout |
| S17 | KYC-260901-900017 | Boring Default › Express (pilot) (W3, **Retiring**) | First liveness failed, retry pending | PROCESSING; the flow stays Retiring until this case is decided |
| S18 | KYC-260901-900018 | Atoz Default › Foreigner onboarding (W4, High face match) | Face match below 90 on all 4 submissions | REJECTED · SYSTEM; Cooldown after Rejected 120 min: "New session allowed from …" 2 h after the rejection (DEC-26) |
| S19 | KYC-260901-900019 | Vantage Default › Standard onboarding (W1, Advanced face match 82/93) | Face match (ID vs selfie) 70.0, retry pending | PROCESSING; a selfie that failed its quality check would use a Selfie retry (DEC-108) |
| S20 | KYC-260901-900020 | Vantage Default › Standard onboarding (W1, accepts Driving License) | Driving License; face match 80.1 → 84.0 → 86.2 → 88.0 | PENDING_REVIEW, "ID face and Selfie face do not match (Retry Not Allowed)"; End-user data shows IC, licence class and validity |
| S22 | KYC-260901-900022 | Vantage Default › Standard onboarding (W1) | Selfie too dark (brightness 14.2 ≤ 25); the user stopped | PROCESSING; Selfie "Fail: not compared with the ID"; Telemetry shows the rejected selfie and "Face match: Not run"; no duplicate-user search (DEC-105) |
| S23 | KYC-260901-900023 | Atoz Default › Premium accounts (W5, own minimums EXIF 40 · Noise 60 · Email 50 · OSINT 30) | Checks pass; OSINT 22 | PENDING_REVIEW, "OSINT Score 22 < 30"; the other categories are OK against this flow's minimums (DEC-107) |
| S24 | KYC-260901-900024 | Atoz Default › Premium accounts (W5) | Checks pass; EXIF 45 | APPROVED · SYSTEM: Low risk under this flow's EXIF minimum 40, though W4's fixed 50 would flag it (DEC-107) |
| S25 | KYC-260901-900025 | Atoz Default › Malaysian onboarding (W4) | Three ID images failed; the 4th is still 300 × 240 | UNSUCCESSFUL · SYSTEM, "ID image smaller than 320x320 (Retry Not Allowed)"; Checks shows 3 of 3 document (OCR) retries used; 4 document tokens; no claim or decision; Cooldown after Unsuccessful 0, so no "New session allowed from" (DEC-108, DEC-112, DEC-60) |
| S26 | KYC-260901-900026 | Atoz Default › Next engine trial (W6, Internal testing) | Platform test session, both checks pass | APPROVED · SYSTEM; not charged (0 tokens); seen by super admins and platform staff only (DEC-56, DEC-60) |
| S27 | KYC-260901-900027 | Vantage Default › Standard onboarding (W1) | 4 selfies submitted, each failed the quality check (the last: sharpness 11.5); none compared | UNSUCCESSFUL · SYSTEM, "No valid face in Selfie detected (Retry Not Allowed)"; Attempts lists 4 rejected selfies; 5 tokens (1 document, 4 selfies) (DEC-112) |
| S28 | KYC-260901-900028 | Atoz SME app › SME director check (W3) | 3 MyKad images failed; the 4th still has no readable Address | UNSUCCESSFUL · SYSTEM, "Address field not detected (Retry Not Allowed)" (DEC-112) |
| S29 | KYC-260901-900029 | Vantage Default › Standard onboarding (W1, Advanced face match 82/93) | Face match 70.0 → 72.5 → 75.0, then a blurry 4th selfie (sharpness 9.0) | REJECTED · SYSTEM, "ID face and Selfie face do not match (Retry Not Allowed)", not Unsuccessful: once a selfie was compared, the last face match decides (DEC-112) |
| S30 | KYC-260901-900030 | Atoz Default › Malaysian onboarding (W4) | Same Reference ID, 3 verifications: the 4th ID image too small (yesterday, W4-R1), then liveness below Auto-Reject (W4-R1), then both checks pass today (W4-R2) | Searching the Reference ID lists 3 rows, each with its own Verification ID: UNSUCCESSFUL, REJECTED, APPROVED (all SYSTEM); the earlier two keep their status; Billing has 3 lines (4 document tokens on the first); the scenario link opens the 3rd (DEC-113, DEC-60) |
| S31 | KYC-260901-900031 | Atoz Default › Foreigner onboarding (W4) | Rejected ~4 h ago (face match below 90); came back 30 min ago, after the 120-min Cooldown after Rejected | A 2nd verification, PROCESSING (liveness retry pending); the 1st stays REJECTED with its own Verification ID (DEC-113, DEC-26) |
| S32 | KYC-260901-900032 | Atoz Default › Premium accounts (W5); the 1st on Malaysian onboarding | Ali rejected it 70 min ago ("Face doesn’t match ID"); the same Reference ID came back on Premium accounts | A 2nd verification on Premium accounts, PENDING_REVIEW (face match in High's review band); the 1st stays REJECTED by Ali Bin Ahmad on Malaysian onboarding (DEC-113) |
| S33 | KYC-260901-900033 | Atoz Default › Foreigner onboarding (W4) | The 4th passport image still 300 × 240, 17 min ago | UNSUCCESSFUL · SYSTEM; Cooldown after Unsuccessful 30 min: "New session allowed from …" 13 min from seeding (DEC-26, DEC-112) |
| S34 | KYC-260901-900034 | Atoz Default › Malaysian onboarding (W4) | The merchant also sent this Reference ID to SME app (S35); here liveness stayed below Auto-Reject | REJECTED · SYSTEM. Its own Verification ID; the header search in Default opens this verification (DEC-113) |
| S35 | KYC-260901-900034 | Atoz SME app › SME director check (W3) | Same Reference ID as S34, 20 min ago; SME app had no case for it | APPROVED · SYSTEM: a separate verification with its own Verification ID; Default's rejection and cooldown don't apply (projects are isolated, DEC-113) |
| S21 | KYC-260901-900021 | Atoz Default › Malaysian onboarding (W4) | Face match 86.0 → 87.5 → 88.0 → 89.2; face search finds an existing user (97.6) | PENDING_REVIEW for the face match only; "Existing user found" is shown for information and changes nothing (DEC-105) |

## Flow settings scenarios (DEC-118)

Flow Detail: **Version history** (header button, centred dialog), a revision read-only (`?revision=n`), **Restore this
version…**, and the platform defaults. Use **Reset demo data** first: Malaysian onboarding is at W4-R2 (R1 = Low / Low).

| # | As | Do | Expected |
|---|---|---|---|
| F1 | Tan Mei Ling (`?as=meiling.tan@atoz.example`) | Default › Flows › Malaysian onboarding › Version history | W4-R2 (Current, no View) then W4-R1 "Flow activated"; no History card on the page |
| F2 | Tan Mei Ling | Version history › View W4-R1 | Strip "Viewing W4-R1 (read-only)"; Face match and Liveness on Low, every card disabled; no Save bar, Integration, Retire or Duplicate; URL `?revision=1`; Back to current shows Standard again |
| F3 | Tan Mei Ling | View W4-R1 › Restore this version…; complete the reason; Save new revision | Form on Low / Low, reason "Restored from W4-R1: "; nothing saved until Save; then W4-R3 is Current with those settings; Audit Log `FLOW_SETTING_CHANGED`. S12 still shows W4-R1 under Rules applied (DEC-52) |
| F4 | Ali Bin Ahmad (`?as=ali.ahmad@atoz.example`) | Malaysian onboarding › Version history › View W4-R1 | Read-only view works; no Restore (Flows View only) |
| F5 | Ahmad Faiz (`?as=faiz.zulkifli@vantage.example`) | Vantage Default › Standard onboarding: choose Standard on Face match, save with a reason; then View W1-R2 › Restore; save | W1-R3 on Standard; restoring W1-R2 brings back the super admin's Advanced 82 / 93 (shown "Advanced (set by platform)") and saves as W1-R4, though he can't type Advanced numbers (DEC-19) |
| F6 | Tan Mei Ling | Foreigner onboarding (cooldowns 120 / 30) › Reset all to default (header, beside Version history) | Both cooldowns go to 0 in the form, reason "Reset to defaults: ", Review lists only what changed; saved only with Save new revision; the button is then disabled "Already at the defaults". Threshold cards read "Standard · default"; grey "Default: n" beside retries, cooldowns and (Premium accounts, W5) each risk category; no per-card label or menu |
| F7 | Ali Bin Ahmad | Foreigner onboarding | No Reset all to default (Flows View only); the grey defaults still show |
