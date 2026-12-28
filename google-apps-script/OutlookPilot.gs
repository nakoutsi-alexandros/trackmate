// Optional clock for the Outlook pilot. Do not copy real data into Apps Script.
// Install ONLY after the manual pilot passes and the company approves the scheduler.
// Set Script Properties OUTLOOK_PILOT_RUN_URL and OUTLOOK_PILOT_SYNC_SECRET directly.
function outlookPilotPoll() {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000)) return;
  try {
    const props=PropertiesService.getScriptProperties();
    const url=props.getProperty('OUTLOOK_PILOT_RUN_URL');
    const secret=props.getProperty('OUTLOOK_PILOT_SYNC_SECRET');
    if(!/^https:\/\/[a-z0-9.-]+\.vercel\.app\/api\/outlook-pilot\/run$/i.test(url||'') || !secret || secret.length<32) throw new Error('Outlook pilot settings missing');
    const response=UrlFetchApp.fetch(url,{method:'post',headers:{'x-outlook-pilot-secret':secret},followRedirects:false,muteHttpExceptions:true});
    if(response.getResponseCode()!==200) throw new Error('Outlook pilot: HTTP '+response.getResponseCode());
  }finally{lock.releaseLock();}
}
function installOutlookPilotPoll() {
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='outlookPilotPoll')) ScriptApp.newTrigger('outlookPilotPoll').timeBased().everyMinutes(5).create();
}
function stopOutlookPilotPoll() {
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='outlookPilotPoll').forEach(t=>ScriptApp.deleteTrigger(t));
}
