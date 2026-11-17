/**
 * ============================================================
 *  09_ParentNames.gs — Parent / guardian names (up to 2 parents)
 * ============================================================
 *  NEW FILE. Adds first name, last name and phone for up to two
 *  parents per student. All fields are OPTIONAL.
 *
 *  Students tab layout AFTER migration (16 columns, A..P):
 *    A AdmissionNo   B FirstName     C LastName     D DOB
 *    E Gender        F Nationality   G ParentEmail
 *    H Parent1FirstName   I Parent1LastName   J ParentPhone  (= parent 1 phone)
 *    K Parent2FirstName   L Parent2LastName   M Parent2Phone
 *    N CurrentClass  O Track         P Status
 *
 *  ROLL-OUT ORDER (do it when nobody is using the gradebook):
 *    1. Paste this file + the code edits from parent_names_patch.html.
 *    2. Run migrateAddParentNames() ONCE from the editor (it makes a backup tab first).
 *    3. Deploy a new web-app version.
 *  If the new code is live before step 2, assertStudentsSchema_() stops
 *  every student save with a clear message instead of corrupting rows.
 *
 *  Parent names are stored as typed (not upper-cased).
 * ============================================================
 */

var STUDENTS_HEADERS_V3 = [
  'AdmissionNo', 'FirstName', 'LastName', 'DOB', 'Gender', 'Nationality',
  'ParentEmail',
  'Parent1FirstName', 'Parent1LastName', 'ParentPhone',
  'Parent2FirstName', 'Parent2LastName', 'Parent2Phone',
  'CurrentClass', 'Track', 'Status'
];

var _studentsSchemaOk = false;

/**
 * Throws if the Students tab header row does not match the layout the code expects.
 * Cached per request.
 */
function assertStudentsSchema_() {
  if (_studentsSchemaOk) return;
  var sh = getTab_(TAB.STUDENTS);
  var n = STUDENTS_HEADERS_V3.length;
  var headers = sh.getRange(1, 1, 1, Math.max(n, sh.getLastColumn())).getValues()[0];
  for (var i = 0; i < n; i++) {
    if (String(headers[i]).trim() !== STUDENTS_HEADERS_V3[i]) {
      throw new Error('The Students tab has not been updated for parent names yet (column ' +
        (i + 1) + ' should be "' + STUDENTS_HEADERS_V3[i] + '"). Ask the administrator to run migrateAddParentNames().');
    }
  }
  _studentsSchemaOk = true;
}

// ───── ONE-TIME MIGRATION ───────────────────────────────────

/**
 * Inserts the 5 new columns and headers. Safe to run twice: does nothing if already done.
 * Makes a backup copy of the Students tab first (Students_backup_<timestamp>).
 */
function migrateAddParentNames() {
  var admin = requireAdmin_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = getBackendSheet_();
    var sh = ss.getSheetByName('Students');
    if (!sh) throw new Error('Students tab not found.');

    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    if (headers.indexOf('Parent1FirstName') !== -1) {
      Logger.log('Parent name columns already exist. Nothing to do.');
      return;
    }
    // Expected pre-migration layout: ... ParentEmail (G), ParentPhone (H), CurrentClass (I) ...
    if (headers[6] !== 'ParentEmail' || headers[7] !== 'ParentPhone' || headers[8] !== 'CurrentClass') {
      throw new Error('Unexpected Students header layout. Expected G=ParentEmail, H=ParentPhone, I=CurrentClass. ' +
        'Found: ' + headers.slice(0, 11).join(', ') + '. Nothing was changed.');
    }

    // Backup
    var stamp = Utilities.formatDate(new Date(), 'Africa/Dar_es_Salaam', 'yyyyMMdd_HHmmss');
    var backup = sh.copyTo(ss).setName('Students_backup_' + stamp);
    ss.setActiveSheet(sh);

    // 1) two columns right after ParentEmail (G): new H, I. ParentPhone moves to J.
    sh.insertColumnsAfter(7, 2);
    // 2) three columns right after ParentPhone (now J): new K, L, M. CurrentClass moves to N.
    sh.insertColumnsAfter(10, 3);

    var headerFmt = sh.getRange(1, 7);                         // copy look of an existing header cell
    headerFmt.copyTo(sh.getRange(1, 8, 1, 2), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    headerFmt.copyTo(sh.getRange(1, 11, 1, 3), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    sh.getRange(1, 8, 1, 2).setValues([['Parent1FirstName', 'Parent1LastName']]);
    sh.getRange(1, 11, 1, 3).setValues([['Parent2FirstName', 'Parent2LastName', 'Parent2Phone']]);

    // Keep phone numbers as text so leading + or 0 is never dropped
    var lastRow = Math.max(sh.getMaxRows(), 2);
    sh.getRange(2, 10, lastRow - 1, 1).setNumberFormat('@');   // Parent 1 phone
    sh.getRange(2, 13, lastRow - 1, 1).setNumberFormat('@');   // Parent 2 phone

    _studentsSchemaOk = false;
    assertStudentsSchema_();   // confirm the result matches the code

    logAudit_(admin.email, 'MIGRATE_PARENT_NAMES',
      'Added Parent1FirstName, Parent1LastName, Parent2FirstName, Parent2LastName, Parent2Phone. Backup: ' + backup.getName());
    Logger.log('Done. Backup tab: ' + backup.getName());
  } finally {
    lock.releaseLock();
  }
}

// ───── READ / WRITE HELPERS ─────────────────────────────────

/** Parent fields of one Students row, as strings, for sending to the page. */
function parentFieldsFromRow_(row) {
  var C = COL.STUDENTS;
  function s(i) { return i < row.length && row[i] !== null && row[i] !== undefined ? String(row[i]).trim() : ''; }
  return {
    parent1FirstName: s(C.PARENT1_FIRST),
    parent1LastName:  s(C.PARENT1_LAST),
    parentPhone:      s(C.PARENT_PHONE),     // parent 1 phone (name kept for existing code/pages)
    parent2FirstName: s(C.PARENT2_FIRST),
    parent2LastName:  s(C.PARENT2_LAST),
    parent2Phone:     s(C.PARENT2_PHONE)
  };
}

function cleanParentName_(v) {
  return sanitizeString_(String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' '), 60);
}

function cleanParentPhone_(v) {
  var s = sanitizeString_(v, 30);
  if (s && !/^\+?[0-9][0-9\s\-().]{4,}$/.test(s)) {
    throw new Error('Phone number "' + s + '" looks invalid. Use digits, spaces, + - ( ).');
  }
  return s;
}

/**
 * Writes any parent fields present in `src` into `row` (mutates and returns it).
 * Keys not present in `src` are left untouched, so a partial update never wipes data.
 * Throws on an invalid phone number. Safe to call with fields absent.
 */
function applyParentFieldsToRow_(row, src) {
  var C = COL.STUDENTS;
  if (!src) return row;
  if (src.parent1FirstName !== undefined) row[C.PARENT1_FIRST]  = cleanParentName_(src.parent1FirstName);
  if (src.parent1LastName  !== undefined) row[C.PARENT1_LAST]   = cleanParentName_(src.parent1LastName);
  if (src.parentPhone      !== undefined) row[C.PARENT_PHONE]   = cleanParentPhone_(src.parentPhone);
  if (src.parent2FirstName !== undefined) row[C.PARENT2_FIRST]  = cleanParentName_(src.parent2FirstName);
  if (src.parent2LastName  !== undefined) row[C.PARENT2_LAST]   = cleanParentName_(src.parent2LastName);
  if (src.parent2Phone     !== undefined) row[C.PARENT2_PHONE]  = cleanParentPhone_(src.parent2Phone);
  return row;
}
