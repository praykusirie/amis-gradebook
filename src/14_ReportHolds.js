/**
 * ============================================================
 * 14_ReportHolds.js  —  hold report cards (for example unpaid fees)
 * ============================================================
 * A held student's report card is still generated and approved as normal,
 * but it can NOT be emailed until an administrator releases the hold.
 * A hold stays until released (it does not expire with the term).
 *
 * Storage: Report_Holds tab (created automatically).
 * The sender in 13_EmailSending.js checks getHeldSet_() on the server,
 * so "Send all" can never email a held student.
 *
 * One-time load of the Term 1 fees list: run loadTerm1FeeHolds() from the editor
 * (previewTerm1FeeHolds() first: changes nothing).
 * ============================================================
 */

var HOLDS_TAB     = 'Report_Holds';
var HOLDS_HEADERS = ['AdmissionNo', 'StudentName', 'ClassName', 'Reason', 'HeldBy', 'HeldAt', 'Status', 'ReleasedBy', 'ReleasedAt'];

function getHoldsTab_() {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName(HOLDS_TAB);
  if (!sh) {
    sh = ss.insertSheet(HOLDS_TAB);
    sh.getRange(1, 1, 1, HOLDS_HEADERS.length).setValues([HOLDS_HEADERS])
      .setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** { AdmissionNo: true } for every student whose hold is currently active. */
function getHeldSet_() {
  var sh = getHoldsTab_();
  var set = {};
  if (sh.getLastRow() < 2) return set;
  sh.getRange(2, 1, sh.getLastRow() - 1, HOLDS_HEADERS.length).getValues().forEach(function (r) {
    if (String(r[6]).trim() === 'Held') set[String(r[0]).trim()] = true;
  });
  return set;
}

/**
 * Admin only. hold = true puts the student on hold, hold = false releases it.
 * Returns { success, onHold }.
 */
function setReportHold(admissionNo, hold, reason) {
  var staff = requireAdmin_();
  var adm = String(admissionNo || '').trim();
  if (!adm) throw new Error('No student given.');

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = getHoldsTab_();
    var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, HOLDS_HEADERS.length).getValues() : [];
    var activeRow = 0;
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === adm && String(rows[i][6]).trim() === 'Held') activeRow = i + 2;
    }
    var now = new Date();

    if (hold) {
      if (activeRow) return { success: true, onHold: true };   // already held
      var info = holdStudentInfo_(adm);
      sh.getRange(sh.getLastRow() + 1, 1, 1, HOLDS_HEADERS.length)
        .setValues([[adm, info.name, info.className, String(reason || 'Fees unpaid'), staff.email, now, 'Held', '', '']]);
      logAudit_(staff.email, 'HOLD_REPORT', adm + ' ' + info.name + ' (' + String(reason || 'Fees unpaid') + ')');
      return { success: true, onHold: true };
    }

    if (!activeRow) return { success: true, onHold: false };    // nothing to release
    sh.getRange(activeRow, 7, 1, 3).setValues([['Released', staff.email, now]]);
    logAudit_(staff.email, 'RELEASE_REPORT', adm);
    return { success: true, onHold: false };
  } finally {
    lock.releaseLock();
  }
}

function holdStudentInfo_(adm) {
  var SC = COL.STUDENTS, out = { name: '(unknown)', className: '' };
  readTabData_(TAB.STUDENTS).data.forEach(function (r) {
    if (String(r[SC.ADMISSION_NO]).trim() === adm) {
      out = { name: String(r[SC.FIRST_NAME]).trim() + ' ' + String(r[SC.LAST_NAME]).trim(), className: String(r[SC.CURRENT_CLASS]).trim() };
    }
  });
  return out;
}

/** Admin only. All active holds, for display. */
function getReportHolds() {
  requireAdmin_();
  var sh = getHoldsTab_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, HOLDS_HEADERS.length).getValues()
    .filter(function (r) { return String(r[6]).trim() === 'Held'; })
    .map(function (r) {
      return { admissionNo: String(r[0]).trim(), studentName: String(r[1]), className: String(r[2]), reason: String(r[3]), heldBy: String(r[4]), heldAt: String(r[5]) };
    });
}


// ═══════════════════════════════════════════════════════════
//  TERM 1 FEES LIST  (35 students, matched and confirmed by the administrator)
// ═══════════════════════════════════════════════════════════

var TERM1_FEE_HOLDS_ = [
  ['AMISSTD00463', 'REOX NOVA',               'Nursery'],
  ['AMISSTD00030', 'ALMEHED ABASI',           'Junior'],
  ['AMISSTD00470', 'ANFA SHEHZEB',            'Senior B'],
  ['AMISSTD00079', 'ETHAN FREDERICK',         'Year 1A'],
  ['AMISSTD00483', 'GIANNA GEORGE',           'Year 1A'],
  ['AMISSTD00096', 'ALIENOR PETER',           'Year 1B'],
  ['AMISSTD00108', 'ARIELLA JOEL',            'Year 1B'],
  ['AMISSTD00116', 'BRIANNA INNOCENT',        'Year 2A'],
  ['AMISSTD00143', 'GABRIELLA LEMA',          'Year 2B'],
  ['AMISSTD00243', 'MAX KAZAHURI',            'Year 3A'],
  ['AMISSTD00244', 'MOHAMED KAPASI',          'Year 3A'],
  ['AMISSTD00253', 'NAHMA ABDULIKARIMU',      'Year 3A'],
  ['AMISSTD00238', 'DATHAN DAMASCO',          'Year 3A'],
  ['AMISSTD00254', 'LYNETTE ELIYAHU',         'Year 3A'],
  ['AMISSTD00257', 'ARMAAN KARIM',            'Year 3B'],
  ['AMISSTD00268', 'NATHAN MUTITU',           'Year 3B'],
  ['AMISSTD00277', 'NANDINI VINAYKUMAR',      'Year 3B'],
  ['AMISSTD00279', 'QUEENMAJESTY DAMIAN',     'Year 3B'],
  ['AMISSTD00171', 'LUIS YONAH',              'Year 3C'],
  ['AMISSTD00289', 'NELVIN EMANUEL',          'Year 4A'],
  ['AMISSTD00348', 'HAWA RASHID LEMU',        'Year 5A'],
  ['AMISSTD00333', 'KRISS IBRAHIM SILVERY',   'Year 5A'],
  ['AMISSTD00343', 'SUDEIZ STEPHEN DIMOSO',   'Year 5A'],
  ['AMISSTD00346', 'ETHAN LAMECK TITTOS',     'Year 5A'],
  ['AMISSTD00344', 'DONELL FLORIAN MUTABAZI', 'Year 5A'],
  ['AMISSTD00378', 'GABRIELLA GERALD KANE',   'Year 5B'],
  ['AMISSTD00382', 'DYLAN FREDERICK BITANYI', 'Year 5B'],
  ['AMISSTD00360', 'BRIGHTON INNOCENT CHALAMILA', 'Year 5B'],
  ['AMISSTD00371', 'KATRIEL JOEL NJAMA',      'Year 5B'],
  ['AMISSTD00389', 'YUANNAH YONAH',           'Year 6A'],
  ['AMISSTD00400', 'AIJAZ YUNUS',             'Year 6A'],
  ['AMISSTD00397', 'LENGAI WILSON',           'Year 6A'],
  ['AMISSTD00411', 'AUSTIN GILBERT',          'Year 6B'],
  ['AMISSTD00450', 'SAMULI RASHID',           'Year 6B'],
  ['AMISSTD00419', 'IVON EIVIN',              'Year 6B']
];

function previewTerm1FeeHolds() { return loadTerm1FeeHolds_(true); }
function loadTerm1FeeHolds() { return loadTerm1FeeHolds_(false); }

/**
 * Admin only. Puts the 35 listed students on hold. Safe to run twice (already held are skipped).
 * Checks every admission number against the Students tab and refuses any whose class does not match.
 */
function loadTerm1FeeHolds_(dryRun) {
  var staff = requireAdmin_();
  var SC = COL.STUDENTS, byAdm = {};
  readTabData_(TAB.STUDENTS).data.forEach(function (r) {
    byAdm[String(r[SC.ADMISSION_NO]).trim()] = {
      name: String(r[SC.FIRST_NAME]).trim() + ' ' + String(r[SC.LAST_NAME]).trim(),
      className: String(r[SC.CURRENT_CLASS]).trim()
    };
  });
  var held = getHeldSet_();
  var toAdd = [], already = 0, problems = [];
  TERM1_FEE_HOLDS_.forEach(function (e) {
    var s = byAdm[e[0]];
    if (!s) { problems.push(e[0] + ' not found'); return; }
    if (s.className !== e[2]) { problems.push(e[0] + ' ' + s.name + ' is in ' + s.className + ', expected ' + e[2]); return; }
    if (held[e[0]]) { already++; return; }
    toAdd.push([e[0], s.name, s.className, 'Fees unpaid (Term 1)', staff.email, new Date(), 'Held', '', '']);
  });
  var msg = (dryRun ? 'DRY RUN. ' : '') + 'To hold: ' + toAdd.length + '. Already held: ' + already + '. Problems: ' + problems.length +
    (problems.length ? ' -> ' + problems.join(' | ') : '');
  Logger.log(msg);
  if (dryRun || problems.length) return msg + (problems.length && !dryRun ? '  NOTHING WAS ADDED. Fix the problems first.' : '');

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = getHoldsTab_();
    if (toAdd.length) sh.getRange(sh.getLastRow() + 1, 1, toAdd.length, HOLDS_HEADERS.length).setValues(toAdd);
    logAudit_(staff.email, 'LOAD_FEE_HOLDS', toAdd.length + ' students put on hold (Term 1 fees list)');
  } finally {
    lock.releaseLock();
  }
  return msg + ' DONE.';
}
