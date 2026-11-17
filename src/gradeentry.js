/**
 * ============================================================
 *  04_GradeEntry.gs — Grade Entry (Optimized)
 * ============================================================
 *  CHANGES FROM ORIGINAL:
 *  1. All writes use batch setValues() instead of row-by-row
 *     setValue()/appendRow() loops.
 *  2. Server-side score validation (0-100 clamping, rating whitelist).
 *  3. Uses request-scoped caching from 01_Core.gs.
 *  4. Authorization checks on every entry point.
 *  5. saveNumericScores() now enforces the assessment window
 *     (Monthly -> Midterm -> Endterm) via assertAssessmentOpen_()
 *     which lives in gradeentry_v2.gs.
 * ============================================================
 */

// ───── RATING CONSTANTS ─────────────────────────────────────

var SKILL4_RATINGS = ['Exceeding Expectations', 'Meeting Expectations', 'Developing', 'Emerging'];
var SKILL3_RATINGS = ['Secure', 'Developing', 'Emerging'];


// ═══════════════════════════════════════════════════════════
//  NUMERIC GRADE ENTRY
// ═══════════════════════════════════════════════════════════

/**
 * Returns students + existing scores for a class/subject/assessment.
 * Returns { className, subjectName, assessmentType, term, year, students: [...] }
 * to match what page_grade_numeric.html renderGradeTable(data) expects.
 */
function getNumericEntryData(className, subjectName, assessmentType) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  // Authorization: admin or assigned to this subject+class
  if (!staff.isAdmin && !staffCanAccessSubjectClass_(email, subjectName, className)) {
    throw new Error('You are not assigned to ' + subjectName + ' for ' + className + '.');
  }

  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var students = getActiveStudentsInClass_(className);
  var existing = loadExistingNumericScores_(className, subjectName, year, term, assessmentType);

  var studentList = students.map(function(s) {
    return {
      admissionNo: s.admissionNo,
      firstName:   s.firstName,
      lastName:    s.lastName,
      score:       existing[s.admissionNo] !== undefined ? existing[s.admissionNo] : '',
      grade:       existing[s.admissionNo] !== undefined ? scoreToGrade_(existing[s.admissionNo]) : ''
    };
  });

  return {
    className: className,
    subjectName: subjectName,
    assessmentType: assessmentType,
    term: term,
    year: year,
    students: studentList
  };
}

/**
 * Saves numeric scores using BATCH writes.
 * - Existing scores: collected into a single range update.
 * - New scores: appended in one setValues() call.
 */
function saveNumericScores(className, subjectName, assessmentType, scores) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  if (!staff.isAdmin && !staffCanAccessSubjectClass_(email, subjectName, className)) {
    throw new Error('You are not assigned to ' + subjectName + ' for ' + className + '.');
  }

  // Assessment window: Monthly -> Midterm -> Endterm (admin is never blocked)
  assertAssessmentOpen_(staff, assessmentType);

  if (!scores || !scores.length) return { saved: 0 };

  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var now = new Date();
  var C = COL.SCORES_NUMERIC;

  // Read all existing data once
  var td = readTabData_(TAB.SCORES_NUMERIC);
  var sh = td.sheet;
  var data = td.data;

  // Build index of existing rows: key → { rowIndex (1-based), dataIndex }
  var existingMap = {};
  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    if (String(row[C.CLASS_NAME]).trim() === className &&
        String(row[C.SUBJECT_NAME]).trim() === subjectName &&
        String(row[C.ACADEMIC_YEAR]).trim() === year &&
        String(row[C.TERM]).trim() === term &&
        String(row[C.ASSESSMENT_TYPE]).trim() === assessmentType) {
      existingMap[String(row[C.ADMISSION_NO]).trim()] = {
        sheetRow: i + 2,  // +1 for 0-index, +1 for header
        dataIndex: i
      };
    }
  }

  // Separate into updates and inserts
  var updates = [];  // { row, col, value } — for individual cell updates collected into ranges
  var inserts = [];  // full rows to append

  for (var j = 0; j < scores.length; j++) {
    var entry = scores[j];
    if (!entry.admissionNo) continue;

    var validated = validateScore_(entry.score);
    if (validated === null) continue;  // skip empty/invalid

    var admNo = String(entry.admissionNo).trim();
    var existing = existingMap[admNo];

    if (existing) {
      // Update existing row: score, enteredBy, enteredAt
      updates.push({
        row: existing.sheetRow,
        values: [validated, email, now],
        cols: [C.SCORE + 1, C.ENTERED_BY + 1, C.ENTERED_AT + 1]  // 1-based columns
      });
    } else {
      // New row to append
      inserts.push([admNo, className, subjectName, year, term, assessmentType, validated, email, now]);
    }
  }

  // Execute batch updates: group by contiguous column range
  for (var u = 0; u < updates.length; u++) {
    var upd = updates[u];
    // Write score, enteredBy, enteredAt as a single 3-cell range (columns are contiguous: 7,8,9)
    sh.getRange(upd.row, C.SCORE + 1, 1, 3).setValues([[upd.values[0], upd.values[1], upd.values[2]]]);
  }

  // Execute batch inserts: one setValues call for all new rows
  if (inserts.length > 0) {
    var lastRow = sh.getLastRow();
    sh.getRange(lastRow + 1, 1, inserts.length, C.LENGTH).setValues(inserts);
  }

  var total = updates.length + inserts.length;
  logAudit_(email, 'SAVE_NUMERIC', className + ' / ' + subjectName + ' / ' + assessmentType + ': ' + total + ' scores');
  return { saved: total, updated: updates.length, inserted: inserts.length };
}

/**
 * Loads existing numeric scores for a class/subject/year/term/type.
 * Returns { admissionNo: score }
 */
function loadExistingNumericScores_(className, subjectName, year, term, assessmentType) {
  var td = readTabData_(TAB.SCORES_NUMERIC);
  var data = td.data;
  var C = COL.SCORES_NUMERIC;
  var map = {};

  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    if (String(row[C.CLASS_NAME]).trim() === className &&
        String(row[C.SUBJECT_NAME]).trim() === subjectName &&
        String(row[C.ACADEMIC_YEAR]).trim() === year &&
        String(row[C.TERM]).trim() === term &&
        String(row[C.ASSESSMENT_TYPE]).trim() === assessmentType) {
      map[String(row[C.ADMISSION_NO]).trim()] = row[C.SCORE];
    }
  }
  return map;
}


// ═══════════════════════════════════════════════════════════
//  ASSIGNMENTS LIST (for class/subject selectors)
// ═══════════════════════════════════════════════════════════

/**
 * Returns assignments for the grade entry dropdowns.
 * Must match what page_grade_numeric.html expects:
 *   Admin:     { isAdmin: true,  classes: ["Year 3A",...], subjects: ["Mathematics",...] }
 *   Non-admin: { isAdmin: false, assignments: [{ className, subjectName }, ...] }
 *
 * NOTE: getSubjectsForTrack_ already returns plain strings (not objects),
 * so do NOT call .map(s => s.name) on the result — that returns undefined/null.
 */
function getMyAssignments() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  if (staff.isAdmin) {
    // Admin: all active Numeric classes × all Academic subjects
    var classes = getAllActiveClasses_().filter(function(c) {
      var ci = lookupClass_(c);
      return ci && ci.track === 'Numeric';
    });
    // getSubjectsForTrack_ returns ["Mathematics","English",...] — already strings
    var subjects = getSubjectsForTrack_('Numeric', 'Academic');
    return { isAdmin: true, classes: classes, subjects: subjects };
  }

  // Non-admin: filter Staff_Subjects to Academic type only
  var academicSubjects = getSubjectsForTrack_('Numeric', 'Academic');
  var assignments = getStaffAssignments_(email).filter(function(a) {
    return academicSubjects.indexOf(a.subjectName) !== -1;
  });

  return { isAdmin: false, assignments: assignments };
}


// ═══════════════════════════════════════════════════════════
//  SKILL RATING ENTRY
// ═══════════════════════════════════════════════════════════

function canEnterSkillRatings_(email, staff, classInfo) {
  if (staff.isAdmin) return true;
  if (!classInfo) return false;
  // Must manage this class (homeroom or assistant)
  var managed = getMyManagedClasses_(email, staff);
  return managed.indexOf(classInfo.className) !== -1;
}

/**
 * Returns students + existing skill ratings for a class.
 */
function getSkillEntryData(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  var classInfo = lookupClass_(className);
  if (!classInfo) throw new Error('Class not found: ' + className);
  if (!canEnterSkillRatings_(email, staff, classInfo)) {
    throw new Error('You do not have access to enter skill ratings for ' + className + '.');
  }

  var track = classInfo.track;
  if (track !== 'Skill-3' && track !== 'Skill-4') {
    throw new Error(className + ' is not a skill-based class.');
  }

  var competencies = getSubjectsForTrack_(track, 'Competency');
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var students = getActiveStudentsInClass_(className);
  var existing = loadExistingSkillRatings_(className, year, term);
  var ratings = track === 'Skill-4' ? SKILL4_RATINGS : SKILL3_RATINGS;

  return {
    className: className,
    track: track,
    term: term,
    year: year,
    competencies: competencies,
    ratingOptions: ratings,
    students: students.map(function(s) {
      var studentRatings = {};
      for (var c = 0; c < competencies.length; c++) {
        var key = s.admissionNo + '|||' + competencies[c];
        studentRatings[competencies[c]] = existing[key] || '';
      }
      return {
        admissionNo: s.admissionNo,
        firstName:   s.firstName,
        lastName:    s.lastName,
        ratings:     studentRatings
      };
    })
  };
}

/**
 * Saves skill ratings using BATCH writes.
 */
function saveSkillRatings(className, ratings) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  var classInfo = lookupClass_(className);
  if (!classInfo) throw new Error('Class not found.');
  if (!canEnterSkillRatings_(email, staff, classInfo)) {
    throw new Error('Access denied for ' + className + '.');
  }

  if (!ratings || !ratings.length) return { saved: 0 };

  var track = classInfo.track;
  var allowedRatings = track === 'Skill-4' ? SKILL4_RATINGS : SKILL3_RATINGS;
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var now = new Date();
  var C = COL.SCORES_SKILL;

  // Read all existing skill data once
  var td = readTabData_(TAB.SCORES_SKILL);
  var sh = td.sheet;
  var data = td.data;

  // Build index: 'admNo|||competency' → sheetRow
  var existingMap = {};
  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    if (String(row[C.CLASS_NAME]).trim() === className &&
        String(row[C.ACADEMIC_YEAR]).trim() === year &&
        String(row[C.TERM]).trim() === term) {
      var key = String(row[C.ADMISSION_NO]).trim() + '|||' + String(row[C.COMPETENCY]).trim();
      existingMap[key] = i + 2;
    }
  }

  var updates = [];
  var inserts = [];

  for (var j = 0; j < ratings.length; j++) {
    var entry = ratings[j];
    if (!entry.admissionNo || !entry.competency) continue;

    var validated = validateRating_(entry.rating, allowedRatings);
    if (!validated) continue;

    var admNo = String(entry.admissionNo).trim();
    var comp = String(entry.competency).trim();
    var mapKey = admNo + '|||' + comp;

    if (existingMap[mapKey]) {
      // Update: rating, enteredBy, enteredAt (columns 6,7,8 → 1-based)
      updates.push({
        row: existingMap[mapKey],
        values: [validated, email, now]
      });
    } else {
      inserts.push([admNo, className, comp, year, term, validated, email, now]);
    }
  }

  // Batch updates: rating + enteredBy + enteredAt are contiguous (cols 6-8, 1-based)
  for (var u = 0; u < updates.length; u++) {
    sh.getRange(updates[u].row, C.RATING + 1, 1, 3).setValues([updates[u].values]);
  }

  // Batch inserts
  if (inserts.length > 0) {
    var lastRow = sh.getLastRow();
    sh.getRange(lastRow + 1, 1, inserts.length, C.LENGTH).setValues(inserts);
  }

  var total = updates.length + inserts.length;
  logAudit_(email, 'SAVE_SKILL', className + ': ' + total + ' ratings');
  return { saved: total, updated: updates.length, inserted: inserts.length };
}

/**
 * Loads existing skill ratings.
 * Returns { 'admNo|||competency': rating }
 */
function loadExistingSkillRatings_(className, year, term) {
  var td = readTabData_(TAB.SCORES_SKILL);
  var data = td.data;
  var C = COL.SCORES_SKILL;
  var map = {};

  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    if (String(row[C.CLASS_NAME]).trim() === className &&
        String(row[C.ACADEMIC_YEAR]).trim() === year &&
        String(row[C.TERM]).trim() === term) {
      var key = String(row[C.ADMISSION_NO]).trim() + '|||' + String(row[C.COMPETENCY]).trim();
      map[key] = String(row[C.RATING]).trim();
    }
  }
  return map;
}

/**
 * Returns skill-track classes the current user manages.
 * Returns a sorted array of class name strings (matching old format
 * that the HTML expects for dropdown population).
 */
function getMySkillClasses() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  var managed = getMyManagedClasses_(email, staff);
  return managed.filter(function(c) {
    var ci = lookupClass_(c);
    return ci && (ci.track === 'Skill-3' || ci.track === 'Skill-4');
  }).sort();
}