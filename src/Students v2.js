/**
 * ============================================================
 *  students_v2.gs — Student list / edit / add with SAFE date of birth
 * ============================================================
 *  WHY THIS FILE EXISTS
 *  The Students tab stores DOB as text like "19/4/2022" (day/month/year).
 *  The edit form uses <input type="date">, which only accepts "2022-04-19".
 *  So the old edit form received "19/4/2022", rejected it and showed an
 *  EMPTY field — teachers thought the date was missing.
 *
 *  These functions:
 *   - send the page BOTH the text as recorded (dob) and a clean ISO date
 *     for the date picker (dobIso). If the recorded text is not a real date
 *     (e.g. "16.4." or "3/12/2108") dobIso is '' and the page tells the
 *     teacher what is recorded instead of pretending it is missing.
 *   - store new/edited dates back in the sheet's own style (d/m/yyyy, text).
 *   - only change DOB when the teacher actually changed it.
 *   - let non-admin teachers edit only students of classes they manage.
 *
 *  The page (page_students.html) now calls getStudentListV2, updateStudentV2
 *  and addStudentV2. The old getStudentListFull / updateStudent / addStudent
 *  are left untouched and can be deleted later.
 * ============================================================
 */

// ───── DOB helpers ──────────────────────────────────────────

/** Real calendar date check + sane school-age year range. Returns 'yyyy-mm-dd' or ''. */
function dobParts_(d, m, y) {
  d = parseInt(d, 10); m = parseInt(m, 10); y = parseInt(y, 10);
  var thisYear = new Date().getFullYear();
  if (!(y >= 1990 && y <= thisYear)) return '';
  if (!(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return '';
  var t = new Date(y, m - 1, d);
  if (t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) return '';
  return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
}

/** Any cell value (Date, "19/4/2022", "2022-04-19", "16.4.") -> 'yyyy-mm-dd' or ''. */
function parseDobToIso_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    return dobParts_(v.getDate(), v.getMonth() + 1, v.getFullYear());
  }
  var s = String(v).trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return dobParts_(m[3], m[2], m[1]);
  m = s.match(/^(\d{1,2})\s*[\/\.\-\s]\s*(\d{1,2})\s*[\/\.\-\s]\s*(\d{4})\s*$/);
  if (m) return dobParts_(m[1], m[2], m[3]);            // school convention: day first
  m = s.match(/^(\d{1,2})\s*[\/\.\-]\s*(\d{1,2})\s*[\/\.\-]\s*(\d{2})\s*$/);
  if (m) return dobParts_(m[1], m[2], 2000 + parseInt(m[3], 10));   // "6/12/19" = 6 Dec 2019 (pupils are never born before 2000 here)
  if (/GMT|UTC/.test(s)) {                              // "Tue Apr 19 2022 00:00:00 GMT+0300"
    var t = new Date(s);
    if (!isNaN(t.getTime())) return dobParts_(t.getDate(), t.getMonth() + 1, t.getFullYear());
  }
  return '';
}

/** 'yyyy-mm-dd' -> 'd/m/yyyy' (the style already used in the Students tab). */
function isoToSheetDob_(iso) {
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return parseInt(m[3], 10) + '/' + parseInt(m[2], 10) + '/' + m[1];
}

/** Text to show a person: a clean d/m/yyyy when it is a real date, otherwise what is recorded. */
function dobDisplay_(v) {
  var iso = parseDobToIso_(v);
  if (iso) return isoToSheetDob_(iso);
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return '';
  return String(v).trim();
}

/** Value to write back into the sheet for an existing DOB cell (never leaves a raw Date object). */
function dobForSheet_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    var iso = parseDobToIso_(v);
    return iso ? isoToSheetDob_(iso) : '';
  }
  return v === null || v === undefined ? '' : v;
}


// ───── LIST ─────────────────────────────────────────────────

function getStudentListV2(className) {
  assertStudentsSchema_();
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');

  var managed = staff.isAdmin ? null : getMyManagedClasses_(email, staff);

  var td = readTabData_(TAB.STUDENTS);
  var data = td.data;
  var C = COL.STUDENTS;
  var students = [];

  for (var i = 0; i < data.length; i++) {
    var row = data[i];
    var cls = String(row[C.CURRENT_CLASS]).trim();
    var status = String(row[C.STATUS]).trim();

    if (className) {
      if (cls !== className) continue;
    } else if (managed) {
      if (managed.indexOf(cls) === -1) continue;
    }
    if (status === 'Inactive') continue;
    if (!String(row[C.ADMISSION_NO]).trim()) continue;

    students.push({
      admissionNo:  String(row[C.ADMISSION_NO]).trim(),
      firstName:    String(row[C.FIRST_NAME]).trim(),
      lastName:     String(row[C.LAST_NAME]).trim(),
      dob:          dobDisplay_(row[C.DOB]),        // as recorded / clean d/m/yyyy
      dobIso:       parseDobToIso_(row[C.DOB]),     // for the date picker ('' if not a real date)
      gender:       String(row[C.GENDER]).trim(),
      nationality:  String(row[C.NATIONALITY]).trim(),
      parentEmail:  String(row[C.PARENT_EMAIL]).trim(),
      parentPhone:  C.PARENT_PHONE < row.length ? String(row[C.PARENT_PHONE]).trim() : '',
      currentClass: cls,
      track:        String(row[C.TRACK]).trim(),
      status:       status
    });
    // parent names + phones (parent 1 phone is already in parentPhone above)
    Object.assign(students[students.length - 1], parentFieldsFromRow_(row));
  }

  students.sort(function (a, b) {
    var cmp = a.lastName.localeCompare(b.lastName);
    return cmp !== 0 ? cmp : a.firstName.localeCompare(b.firstName);
  });

  return { className: className || 'All Classes', students: students };
}


// ───── EDIT ─────────────────────────────────────────────────

/**
 * updates.dob is OPTIONAL. Send it only when the teacher changed the date:
 *   'yyyy-mm-dd'  -> stored as d/m/yyyy text
 *   ''            -> date cleared
 *   (missing)     -> existing DOB is kept exactly as it is
 */
function updateStudentV2(admissionNo, updates) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Access denied.');
  if (!canManageStudents_(staff)) throw new Error('You do not have permission to manage students.');
  if (!admissionNo) throw new Error('Admission number is required.');
  assertStudentsSchema_();
  updates = updates || {};

  var td = readTabData_(TAB.STUDENTS);
  var sh = td.sheet;
  var data = td.data;
  var C = COL.STUDENTS;

  var targetRow = 0;
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][C.ADMISSION_NO]).trim() === String(admissionNo).trim()) { targetRow = i + 2; break; }
  }
  if (targetRow === 0) throw new Error('Student not found: ' + admissionNo);

  var row = data[targetRow - 2];

  // A homeroom/assistant teacher may only edit students of a class they manage
  if (!staff.isAdmin) {
    var managed = getMyManagedClasses_(email, staff);
    if (managed.indexOf(String(row[C.CURRENT_CLASS]).trim()) === -1) {
      throw new Error('You can only edit students in a class you manage.');
    }
  }

  var newRow = row.slice(0);

  if (updates.firstName !== undefined)   newRow[C.FIRST_NAME]   = sanitizeString_(updates.firstName, 100);
  if (updates.lastName !== undefined)    newRow[C.LAST_NAME]    = sanitizeString_(updates.lastName, 100);
  if (updates.gender !== undefined)      newRow[C.GENDER]       = sanitizeString_(updates.gender, 20);
  if (updates.nationality !== undefined) newRow[C.NATIONALITY]  = sanitizeString_(updates.nationality, 100);
  if (updates.parentEmail !== undefined) newRow[C.PARENT_EMAIL] = sanitizeString_(updates.parentEmail, 200);
  // parent names + both phones; only the keys the page sent are changed
  applyParentFieldsToRow_(newRow, updates);

  if (updates.dob !== undefined) {
    if (updates.dob === '' || updates.dob === null) {
      newRow[C.DOB] = '';
    } else {
      var iso = parseDobToIso_(updates.dob);
      if (!iso) throw new Error('That date of birth is not valid. Please pick a real date.');
      newRow[C.DOB] = isoToSheetDob_(iso);
    }
  } else {
    newRow[C.DOB] = dobForSheet_(newRow[C.DOB]);   // keep what is there
  }

  // Keep the DOB cell as plain text so Sheets never re-interprets 5/4/2019 as a US date
  sh.getRange(targetRow, C.DOB + 1).setNumberFormat('@');
  sh.getRange(targetRow, 1, 1, newRow.length).setValues([newRow]);

  logAudit_(email, 'UPDATE_STUDENT', admissionNo + ': updated' + (updates.dob !== undefined ? ' (DOB changed)' : ''));
  return { success: true };
}


// ───── ADD ──────────────────────────────────────────────────

/** Uses the existing addStudent() for every check, then stores the DOB safely. */
function addStudentV2(studentData) {
  var dobIso = parseDobToIso_(studentData && studentData.dob);
  if (studentData && studentData.dob && !dobIso) throw new Error('That date of birth is not valid. Please pick a real date.');
  var copy = {};
  Object.keys(studentData || {}).forEach(function (k) { copy[k] = studentData[k]; });
  copy.dob = '';
  var result = addStudent(copy);            // validation, permissions, admission number, audit
  if (dobIso) setStudentDob_(result.admissionNo, dobIso);
  return result;
}

function setStudentDob_(admissionNo, iso) {
  // Read the sheet directly (not readTabData_) so the row just added by addStudent() is seen
  var sh = getTab_(TAB.STUDENTS);
  var C = COL.STUDENTS;
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, C.ADMISSION_NO + 1, last - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]).trim() === String(admissionNo).trim()) {
      var cell = sh.getRange(i + 2, C.DOB + 1);
      cell.setNumberFormat('@');
      cell.setValue(isoToSheetDob_(iso));
      return true;
    }
  }
  return false;
}
