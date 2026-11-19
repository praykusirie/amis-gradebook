/**
 * ============================================================
 *  01_Core.gs — AMIS Gradebook Core Backend (Optimized)
 * ============================================================
 *  CHANGES FROM ORIGINAL:
 *  1. Request-scoped caching: getBackendSheet_() opens the
 *     spreadsheet ONCE per execution, not once per call.
 *  2. getTab_() opens individual sheets once and caches them.
 *  3. Column index constants — no more magic numbers.
 *  4. Input validation helpers.
 *  5. Batch-friendly data access helpers.
 * ============================================================
 */
// ───── REQUEST-SCOPED CACHE ─────────────────────────────────
// GAS runs each google.script.run call in a fresh V8 isolate,
// so a plain global var is safe: it lives only for that request.
var _ssCache = null;
var _sheetCache = {};
/**
 * Opens the backend spreadsheet ONCE per execution context.
 * Every subsequent call in the same request returns the cached reference.
 */
function getBackendSheet_() {
  if (_ssCache) return _ssCache;
  var id = PropertiesService.getScriptProperties().getProperty('BACKEND_SHEET_ID');
  if (!id) throw new Error('BACKEND_SHEET_ID not set. Run storeBackendSheetId() first.');
  _ssCache = SpreadsheetApp.openById(id);
  return _ssCache;
}
/**
 * Opens a named tab ONCE per execution context.
 * Throws a clear error if the tab doesn't exist.
 */
function getTab_(tabName) {
  if (_sheetCache[tabName]) return _sheetCache[tabName];
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName(tabName);
  if (!sh) throw new Error('Tab "' + tabName + '" not found in backend spreadsheet.');
  _sheetCache[tabName] = sh;
  return sh;
}
// ───── TAB NAMES (single source of truth) ───────────────────
var TAB = {
  CONFIG:            'Config',
  CLASSES:           'Classes',
  SUBJECTS:          'Subjects',
  STAFF:             'Staff',
  STAFF_SUBJECTS:    'Staff_Subjects',
  STUDENTS:          'Students',
  STUDENT_TRANSFERS: 'Student_Transfers',
  SCORES_NUMERIC:    'Scores_Numeric',
  SCORES_CPA:        'Scores_CPA',
  SCORES_SKILL:      'Scores_Skill',
  REPORTS_QUEUE:     'Reports_Queue',
  AUDIT_LOG:         'Audit_Log'
};
// ───── COLUMN INDEXES (0-based, post-migration) ─────────────
// Update these if you add/remove columns from a tab.
var COL = {
  // Staff tab: SchoolEmail, FullName, IsAdmin, IsHomeroom, HomeroomClass, AssistantClass, IsCPA, Active
  STAFF: {
    EMAIL: 0, FULL_NAME: 1, IS_ADMIN: 2, IS_HOMEROOM: 3,
    HOMEROOM_CLASS: 4, ASSISTANT_CLASS: 5, IS_CPA: 6, ACTIVE: 7,
    LENGTH: 8
  },
  // Students tab: AdmissionNo, FirstName, LastName, DOB, Gender, Nationality, ParentEmail,
  //   Parent1FirstName, Parent1LastName, ParentPhone, Parent2FirstName, Parent2LastName, Parent2Phone,
  //   CurrentClass, Track, Status
  STUDENTS: {
    ADMISSION_NO: 0, FIRST_NAME: 1, LAST_NAME: 2, DOB: 3,
    GENDER: 4, NATIONALITY: 5, PARENT_EMAIL: 6,
    PARENT1_FIRST: 7, PARENT1_LAST: 8, PARENT_PHONE: 9,
    PARENT2_FIRST: 10, PARENT2_LAST: 11, PARENT2_PHONE: 12,
    CURRENT_CLASS: 13, TRACK: 14, STATUS: 15,
    PARENT2_EMAIL: 16,   // column Q, added after the rest; optional, CC'd on report emails
    LENGTH: 16           // core columns A..P (Parent2Email is outside, written only when present)
  },
  // Classes tab: ClassName, Track, HomeroomTeacher, HomeroomEmail, Active
  CLASSES: {
    CLASS_NAME: 0, TRACK: 1, HOMEROOM_TEACHER: 2,
    HOMEROOM_EMAIL: 3, ACTIVE: 4,
    LENGTH: 5
  },
  // Subjects tab: SubjectName, Track, SubjectType, IsActive
  SUBJECTS: {
    SUBJECT_NAME: 0, TRACK: 1, SUBJECT_TYPE: 2, IS_ACTIVE: 3,
    LENGTH: 4
  },
  // Staff_Subjects tab: TeacherEmail, SubjectName, ClassName
  STAFF_SUBJECTS: {
    TEACHER_EMAIL: 0, SUBJECT_NAME: 1, CLASS_NAME: 2,
    LENGTH: 3
  },
  // Scores_Numeric: AdmissionNo, ClassName, SubjectName, AcademicYear, Term, AssessmentType, Score, EnteredBy, EnteredAt
  SCORES_NUMERIC: {
    ADMISSION_NO: 0, CLASS_NAME: 1, SUBJECT_NAME: 2,
    ACADEMIC_YEAR: 3, TERM: 4, ASSESSMENT_TYPE: 5,
    SCORE: 6, ENTERED_BY: 7, ENTERED_AT: 8,
    LENGTH: 9
  },
  // Scores_CPA: AdmissionNo, ClassName, Criterion, AcademicYear, Term, Rating, EnteredBy, EnteredAt
  SCORES_CPA: {
    ADMISSION_NO: 0, CLASS_NAME: 1, CRITERION: 2,
    ACADEMIC_YEAR: 3, TERM: 4, RATING: 5,
    ENTERED_BY: 6, ENTERED_AT: 7,
    LENGTH: 8
  },
  // Scores_Skill: AdmissionNo, ClassName, Competency, AcademicYear, Term, Rating, EnteredBy, EnteredAt
  SCORES_SKILL: {
    ADMISSION_NO: 0, CLASS_NAME: 1, COMPETENCY: 2,
    ACADEMIC_YEAR: 3, TERM: 4, RATING: 5,
    ENTERED_BY: 6, ENTERED_AT: 7,
    LENGTH: 8
  },
  // Reports_Queue: AdmissionNo, AcademicYear, Term, Status, GeneratedBy, GeneratedAt, PdfFileUrl, ApprovedBy, ApprovedAt, SentAt
  REPORTS_QUEUE: {
    ADMISSION_NO: 0, ACADEMIC_YEAR: 1, TERM: 2, STATUS: 3,
    GENERATED_BY: 4, GENERATED_AT: 5, PDF_FILE_URL: 6,
    APPROVED_BY: 7, APPROVED_AT: 8, SENT_AT: 9,
    LENGTH: 10
  },
  // Student_Transfers: AdmissionNo, FromClass, ToClass, TransferredBy, TransferredAt, Reason
  STUDENT_TRANSFERS: {
    ADMISSION_NO: 0, FROM_CLASS: 1, TO_CLASS: 2,
    TRANSFERRED_BY: 3, TRANSFERRED_AT: 4, REASON: 5,
    LENGTH: 6
  },
  // Audit_Log: Timestamp, UserEmail, Action, Detail
  AUDIT_LOG: {
    TIMESTAMP: 0, USER_EMAIL: 1, ACTION: 2, DETAIL: 3,
    LENGTH: 4
  },
  // Config: Key, Value
  CONFIG: {
    KEY: 0, VALUE: 1,
    LENGTH: 2
  }
};
// ───── GRADE BOUNDARIES ─────────────────────────────────────
var GRADE_BOUNDARIES = [
  { min: 90, grade: 'A*' },
  { min: 80, grade: 'A'  },
  { min: 70, grade: 'B'  },
  { min: 60, grade: 'C'  },
  { min: 50, grade: 'D'  },
  { min: 40, grade: 'E'  },
  { min: 0,  grade: 'U'  }
];
function scoreToGrade_(score) {
  var n = parseFloat(score);
  if (isNaN(n)) return '';
  n = Math.max(0, Math.min(100, n));               // clamp 0-100
  for (var i = 0; i < GRADE_BOUNDARIES.length; i++) {
    if (n >= GRADE_BOUNDARIES[i].min) return GRADE_BOUNDARIES[i].grade;
  }
  return 'U';
}
function averageScores_(scores) {
  var valid = [];
  for (var i = 0; i < scores.length; i++) {
    var n = parseFloat(scores[i]);
    if (!isNaN(n) && n >= 0) valid.push(n);
  }
  if (valid.length === 0) return null;
  var sum = 0;
  for (var j = 0; j < valid.length; j++) sum += valid[j];
  return Math.round(sum / valid.length * 10) / 10;
}
// ───── CONFIG HELPERS ───────────────────────────────────────
var _configCache = null;
function getConfigMap_() {
  if (_configCache) return _configCache;
  var sh = getTab_(TAB.CONFIG);
  var data = sh.getDataRange().getValues();
  var map = {};
  for (var i = 1; i < data.length; i++) {
    if (data[i][COL.CONFIG.KEY]) {
      map[String(data[i][COL.CONFIG.KEY]).trim()] = data[i][COL.CONFIG.VALUE];
    }
  }
  _configCache = map;
  return map;
}
function getConfigValue_(key) {
  var map = getConfigMap_();
  return map[key] !== undefined ? map[key] : null;
}
function setConfigValue_(key, value) {
  var sh = getTab_(TAB.CONFIG);
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][COL.CONFIG.KEY]).trim() === key) {
      sh.getRange(i + 1, COL.CONFIG.VALUE + 1).setValue(value);
      _configCache = null;  // bust cache
      return;
    }
  }
  // Key doesn't exist — append it
  sh.appendRow([key, value]);
  _configCache = null;
}
function getCurrentTerm_() {
  return String(getConfigValue_('CurrentTerm') || 'Term 1');
}
function getCurrentAcademicYear_() {
  return String(getConfigValue_('AcademicYear') || '');
}
function getCurrentAssessmentType_() {
  return String(getConfigValue_('CurrentAssessmentType') || 'Monthly');
}
// ───── STAFF HELPERS ────────────────────────────────────────
function lookupStaff_(email) {
  if (!email) return null;
  var sh = getTab_(TAB.STAFF);
  var data = sh.getDataRange().getValues();
  var emailLower = email.toLowerCase().trim();
  var C = COL.STAFF;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][C.EMAIL]).toLowerCase().trim() === emailLower) {
      return {
        email:          String(data[i][C.EMAIL]).trim(),
        fullName:       String(data[i][C.FULL_NAME]).trim(),
        isAdmin:        String(data[i][C.IS_ADMIN]).toUpperCase() === 'TRUE',
        isHomeroom:     String(data[i][C.IS_HOMEROOM]).toUpperCase() === 'TRUE',
        homeroomClass:  String(data[i][C.HOMEROOM_CLASS]).trim(),
        assistantClass: String(data[i][C.ASSISTANT_CLASS]).trim(),
        isCPA:          String(data[i][C.IS_CPA]).toUpperCase() === 'TRUE',
        active:         String(data[i][C.ACTIVE]).toUpperCase() === 'TRUE',
        rowIndex:       i + 1   // 1-based sheet row for updates
      };
    }
  }
  return null;
}
function requireAdmin_() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.isAdmin) {
    throw new Error('This action requires administrator access.');
  }
  return staff;
}
function computeRoleLabel_(staff) {
  var parts = [];
  if (staff.isAdmin)     parts.push('Admin');
  if (staff.isHomeroom)  parts.push('Homeroom (' + staff.homeroomClass + ')');
  if (staff.assistantClass) parts.push('Assistant (' + staff.assistantClass + ')');
  if (staff.isCPA)       parts.push('CPA');
  return parts.length > 0 ? parts.join(', ') : 'Subject Teacher';
}
// ───── ADMISSION NUMBER GENERATOR ───────────────────────────
function generateAdmissionNo_() {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    throw new Error('Could not acquire lock for admission number generation. Try again.');
  }
  try {
    // Re-read Config fresh (bypass cache) to avoid stale counter
    var sh = getTab_(TAB.CONFIG);
    var data = sh.getDataRange().getValues();
    var counterRow = -1;
    var currentVal = 0;
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][COL.CONFIG.KEY]).trim() === 'AdmissionCounter') {
        counterRow = i + 1;
        currentVal = parseInt(data[i][COL.CONFIG.VALUE], 10) || 0;
        break;
      }
    }
    if (counterRow === -1) {
      throw new Error('AdmissionCounter not found in Config tab.');
    }
    var next = currentVal + 1;
    sh.getRange(counterRow, COL.CONFIG.VALUE + 1).setValue(next);
    _configCache = null;  // bust cache
    var padded = String(next);
    while (padded.length < 5) padded = '0' + padded;
    return 'AMISSTD' + padded;
  } finally {
    lock.releaseLock();
  }
}
// ───── CLASS HELPERS ────────────────────────────────────────
var _classDataCache = null;
function getAllClassData_() {
  if (_classDataCache) return _classDataCache;
  var sh = getTab_(TAB.CLASSES);
  var data = sh.getDataRange().getValues();
  var classes = [];
  var C = COL.CLASSES;
  for (var i = 1; i < data.length; i++) {
    classes.push({
      className:       String(data[i][C.CLASS_NAME]).trim(),
      track:           String(data[i][C.TRACK]).trim(),
      homeroomTeacher: String(data[i][C.HOMEROOM_TEACHER]).trim(),
      homeroomEmail:   String(data[i][C.HOMEROOM_EMAIL]).trim(),
      active:          String(data[i][C.ACTIVE]).toUpperCase() === 'TRUE',
      rowIndex:        i + 1
    });
  }
  _classDataCache = classes;
  return classes;
}
function lookupClass_(className) {
  var all = getAllClassData_();
  for (var i = 0; i < all.length; i++) {
    if (all[i].className === className) return all[i];
  }
  return null;
}
function getAllActiveClasses_() {
  var all = getAllClassData_();
  var active = [];
  for (var i = 0; i < all.length; i++) {
    if (all[i].active) active.push(all[i].className);
  }
  return active.sort();
}
function isYear1or2_(className) {
  return /^Year [12][A-Z]?$/i.test(className);
}
function getCpaSubjectsForClass_(className) {
  var classInfo = lookupClass_(className);
  if (!classInfo || classInfo.track !== 'Numeric') return [];
  if (isYear1or2_(className)) return ['Art', 'PE'];
  return ['Music', 'Art', 'PE'];
}
// ───── NAVIGATION VISIBILITY HELPERS ────────────────────────
function hasAnyCpaAssignment_(email, staff) {
  if (staff.isAdmin) return true;
  if (staff.isCPA) return true;
  // Check Staff_Subjects for CPA subjects
  var sh = getTab_(TAB.STAFF_SUBJECTS);
  var data = sh.getDataRange().getValues();
  var C = COL.STAFF_SUBJECTS;
  var cpaSubjects = { 'Music': true, 'Art': true, 'PE': true };
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][C.TEACHER_EMAIL]).toLowerCase() === email.toLowerCase() &&
        cpaSubjects[String(data[i][C.SUBJECT_NAME]).trim()]) {
      return true;
    }
  }
  return false;
}
function hasAnySkillManagedClass_(email, staff) {
  if (staff.isAdmin) return true;
  var managed = getMyManagedClasses_(email, staff);
  for (var i = 0; i < managed.length; i++) {
    var cls = lookupClass_(managed[i]);
    if (cls && (cls.track === 'Skill-3' || cls.track === 'Skill-4')) return true;
  }
  return false;
}
// ───── ASSISTANT / MANAGED CLASS HELPERS ────────────────────
function isAssistantEligibleClass_(className) {
  var cls = lookupClass_(className);
  if (!cls) return false;
  return cls.track === 'Skill-3' || cls.track === 'Skill-4' || isYear1or2_(className);
}
function getMyManagedClasses_(email, staff) {
  if (staff.isAdmin) return getAllActiveClasses_();
  var classes = [];
  if (staff.isHomeroom && staff.homeroomClass) {
    classes.push(staff.homeroomClass);
  }
  if (staff.assistantClass && classes.indexOf(staff.assistantClass) === -1) {
    classes.push(staff.assistantClass);
  }
  return classes;
}
function hasAnyManagedClass_(email, staff) {
  return getMyManagedClasses_(email, staff).length > 0;
}
// canManageStudents_ is defined in 02_WebApp.gs (1-arg: staff only).
// Do NOT redefine it here — GAS alphabetical loading means 02_WebApp.gs
// would win anyway, and having two signatures causes call-site bugs.
// ───── SUBJECT HELPERS ──────────────────────────────────────
function getSubjectsForTrack_(track, subjectType) {
  var sh = getTab_(TAB.SUBJECTS);
  var data = sh.getDataRange().getValues();
  var C = COL.SUBJECTS;
  var result = [];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][C.TRACK]).trim() === track &&
        String(data[i][C.SUBJECT_TYPE]).trim() === subjectType &&
        String(data[i][C.IS_ACTIVE]).toUpperCase() === 'TRUE') {
      result.push(String(data[i][C.SUBJECT_NAME]).trim());
    }
  }
  return result;
}
// ───── STAFF-SUBJECT ACCESS CHECK ───────────────────────────
function staffCanAccessSubjectClass_(email, subjectName, className) {
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) return false;
  if (staff.isAdmin) return true;
  var sh = getTab_(TAB.STAFF_SUBJECTS);
  var data = sh.getDataRange().getValues();
  var C = COL.STAFF_SUBJECTS;
  var emailLower = email.toLowerCase();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][C.TEACHER_EMAIL]).toLowerCase().trim() === emailLower &&
        String(data[i][C.SUBJECT_NAME]).trim() === subjectName &&
        String(data[i][C.CLASS_NAME]).trim() === className) {
      return true;
    }
  }
  return false;
}
function getStaffAssignments_(email) {
  var sh = getTab_(TAB.STAFF_SUBJECTS);
  var data = sh.getDataRange().getValues();
  var C = COL.STAFF_SUBJECTS;
  var result = [];
  var emailLower = email.toLowerCase();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][C.TEACHER_EMAIL]).toLowerCase().trim() === emailLower) {
      result.push({
        subjectName: String(data[i][C.SUBJECT_NAME]).trim(),
        className:   String(data[i][C.CLASS_NAME]).trim()
      });
    }
  }
  return result;
}
// ───── STUDENT DATA ─────────────────────────────────────────
function getActiveStudentsInClass_(className) {
  var sh = getTab_(TAB.STUDENTS);
  var data = sh.getDataRange().getValues();
  var C = COL.STUDENTS;
  var students = [];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][C.CURRENT_CLASS]).trim() === className &&
        String(data[i][C.STATUS]).trim() !== 'Inactive') {
      students.push({
        admissionNo:  String(data[i][C.ADMISSION_NO]).trim(),
        firstName:    String(data[i][C.FIRST_NAME]).trim(),
        lastName:     String(data[i][C.LAST_NAME]).trim(),
        dob:          data[i][C.DOB],
        gender:       String(data[i][C.GENDER]).trim(),
        nationality:  String(data[i][C.NATIONALITY]).trim(),
        parentEmail:  String(data[i][C.PARENT_EMAIL]).trim(),
        parentPhone:  C.PARENT_PHONE < data[i].length ? String(data[i][C.PARENT_PHONE]).trim() : '',
        currentClass: String(data[i][C.CURRENT_CLASS]).trim(),
        track:        String(data[i][C.TRACK]).trim(),
        status:       String(data[i][C.STATUS]).trim(),
        rowIndex:     i + 1
      });
      Object.assign(students[students.length - 1], parentFieldsFromRow_(data[i]));
    }
  }
  students.sort(function(a, b) {
    var cmp = a.lastName.localeCompare(b.lastName);
    return cmp !== 0 ? cmp : a.firstName.localeCompare(b.firstName);
  });
  return students;
}
// ───── AUDIT LOG ────────────────────────────────────────────
function logAudit_(email, action, detail) {
  try {
    var sh = getTab_(TAB.AUDIT_LOG);
    sh.appendRow([new Date(), email, action, detail]);
  } catch (e) {
    // Audit logging should never break the main operation
    Logger.log('Audit log error: ' + e.message);
  }
}
// ───── INPUT VALIDATION HELPERS ─────────────────────────────
/**
 * Validates and clamps a numeric score to 0-100.
 * Returns null if the input is not a valid number.
 */
function validateScore_(value) {
  if (value === '' || value === null || value === undefined) return null;
  var n = parseFloat(value);
  if (isNaN(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}
/**
 * Validates a rating against an allowed list.
 * Returns null if not in the list.
 */
function validateRating_(value, allowedRatings) {
  if (!value) return null;
  var trimmed = String(value).trim();
  for (var i = 0; i < allowedRatings.length; i++) {
    if (allowedRatings[i] === trimmed) return trimmed;
  }
  return null;
}
/**
 * Sanitizes a string for safe use (trims, caps length).
 */
function sanitizeString_(value, maxLength) {
  if (!value) return '';
  var s = String(value).trim();
  if (maxLength && s.length > maxLength) s = s.substring(0, maxLength);
  return s;
}
/**
 * Validates an email format (basic check).
 */
function isValidEmail_(email) {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim());
}
// ───── BATCH DATA HELPERS ───────────────────────────────────
/**
 * Reads all data from a tab (excluding header row).
 * Returns { sheet, headers, data, allRows }
 * - sheet: the Sheet object
 * - headers: array of header strings
 * - data: 2D array of data rows (no header)
 * - allRows: 2D array including header (for when you need raw access)
 */
function readTabData_(tabName) {
  var sh = getTab_(tabName);
  var allRows = sh.getDataRange().getValues();
  return {
    sheet:   sh,
    headers: allRows.length > 0 ? allRows[0] : [],
    data:    allRows.length > 1 ? allRows.slice(1) : [],
    allRows: allRows
  };
}
/**
 * Finds the 1-based row number of a matching row (for single-row updates).
 * matchFn receives (row, index) and returns true/false.
 * Returns 0 if not found.
 */
function findRowIndex_(data, matchFn) {
  for (var i = 0; i < data.length; i++) {
    if (matchFn(data[i], i)) return i + 2;  // +2: 1 for 0-index, 1 for header
  }
  return 0;
}
