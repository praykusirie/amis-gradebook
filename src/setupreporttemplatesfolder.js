/**
 * ============================================================
 * ONE-TIME SETUP — Dedicated Report Templates & Output folder
 * ============================================================
 * Splits report-card infrastructure OUT of the SCHOOL MANAGEMENT
 * folder into its own subfolder, so sharing it with staff (so
 * they can generate report cards) never exposes the backend
 * spreadsheet — the spreadsheet stays in SCHOOL MANAGEMENT,
 * individually shared via addEditor() only, never via folder
 * cascade.
 *
 * This creates the new folder, moves the four existing templates
 * into it, and stores its ID as a Script Property (REPORT_FOLDER_ID)
 * — no manual copy-paste step needed, matching how BACKEND_SHEET_ID
 * already works in this project.
 *
 * Run ONCE. Safe to re-run — it detects if already set up.
 * ============================================================
 */
function setupReportTemplatesFolder() {
  var admin = requireAdmin_();

  var existingId = PropertiesService.getScriptProperties().getProperty('REPORT_FOLDER_ID');
  if (existingId) {
    Logger.log('Already set up. REPORT_FOLDER_ID = ' + existingId);
    Logger.log('Delete that script property first if you genuinely want to redo this.');
    return;
  }

  var schoolFolder = DriveApp.getFolderById(SCHOOL_FOLDER_ID);
  var newFolder = schoolFolder.createFolder('Report Card Templates & Output');
  PropertiesService.getScriptProperties().setProperty('REPORT_FOLDER_ID', newFolder.getId());

  var templateIds = [
    REPORT_TEMPLATE_YEAR1_2,
    REPORT_TEMPLATE_YEAR3_6,
    REPORT_TEMPLATE_NURSERY,
    REPORT_TEMPLATE_JUNIOR_SENIOR
  ];

  var moved = 0;
  templateIds.forEach(function(id) {
    try {
      var file = DriveApp.getFileById(id);
      newFolder.addFile(file);
      schoolFolder.removeFile(file);
      moved++;
    } catch (e) {
      Logger.log('Could not move template ' + id + ': ' + e.message);
    }
  });

  logAudit_(admin.email, 'SETUP_REPORT_FOLDER',
    'Created "' + newFolder.getName() + '" (' + newFolder.getId() + '), moved ' + moved + '/' + templateIds.length + ' templates');

  Logger.log('Created folder: ' + newFolder.getName());
  Logger.log('Folder ID (stored automatically): ' + newFolder.getId());
  Logger.log('Moved ' + moved + ' of ' + templateIds.length + ' templates into it.');
  Logger.log('');
  Logger.log('The backend spreadsheet was NOT touched — it stays in SCHOOL MANAGEMENT,');
  Logger.log('shared only individually per staff member, as before.');
  Logger.log('');
  Logger.log('Next: run fixUpAllStaffFolderAccess() to share this new folder with existing staff.');
}