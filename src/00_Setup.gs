/**
 * ============================================================
 * ARUSHA MERU SCHOOL — GRADEBOOK SYSTEM
 * Phase 1: Backend Setup & Migration
 * ============================================================
 * Run order (ONCE, in this exact sequence):
 *   1. createBackendSpreadsheet()   → creates the sheet, logs its ID
 *   2. storeBackendSheetId()        → paste the ID from step 1 into Script Properties
 *   3. buildAllTabs()               → creates all tabs with headers
 *   4. seedStaticData()             → seeds Config, Classes, Subjects, Staff stubs
 *   5. migrateStudents()            → imports all 379 students with AMISSTD IDs
 *
 * After step 1 you MUST copy the logged Spreadsheet ID and run
 * storeBackendSheetId(id) before running any further steps.
 *
 * NOTE: getBackendSheet_() and logAudit_() are defined in core.gs.
 * This file does NOT redefine them — it uses the core.gs versions.
 * ============================================================
 */
var PARENT_FOLDER_ID = '1nRUObB_DMmQZA7DNfLImjoVE5vXOXhxa';
var ACADEMIC_YEAR    = '2026-2027';
var CURRENT_TERM     = 'Term 1';
var ADMIN_EMAIL      = 'prayjonas@arushameru.sc.tz';
// ── STEP 1 ─────────────────────────────────────────────────
function createBackendSpreadsheet() {
  var folder = DriveApp.getFolderById(PARENT_FOLDER_ID);
  var ss = SpreadsheetApp.create('AMIS GRADEBOOK BACKEND — ' + ACADEMIC_YEAR);
  // Move into the SCHOOL MANAGEMENT folder
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  Logger.log('=== BACKEND SPREADSHEET CREATED ===');
  Logger.log('ID: ' + ss.getId());
  Logger.log('URL: ' + ss.getUrl());
  Logger.log('');
  Logger.log('NEXT STEP: copy the ID above, then run:');
  Logger.log("  storeBackendSheetId()");
  Logger.log('with the ID hard-coded in that function.');
}
// ── STEP 2 ─────────────────────────────────────────────────
// Paste the ID from Step 1 here, then run this function once.
function storeBackendSheetId() {
  var id = 'PASTE_SPREADSHEET_ID_HERE'; // ← replace this
  if (id === 'PASTE_SPREADSHEET_ID_HERE') {
    throw new Error('Replace PASTE_SPREADSHEET_ID_HERE with the real ID from Step 1 first.');
  }
  PropertiesService.getScriptProperties().setProperty('BACKEND_SHEET_ID', id);
  Logger.log('Stored BACKEND_SHEET_ID: ' + id);
  Logger.log('Now run buildAllTabs()');
}
// ── STEP 3 ─────────────────────────────────────────────────
function buildAllTabs() {
  var ss = getBackendSheet_();
  var tabDefs = [
    { name: 'Config',           headers: ['Key', 'Value'] },
    { name: 'Classes',          headers: ['ClassName','Track','HomeroomTeacher','HomeroomEmail','Active'] },
    { name: 'Subjects',         headers: ['SubjectName','Track','SubjectType','IsActive'] },
    { name: 'Staff',            headers: ['Email','FullName','IsAdmin','IsHomeroom','HomeroomClass','AssistantClass','IsCPA','Active'] },
    { name: 'Staff_Subjects',   headers: ['TeacherEmail','SubjectName','ClassName'] },
    { name: 'Students',         headers: STUDENTS_HEADERS_V3 },
    { name: 'Student_Transfers',headers: ['AdmissionNo','FromClass','ToClass','TransferredBy','TransferredAt','Reason'] },
    { name: 'Scores_Numeric',   headers: ['AdmissionNo','ClassName','SubjectName','AcademicYear','Term','AssessmentType','Score','EnteredBy','EnteredAt'] },
    { name: 'Scores_CPA',       headers: ['AdmissionNo','ClassName','Criterion','AcademicYear','Term','Rating','EnteredBy','EnteredAt'] },
    { name: 'Scores_Skill',     headers: ['AdmissionNo','ClassName','Competency','AcademicYear','Term','Rating','EnteredBy','EnteredAt'] },
    { name: 'Reports_Queue',    headers: ['AdmissionNo','AcademicYear','Term','Status','GeneratedBy','GeneratedAt','PdfFileUrl','ApprovedBy','ApprovedAt','SentAt'] },
    { name: 'Audit_Log',        headers: ['Timestamp','UserEmail','Action','Detail'] }
  ];
  // Remove default "Sheet1" after building everything
  tabDefs.forEach(function(def) {
    var existing = ss.getSheetByName(def.name);
    var sh = existing || ss.insertSheet(def.name);
    sh.clearContents();
    sh.getRange(1, 1, 1, def.headers.length)
      .setValues([def.headers])
      .setFontWeight('bold')
      .setBackground('#1a73e8')
      .setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, def.headers.length);
    Logger.log('Built tab: ' + def.name);
  });
  // Remove the default Sheet1 if it still exists
  var sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1) ss.deleteSheet(sheet1);
  logAudit_(ADMIN_EMAIL, 'BUILD_TABS', 'All ' + tabDefs.length + ' tabs created');
  Logger.log('Done. Now run seedStaticData()');
}
// ── STEP 4 ─────────────────────────────────────────────────
function seedStaticData() {
  var ss = getBackendSheet_();
  // ── Config ────────────────────────────────────────────────
  var cfg = ss.getSheetByName('Config');
  cfg.getRange(2, 1, 4, 2).setValues([
    ['CurrentTerm',     CURRENT_TERM],
    ['AcademicYear',    ACADEMIC_YEAR],
    ['AdmissionCounter','433'],   // 379 students already imported
    ['SchoolName',      'Arusha Meru International School']
  ]);
  Logger.log('Config seeded.');
  // ── Classes ───────────────────────────────────────────────
  // Track values:
  //   Numeric   → Year 1A through Year 6B (academic, 3-point grading + CPA rubric)
  //   Skill-4   → Junior, Senior A, Senior B (4-level competency)
  //   Skill-3   → Nursery (3-level competency)
  var classes = [
    ['Nursery',  'Skill-3', 'Ms. Glaydes',    '', 'TRUE'],
    ['Junior',   'Skill-4', 'Ms. Agness',     '', 'TRUE'],
    ['Senior A', 'Skill-4', 'Ms. Martha',     '', 'TRUE'],
    ['Senior B', 'Skill-4', 'Ms. Ester',      '', 'TRUE'],
    ['Year 1A',  'Numeric', 'Ms. Happy',      '', 'TRUE'],
    ['Year 1B',  'Numeric', 'Ms. Haika',      '', 'TRUE'],
    ['Year 2A',  'Numeric', 'Ms. Soor',       '', 'TRUE'],
    ['Year 2B',  'Numeric', 'Ms. Ranjeet',    '', 'TRUE'],
    ['Year 2C',  'Numeric', 'Ms. Aneth',      '', 'TRUE'],
    ['Year 3A',  'Numeric', 'Ms. Adrianna',   '', 'TRUE'],
    ['Year 3B',  'Numeric', 'Mr. Harieth',    '', 'TRUE'],
    ['Year 3C',  'Numeric', '',               '', 'TRUE'],
    ['Year 4A',  'Numeric', 'Ms. Mary',       '', 'TRUE'],
    ['Year 4B',  'Numeric', 'Mr. Diyamett',   '', 'TRUE'],
    ['Year 5A',  'Numeric', 'Ms. Hazina',     '', 'TRUE'],
    ['Year 5B',  'Numeric', 'Ms. Upendo',     '', 'TRUE'],
    ['Year 6A',  'Numeric', 'Ms. Mariam',     '', 'TRUE'],
    ['Year 6B',  'Numeric', 'Mr. Alex Kaale', '', 'TRUE']
  ];
  var clsSh = ss.getSheetByName('Classes');
  clsSh.getRange(2, 1, classes.length, 5).setValues(classes);
  Logger.log('Classes seeded: ' + classes.length + ' classes.');
  // ── Subjects ──────────────────────────────────────────────
  // SubjectType: Academic | CPA | Competency
  // Track: which class track uses this subject
  var subjects = [
    // Academic — Numeric classes
    ['Mathematics',             'Numeric', 'Academic',    'TRUE'],
    ['English',                 'Numeric', 'Academic',    'TRUE'],
    ['Science',                 'Numeric', 'Academic',    'TRUE'],
    ['Global Perspectives',     'Numeric', 'Academic',    'TRUE'],
    ['ICT',                     'Numeric', 'Academic',    'TRUE'],
    ['French',                  'Numeric', 'Academic',    'TRUE'],
    ['Swahili',                 'Numeric', 'Academic',    'TRUE'],
    // CPA — Numeric classes only (Rating: NI / Developing / Proficient)
    ['Music - Rhythm & Timing',           'Numeric', 'CPA', 'TRUE'],
    ['Music - Expression & Creativity',   'Numeric', 'CPA', 'TRUE'],
    ['Music - Participation & Engagement','Numeric', 'CPA', 'TRUE'],
    ['Art - Technique & Skills',          'Numeric', 'CPA', 'TRUE'],
    ['Art - Creativity & Imagination',    'Numeric', 'CPA', 'TRUE'],
    ['Art - Effort & Presentation',       'Numeric', 'CPA', 'TRUE'],
    ['PE - Motor Skills & Coordination',  'Numeric', 'CPA', 'TRUE'],
    ['PE - Participation & Effort',       'Numeric', 'CPA', 'TRUE'],
    ['PE - Teamwork & Sportsmanship',     'Numeric', 'CPA', 'TRUE'],
    // Skill-4 competencies — Junior / Senior A / Senior B
    // (These are placeholders; Admin can rename/add via the UI)
    ['Identifies beginning sounds',  'Skill-4', 'Competency', 'TRUE'],
    ['Recognises letters',           'Skill-4', 'Competency', 'TRUE'],
    ['Phoneme blending',             'Skill-4', 'Competency', 'TRUE'],
    ['Reading comprehension',        'Skill-4', 'Competency', 'TRUE'],
    ['Writing sentences',            'Skill-4', 'Competency', 'TRUE'],
    ['Number recognition',           'Skill-4', 'Competency', 'TRUE'],
    ['Counting skills',              'Skill-4', 'Competency', 'TRUE'],
    ['Addition & subtraction',       'Skill-4', 'Competency', 'TRUE'],
    ['Shape & space',                'Skill-4', 'Competency', 'TRUE'],
    ['Social skills',                'Skill-4', 'Competency', 'TRUE'],
    ['Communication',                'Skill-4', 'Competency', 'TRUE'],
    ['Self-management',              'Skill-4', 'Competency', 'TRUE'],
    ['Creative expression',          'Skill-4', 'Competency', 'TRUE'],
    // Skill-3 competencies — Nursery
    ['Listening & attention',        'Skill-3', 'Competency', 'TRUE'],
    ['Speaking',                     'Skill-3', 'Competency', 'TRUE'],
    ['Mark making',                  'Skill-3', 'Competency', 'TRUE'],
    ['Number sense',                 'Skill-3', 'Competency', 'TRUE'],
    ['Physical development',         'Skill-3', 'Competency', 'TRUE'],
    ['Personal, social & emotional', 'Skill-3', 'Competency', 'TRUE'],
    ['Understanding the world',      'Skill-3', 'Competency', 'TRUE'],
    ['Creative arts',                'Skill-3', 'Competency', 'TRUE']
  ];
  var subSh = ss.getSheetByName('Subjects');
  subSh.getRange(2, 1, subjects.length, 4).setValues(subjects);
  Logger.log('Subjects seeded: ' + subjects.length + ' subjects/competencies.');
  // ── Staff — Admin only (homeroom teachers added via UI after deploy) ──
  // 8 columns matching COL.STAFF: Email, FullName, IsAdmin, IsHomeroom, HomeroomClass, AssistantClass, IsCPA, Active
  var staffSh = ss.getSheetByName('Staff');
  staffSh.getRange(2, 1, 1, 8).setValues([
    [ADMIN_EMAIL, 'System Administrator', 'TRUE', 'FALSE', '', '', 'FALSE', 'TRUE']
  ]);
  Logger.log('Staff seeded: Admin account created.');
  logAudit_(ADMIN_EMAIL, 'SEED_STATIC_DATA', 'Config, Classes, Subjects, Staff seeded');
  Logger.log('');
  Logger.log('Done. Now run migrateStudents()');
}
// ── STEP 5 ─────────────────────────────────────────────────
function migrateStudents() {
  var ss = getBackendSheet_();
  var sh = ss.getSheetByName('Students');
  // Class → Track lookup
  var clsSh = ss.getSheetByName('Classes');
  var clsData = clsSh.getDataRange().getValues();
  var trackByClass = {};
  for (var i = 1; i < clsData.length; i++) {
    trackByClass[clsData[i][0]] = clsData[i][1];
  }
  var rows = MIGRATION_STUDENTS.map(function(s) {
    // s = [AdmissionNo, First, Last, DOB, Gender, Nationality, Email, Class]
    var cls   = s[7];
    var track = trackByClass[cls] || 'Unknown';
    return [s[0], s[1], s[2], s[3], s[4], s[5], s[6], cls, track, 'Active'];
  });
  sh.getRange(2, 1, rows.length, 10).setValues(rows);
  logAudit_(ADMIN_EMAIL, 'MIGRATE_STUDENTS', rows.length + ' students imported from Term 1 2026-2027 gradebook');
  Logger.log('Migrated ' + rows.length + ' students.');
  Logger.log('');
  Logger.log('MIGRATION COMPLETE. Next steps:');
  Logger.log('1. Open the spreadsheet and verify a few rows look correct.');
  Logger.log('2. Add homeroom teacher school email addresses to the Classes tab (HomeroomEmail column).');
  Logger.log('3. Add all staff accounts to the Staff tab.');
  Logger.log('4. Add Staff_Subjects assignments.');
  Logger.log('5. Deploy the web app.');
}
