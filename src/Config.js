/**
 * AIESEC DOCUMENT ENGINE
 * Google Form -> validate -> (approve in the LC's own sheet) -> number -> fill template -> PDF + DOCX -> Drive -> email -> log
 *
 * Works with the ready-made "AIESEC Document Engine" spreadsheet, or with an empty one (setup adds missing sheets).
 * FIRST RUN: choose "setup" in the toolbar and press Run. Everything else is configured in the sheets.
 * To add an LC, department, letter type or whole document type, edit the sheets, not this code.
 */

const SHEETS = {
  Settings: ['Key', 'Value', 'What it does'],
  LCs: ['LC', 'Code', 'Approver Emails', 'Allowed Requesters', 'Approval Sheet'],
  Departments: ['Dept / Project'],
  Documents: ['Document', 'Code', 'Template ID', 'Approval', 'Threshold', 'Send DOCX', 'Mode'],
  LetterTypes: ['Type of Letter', 'Code', 'Approval'],
  Fields: ['Document', 'Question', 'Placeholder', 'Type', 'Required', 'Help'],
  Requests: ['Request ID', 'Response ID', 'Created', 'Email', 'LC', 'Document', 'Type of Letter', 'Code', 'Dept / Project', 'PIC',
    'Signing Date', 'Status', 'Reason', 'Approver', 'Token Hash', 'Content Hash', 'Data'],
  Register: ['Doc ID', 'Request ID', 'LC', 'Type of Letter', 'Dept / Project', 'PIC', 'Subject', 'Signing Date', 'Numbering',
    'Status', 'PDF', 'DOCX', 'Returned?', 'Email', 'Attempts', 'Error'],
  Counters: ['Series', 'Last Number'],
  AuditLog: ['Time', 'Actor', 'Action', 'Request ID', 'Doc ID', 'Detail']
};

// Questions every document shares. Fields rows may not reuse these titles.
const Q = { lc: 'Local Committee (LC)', dept: 'Dept / Project', pic: 'PIC name', date: 'Signing date', doc: 'What document do you need?' };
const TZ = 'Asia/Jakarta';
const MAX_ATTEMPTS = 3;
const MAX_NAMES = 300;
const RUN_BUDGET_MS = 4 * 60 * 1000;   // stop well before Google's run-time limit
const LEASE_MS = 8 * 60 * 1000;        // a crashed worker frees itself after this
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

