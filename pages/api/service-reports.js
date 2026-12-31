import { getUserFromRequest } from '../../lib/auth';
import { createSnapshot, validReportId, reportMode } from '../../lib/serviceReportsCore.mjs';
import { listReports, getReport, saveReport } from '../../lib/serviceReportsStorage';

export const config={api:{bodyParser:{sizeLimit:'150kb'}}};
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  const user=getUserFromRequest(req);
  if(!user)return res.status(401).json({error:'Απαιτείται σύνδεση.'});
  // Visit records include customer signatures: restrict to staff with modification privileges.
  if(user.role!=='admin'&&user.role!=='editor')return res.status(403).json({error:'Δεν έχεις πρόσβαση στα δελτία.'});
  const settings=reportMode();
  if(settings.mode==='disabled')return res.status(404).json({error:'Τα δελτία δεν έχουν ενεργοποιηθεί.'});
  if(settings.mode==='unavailable')return res.status(503).json({error:'Δεν έχει ρυθμιστεί ασφαλής χώρος αποθήκευσης.'});
  if(req.method==='GET'){
    if(settings.mode==='demo')return res.status(200).json({mode:'demo',reports:[]});
    try{
      if(req.query.id!==undefined){
        if(!validReportId(req.query.id))return res.status(400).json({error:'Μη έγκυρο δελτίο.'});
        const report=await getReport(settings.id,req.query.id);
        return report?res.status(200).json({report}):res.status(404).json({error:'Το δελτίο δεν βρέθηκε.'});
      }
      return res.status(200).json({mode:settings.mode,reports:await listReports(settings.id)});
    }catch{return res.status(503).json({error:'Δεν φορτώθηκαν τα δελτία. Δοκίμασε ξανά.'});}
  }
  if(req.method==='POST'){
    if(!['stored','test'].includes(settings.mode))return res.status(409).json({error:'Η προεπισκόπηση δεν αποθηκεύει πραγματικά δελτία.'});
    // Same-origin JSON request only.
    if(!String(req.headers['content-type']||'').startsWith('application/json')||req.headers['sec-fetch-site']==='cross-site')return res.status(403).json({error:'Μη επιτρεπόμενο αίτημα.'});
    let report;
    try{report=createSnapshot(req.body,user);}catch(e){return res.status(400).json({error:e.message});}
    try{return res.status(200).json({report:await saveReport(settings.id,report)});}
    catch(e){return res.status(e.status===409?409:503).json({error:e.status===409?e.message:'Δεν επιβεβαιώθηκε η αποθήκευση. Ξαναπάτησε αποθήκευση χωρίς να αλλάξεις το δελτίο.'});}
  }
  res.setHeader('Allow','GET, POST');
  return res.status(405).json({error:'Δεν επιτρέπεται αλλαγή υπογεγραμμένου δελτίου.'});
}
