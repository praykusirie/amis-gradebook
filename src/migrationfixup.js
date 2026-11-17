/**
 * ============================================================
 *  10_MigrationFixup.gs — Cross-check legacy roster sheets
 *  against the AMIS backend Students tab and safely patch gaps.
 *  (v2 — adds live term-sheet cross-checking)
 * ============================================================
 *  Every class is checked against TWO independent legacy
 *  sources where both exist:
 *    1. The "Roaster_*" / combined-layout snapshot sheet
 *    2. The live "Year X" / "Nusery" / "Junior" / "Senior X"
 *       term sheet (MONTHLY/MIDTERM/ENDTERM gradebook)
 *  These two sources do NOT always agree — some students only
 *  appear in the live term sheet (it's the one actually being
 *  used day to day), so checking only one source misses real
 *  gaps. This version checks both and reports whichever source
 *  found the discrepancy.
 *
 *  DELIBERATELY EXCLUDED — do not add these back without manual
 *  verification, they will produce false positives:
 *    - "Roaster_1B" — mislabeled. Its contents are an exact
 *      duplicate of Senior B (same names/DOBs/emails), not
 *      Year 1B data. Nothing usable for Year 1B in the legacy
 *      book besides the live "Year 1B" sheet.
 *    - "NURSERY 2026", "JUNIOR 2026", "SENIOR A 2026",
 *      "SENIOR B 2026", "YEAR 2A 2026", "YEAR 2B 2026" — these
 *      are promotion planners, not current rosters. Each one
 *      lists a class's CURRENT students under NEXT YEAR's class
 *      name (verified: "YEAR 2A 2026" contains the exact same
 *      children, DOBs and emails as the current Year 1A class).
 *      Comparing them against their label would falsely flag
 *      an entire class as "missing".
 *
 *  WORKFLOW (unchanged from v1):
 *    1. auditStudentGaps()            — read-only, builds
 *                                        Migration_Review tab
 *    2. Mark YES in column A next to any real MISSING_STUDENT
 *       row you want imported
 *    3. fillMissingStudentFields()    — blank-only patch
 *    4. commitApprovedNewStudents()   — inserts only YES rows
 * ============================================================
 */

var LEGACY_SHEET_ID = '1Vhwk5A6NIYCmyy5keBRGBY_tNHGTP9iZq5x6VnTiFUs';

// layout 'combined':  [StudentID, StudentName, ParentEmail, Gender, HomeroomTeacher, DOB, Class, ...]
// layout 'split':     [StudentID, First, Last, DOB, Nationality, Gender, ParentEmail, ...]
// layout 'termsheet': MONTHLY/MIDTERM/ENDTERM gradebook. Columns vary by
//                      subject count, so these are located dynamically by
//                      header name rather than hardcoded index — see
//                      findTermSheetColumns_().
var LEGACY_ROSTERS = [
  { sheet: 'Nusery',     targetClass: 'Nursery',  layout: 'combined' },
  { sheet: 'Junior',     targetClass: 'Junior',   layout: 'combined' },
  { sheet: 'Senior A',   targetClass: 'Senior A', layout: 'combined' },
  { sheet: 'Senior B',   targetClass: 'Senior B', layout: 'combined' },

  { sheet: 'Roaster_2A', targetClass: 'Year 2A',  layout: 'split' },
  { sheet: 'Roaster_2B', targetClass: 'Year 2B',  layout: 'split' },
  { sheet: 'Roaster_3A', targetClass: 'Year 3A',  layout: 'split' },
  { sheet: 'Roaster_3B', targetClass: 'Year 3B',  layout: 'split' },
  { sheet: 'Roaster_3C', targetClass: 'Year 3C',  layout: 'split' },
  { sheet: 'Roaster_4A', targetClass: 'Year 4A',  layout: 'split' },
  { sheet: 'Roaster_4B', targetClass: 'Year 4B',  layout: 'split' },
  { sheet: 'Roaster_5A', targetClass: 'Year 5A',  layout: 'split' },
  { sheet: 'Roaster_5B', targetClass: 'Year 5B',  layout: 'split' },
  { sheet: 'Roaster_6A', targetClass: 'Year 6A',  layout: 'split' },
  { sheet: 'Roaster_6B', targetClass: 'Year 6B',  layout: 'split' },

  // Live term sheets — no Roaster_1A/1B exists (Roaster_1B is the
  // mislabeled Senior-B duplicate, see header note), so these are
  // the ONLY source for Year 1A / Year 1B.
  { sheet: 'Year 1A', targetClass: 'Year 1A', layout: 'termsheet' },
  { sheet: 'Year 1B', targetClass: 'Year 1B', layout: 'termsheet' },
  { sheet: 'Year 2A', targetClass: 'Year 2A', layout: 'termsheet' },
  { sheet: 'Year 2B', targetClass: 'Year 2B', layout: 'termsheet' },
  { sheet: 'Year 3A', targetClass: 'Year 3A', layout: 'termsheet' },
  { sheet: 'Year 3B', targetClass: 'Year 3B', layout: 'termsheet' },
  { sheet: 'Year 3C', targetClass: 'Year 3C', layout: 'termsheet' },
  { sheet: 'Year 4A', targetClass: 'Year 4A', layout: 'termsheet' },
  { sheet: 'Year 4B', targetClass: 'Year 4B', layout: 'termsheet' },
  { sheet: 'Year 5A', targetClass: 'Year 5A', layout: 'termsheet' },
  { sheet: 'Year 5B', targetClass: 'Year 5B', layout: 'termsheet' },
  { sheet: 'Year 6A', targetClass: 'Year 6A', layout: 'termsheet' },
  { sheet: 'Year 6B', targetClass: 'Year 6B', layout: 'termsheet' }
];

function normName_(first, last) {
  return (String(first || '').trim() + ' ' + String(last || '').trim())
    .toUpperCase().replace(/\s+/g, ' ').trim();
}

function openLegacySheet_() {
  return SpreadsheetApp.openById(LEGACY_SHEET_ID);
}

/**
 * Locates PARENT EMAIL / GENDER / DOB / CLASS columns by header text
 * (rather than a fixed index) because the number of leading MARKS/
 * GRADE columns and trailing CPA columns differs between Year 1-2
 * (2 CPA subjects) and Year 3-6 (3 CPA subjects) classes.
 * Returns null if the sheet doesn't match the expected shape.
 */
function findTermSheetColumns_(rows) {
  for (var r = 0; r < rows.length; r++) {
    var idx = rows[r].indexOf('PARENT EMAIL');
    if (idx !== -1) {
      return {
        headerRow: r,
        dataStartRow: r + 2, // row r+1 is the <<merge tag>> placeholder row, not data
        colEmail: idx,
        colGender: rows[r].indexOf('GENDER'),
        colDob: rows[r].indexOf('DOB')
      };
    }
  }
  return null;
}

/**
 * Extracts every parsed student row from one legacy sheet, regardless
 * of layout. Returns an array of {fullName, first, last, dob,
 * nationality, gender, email}.
 */
function extractLegacyStudents_(sh, layout) {
  var out = [];
  var rows = sh.getDataRange().getValues();

  if (layout === 'combined') {
    for (var i = 0; i < rows.length; i++) {
      var name = String(rows[i][1] || '').trim();
      if (!name || /student name/i.test(name)) continue;
      var parts = name.split(' ');
      out.push({
        fullName: name.toUpperCase().replace(/\s+/g, ' ').trim(),
        first: parts[0], last: parts.slice(1).join(' '),
        dob: rows[i][5] || '', nationality: '',
        gender: rows[i][3] || '', email: rows[i][2] || ''
      });
    }
    return out;
  }

  if (layout === 'split') {
    for (var j = 0; j < rows.length; j++) {
      var first = rows[j][1], last = rows[j][2];
      var firstStr = String(first || '').trim();
      if (!firstStr || /first name/i.test(firstStr)) continue;
      out.push({
        fullName: normName_(first, last),
        first: first, last: last || '',
        dob: rows[j][3] || '', nationality: rows[j][4] || '',
        gender: rows[j][5] || '',
        email: String(rows[j][6] || '').replace(/\.\s+com$/i, '.com').trim()
      });
    }
    return out;
  }

  if (layout === 'termsheet') {
    var cols = findTermSheetColumns_(rows);
    if (!cols) return out; // shape didn't match — skip rather than misparse
    for (var k = cols.dataStartRow; k < rows.length; k++) {
      var studentName = String(rows[k][1] || '').trim();
      if (!studentName || /student_name/i.test(studentName)) continue;
      var nameParts = studentName.split(/\s+/);
      out.push({
        fullName: studentName.toUpperCase().replace(/\s+/g, ' ').trim(),
        first: nameParts[0], last: nameParts.slice(1).join(' '),
        dob: rows[k][cols.colDob] || '', nationality: '',
        gender: rows[k][cols.colGender] || '',
        email: String(rows[k][cols.colEmail] || '').replace(/\.\s+com$/i, '.com').trim()
      });
    }
    return out;
  }

  return out;
}

/**
 * STEP 1 — read-only. Builds Migration_Review. Makes NO changes
 * to the Students tab.
 */
function auditStudentGaps() {
  var legacySs = openLegacySheet_();
  var backendSs = getBackendSheet_();
  var studentsSh = backendSs.getSheetByName('Students');
  var data = studentsSh.getDataRange().getValues();
  var h = data[0];
  var C = {
    ADM: h.indexOf('AdmissionNo'), FIRST: h.indexOf('FirstName'), LAST: h.indexOf('LastName'),
    DOB: h.indexOf('DOB'), GENDER: h.indexOf('Gender'), NAT: h.indexOf('Nationality'),
    EMAIL: h.indexOf('ParentEmail'), CLASS: h.indexOf('CurrentClass'), STATUS: h.indexOf('Status')
  };

  var byName = {};
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][C.STATUS]).trim() === 'Inactive') continue;
    var key = normName_(data[i][C.FIRST], data[i][C.LAST]);
    if (!byName[key]) byName[key] = [];
    byName[key].push({
      rowIndex: i + 1,
      admissionNo: data[i][C.ADM],
      className: data[i][C.CLASS],
      dob: data[i][C.DOB], gender: data[i][C.GENDER],
      nationality: data[i][C.NAT], email: data[i][C.EMAIL]
    });
  }

  var report = [[
    'Approve? (type YES)', 'Category', 'SourceSheet', 'TargetClass', 'LegacyFirst', 'LegacyLast',
    'LegacyDOB', 'LegacyNationality', 'LegacyGender', 'LegacyEmail',
    'MatchedAdmissionNo', 'MatchedClass', 'MatchedRow', 'Notes'
  ]];

  // Dedup MISSING_STUDENT across sources for the same target class —
  // Roaster_X and the live "Year X" sheet often overlap almost
  // entirely, and a genuine gap frequently shows up in both. Report
  // it once per class, but note every source it was seen in.
  var missingSeen = {}; // key: targetClass + '|' + fullName -> report row index

  LEGACY_ROSTERS.forEach(function (cfg) {
    var sh = legacySs.getSheetByName(cfg.sheet);
    if (!sh) {
      report.push(['', 'SHEET_NOT_FOUND', cfg.sheet, cfg.targetClass, '', '', '', '', '', '', '', '', '', 'Legacy sheet "' + cfg.sheet + '" not found']);
      return;
    }

    var students = extractLegacyStudents_(sh, cfg.layout);
    var seenThisSheet = {};

    students.forEach(function (parsed) {
      if (seenThisSheet[parsed.fullName]) {
        report.push(['', 'DUPLICATE_IN_LEGACY_SHEET', cfg.sheet, cfg.targetClass, parsed.first, parsed.last,
          parsed.dob, parsed.nationality, parsed.gender, parsed.email, '', '', '',
          'Appears more than once in ' + cfg.sheet]);
        return;
      }
      seenThisSheet[parsed.fullName] = true;

      var matches = byName[parsed.fullName] || [];

      if (matches.length === 0) {
        var dedupKey = cfg.targetClass + '|' + parsed.fullName;
        if (missingSeen[dedupKey] !== undefined) {
          // Already reported from another source — just append this source name
          var existingRow = report[missingSeen[dedupKey]];
          existingRow[2] = existingRow[2] + ', ' + cfg.sheet;
        } else {
          report.push(['', 'MISSING_STUDENT', cfg.sheet, cfg.targetClass, parsed.first, parsed.last,
            parsed.dob, parsed.nationality, parsed.gender, parsed.email, '', '', '', '']);
          missingSeen[dedupKey] = report.length - 1;
        }
        return;
      }

      var sameClass = matches.filter(function (m) { return m.className === cfg.targetClass; });

      if (sameClass.length === 0) {
        matches.forEach(function (m) {
          report.push(['', 'FOUND_DIFFERENT_CLASS', cfg.sheet, cfg.targetClass, parsed.first, parsed.last,
            parsed.dob, parsed.nationality, parsed.gender, parsed.email,
            m.admissionNo, m.className, m.rowIndex,
            'Legacy sheet expects ' + cfg.targetClass + ' but found in ' + m.className + ' — verify before moving, could be a promotion-tracker sheet']);
        });
        return;
      }

      sameClass.forEach(function (m) {
        var gaps = [];
        if (!m.email && parsed.email) gaps.push('Email');
        if (!m.dob && parsed.dob) gaps.push('DOB');
        if (!m.gender && parsed.gender) gaps.push('Gender');
        if (!m.nationality && parsed.nationality) gaps.push('Nationality');
        if (gaps.length) {
          report.push(['', 'FIELD_GAP', cfg.sheet, cfg.targetClass, parsed.first, parsed.last,
            parsed.dob, parsed.nationality, parsed.gender, parsed.email,
            m.admissionNo, m.className, m.rowIndex, 'Missing: ' + gaps.join(', ')]);
        }
      });
    });
  });

  var reviewSh = backendSs.getSheetByName('Migration_Review') || backendSs.insertSheet('Migration_Review');
  reviewSh.clearContents();
  reviewSh.getRange(1, 1, report.length, report[0].length).setValues(report);
  reviewSh.getRange(1, 1, 1, report[0].length).setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');
  reviewSh.setFrozenRows(1);
  reviewSh.autoResizeColumns(1, report[0].length);

  var email = Session.getActiveUser().getEmail();
  logAudit_(email, 'AUDIT_STUDENT_GAPS', (report.length - 1) + ' discrepancies found across ' + LEGACY_ROSTERS.length + ' legacy sheets');
  Logger.log('Audit complete: ' + (report.length - 1) + ' rows written to Migration_Review.');
  Logger.log('Next: review the sheet, mark approvals in column A, then run fillMissingStudentFields() and commitApprovedNewStudents().');
}

/**
 * STEP 3 — safe patch. For every FIELD_GAP row, fills ONLY the
 * specific blank cells named in "Notes". Never overwrites a cell
 * that already has a value. Requires no approval.
 */
function fillMissingStudentFields() {
  var backendSs = getBackendSheet_();
  var reviewSh = backendSs.getSheetByName('Migration_Review');
  if (!reviewSh) throw new Error('Run auditStudentGaps() first.');

  var studentsSh = backendSs.getSheetByName('Students');
  var sh_h = studentsSh.getRange(1, 1, 1, studentsSh.getLastColumn()).getValues()[0];
  var colDob = sh_h.indexOf('DOB'), colGender = sh_h.indexOf('Gender'),
    colNat = sh_h.indexOf('Nationality'), colEmail = sh_h.indexOf('ParentEmail');

  var data = reviewSh.getDataRange().getValues();
  var filled = 0;

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (row[1] !== 'FIELD_GAP') continue;
    var matchedRow = row[12]; // shifted +1 vs v1 because of the new SourceSheet column
    if (!matchedRow) continue;

    var notes = String(row[13]);
    var current = studentsSh.getRange(matchedRow, 1, 1, sh_h.length).getValues()[0];

    if (notes.indexOf('Email') !== -1 && row[9] && !current[colEmail])
      studentsSh.getRange(matchedRow, colEmail + 1).setValue(row[9]);
    if (notes.indexOf('DOB') !== -1 && row[6] && !current[colDob])
      studentsSh.getRange(matchedRow, colDob + 1).setValue(row[6]);
    if (notes.indexOf('Gender') !== -1 && row[8] && !current[colGender])
      studentsSh.getRange(matchedRow, colGender + 1).setValue(row[8]);
    if (notes.indexOf('Nationality') !== -1 && row[7] && !current[colNat])
      studentsSh.getRange(matchedRow, colNat + 1).setValue(row[7]);

    filled++;
  }

  var email = Session.getActiveUser().getEmail();
  logAudit_(email, 'FILL_STUDENT_FIELDS', filled + ' students had blank fields patched from legacy rosters');
  invalidateAdminDashboardCache_();
  Logger.log('Patched blank fields for ' + filled + ' students.');
}

/**
 * STEP 4 — inserts ONLY the MISSING_STUDENT rows you marked YES
 * in column A of Migration_Review. Everything else is left alone.
 */
function commitApprovedNewStudents() {
  var backendSs = getBackendSheet_();
  var reviewSh = backendSs.getSheetByName('Migration_Review');
  if (!reviewSh) throw new Error('Run auditStudentGaps() first.');
  var studentsSh = backendSs.getSheetByName('Students');

  var clsSh = backendSs.getSheetByName('Classes');
  var clsData = clsSh.getDataRange().getValues();
  var trackByClass = {};
  for (var c = 1; c < clsData.length; c++) trackByClass[clsData[c][0]] = clsData[c][1];

  var data = reviewSh.getDataRange().getValues();
  var inserts = [];
  var logLines = [];

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (row[1] !== 'MISSING_STUDENT') continue;
    if (String(row[0]).trim().toUpperCase() !== 'YES') continue;

    var targetClass = row[3], first = row[4], last = row[5],
      dob = row[6], nat = row[7], gender = row[8], email = row[9];
    var track = trackByClass[targetClass] || 'Unknown';
    var admissionNo = generateAdmissionNo_();

    inserts.push([
      admissionNo,
      String(first).trim().toUpperCase(),
      String(last || '').trim().toUpperCase(),
      dob || '', gender || '', nat || '', email || '',
      targetClass, track, 'Active'
    ]);
    logLines.push(admissionNo + ' ' + first + ' ' + last + ' -> ' + targetClass);
  }

  if (inserts.length) {
    var lastRow = studentsSh.getLastRow();
    studentsSh.getRange(lastRow + 1, 1, inserts.length, 10).setValues(inserts);
  }

  var email = Session.getActiveUser().getEmail();
  logAudit_(email, 'COMMIT_MISSING_STUDENTS', inserts.length + ' students imported: ' + logLines.join(' | '));
  invalidateAdminDashboardCache_();
  Logger.log(inserts.length + ' students added: ' + logLines.join('\n'));
}