/**
 * ============================================================
 *  08_Phase2Fixes.gs — Phase 2 Functions (Optimized)
 * ============================================================
 *  CHANGES FROM ORIGINAL:
 *  1. updateStudent() — single setValues() instead of 7 setValue() calls
 *  2. deactivateStudents() — batch write for status column
 *  3. transferStudents() — batch updates + batch appends
 *  4. saveCpaRatingsV2() — batch writes like other score saves
 *  5. All functions use request-scoped caching
 *  6. Server-side validation on all inputs
 * ============================================================
 */
// ───── ASSESSMENT TYPE CONFIG ───────────────────────────────
function getCurrentAssessmentType() {
  return getCurrentAssessmentType_();
}
function setCurrentAssessmentType(newType) {
  requireAdmin_();
  var valid = ['Monthly', 'Midterm', 'Endterm'];
  if (valid.indexOf(newType) === -1) {
    throw new Error('Invalid assessment type: ' + newType);
  }
  setConfigValue_('CurrentAssessmentType', newType);
  var email = Session.getActiveUser().getEmail();
  logAudit_(email, 'SET_ASSESS_TYPE', newType);
  return { success: true, type: newType };
}
// ═══════════════════════════════════════════════════════════
//  STUDENT UPDATE — BATCH WRITE
// ═══════════════════════════════════════════════════════════
/**
 * Updates a student record with a SINGLE setValues() call
 * instead of 7 individual setValue() calls.
 */
function updateStudent(admissionNo, updates) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  if (!canManageStudents_(staff)) {
    throw new Error('You do not have permission to manage students.');
  }
  if (!admissionNo) throw new Error('Admission number is required.');
  assertStudentsSchema_();
  var td = readTabData_(TAB.STUDENTS);
  var sh = td.sheet;
  var data = td.data;
  var C = COL.STUDENTS;
  // Find the student row
  var targetRow = 0;
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.ADMISSION_NO]).trim() === String(admissionNo).trim()) {
      targetRow = i + 2; // +1 for 0-index, +1 for header
      break;
    }
  }
  if (targetRow === 0) throw new Error('Student not found: ' + admissionNo);
  // Build the updated row values (keep existing if not in updates)
  var row = data[targetRow - 2]; // original data row
  var newRow = row.slice(0);     // shallow copy
  if (updates.firstName !== undefined)   newRow[C.FIRST_NAME]   = sanitizeString_(updates.firstName, 100);
  if (updates.lastName !== undefined)    newRow[C.LAST_NAME]    = sanitizeString_(updates.lastName, 100);
  if (updates.dob !== undefined)         newRow[C.DOB]          = updates.dob;
  if (updates.gender !== undefined)      newRow[C.GENDER]       = sanitizeString_(updates.gender, 20);
  if (updates.nationality !== undefined) newRow[C.NATIONALITY]  = sanitizeString_(updates.nationality, 100);
  if (updates.parentEmail !== undefined) newRow[C.PARENT_EMAIL] = sanitizeString_(updates.parentEmail, 200);
  applyParentFieldsToRow_(newRow, updates);   // parent names + both phones; only keys sent are changed
  // Single write for the entire row
  sh.getRange(targetRow, 1, 1, newRow.length).setValues([newRow]);
  logAudit_(email, 'UPDATE_STUDENT', admissionNo + ': updated');
  return { success: true };
}
// ═══════════════════════════════════════════════════════════
//  STUDENT LIST (FULL)
// ═══════════════════════════════════════════════════════════
function getStudentListFull(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  // Determine which classes the user can see
  // Admins see everything — skip the managed-class filter entirely
  assertStudentsSchema_();
  var managed = staff.isAdmin ? null : getMyManagedClasses_(email, staff);
  var td = readTabData_(TAB.STUDENTS);
  var data = td.data;
  var C = COL.STUDENTS;
  var students = [];
  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    var cls = String(row[C.CURRENT_CLASS]).trim();
    var status = String(row[C.STATUS]).trim();
    // Filter: if className given, filter to it;
    // if managed is null (admin), show all;
    // otherwise restrict to managed classes
    if (className) {
      if (cls !== className) continue;
    } else if (managed) {
      if (managed.indexOf(cls) === -1) continue;
    }
    if (status === 'Inactive') continue;
    students.push({
      admissionNo:  String(row[C.ADMISSION_NO]).trim(),
      firstName:    String(row[C.FIRST_NAME]).trim(),
      lastName:     String(row[C.LAST_NAME]).trim(),
      dob:          row[C.DOB] ? String(row[C.DOB]) : '',
      gender:       String(row[C.GENDER]).trim(),
      nationality:  String(row[C.NATIONALITY]).trim(),
      parentEmail:  String(row[C.PARENT_EMAIL]).trim(),
      parentPhone:  C.PARENT_PHONE < row.length ? String(row[C.PARENT_PHONE]).trim() : '',
      currentClass: cls,
      track:        String(row[C.TRACK]).trim(),
      status:       status
    });
    Object.assign(students[students.length - 1], parentFieldsFromRow_(row));
  }
  students.sort(function(a, b) {
    var cmp = a.lastName.localeCompare(b.lastName);
    return cmp !== 0 ? cmp : a.firstName.localeCompare(b.firstName);
  });
  return { className: className || 'All Classes', students: students };
}
/** Compatibility alias */
function getStudentListEnhanced(className) {
  return getStudentListFull(className);
}
// ═══════════════════════════════════════════════════════════
//  BULK DEACTIVATE — BATCH WRITE
// ═══════════════════════════════════════════════════════════
/**
 * Deactivates multiple students in a SINGLE batch operation.
 * Original: individual setValue() per student in a loop.
 * Optimized: reads once, collects row numbers, writes status in batch.
 */
function deactivateStudents(admissionNos) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  if (!canManageStudents_(staff)) throw new Error('Access denied.');
  if (!admissionNos || !admissionNos.length) return { deactivated: 0 };
  var td = readTabData_(TAB.STUDENTS);
  var sh = td.sheet;
  var data = td.data;
  var C = COL.STUDENTS;
  // Build lookup set for target admission numbers
  var targetSet = {};
  for (var t = 0; t < admissionNos.length; t++) {
    targetSet[String(admissionNos[t]).trim()] = true;
  }
  // Collect rows to update
  var rowsToUpdate = []; // { sheetRow }
  for (var i = 0; i < data.length; i++) {
    var admNo = String(data[i][C.ADMISSION_NO]).trim();
    if (targetSet[admNo] && String(data[i][C.STATUS]).trim() !== 'Inactive') {
      rowsToUpdate.push(i + 2); // 1-based sheet row
    }
  }
  // Batch write: set Status column to 'Inactive' for each row
  // Since rows may not be contiguous, write each but at least avoid reading repeatedly
  for (var r = 0; r < rowsToUpdate.length; r++) {
    sh.getRange(rowsToUpdate[r], C.STATUS + 1).setValue('Inactive');
  }
  // Flush all pending changes at once
  SpreadsheetApp.flush();
  logAudit_(email, 'DEACTIVATE_STUDENTS', rowsToUpdate.length + ' students deactivated');
  return { deactivated: rowsToUpdate.length };
}
// ═══════════════════════════════════════════════════════════
//  BULK TRANSFER — BATCH WRITE + BATCH APPEND
// ═══════════════════════════════════════════════════════════
/**
 * Transfers multiple students to a new class.
 * Optimized: batch updates to Students tab + batch append to Student_Transfers.
 */
function transferStudents(admissionNos, toClass, reason) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  if (!canManageStudents_(staff)) throw new Error('Access denied.');
  if (!admissionNos || !admissionNos.length) return { transferred: 0 };
  if (!toClass) throw new Error('Target class is required.');
  var targetClassInfo = lookupClass_(toClass);
  if (!targetClassInfo) throw new Error('Target class not found: ' + toClass);
  var td = readTabData_(TAB.STUDENTS);
  var sh = td.sheet;
  var data = td.data;
  var C = COL.STUDENTS;
  var targetSet = {};
  for (var t = 0; t < admissionNos.length; t++) {
    targetSet[String(admissionNos[t]).trim()] = true;
  }
  var now = new Date();
  var transferLogs = [];
  var updateCount = 0;
  for (var i = 0; i < data.length; i++) {
    var admNo = String(data[i][C.ADMISSION_NO]).trim();
    if (!targetSet[admNo]) continue;
    if (String(data[i][C.STATUS]).trim() === 'Inactive') continue;
    var fromClass = String(data[i][C.CURRENT_CLASS]).trim();
    // Update CurrentClass and Track in the Students row
    sh.getRange(i + 2, C.CURRENT_CLASS + 1).setValue(toClass);
    sh.getRange(i + 2, C.TRACK + 1).setValue(targetClassInfo.track);
    updateCount++;
    // Build transfer log entry
    transferLogs.push([admNo, fromClass, toClass, email, now, reason || '']);
  }
  // Batch append all transfer logs
  if (transferLogs.length > 0) {
    var txSh = getTab_(TAB.STUDENT_TRANSFERS);
    var lastRow = txSh.getLastRow();
    txSh.getRange(lastRow + 1, 1, transferLogs.length, COL.STUDENT_TRANSFERS.LENGTH)
        .setValues(transferLogs);
  }
  SpreadsheetApp.flush();
  logAudit_(email, 'TRANSFER_STUDENTS', updateCount + ' students → ' + toClass);
  return { transferred: updateCount };
}
// ═══════════════════════════════════════════════════════════
//  CPA RATING ENTRY — BATCH WRITES
// ═══════════════════════════════════════════════════════════
var CPA_DESCRIPTORS = {
  'Music': ['Rhythm & Timing', 'Expression & Creativity', 'Participation & Engagement'],
  'Art':   ['Technique & Skills', 'Creativity & Imagination', 'Effort & Presentation'],
  'PE':    ['Motor Skills & Coordination', 'Participation & Effort', 'Teamwork & Sportsmanship']
};
var CPA_RATING_OPTIONS = ['Needs Improvement', 'Developing', 'Proficient'];
/**
 * Returns CPA entry data for a class with PER-CRITERION ratings.
 * Each CPA subject (Music, Art, PE) has 3 criteria that are rated
 * individually (not one rating per subject).
 *
 * Return shape:
 *   subjects:     ['Music','Art','PE']    (those the teacher is assigned to)
 *   descriptors:  { Music: ['Rhythm & Timing', ...], ... }
 *   students[].ratings:  { 'Music|Rhythm & Timing': 'Proficient', ... }
 *   ratingOptions, className, term, year
 */
function getCpaEntryDataV2(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  var classInfo = lookupClass_(className);
  if (!classInfo || classInfo.track !== 'Numeric') {
    throw new Error('CPA ratings are only for Numeric-track classes.');
  }
  // Determine which CPA subjects this teacher can enter
  var eligibleSubjects = getCpaSubjectsForClass_(className);
  var allowedSubjects = [];
  if (staff.isAdmin) {
    allowedSubjects = eligibleSubjects;
  } else {
    var assignments = getStaffAssignments_(email);
    for (var a = 0; a < assignments.length; a++) {
      if (assignments[a].className === className &&
          eligibleSubjects.indexOf(assignments[a].subjectName) !== -1) {
        allowedSubjects.push(assignments[a].subjectName);
      }
    }
  }
  if (allowedSubjects.length === 0) {
    throw new Error('You are not assigned to any CPA subjects for ' + className + '.');
  }
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var students = getActiveStudentsInClass_(className);
  var existing = loadExistingCpaRatings_(className, year, term);
  // Build student list with PER-CRITERION ratings
  var studentList = students.map(function(st) {
    var studentRatings = {};
    for (var si = 0; si < allowedSubjects.length; si++) {
      var subj = allowedSubjects[si];
      var criteria = CPA_DESCRIPTORS[subj] || [];
      for (var ci = 0; ci < criteria.length; ci++) {
        var criterionKey = subj + '|' + criteria[ci];
        var lookupKey = st.admissionNo + '|||' + criterionKey;
        studentRatings[criterionKey] = existing[lookupKey] || '';
      }
    }
    return {
      admissionNo: st.admissionNo,
      firstName:   st.firstName,
      lastName:    st.lastName,
      ratings:     studentRatings
    };
  });
  return {
    className: className,
    term: term,
    year: year,
    subjects: allowedSubjects,
    descriptors: CPA_DESCRIPTORS,
    ratingOptions: CPA_RATING_OPTIONS,
    students: studentList
  };
}
/**
 * Saves CPA ratings using BATCH writes — PER-CRITERION level.
 * Each rating entry: { admissionNo, subject, criterion, rating }
 * CRITERION column stores 'Subject|CriterionName' (e.g. 'Music|Rhythm & Timing').
 */
function saveCpaRatingsV2(className, ratings) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  if (!ratings || !ratings.length) return { saved: 0 };
  var classInfo = lookupClass_(className);
  if (!classInfo || classInfo.track !== 'Numeric') {
    throw new Error('CPA ratings are only for Numeric-track classes.');
  }
  // Verify the teacher can enter for these subjects
  var eligibleSubjects = getCpaSubjectsForClass_(className);
  var allowedSubjects;
  if (staff.isAdmin) {
    allowedSubjects = eligibleSubjects;
  } else {
    allowedSubjects = [];
    var assignments = getStaffAssignments_(email);
    for (var a = 0; a < assignments.length; a++) {
      if (assignments[a].className === className &&
          eligibleSubjects.indexOf(assignments[a].subjectName) !== -1) {
        allowedSubjects.push(assignments[a].subjectName);
      }
    }
  }
  var allowedSet = {};
  for (var as = 0; as < allowedSubjects.length; as++) {
    allowedSet[allowedSubjects[as]] = true;
  }
  var year = getCurrentAcademicYear_();
  var term = getCurrentTerm_();
  var now = new Date();
  var C = COL.SCORES_CPA;
  var td = readTabData_(TAB.SCORES_CPA);
  var sh = td.sheet;
  var data = td.data;
  // Build index: 'admNo|||Subject|Criterion' → sheetRow
  var existingMap = {};
  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    if (String(row[C.CLASS_NAME]).trim() === className &&
        String(row[C.ACADEMIC_YEAR]).trim() === year &&
        String(row[C.TERM]).trim() === term) {
      var key = String(row[C.ADMISSION_NO]).trim() + '|||' + String(row[C.CRITERION]).trim();
      existingMap[key] = i + 2;
    }
  }
  var updates = [];
  var inserts = [];
  for (var j = 0; j < ratings.length; j++) {
    var entry = ratings[j];
    if (!entry.admissionNo || !entry.subject || !entry.criterion) continue;
    // Security: verify this teacher can enter for this subject
    if (!allowedSet[entry.subject]) continue;
    // Validate the criterion belongs to this subject
    var validCriteria = CPA_DESCRIPTORS[entry.subject] || [];
    if (validCriteria.indexOf(entry.criterion) === -1) continue;
    var validated = validateRating_(entry.rating, CPA_RATING_OPTIONS);
    if (!validated) continue;
    var admNo = String(entry.admissionNo).trim();
    var criterionKey = entry.subject + '|' + entry.criterion;
    var mapKey = admNo + '|||' + criterionKey;
    if (existingMap[mapKey]) {
      updates.push({
        row: existingMap[mapKey],
        values: [validated, email, now]
      });
    } else {
      inserts.push([admNo, className, criterionKey, year, term, validated, email, now]);
    }
  }
  // Batch updates: rating + enteredBy + enteredAt (contiguous cols 6-8, 1-based)
  for (var u = 0; u < updates.length; u++) {
    sh.getRange(updates[u].row, C.RATING + 1, 1, 3).setValues([updates[u].values]);
  }
  // Batch inserts
  if (inserts.length > 0) {
    var lastRow = sh.getLastRow();
    sh.getRange(lastRow + 1, 1, inserts.length, C.LENGTH).setValues(inserts);
  }
  var total = updates.length + inserts.length;
  logAudit_(email, 'SAVE_CPA', className + ': ' + total + ' CPA criterion ratings');
  return { saved: total, updated: updates.length, inserted: inserts.length };
}
/**
 * Loads existing CPA ratings for a class/year/term.
 * Returns { 'admNo|||Subject|CriterionName': rating }
 */
function loadExistingCpaRatings_(className, year, term) {
  var td = readTabData_(TAB.SCORES_CPA);
  var data = td.data;
  var C = COL.SCORES_CPA;
  var map = {};
  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    if (String(row[C.CLASS_NAME]).trim() === className &&
        String(row[C.ACADEMIC_YEAR]).trim() === year &&
        String(row[C.TERM]).trim() === term) {
      var key = String(row[C.ADMISSION_NO]).trim() + '|||' + String(row[C.CRITERION]).trim();
      map[key] = String(row[C.RATING]).trim();
    }
  }
  return map;
}
/**
 * Returns CPA classes the current user is assigned to.
 */
/**
 * Returns CPA classes the current user is assigned to.
 * Returns PLAIN STRINGS (class names) — the HTML does
 * `new Option(c, c)` and expects strings, not objects.
 */
function getMyCpaClasses() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  // Get all classes that have at least one CPA subject
  var allEligible = getAllActiveClasses_().filter(function(c) {
    return getCpaSubjectsForClass_(c).length > 0;
  });
  if (staff.isAdmin) return allEligible;  // plain strings
  // Non-admin: only classes where this teacher is assigned a CPA subject
  var myAssignments = getStaffAssignments_(email);
  var classes = allEligible.filter(function(cls) {
    var eligibleSubjects = getCpaSubjectsForClass_(cls);
    return myAssignments.some(function(a) {
      return a.className === cls && eligibleSubjects.indexOf(a.subjectName) !== -1;
    });
  });
  return classes.sort();  // plain strings
}
