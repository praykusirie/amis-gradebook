/**
 * ============================================================
 *  06_Admin.gs — Admin Functions (Optimized)
 * ============================================================
 *  CHANGES FROM ORIGINAL:
 *  1. addStaffSubjectAssignmentsBulk() — reads Staff_Subjects
 *     ONCE instead of per-iteration in nested loop.
 *  2. All functions use request-scoped caching.
 *  3. Drive sharing errors are caught and reported, not thrown.
 *  4. Email cascade uses batch pattern.
 *  5. getClassesWithStudentCounts() for Settings page.
 * ============================================================
 */

var SCHOOL_FOLDER_ID = '1nRUObB_DMmQZA7DNfLImjoVE5vXOXhxa';

function getSharedTemplateFolder_() {
  return DriveApp.getFolderById(SCHOOL_FOLDER_ID);
}

// ───── TERM & YEAR CONFIG ───────────────────────────────────

function setCurrentTerm(newTerm) {
  requireAdmin_();
  setConfigValue_('CurrentTerm', newTerm);
  logAudit_(Session.getActiveUser().getEmail(), 'SET_TERM', newTerm);
  return { success: true };
}

function setAcademicYear(newYear) {
  requireAdmin_();
  setConfigValue_('AcademicYear', newYear);
  logAudit_(Session.getActiveUser().getEmail(), 'SET_YEAR', newYear);
  return { success: true };
}


// ═══════════════════════════════════════════════════════════
//  CLASS MANAGEMENT
// ═══════════════════════════════════════════════════════════

function getAllClasses() {
  requireAdmin_();
  return getAllClassData_();
}

/**
 * Returns classes with student counts for the Settings page.
 * Reads Students tab once to compute per-class active counts.
 */
function getClassesWithStudentCounts() {
  requireAdmin_();
  var classes = getAllClassData_();

  // Build student count map
  var td = readTabData_(TAB.STUDENTS);
  var data = td.data;
  var C = COL.STUDENTS;
  var countByClass = {};

  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.STATUS]).trim() === 'Active') {
      var cls = String(data[i][C.CURRENT_CLASS]).trim();
      countByClass[cls] = (countByClass[cls] || 0) + 1;
    }
  }

  return classes.map(function(c) {
    return {
      className: c.className,
      track: c.track,
      homeroomTeacher: c.homeroomTeacher,
      active: c.active,
      studentCount: countByClass[c.className] || 0
    };
  });
}

function addClass(classData) {
  requireAdmin_();
  if (!classData || !classData.className || !classData.track) {
    throw new Error('Class name and track are required.');
  }

  var validTracks = ['Numeric', 'Skill-3', 'Skill-4'];
  if (validTracks.indexOf(classData.track) === -1) {
    throw new Error('Invalid track. Must be: ' + validTracks.join(', '));
  }

  // Check for duplicate
  var existing = lookupClass_(classData.className);
  if (existing) throw new Error('Class already exists: ' + classData.className);

  var sh = getTab_(TAB.CLASSES);
  sh.appendRow([
    sanitizeString_(classData.className, 50),
    classData.track,
    sanitizeString_(classData.homeroomTeacher || '', 100),
    sanitizeString_(classData.homeroomEmail || '', 200),
    'TRUE'
  ]);

  _classDataCache = null;  // bust cache
  logAudit_(Session.getActiveUser().getEmail(), 'ADD_CLASS', classData.className);
  return { success: true };
}

function updateClass(className, updates) {
  requireAdmin_();
  var all = getAllClassData_();
  var target = null;
  for (var i = 0; i < all.length; i++) {
    if (all[i].className === className) { target = all[i]; break; }
  }
  if (!target) throw new Error('Class not found: ' + className);

  var sh = getTab_(TAB.CLASSES);
  var C = COL.CLASSES;
  var row = target.rowIndex;

  if (updates.track !== undefined)           sh.getRange(row, C.TRACK + 1).setValue(updates.track);
  if (updates.homeroomTeacher !== undefined)  sh.getRange(row, C.HOMEROOM_TEACHER + 1).setValue(updates.homeroomTeacher);
  if (updates.homeroomEmail !== undefined)    sh.getRange(row, C.HOMEROOM_EMAIL + 1).setValue(updates.homeroomEmail);
  if (updates.active !== undefined)           sh.getRange(row, C.ACTIVE + 1).setValue(updates.active ? 'TRUE' : 'FALSE');

  _classDataCache = null;
  logAudit_(Session.getActiveUser().getEmail(), 'UPDATE_CLASS', className);
  return { success: true };
}


// ═══════════════════════════════════════════════════════════
//  STAFF MANAGEMENT
// ═══════════════════════════════════════════════════════════

function getAllStaff() {
  requireAdmin_();
  var td = readTabData_(TAB.STAFF);
  var data = td.data;
  var C = COL.STAFF;
  var result = [];

  for (var i = 0; i < data.length; i++) {
    result.push({
      email:          String(data[i][C.EMAIL]).trim(),
      fullName:       String(data[i][C.FULL_NAME]).trim(),
      isAdmin:        String(data[i][C.IS_ADMIN]).toUpperCase() === 'TRUE',
      isHomeroom:     String(data[i][C.IS_HOMEROOM]).toUpperCase() === 'TRUE',
      homeroomClass:  String(data[i][C.HOMEROOM_CLASS]).trim(),
      assistantClass: String(data[i][C.ASSISTANT_CLASS]).trim(),
      isCPA:          String(data[i][C.IS_CPA]).toUpperCase() === 'TRUE',
      active:         String(data[i][C.ACTIVE]).toUpperCase() === 'TRUE',
      roleLabel:      ''
    });
    result[result.length - 1].roleLabel = computeRoleLabel_(result[result.length - 1]);
  }
  return result;
}

function addStaffMember(staffData) {
  requireAdmin_();
  if (!staffData || !staffData.schoolEmail || !staffData.fullName) {
    throw new Error('Email and full name are required.');
  }
  if (!isValidEmail_(staffData.schoolEmail)) {
    throw new Error('Invalid email format.');
  }

  // Check duplicate
  var existing = lookupStaff_(staffData.schoolEmail);
  if (existing) throw new Error('Staff member already exists: ' + staffData.schoolEmail);

  var sh = getTab_(TAB.STAFF);
  sh.appendRow([
    sanitizeString_(staffData.schoolEmail, 200),
    sanitizeString_(staffData.fullName, 100),
    staffData.isAdmin    ? 'TRUE' : 'FALSE',
    staffData.isHomeroom ? 'TRUE' : 'FALSE',
    staffData.isHomeroom ? sanitizeString_(staffData.homeroomClass || '', 50) : '',
    sanitizeString_(staffData.assistantClass || '', 50),
    staffData.isCPA      ? 'TRUE' : 'FALSE',
    'TRUE'
  ]);

  // Share backend sheet and template folder with new staff
  try {
    var ss = getBackendSheet_();
    DriveApp.getFileById(ss.getId()).addEditor(staffData.schoolEmail);
  } catch (e) {
    Logger.log('Could not share backend sheet with ' + staffData.schoolEmail + ': ' + e.message);
  }
  try {
    getSharedTemplateFolder_().addEditor(staffData.schoolEmail);
  } catch (e) {
    Logger.log('Could not share template folder with ' + staffData.schoolEmail + ': ' + e.message);
  }

  // Update class homeroom link if homeroom teacher
  if (staffData.isHomeroom && staffData.homeroomClass) {
    updateClassHomeroomLink_(staffData.homeroomClass, staffData.fullName, staffData.schoolEmail);
  }

  logAudit_(Session.getActiveUser().getEmail(), 'ADD_STAFF', staffData.schoolEmail);
  return { success: true };
}

function updateStaffMember(originalEmail, staffData) {
  requireAdmin_();
  if (!originalEmail || !staffData) throw new Error('Invalid request.');

  var td = readTabData_(TAB.STAFF);
  var sh = td.sheet;
  var data = td.data;
  var C = COL.STAFF;

  // Find staff row
  var targetRow = 0;
  var oldRow = null;
  var emailLower = originalEmail.toLowerCase().trim();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.EMAIL]).toLowerCase().trim() === emailLower) {
      targetRow = i + 2;
      oldRow = data[i];
      break;
    }
  }
  if (targetRow === 0) throw new Error('Staff not found: ' + originalEmail);

  var oldHomeroomClass = String(oldRow[C.HOMEROOM_CLASS]).trim();

  // Build updated row
  var newEmail = staffData.schoolEmail ? sanitizeString_(staffData.schoolEmail, 200) : String(oldRow[C.EMAIL]).trim();
  var newName = staffData.fullName ? sanitizeString_(staffData.fullName, 100) : String(oldRow[C.FULL_NAME]).trim();
  var newIsAdmin = staffData.isAdmin !== undefined ? staffData.isAdmin : String(oldRow[C.IS_ADMIN]).toUpperCase() === 'TRUE';
  var newIsHomeroom = staffData.isHomeroom !== undefined ? staffData.isHomeroom : String(oldRow[C.IS_HOMEROOM]).toUpperCase() === 'TRUE';
  var newHomeroomClass = newIsHomeroom ? sanitizeString_(staffData.homeroomClass || oldHomeroomClass, 50) : '';
  var newAssistant = sanitizeString_(staffData.assistantClass !== undefined ? staffData.assistantClass : String(oldRow[C.ASSISTANT_CLASS]).trim(), 50);
  var newIsCPA = staffData.isCPA !== undefined ? staffData.isCPA : String(oldRow[C.IS_CPA]).toUpperCase() === 'TRUE';
  var newActive = staffData.active !== undefined ? staffData.active : String(oldRow[C.ACTIVE]).toUpperCase() === 'TRUE';

  // Single row write
  sh.getRange(targetRow, 1, 1, C.LENGTH).setValues([[
    newEmail, newName,
    newIsAdmin ? 'TRUE' : 'FALSE',
    newIsHomeroom ? 'TRUE' : 'FALSE',
    newHomeroomClass, newAssistant,
    newIsCPA ? 'TRUE' : 'FALSE',
    newActive ? 'TRUE' : 'FALSE'
  ]]);

  // Handle homeroom link changes
  if (oldHomeroomClass && oldHomeroomClass !== newHomeroomClass) {
    clearClassHomeroomLink_(oldHomeroomClass, originalEmail);   // only if the class still points at this teacher
  }
  if (newIsHomeroom && newHomeroomClass) {
    updateClassHomeroomLink_(newHomeroomClass, newName, newEmail);
  }

  // Handle email change cascade
  if (newEmail.toLowerCase() !== originalEmail.toLowerCase()) {
    cascadeEmailChange_(originalEmail, newEmail);
    // Update Drive sharing
    try {
      var ssFile = DriveApp.getFileById(getBackendSheet_().getId());
      ssFile.addEditor(newEmail);
      ssFile.removeEditor(originalEmail);
    } catch (e) {
      Logger.log('Drive share update error: ' + e.message);
    }
  }

  logAudit_(Session.getActiveUser().getEmail(), 'UPDATE_STAFF', originalEmail + ' → updated');
  return { success: true };
}


// ───── HOMEROOM LINK HELPERS ────────────────────────────────

function updateClassHomeroomLink_(className, teacherName, teacherEmail) {
  var all = getAllClassData_();
  var C = COL.CLASSES;
  var sh = getTab_(TAB.CLASSES);
  for (var i = 0; i < all.length; i++) {
    if (all[i].className === className) {
      sh.getRange(all[i].rowIndex, C.HOMEROOM_TEACHER + 1).setValue(teacherName);
      sh.getRange(all[i].rowIndex, C.HOMEROOM_EMAIL + 1).setValue(teacherEmail);
      _classDataCache = null;
      return;
    }
  }
}

function clearClassHomeroomLink_(className, onlyIfEmail) {
  if (onlyIfEmail) {
    var all = getAllClassData_();
    for (var i = 0; i < all.length; i++) {
      if (all[i].className === className &&
          String(all[i].homeroomEmail || '').toLowerCase().trim() !== String(onlyIfEmail).toLowerCase().trim()) return;   // someone else is linked now: keep them
    }
  }
  updateClassHomeroomLink_(className, '', '');
}

/**
 * Cascades an email change through Staff_Subjects.
 * Reads once, updates all matching rows.
 */
function cascadeEmailChange_(oldEmail, newEmail) {
  var td = readTabData_(TAB.STAFF_SUBJECTS);
  var sh = td.sheet;
  var data = td.data;
  var C = COL.STAFF_SUBJECTS;
  var oldLower = oldEmail.toLowerCase();

  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.TEACHER_EMAIL]).toLowerCase().trim() === oldLower) {
      sh.getRange(i + 2, C.TEACHER_EMAIL + 1).setValue(newEmail);
    }
  }
}


// ═══════════════════════════════════════════════════════════
//  STAFF-SUBJECT ASSIGNMENT MANAGEMENT
// ═══════════════════════════════════════════════════════════

function getStaffSubjectAssignments() {
  requireAdmin_();
  var td = readTabData_(TAB.STAFF_SUBJECTS);
  var data = td.data;
  var C = COL.STAFF_SUBJECTS;
  var result = [];

  for (var i = 0; i < data.length; i++) {
    result.push({
      teacherEmail: String(data[i][C.TEACHER_EMAIL]).trim(),
      subjectName:  String(data[i][C.SUBJECT_NAME]).trim(),
      className:    String(data[i][C.CLASS_NAME]).trim(),
      rowIndex:     i + 2
    });
  }
  return result;
}

function addStaffSubjectAssignment(teacherEmail, subjectName, className) {
  requireAdmin_();
  if (!teacherEmail || !subjectName || !className) {
    throw new Error('Teacher email, subject, and class are all required.');
  }

  // Check duplicate
  var td = readTabData_(TAB.STAFF_SUBJECTS);
  var data = td.data;
  var C = COL.STAFF_SUBJECTS;
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.TEACHER_EMAIL]).toLowerCase().trim() === teacherEmail.toLowerCase() &&
        String(data[i][C.SUBJECT_NAME]).trim() === subjectName &&
        String(data[i][C.CLASS_NAME]).trim() === className) {
      return { success: true, message: 'Assignment already exists.' };
    }
  }

  td.sheet.appendRow([teacherEmail, subjectName, className]);
  logAudit_(Session.getActiveUser().getEmail(), 'ASSIGN_SUBJECT',
    teacherEmail + ' → ' + subjectName + ' / ' + className);
  return { success: true };
}

/**
 * OPTIMIZED: Bulk assign subjects to a teacher.
 * Original: re-read entire Staff_Subjects tab per iteration in nested loops.
 * Optimized: reads ONCE, builds a Set of existing assignments, appends all new in one batch.
 */
function addStaffSubjectAssignmentsBulk(teacherEmail, assignments) {
  requireAdmin_();
  if (!teacherEmail || !assignments || !assignments.length) {
    throw new Error('Teacher email and assignments are required.');
  }

  // Read existing assignments ONCE
  var td = readTabData_(TAB.STAFF_SUBJECTS);
  var data = td.data;
  var sh = td.sheet;
  var C = COL.STAFF_SUBJECTS;

  // Build set of existing assignments for this teacher
  var existingSet = {};
  var emailLower = teacherEmail.toLowerCase();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.TEACHER_EMAIL]).toLowerCase().trim() === emailLower) {
      var key = String(data[i][C.SUBJECT_NAME]).trim() + '|||' + String(data[i][C.CLASS_NAME]).trim();
      existingSet[key] = true;
    }
  }

  // Collect new assignments to insert
  var inserts = [];
  for (var j = 0; j < assignments.length; j++) {
    var asg = assignments[j];
    if (!asg.subjectName || !asg.className) continue;
    var newKey = asg.subjectName + '|||' + asg.className;
    if (!existingSet[newKey]) {
      inserts.push([teacherEmail, asg.subjectName, asg.className]);
      existingSet[newKey] = true; // prevent duplicates within the batch
    }
  }

  // Batch insert all new assignments
  if (inserts.length > 0) {
    var lastRow = sh.getLastRow();
    sh.getRange(lastRow + 1, 1, inserts.length, C.LENGTH).setValues(inserts);
  }

  logAudit_(Session.getActiveUser().getEmail(), 'BULK_ASSIGN',
    teacherEmail + ': ' + inserts.length + ' new assignments');
  return { success: true, added: inserts.length, skippedDuplicates: assignments.length - inserts.length };
}

function removeStaffSubjectAssignment(teacherEmail, subjectName, className) {
  requireAdmin_();
  var td = readTabData_(TAB.STAFF_SUBJECTS);
  var data = td.data;
  var sh = td.sheet;
  var C = COL.STAFF_SUBJECTS;

  for (var i = data.length - 1; i >= 0; i--) {
    if (String(data[i][C.TEACHER_EMAIL]).toLowerCase().trim() === teacherEmail.toLowerCase() &&
        String(data[i][C.SUBJECT_NAME]).trim() === subjectName &&
        String(data[i][C.CLASS_NAME]).trim() === className) {
      sh.deleteRow(i + 2);
      logAudit_(Session.getActiveUser().getEmail(), 'REMOVE_ASSIGN',
        teacherEmail + ' ← ' + subjectName + ' / ' + className);
      return { success: true };
    }
  }
  throw new Error('Assignment not found.');
}


// ═══════════════════════════════════════════════════════════
//  SUBJECT MANAGEMENT
// ═══════════════════════════════════════════════════════════

function getAllSubjects() {
  requireAdmin_();
  var td = readTabData_(TAB.SUBJECTS);
  var data = td.data;
  var C = COL.SUBJECTS;
  return data.map(function(row) {
    return {
      subjectName: String(row[C.SUBJECT_NAME]).trim(),
      track:       String(row[C.TRACK]).trim(),
      subjectType: String(row[C.SUBJECT_TYPE]).trim(),
      isActive:    String(row[C.IS_ACTIVE]).toUpperCase() === 'TRUE'
    };
  });
}

function addSubject(subjectData) {
  requireAdmin_();
  if (!subjectData || !subjectData.subjectName || !subjectData.track || !subjectData.subjectType) {
    throw new Error('Subject name, track, and type are required.');
  }

  var sh = getTab_(TAB.SUBJECTS);
  sh.appendRow([
    sanitizeString_(subjectData.subjectName, 100),
    subjectData.track,
    subjectData.subjectType,
    'TRUE'
  ]);

  logAudit_(Session.getActiveUser().getEmail(), 'ADD_SUBJECT', subjectData.subjectName);
  return { success: true };
}