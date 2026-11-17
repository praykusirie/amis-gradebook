/**
 * ============================================================
 *  10_ReportRemarks.gs — Saved report remarks, absences, and
 *  "ready to generate" check for the Generate Reports page
 * ============================================================
 *  NEW FILE. Needs the changes to reportcards.gs (full file supplied).
 *
 *  What it adds
 *   1. Remarks are SAVED (tab Report_Remarks) instead of living only in the
 *      browser. One row per student per academic year + term.
 *   2. A student who skipped an assessment (e.g. Midterm) can be marked
 *      ABSENT for it (tab Report_Absences). That assessment then counts as
 *      complete and the report card shows "ABS".
 *   3. getReportReadiness(className) lists exactly what is still missing:
 *        - remark empty or shorter than REMARK_MIN_LEN characters
 *        - numeric classes: any subject missing in Monthly / Midterm / Endterm
 *          (unless the student is marked absent for that assessment)
 *        - numeric classes: any CPA criterion without a rating
 *        - skill classes: any competency without a rating
 *   4. generateReportCardsForClass() (reportcards.gs) refuses to run for a
 *      class teacher until everything is complete. Admin is never blocked.
 *
 *  Both tabs are created automatically the first time they are needed.
 * ============================================================
 */

var REMARKS_TAB_NAME  = 'Report_Remarks';
var ABSENCES_TAB_NAME = 'Report_Absences';
var REMARKS_HEADERS   = ['AdmissionNo', 'AcademicYear', 'Term', 'Remark', 'UpdatedBy', 'UpdatedAt'];
var ABSENCES_HEADERS  = ['AdmissionNo', 'AcademicYear', 'Term', 'AssessmentType', 'MarkedBy', 'MarkedAt'];
var REMARK_MIN_LEN    = 10;
var REMARK_MAX_LEN    = 500;
var READINESS_ASSESSMENTS = ['Monthly', 'Midterm', 'Endterm'];

// ───── small helpers ────────────────────────────────────────

/** Returns the tab, or null if it does not exist yet (read paths never create it). */
function findTab_(name) {
  return getBackendSheet_().getSheetByName(name);
}

/** Returns the tab, creating it with headers if needed. Call only while holding the script lock. */
function getOrCreateTab_(name, headers) {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName(name);
  if (sh) return sh;
  sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  // Plain text for every column so a remark starting with = + - is never read as a formula
  sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  return sh;
}

/** Staff must be active and manage this class (admin manages all). Returns { email, staff }. */
function assertClassAccess_(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  if (!className) throw new Error('Class is required.');
  if (getMyManagedClasses_(email, staff).indexOf(className) === -1) {
    throw new Error('You do not have access to ' + className + '.');
  }
  return { email: email, staff: staff };
}

function cleanRemark_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').trim();
}

/** { admissionNo: { text, row } } for one year + term. */
function loadRemarksMap_(year, term) {
  var map = {};
  var sh = findTab_(REMARKS_TAB_NAME);
  if (!sh || sh.getLastRow() < 2) return map;
  var data = sh.getRange(2, 1, sh.getLastRow() - 1, REMARKS_HEADERS.length).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][1]).trim() === year && String(data[i][2]).trim() === term) {
      map[String(data[i][0]).trim()] = { text: String(data[i][3]), row: i + 2 };
    }
  }
  return map;
}

/** { admissionNo: { Midterm: row, ... } } for one year + term. */
function loadAbsenceMap_(year, term) {
  var map = {};
  var sh = findTab_(ABSENCES_TAB_NAME);
  if (!sh || sh.getLastRow() < 2) return map;
  var data = sh.getRange(2, 1, sh.getLastRow() - 1, ABSENCES_HEADERS.length).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][1]).trim() === year && String(data[i][2]).trim() === term) {
      var adm = String(data[i][0]).trim();
      if (!map[adm]) map[adm] = {};
      map[adm][String(data[i][3]).trim()] = i + 2;
    }
  }
  return map;
}

function withScriptLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('The gradebook is busy right now. Please try again in a moment.');
  try { return fn(); } finally { lock.releaseLock(); }
}

// ───── REMARKS ──────────────────────────────────────────────

/** Students of the class with their saved remark, for the Generate page. */
function getRemarksData(className) {
  assertClassAccess_(className);
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var students = getActiveStudentsInClass_(className);
  var remarks = loadRemarksMap_(year, term);
  return {
    className: className,
    term: term,
    year: year,
    minLen: REMARK_MIN_LEN,
    maxLen: REMARK_MAX_LEN,
    students: students.map(function (s) {
      var r = remarks[s.admissionNo];
      return { admissionNo: s.admissionNo, firstName: s.firstName, lastName: s.lastName, remark: r ? r.text : '' };
    })
  };
}

/**
 * Saves remarks for a class. `remarks` is { admissionNo: text }.
 * A blank text clears that student's remark. Returns { saved, readiness }.
 */
function saveReportRemarks(className, remarks) {
  var acc = assertClassAccess_(className);
  if (!remarks || typeof remarks !== 'object') throw new Error('Nothing to save.');
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();

  var students = getActiveStudentsInClass_(className);
  var valid = {};
  students.forEach(function (s) { valid[s.admissionNo] = s; });

  // Validate everything first so a too-long remark never causes a half save
  var clean = {};
  Object.keys(remarks).forEach(function (adm) {
    var a = String(adm).trim();
    if (!valid[a]) return;                         // not an active student of this class: ignore
    var text = cleanRemark_(remarks[adm]);
    if (text.length > REMARK_MAX_LEN) {
      throw new Error('The remark for ' + valid[a].firstName + ' ' + valid[a].lastName +
        ' is too long (' + text.length + ' characters, maximum ' + REMARK_MAX_LEN + ').');
    }
    clean[a] = text;
  });

  var saved = withScriptLock_(function () {
    var sh = getOrCreateTab_(REMARKS_TAB_NAME, REMARKS_HEADERS);
    var existing = loadRemarksMap_(year, term);     // fresh read inside the lock
    var now = new Date();
    var inserts = [];
    var count = 0;
    Object.keys(clean).forEach(function (adm) {
      var text = clean[adm];
      var ex = existing[adm];
      if (ex) {
        if (ex.text !== text) {
          sh.getRange(ex.row, 4, 1, 3).setValues([[text, acc.email, now]]);
          count++;
        }
      } else if (text !== '') {
        inserts.push([adm, year, term, text, acc.email, now]);
        count++;
      }
    });
    if (inserts.length) {
      var lastRow = Math.max(sh.getLastRow(), 1);
      sh.getRange(lastRow + 1, 1, inserts.length, REMARKS_HEADERS.length).setValues(inserts);
    }
    return count;
  });

  logAudit_(acc.email, 'SAVE_REMARKS', className + ' / ' + term + ': ' + saved + ' remark(s) changed');
  return { saved: saved, readiness: computeReadiness_(className) };
}

// ───── ABSENCES ─────────────────────────────────────────────

/** Marks (absent=true) or un-marks a student as absent for one assessment. Returns { readiness }. */
function setAssessmentAbsence(className, admissionNo, assessmentType, absent) {
  var acc = assertClassAccess_(className);
  var type = String(assessmentType || '').trim();
  if (READINESS_ASSESSMENTS.indexOf(type) === -1) throw new Error('Unknown assessment type: ' + type);
  var adm = String(admissionNo || '').trim();
  var student = null;
  getActiveStudentsInClass_(className).forEach(function (s) { if (s.admissionNo === adm) student = s; });
  if (!student) throw new Error('Student not found in ' + className + '.');
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();

  withScriptLock_(function () {
    var map = loadAbsenceMap_(year, term);
    var row = map[adm] && map[adm][type];
    if (absent && !row) {
      var sh = getOrCreateTab_(ABSENCES_TAB_NAME, ABSENCES_HEADERS);
      var lastRow = Math.max(sh.getLastRow(), 1);
      sh.getRange(lastRow + 1, 1, 1, ABSENCES_HEADERS.length)
        .setValues([[adm, year, term, type, acc.email, new Date()]]);
    } else if (!absent && row) {
      findTab_(ABSENCES_TAB_NAME).deleteRow(row);
    }
  });

  logAudit_(acc.email, absent ? 'MARK_ABSENT' : 'UNMARK_ABSENT', adm + ' / ' + type + ' / ' + term);
  return { readiness: computeReadiness_(className) };
}

// ───── READINESS ────────────────────────────────────────────

/** Public: what is still missing before report cards can be generated for this class. */
function getReportReadiness(className) {
  assertClassAccess_(className);
  return computeReadiness_(className);
}

/**
 * Returns {
 *   ready, className, term, year, minLen, totalStudents, summaryText,
 *   counts: { remarksMissing, studentsMissingMarks, studentsMissingRatings },
 *   students: [ { admissionNo, name, remarkIssue: '' | 'empty' | 'short',
 *                 missingMarks: { Monthly: [subjects], Midterm: [...], Endterm: [...] },
 *                 missingRatings: [ 'Music – Rhythm & Timing', ... ],
 *                 absentFor: [ 'Midterm' ] } ]     // only students with something to show
 * }
 */
function computeReadiness_(className) {
  var classInfo = lookupClass_(className);
  if (!classInfo) throw new Error('Class not found: ' + className);
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var students = getActiveStudentsInClass_(className);
  var remarks = loadRemarksMap_(year, term);
  var absent = loadAbsenceMap_(year, term);

  // Which marks / ratings exist
  var markSet = {};
  var ratings = {};
  var ratingNames = [];       // list of required rating keys (without admission number)
  var isNumeric = classInfo.track === 'Numeric';

  if (isNumeric) {
    var C = COL.SCORES_NUMERIC;
    loadNumericScoreRowsForClass_(className, year, term).forEach(function (row) {
      if (String(row[C.SCORE]).trim() === '') return;
      var subj = String(row[C.SUBJECT_NAME]).trim();
      if (subj === 'ICT') subj = 'Computing';        // same rename the report uses
      markSet[String(row[C.ADMISSION_NO]).trim() + '|' + subj + '|' + String(row[C.ASSESSMENT_TYPE]).trim()] = true;
    });
    ratings = loadAllCpaRatingsForClass_(className, year, term);
    getCpaSubjectsForClass_(className).forEach(function (subj) {
      (REPORT_CPA_CRITERIA[subj] || []).forEach(function (abbrev) {
        var full = (REPORT_CPA_ABBREV_TO_FULL[subj] || {})[abbrev] || abbrev;
        ratingNames.push({ key: subj + '|' + full, label: subj + ' – ' + full });
      });
    });
  } else {
    ratings = loadAllSkillRatingsForClass_(className, year, term);
    getSubjectsForTrack_(classInfo.track, 'Competency').forEach(function (comp) {
      ratingNames.push({ key: comp, label: comp });
    });
  }

  var out = {
    ready: true, className: className, term: term, year: year,
    minLen: REMARK_MIN_LEN, totalStudents: students.length, summaryText: '',
    counts: { remarksMissing: 0, studentsMissingMarks: 0, studentsMissingRatings: 0 },
    students: []
  };

  students.forEach(function (s) {
    var adm = s.admissionNo;
    var entry = {
      admissionNo: adm,
      name: s.firstName + ' ' + s.lastName,
      remarkIssue: '',
      missingMarks: {},
      missingRatings: [],
      absentFor: Object.keys(absent[adm] || {})
    };
    var hasIssue = false;

    var r = remarks[adm];
    var text = r ? cleanRemark_(r.text) : '';
    if (text === '') { entry.remarkIssue = 'empty'; hasIssue = true; out.counts.remarksMissing++; }
    else if (text.length < REMARK_MIN_LEN) { entry.remarkIssue = 'short'; hasIssue = true; out.counts.remarksMissing++; }

    if (isNumeric) {
      var anyMarks = false;
      READINESS_ASSESSMENTS.forEach(function (a) {
        if (absent[adm] && absent[adm][a]) return;      // absent: counts as complete
        var missing = [];
        REPORT_SUBJECT_ORDER.forEach(function (subj) {
          if (!markSet[adm + '|' + subj + '|' + a]) missing.push(subj);
        });
        if (missing.length) { entry.missingMarks[a] = missing; anyMarks = true; }
      });
      if (anyMarks) { hasIssue = true; out.counts.studentsMissingMarks++; }
    }

    var missingR = [];
    ratingNames.forEach(function (rn) {
      if (!ratings[adm + '|||' + rn.key]) missingR.push(rn.label);
    });
    if (missingR.length) { entry.missingRatings = missingR; hasIssue = true; out.counts.studentsMissingRatings++; }

    if (hasIssue) out.ready = false;
    if (hasIssue || entry.absentFor.length) out.students.push(entry);
  });

  if (!students.length) { out.ready = false; out.summaryText = 'There are no active students in ' + className + '.'; return out; }

  var parts = [];
  if (out.counts.remarksMissing) parts.push(out.counts.remarksMissing + ' remark(s) missing or shorter than ' + REMARK_MIN_LEN + ' characters');
  if (out.counts.studentsMissingMarks) parts.push(out.counts.studentsMissingMarks + ' student(s) with missing marks');
  if (out.counts.studentsMissingRatings) parts.push(out.counts.studentsMissingRatings + ' student(s) with missing ' + (isNumeric ? 'CPA' : 'skill') + ' ratings');
  out.summaryText = out.ready ? 'Everything is complete.' : parts.join('; ') + '.';
  return out;
}
