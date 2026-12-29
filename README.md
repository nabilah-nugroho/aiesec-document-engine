# AIESEC Document Engine

Local committees (LCs) use one Google Form to request letters, invoices, and certificates. The engine checks each request, routes it for approval when needed, assigns document numbers, and emails the results to the requester.

**Example** — An event organizer submits a Google Slides design and a Google Sheet with 30 participants. The engine creates 30 numbered PDFs, each with the correct name and role. The organizer receives a Drive folder link and distributes the certificates to participants.

| I want to… | Start here |
|---|---|
| Request certificates for an event | [Organizer guide](#organizer-guide) |
| Run the engine in a test project | [Developer setup](#developer-setup) |
| Check a request or fix a failed job | [Admin guide](#admin-guide) |
| Find the code for a feature | [Code map](#code-map) |

## Supported documents

| Form option | Default approval rule | Output |
|---|---|---|
| LoA | Always requires approval | PDF and DOCX |
| Invoice | Requires approval only when the total exceeds IDR 1,000,000 | PDF and DOCX |
| Certificate | No approval required | One PDF per recipient row |
| Other letter | Depends on the selected letter type | PDF and DOCX |

Admins can adjust these rules in the `Documents` and `LetterTypes` tabs. Invalid requests do not use a document number.

## Organizer guide

### 1. Prepare your Google Slides template

Use **one slide**. If you designed the certificate in Canva, export it as a PNG without the recipient name or certificate number. Set the PNG as the slide background, then add separate text boxes for the values that change.

Copy the placeholders exactly as shown. Keep text boxes ungrouped and avoid tables. The engine replaces the placeholders in a copy of your slide, leaving the original unchanged.

| Placeholder | What appears on the certificate |
|---|---|
| `<<RECIPIENT>>` **Required** | Recipient name |
| `<<NUMBER>>` **Required** | Automatically assigned certificate number |
| `<<ROLE>>` | Recipient role |
| `<<EVENT_NAME>>` | Event name |
| `<<EVENT_DATE>>` or `<<EVENT_DATE_ID>>` | Event date in English or Indonesian |
| `<<SIGNING_DATE>>` or `<<SIGNING_DATE_ID>>` | Signing date in English or Indonesian |
| `<<LC>>`, `<<DEPT>>`, `<<PIC>>` | Local committee, department or project, and person in charge |

Leave enough room for the longest name. The engine cannot replace text embedded in an image.

### 2. Prepare your Google Sheet

Name the tab **Recipients**. Enter `Name` in A1 and `Role` in B1.

| Name | Role |
|---|---|
| Dita Putri | Speaker |
| Raka Aditya | Participant |
| Dita Putri | Committee |

This example produces three PDFs. The organizer gets two certificates for Dita, one for each role.

- Fill in both columns for every recipient, even if the design omits `<<ROLE>>`.
- Use rows 2–301 for up to 300 recipients. Split longer lists into separate requests.
- Remove accidental duplicates. The engine skips empty rows and refuses a list where the same name and role appear twice.

### 3. Submit both links

1. Sign in with the Google account that owns both files in My Drive. For team-owned files, make your own copies first.
2. Ask your LC admin for the automation account’s email address. Share both files with that account as a **Viewer** and allow copying of the Slides template.
3. Open the request form. Enter your LC, department or project, person in charge, and signing date. Select **Certificate**.
4. Paste the Slides link into **Certificate template** and the Sheets link into **Recipient data**. Enter the event name and date, then submit.

The engine saves the recipient list and a private template copy when it accepts the request. Later edits to your originals will not change queued certificates. Contact your admin before resubmitting a correction to avoid issuing duplicate numbers.

**Delivery goes to the requester.** By default, the engine emails up to 10 documents as attachments. For larger batches, it sends a Drive folder link. The requester distributes the PDFs to participants.

## Developer setup

Use an empty Google Sheet and a separate Apps Script project for testing. You’ll need Git, Node.js, and a Google account. Enable the [Google Apps Script API](https://script.google.com/home/usersettings).

### 1. Get the code

If you already have the repository, open its folder and skip the first two commands. Install clasp only if it is missing.

```powershell
git clone https://github.com/nabilah-nugroho/aiesec-document-engine.git
cd aiesec-document-engine
npm install -g @google/clasp
clasp login
```

### 2. Connect your test project

In the empty spreadsheet, open **Extensions → Apps Script → Project Settings** and copy the **Script ID**. In the repository root, create a local `.clasp.json` file and replace the example ID with your test project’s ID.

```json
{
  "scriptId": "YOUR_TEST_SCRIPT_ID",
  "rootDir": "src"
}
```

> **Check the target before running clasp push.** This command writes local code to the Apps Script project specified in `.clasp.json`. If your existing configuration points to the shared project, use a separate repository folder for testing. Keep credentials and local clasp settings out of Git.

```powershell
clasp status
clasp push
```

### 3. Run your first test

1. In the test Apps Script editor, select `setup`, click **Run**, and authorize access. Run it once for a new installation. It creates the spreadsheet tabs, templates, form, and triggers.
2. Reload the spreadsheet. Find `FORM_URL` in `Settings` and check the available LCs and departments.
3. In the Google Forms editor, select **Settings → Responses → Collect email addresses → Verified**. `rebuildForm` sets this for you, but check it once. The engine uses this email to check file ownership and to prevent self-approval.
4. Submit a **Certificate** request using your own email and two fictional recipients.
5. Look for one row in `Requests` and two rows in `Register`. Wait for the scheduled run or choose **Document Engine → Check approvals and process queue now**. Check that both PDFs have distinct numbers and the correct roles, and that the original slide is unchanged.

### Upgrade an existing form

If the form still asks for **Recipient names** and **Recipient role**, finish outstanding certificate requests, pause submissions, and back up the form and spreadsheet. Run `migrateCertificateForm()` once to replace the two questions with link fields. Running `setup()` again would rebuild all form questions.

### Upgrade to approval sheets

If the project still approves requests through emailed links, push this version and run `setupApprovalSheets()` once. It restores missing headings, adds `LCs → Approval Sheet`, creates one file per LC plus an admin file, shares them, and reinstalls the triggers. If the log says it is not finished, run it again. Requests that are already waiting move to the new sheets automatically. Then archive the old web app under **Deploy → Manage deployments**.

## Letter templates and form questions

Write placeholders as `<<Recipient_Full_Name>>`. To register many letters at once, put the `.docx` files or Google Docs in one Drive folder and choose **Document Engine → Import letter templates from a Drive folder**. It converts them and fills in `Documents`, taking each code and approval rule from `LetterTypes`. For a single letter, add its row yourself. Then choose **Document Engine → Sync form questions from templates**. It rewrites that letter's `Fields` rows from its placeholders and rebuilds the form. Rows that still have a placeholder keep your edits. Run it again whenever a template changes.

A large form can take several runs to build. It continues by itself about a minute after each pause and stays closed to responses until `FORM_BUILT` appears in `AuditLog`.

These are filled automatically and never asked: the letter's number (`<<NUMBER>>`, or `<<Letter_Number>>`, `<<Addendum_Number>>`, `<<Contract_Number>>`, `<<Invoice_Number>>`, whichever comes first in that list), the signing date (`<<Date>>`, `<<SIGNING_DATE>>`), `<<LC>>`, `<<LC_Full_Name>>`, `<<DEPT>>`, `<<PIC>>` and `<<TYPE_OF_LETTER>>`.

Item tables are not repeated: each item placeholder takes one answer. An `ABOVE` approval rule needs an `ITEMS` field to calculate the total; without one, every request asks for approval.

## How approvals work

1. A request that needs approval is added to the LC's own spreadsheet file, and the approvers get an email with its link.
2. The approver chooses `APPROVE` or `REJECT` on that row. A rejection needs a reason.
3. The engine checks for decisions every 5 minutes, locks the row, and creates the document or notifies the requester.

- **Access:** each file is shared only with the addresses in `LCs → Approver Emails` and `ADMIN_EMAIL`. Edit those cells and sharing follows within 5 minutes, including removals. Use Google account addresses.
- **Admin file:** requests go to `Settings → ADMIN_APPROVAL_SHEET` when the LC has no approver, or when the requester is one of its approvers.
- **The LC file is an inbox, not the record.** Only Decision and Reason are editable and read back. Documents are made from `Requests`.
- **The engine records which sheet decided, not which person.** Use one approver per LC, or check the file's version history.

## Admin guide

| What you need | Where to look |
|---|---|
| Admin email, form URL, attachment limit | `Settings` |
| Approvers, allowed requesters, and approval sheet links | `LCs` |
| Departments, letter types, and form questions (see [Sync](#letter-templates-and-form-questions)) | `Departments`, `LetterTypes`, `Fields` |
| Templates, approval rules, and output formats | `Documents`. Certificates use the Slides link from each submission. |
| Request status and reason | `Requests` → Status and Reason |
| Document number, files, and errors | `Register` → Numbering, PDF, DOCX, Error |
| Activity history and latest document numbers | `AuditLog` and `Counters` |

### Troubleshooting

| Status | Next step |
|---|---|
| `INVALID` | Read Reason. Check file ownership, copy permissions, the tab name, and required placeholders. Correct the issue and resubmit. |
| `DUPLICATE` | Find the original request ID in Reason and check its status. |
| `PENDING_APPROVAL` | Ask the approver to open their approval sheet. If Reason shows a problem, fix that first. |
| `QUEUED` | Check the `processQueue` trigger. It runs on each submission and every 5 minutes. |
| `FAILED` | Read Error in Register. Fix the cause, then choose **Document Engine → Retry failed documents** to reuse assigned numbers. |
| `DELIVERED` | Ask the requester to check their inbox and spam folder. |

### Before using real data

- Enter approver emails in `LCs` and check who can open each approval sheet.
- Restrict the engine spreadsheet to trusted admins. Recipient data stays in `Requests`. The automation account keeps a private copy named `Certificate template REQ-...` in My Drive. Once reviews and retries are complete, remove copies according to the LC’s retention policy.

## Code map

All modules live in [src/](src/). Start with the files for the feature you want to change.

| Responsibility | Files |
|---|---|
| Configuration and installation | [Config.js](src/Config.js), [Setup.js](src/Setup.js) |
| Form questions and submissions | [Form.js](src/Form.js), [Intake.js](src/Intake.js) |
| Validation and approval | [Validation.js](src/Validation.js), [Approval.js](src/Approval.js) |
| Slides templates and recipient lists | [Certificate.js](src/Certificate.js) |
| Queue processing and document numbers | [Queue.js](src/Queue.js), [Numbering.js](src/Numbering.js) |
| Default templates, file generation, and delivery | [StarterTemplates.js](src/StarterTemplates.js), [DocumentGenerator.js](src/DocumentGenerator.js), [Delivery.js](src/Delivery.js) |
| Admin actions, spreadsheet access, and helpers | [Admin.js](src/Admin.js), [SheetStore.js](src/SheetStore.js), [Runtime.js](src/Runtime.js), [Utils.js](src/Utils.js) |


