/**
 * ============================================================
 * STUDENT MANAGEMENT — scoped to every class a person manages
 * (homeroom OR assistant teacher), not just one homeroomClass.
 * ============================================================
 */
function getAddStudentClasses() {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  var managed = getMyManagedClasses_(email, staff);
  if (!managed.length) throw new Error('Only homeroom teachers, assistant teachers, and administrators can add students.');
  return managed;
}
function addStudent(studentData) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  if (!canManageStudents_(staff)) throw new Error('Only homeroom teachers, assistant teachers, and administrators can add students.');
  if (!staff.isAdmin) {
    var managed = getMyManagedClasses_(email, staff);
    if (managed.indexOf(studentData.currentClass) === -1) {
      throw new Error('You can only add students to a class you manage.');
    }
  }
  if (!studentData.firstName || !studentData.firstName.trim()) throw new Error('First name is required.');
  if (!studentData.lastName  || !studentData.lastName.trim())  throw new Error('Last name is required.');
  if (!studentData.currentClass) throw new Error('Class is required.');
  if (!studentData.gender) throw new Error('Gender is required.');
  var classInfo = lookupClass_(studentData.currentClass);
  if (!classInfo) throw new Error('Class not found: ' + studentData.currentClass);
  if (!classInfo.active) throw new Error('Class ' + studentData.currentClass + ' is not active.');
  assertStudentsSchema_();
  var C = COL.STUDENTS;
  var row = new Array(C.LENGTH).fill('');
  row[C.FIRST_NAME]    = studentData.firstName.trim().toUpperCase();
  row[C.LAST_NAME]     = studentData.lastName.trim().toUpperCase();
  row[C.DOB]           = studentData.dob || '';
  row[C.GENDER]        = studentData.gender || '';
  row[C.NATIONALITY]   = studentData.nationality || '';
  row[C.PARENT_EMAIL]  = studentData.parentEmail || '';
  row[C.CURRENT_CLASS] = studentData.currentClass;
  row[C.TRACK]         = classInfo.track;
  row[C.STATUS]        = 'Active';
  // Validate parent fields BEFORE taking an admission number, so a bad phone
  // number does not use one up.
  applyParentFieldsToRow_(row, studentData);
  var admissionNo = generateAdmissionNo_();
  row[C.ADMISSION_NO] = admissionNo;
  var sh = getTab_(TAB.STUDENTS);
  sh.appendRow(row);
  logAudit_(email, 'ADD_STUDENT', admissionNo + ' — ' + studentData.firstName + ' ' + studentData.lastName + ' → ' + studentData.currentClass);
  invalidateAdminDashboardCache_();
  return { success: true, admissionNo: admissionNo };
}
function transferStudent(admissionNo, toClass, reason) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  if (!canManageStudents_(staff)) throw new Error('Only homeroom teachers, assistant teachers, and administrators can transfer students.');
  var ss  = getBackendSheet_();
  var sh  = ss.getSheetByName('Students');
  var data = sh.getDataRange().getValues();
  var h    = data[0];
  var colAdm    = h.indexOf('AdmissionNo');
  var colClass  = h.indexOf('CurrentClass');
  var colTrack  = h.indexOf('Track');
  var targetRow = -1, currentClass = '';
  for (var i = 1; i < data.length; i++) {
    if (data[i][colAdm] === admissionNo) { targetRow = i + 1; currentClass = data[i][colClass]; break; }
  }
  if (targetRow === -1) throw new Error('Student not found: ' + admissionNo);
  if (!staff.isAdmin) {
    var managed = getMyManagedClasses_(email, staff);
    if (managed.indexOf(currentClass) === -1) {
      throw new Error('You can only transfer students out of a class you manage.');
    }
  }
  var newClassInfo = lookupClass_(toClass);
  if (!newClassInfo) throw new Error('Destination class not found: ' + toClass);
  if (!newClassInfo.active) throw new Error('Destination class ' + toClass + ' is not active.');
  sh.getRange(targetRow, colClass + 1).setValue(toClass);
  sh.getRange(targetRow, colTrack + 1).setValue(newClassInfo.track);
  var transferSh = ss.getSheetByName('Student_Transfers');
  transferSh.appendRow([admissionNo, currentClass, toClass, email, new Date(), reason || '']);
  logAudit_(email, 'TRANSFER_STUDENT', admissionNo + ': ' + currentClass + ' → ' + toClass);
  invalidateAdminDashboardCache_();
  return { success: true, from: currentClass, to: toClass };
}
function deactivateStudent(admissionNo) {
  requireAdmin_();
  var email = Session.getActiveUser().getEmail();
  var ss   = getBackendSheet_();
  var sh   = ss.getSheetByName('Students');
  var data = sh.getDataRange().getValues();
  var h    = data[0];
  var colAdm    = h.indexOf('AdmissionNo');
  var colStatus = h.indexOf('Status');
  for (var i = 1; i < data.length; i++) {
    if (data[i][colAdm] === admissionNo) {
      sh.getRange(i + 1, colStatus + 1).setValue('Inactive');
      logAudit_(email, 'DEACTIVATE_STUDENT', admissionNo);
      invalidateAdminDashboardCache_();
      return { success: true };
    }
  }
  throw new Error('Student not found: ' + admissionNo);
}
/**
 * Legacy simple list (kept for backward compatibility — prefer
 * getStudentListFull for the Student List page, which returns
 * complete data for editing and is scoped to managed classes).
 */
function getStudentList(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  if (!canManageStudents_(staff)) throw new Error('Only homeroom teachers, assistant teachers, and administrators can view student lists.');
  if (!staff.isAdmin) {
    var managed = getMyManagedClasses_(email, staff);
    if (managed.indexOf(className) === -1) throw new Error('You can only view a class you manage.');
  }
  var students = getActiveStudentsInClass_(className);
  return { className: className, students: students };
}
// ════════════════════════════════════════════════════════════
//  EMAIL VALIDATION
// ════════════════════════════════════════════════════════════
/**
 * Validates parent emails for all students in a class (or all classes
 * if className is empty and the caller is admin).
 *
 * Checks:
 *   1. Format — must match user@domain.tld
 *   2. Domain — MX record must exist (via Google DNS-over-HTTPS)
 *
 * Returns { results: [ { admissionNo, name, email, status, reason } ] }
 *   status: 'valid' | 'invalid' | 'missing'
 *   reason: human-readable explanation when not valid
 */
function validateStudentEmails(className) {
  var email = Session.getActiveUser().getEmail();
  var staff = lookupStaff_(email);
  if (!staff || !staff.active) throw new Error('Active staff account required.');
  if (!canManageStudents_(staff)) throw new Error('Only homeroom teachers, assistant teachers, and administrators can validate emails.');
  // Gather students
  var students;
  if (!className || className === '') {
    if (!staff.isAdmin) throw new Error('Only administrators can validate emails across all classes.');
    // All active students
    var sh = getTab_(TAB.STUDENTS);
    var data = sh.getDataRange().getValues();
    var C = COL.STUDENTS;
    students = [];
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][C.STATUS]).trim() !== 'Inactive') {
        students.push({
          admissionNo:  String(data[i][C.ADMISSION_NO]).trim(),
          firstName:    String(data[i][C.FIRST_NAME]).trim(),
          lastName:     String(data[i][C.LAST_NAME]).trim(),
          parentEmail:  String(data[i][C.PARENT_EMAIL]).trim(),
          currentClass: String(data[i][C.CURRENT_CLASS]).trim()
        });
      }
    }
  } else {
    if (!staff.isAdmin) {
      var managed = getMyManagedClasses_(email, staff);
      if (managed.indexOf(className) === -1) throw new Error('You can only validate emails for a class you manage.');
    }
    students = getActiveStudentsInClass_(className);
  }
  // Regex for basic email format
  var emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  // Collect unique domains to check (avoid duplicate DNS lookups)
  var domainMap = {};  // domain → true/false/null (null = not yet checked)
  var results = [];
  for (var j = 0; j < students.length; j++) {
    var s = students[j];
    var pe = (s.parentEmail || '').trim();
    if (!pe) {
      results.push({
        admissionNo: s.admissionNo,
        name: s.firstName + ' ' + s.lastName,
        email: '',
        currentClass: s.currentClass,
        status: 'missing',
        reason: 'No parent email on file'
      });
      continue;
    }
    if (!emailRegex.test(pe)) {
      results.push({
        admissionNo: s.admissionNo,
        name: s.firstName + ' ' + s.lastName,
        email: pe,
        currentClass: s.currentClass,
        status: 'invalid',
        reason: 'Invalid email format'
      });
      continue;
    }
    // Extract domain for MX check
    var domain = pe.split('@')[1].toLowerCase();
    if (domainMap[domain] === undefined) {
      domainMap[domain] = null; // mark for checking
    }
    results.push({
      admissionNo: s.admissionNo,
      name: s.firstName + ' ' + s.lastName,
      email: pe,
      currentClass: s.currentClass,
      domain: domain,
      status: 'pending', // will be resolved after DNS checks
      reason: ''
    });
  }
  // Batch DNS MX lookups for unique domains
  var domains = Object.keys(domainMap);
  for (var d = 0; d < domains.length; d++) {
    domainMap[domains[d]] = checkDomainMX_(domains[d]);
  }
  // Resolve pending results
  for (var k = 0; k < results.length; k++) {
    if (results[k].status === 'pending') {
      var domainResult = domainMap[results[k].domain];
      if (domainResult === true) {
        results[k].status = 'valid';
        results[k].reason = '';
      } else {
        results[k].status = 'invalid';
        results[k].reason = 'Domain "' + results[k].domain + '" has no mail server (MX record)';
      }
      delete results[k].domain; // clean up internal field
    }
  }
  // Sort: invalid first, then missing, then valid
  var statusOrder = { invalid: 0, missing: 1, valid: 2 };
  results.sort(function(a, b) {
    var cmp = (statusOrder[a.status] || 0) - (statusOrder[b.status] || 0);
    if (cmp !== 0) return cmp;
    return a.name.localeCompare(b.name);
  });
  var invalidCount = 0, missingCount = 0;
  for (var m = 0; m < results.length; m++) {
    if (results[m].status === 'invalid') invalidCount++;
    if (results[m].status === 'missing') missingCount++;
  }
  logAudit_(email, 'VALIDATE_EMAILS', 'Class: ' + (className || 'ALL') + ' — ' + invalidCount + ' invalid, ' + missingCount + ' missing, ' + (results.length - invalidCount - missingCount) + ' valid');
  return {
    totalChecked: results.length,
    invalidCount: invalidCount,
    missingCount: missingCount,
    validCount: results.length - invalidCount - missingCount,
    results: results
  };
}
/**
 * Checks whether a domain has an MX record using Google DNS-over-HTTPS.
 * Falls back to checking for an A record if MX fails.
 * Returns true if the domain can receive email, false otherwise.
 */
function checkDomainMX_(domain) {
  try {
    var url = 'https://dns.google/resolve?name=' + encodeURIComponent(domain) + '&type=MX';
    var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (response.getResponseCode() !== 200) return false;
    var json = JSON.parse(response.getContentText());
    // Status 0 = NOERROR (success), Answer present = has MX records
    if (json.Status === 0 && json.Answer && json.Answer.length > 0) {
      return true;
    }
    // No MX record — try A record as fallback (some domains receive
    // mail on their A record without an explicit MX)
    var urlA = 'https://dns.google/resolve?name=' + encodeURIComponent(domain) + '&type=A';
    var respA = UrlFetchApp.fetch(urlA, { muteHttpExceptions: true });
    if (respA.getResponseCode() !== 200) return false;
    var jsonA = JSON.parse(respA.getContentText());
    return (jsonA.Status === 0 && jsonA.Answer && jsonA.Answer.length > 0);
  } catch (e) {
    // Network error — give the benefit of the doubt
    Logger.log('DNS check failed for ' + domain + ': ' + e.message);
    return true;
  }
}
