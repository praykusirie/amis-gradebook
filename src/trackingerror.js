function DEBUG_checkMyStaffRecord() {
  var email = 'prayjonas@arushameru.sc.tz';

  var ss = getBackendSheet_();
  var sh = ss.getSheetByName('Staff');
  var data = sh.getDataRange().getValues();
  var headers = data[0];
  Logger.log('Staff sheet headers: ' + JSON.stringify(headers));

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).toLowerCase() === email.toLowerCase()) {
      Logger.log('Raw row ' + i + ': ' + JSON.stringify(data[i]));
    }
  }

  var record = lookupStaff_(email);
  Logger.log('lookupStaff_() returned: ' + JSON.stringify(record));
}