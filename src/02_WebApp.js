/**
 * ============================================================
 * WEB APP ENTRY POINT — Flag-based permissions
 * ============================================================
 */

function doGet(e) {
  var page = (e && e.parameter && e.parameter.page) ? e.parameter.page : 'home';
  var email = Session.getActiveUser().getEmail();

  if (!email) return buildDenied_('Sign in required', 'Please sign in with your school Google account.');
  if (!email.endsWith('@arushameru.sc.tz')) return buildDenied_('Access denied', 'Only @arushameru.sc.tz accounts can access this system. You are signed in as ' + email + '.');

  var staff = lookupStaff_(email);
  if (!staff)        return buildDenied_('Account not found', 'Your account (' + email + ') is not registered. Contact the administrator.');
  if (!staff.active) return buildDenied_('Account inactive', 'Your account has been deactivated. Contact the administrator.');

  var shellData = buildShellData_(staff, page);

  try {
    switch(page) {

      case 'home':
        return buildPage_('page_dashboard', { shellData: shellData });

      case 'students':
        if (!canManageStudents_(staff)) return buildDenied_('Access denied', 'Homeroom teachers, assistant teachers, and administrators only.');
        var studentClasses = getMyManagedClasses_(email, staff);
        return buildPage_('page_students', { shellData: shellData, classes: studentClasses });

      case 'grade_numeric':
        return buildPage_('page_grade_numeric', { shellData: shellData });

      case 'grade_cpa':
        return buildPage_('page_grade_cpa', { shellData: shellData });

      case 'grade_skill':
        return buildPage_('page_grade_skill', { shellData: shellData });

      case 'results':
        var resultClasses = getResultsClasses();
        return buildPage_('page_results', { shellData: shellData, resultClasses: resultClasses });

      case 'generate_reports':
        if (!canManageStudents_(staff)) return buildDenied_('Access denied', 'Homeroom teachers, assistant teachers, and administrators only.');
        var reportClasses = getReportCardClassesForCurrentUser();
        return buildPage_('page_generate_reports', { shellData: shellData, classes: reportClasses });

      case 'review_reports':
        if (!staff.isAdmin) return buildDenied_('Access denied', 'Administrators only.');
        return buildPage_('page_review_reports', { shellData: shellData });

      case 'staff':
        if (!staff.isAdmin) return buildDenied_('Access denied', 'Administrators only.');
        var academicSubjects = getSubjectsForTrack_('Numeric','Academic').map(function(n) {
          return { name: n, type: 'Academic' };
        });
        var cpaSubjects = getSubjectsForTrack_('Numeric','CPA').map(function(n) {
          return { name: n, type: 'CPA' };
        });
        var allSubjects = academicSubjects.concat(cpaSubjects);

        // getAllClasses() populates the class cache; isAssistantEligibleClass_
        // is then safe to call per-class without re-triggering the build.
        var classesWithTrack = getAllClasses().map(function(c) {
          return {
            className:         c.className,
            track:             c.track,
            homeroomTeacher:   c.homeroomTeacher,
            homeroomEmail:     c.homeroomEmail,
            active:            c.active,
            assistantEligible: isAssistantEligibleClass_(c.className)
          };
        });

        return buildPage_('page_staff', { shellData: shellData, subjects: allSubjects, classesWithTrack: classesWithTrack });

      case 'settings':
        if (!staff.isAdmin) return buildDenied_('Access denied', 'Administrators only.');
        return buildPage_('page_settings', { shellData: shellData, currentTerm: getCurrentTerm_(), currentYear: getCurrentAcademicYear_() });

      default:
        return buildPage_('page_dashboard', { shellData: shellData });
    }
  } catch(err) {
    logAudit_(email, 'PAGE_ERROR', page + ': ' + err.message);
    return buildDenied_('Something went wrong', err.message + ' — Please contact the administrator.');
  }
}

// ── TEMPLATE BUILDER ────────────────────────────────────────
function buildPage_(templateName, data) {
  var tmpl = HtmlService.createTemplateFromFile(templateName);
  Object.keys(data).forEach(function(k) { tmpl[k] = data[k]; });
  tmpl.baseUrl = ScriptApp.getService().getUrl();
  return tmpl.evaluate()
    .setTitle('AMIS Gradebook')
    .addMetaTag('viewport','width=device-width,initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function buildDenied_(heading, message) {
  var tmpl = HtmlService.createTemplateFromFile('page_denied');
  tmpl.heading = heading;
  tmpl.message = message;
  tmpl.baseUrl = ScriptApp.getService().getUrl();
  return tmpl.evaluate()
    .setTitle('Access Denied — AMIS Gradebook')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ── INCLUDE HELPERS ─────────────────────────────────────────
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function includeWithData(filename, data) {
  var tmpl = HtmlService.createTemplateFromFile(filename);
  tmpl.shellData = data;
  tmpl.baseUrl   = ScriptApp.getService().getUrl();
  if (data.staffRecord && data.staffRecord.homeroomClass) {
    var ci = lookupClass_(data.staffRecord.homeroomClass);
    tmpl.shellData.classTrack = ci ? ci.track : '';
  } else {
    tmpl.shellData.classTrack = '';
  }
  return tmpl.evaluate().getContent();
}

// ── SHELL DATA BUILDER ───────────────────────────────────────
function buildShellData_(staff, activePage) {
  var parts    = (staff.fullName || '').split(' ').filter(Boolean);
  var initials = parts.length >= 2
    ? (parts[0][0] + parts[parts.length-1][0]).toUpperCase()
    : (parts[0] ? parts[0].substring(0,2).toUpperCase() : '??');

  var avatarColor = staff.isAdmin ? 'red' : staff.isHomeroom ? 'green' : staff.isCPA ? 'amber' : 'blue';

  var titles = {
    home:'Dashboard', students:'Students',
    grade_numeric:'Grade Entry', grade_cpa:'CPA Grades', grade_skill:'Skill Ratings',
    results:'Results', generate_reports:'Generate Reports', review_reports:'Review & Send',
    staff:'Staff & Access', settings:'Settings'
  };

  return {
    staffRecord:  staff,
    activePage:   activePage,
    initials:     initials,
    avatarColor:  avatarColor,
    roleLabel:    computeRoleLabel_(staff),
    canManageStudents: canManageStudents_(staff),
    canAccessCpa: hasAnyCpaAssignment_(staff.email, staff),
    canAccessSkillEntry: hasAnySkillManagedClass_(staff.email, staff),
    pageTitle:    titles[activePage] || 'AMIS Gradebook',
    pageSubtitle: '',
    baseUrl:      ScriptApp.getService().getUrl()
  };
}

// ── ROLE HELPERS ─────────────────────────────────────────────
function canManageStudents_(staff) {
  return staff.isAdmin || staff.isHomeroom || hasAnyManagedClass_(staff.email, staff);
}

// ── PUBLIC API ───────────────────────────────────────────────
function getCurrentTerm() { return getCurrentTerm_(); }