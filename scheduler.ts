// ============================================================================
//  Sunstone Counseling Scheduler
//  Maps students -> region panelist, checks calendars, books a 30-min call,
//  or emails the student to re-pick. Runs on a timer (see run.sh / cron).
//  Auth is held by the Composio CLI login -- there are NO secrets in this file.
// ============================================================================

// ----------------------------- CONFIG (edit me) -----------------------------
const STUDENTS = "PUT_STUDENT_SHEET_ID_HERE";   // Google Sheet ID of the student dump
const PANEL    = "PUT_PANEL_SHEET_ID_HERE";      // Google Sheet ID of the panel list
const CONSTANT = "ashwini.mishra@sunstone.in";   // always in every meeting (organizer + free/busy reader)
const TZ = "Asia/Kolkata";
const SESSION_MIN = 30;                          // length of each call

// Working hours (HARD limit). Mon-Fri 11:00-19:00 ; Sat 12:00-17:00 ; Sun closed.
const HOURS: Record<string,[number,number]|null> = {
  Mon:[11*60,19*60], Tue:[11*60,19*60], Wed:[11*60,19*60], Thu:[11*60,19*60], Fri:[11*60,19*60],
  Sat:[12*60,17*60], Sun:null,
};

// DRY run unless LIVE=1 is set in the environment (run.sh sets it for real runs).
let DRY = true;
try { if ((globalThis as any).process?.env?.LIVE === "1") DRY = false; } catch {}

// Student sheet column indexes (0-based). Adjust if the sheet layout changes.
const COL = { name:2, region:3, email:4, s1d:6, s1t:7, s2d:8, s2t:9, status:10 };
const STATUS_COL_LETTER = "K"; // must match COL.status

// ----------------------------- helpers --------------------------------------
const iso = (d:string,t:string)=> `${d}T${t.length===5?t:t.padStart(5,"0")}:00`;
const addMin = (s:string,n:number)=>{ const [d,tm]=s.split("T"); let [h,mi]=tm.split(":").map(Number); mi+=n; h+=Math.floor(mi/60); mi%=60; return `${d}T${String(h).padStart(2,"0")}:${String(mi).padStart(2,"0")}:00`; };
const overlap = (aS:string,aE:string,bS:string,bE:string)=> aS<bE && bS<aE;
const minutes = (hhmm:string)=>{ const [h,m]=hhmm.split(":").map(Number); return h*60+m; };
const dow = (d:string)=> new Date(`${d}T12:00:00+05:30`).toLocaleString("en-US",{timeZone:TZ,weekday:"short"});
const withinHours = (start:string,end:string)=>{
  const win = HOURS[dow(start.slice(0,10))];
  if (!win) return false;
  return minutes(start.slice(11,16)) >= win[0] && minutes(end.slice(11,16)) <= win[1];
};
const nowIST = new Date().toLocaleString("sv-SE",{timeZone:TZ}).replace(" ","T");

// ----------------------------- 1. region -> panelist ------------------------
const pan:any = await execute("GOOGLESHEETS_BATCH_GET", { spreadsheet_id:PANEL, ranges:["Sheet1!A2:C200"] });
const byRegion: Record<string,{name:string,email:string}> = {};
for (const row of (pan.data.valueRanges[0].values||[])) {
  const name=(row[0]||"").trim(), reg=(row[1]||"").trim(), email=(row[2]||"").trim();
  if (reg && email && !byRegion[reg]) byRegion[reg] = {name,email};   // first panelist per region
}

// ----------------------------- 2. process students --------------------------
const stu:any = await execute("GOOGLESHEETS_BATCH_GET", { spreadsheet_id:STUDENTS, ranges:["Sheet1"] });
const rows = stu.data.valueRanges[0].values || [];
const results:any[] = [];

for (let i=1;i<rows.length;i++){
  const r=rows[i];
  const name=(r[COL.name]||"").trim(), region=(r[COL.region]||"").trim(), email=(r[COL.email]||"").trim();
  const s1d=(r[COL.s1d]||"").trim(), s1t=(r[COL.s1t]||"").trim(), s2d=(r[COL.s2d]||"").trim(), s2t=(r[COL.s2t]||"").trim();
  const status=(r[COL.status]||"").trim();
  const rowNum=i+1;

  if (!name || !email) { results.push({row:rowNum,name,result:"skipped (no name/email)"}); continue; }
  if (["done","reslot requested"].includes(status.toLowerCase())) { results.push({row:rowNum,name,result:`skipped (${status})`}); continue; }

  const panelist = byRegion[region];
  if (!panelist) { results.push({row:rowNum,name,region,result:`NO panelist for region '${region}'`}); continue; }
  const cals = Array.from(new Set([CONSTANT, panelist.email]));

  // each declared 1-hour slot -> two bookable halves (:00 and :30)
  const declared = [[s1d,s1t],[s2d,s2t]].filter(x=>x[0]&&x[1]);
  const windows:{start:string,end:string,label:string}[] = [];
  for (const [d,t] of declared){
    const base = iso(d,t);
    for (const half of [0, SESSION_MIN]){
      const start = addMin(base,half);
      windows.push({ start, end:addMin(start,SESSION_MIN), label:`${d} ${start.slice(11,16)}` });
    }
  }

  let booked=null;
  for (const w of windows){
    if (w.start <= nowIST) continue;             // past-slot guard
    if (!withinHours(w.start, w.end)) continue;  // hard working-hours limit
    const fb:any = await execute("GOOGLECALENDAR_FIND_FREE_SLOTS",{items:cals,time_min:w.start,time_max:w.end,timezone:TZ});
    const cd=fb?.data?.calendars||{};
    let busy=false;
    for (const c of cals) for (const b of (cd[c]?.busy)||[]) if(overlap(w.start,w.end,b.start.slice(0,19),b.end.slice(0,19))){busy=true;break;}
    if (busy) continue;
    if (DRY){ booked={window:w.label}; break; }
    const ev:any = await execute("GOOGLECALENDAR_CREATE_EVENT",{
      summary:`Counseling - ${name}`, start_datetime:w.start, end_datetime:w.end, timezone:TZ,
      attendees: Array.from(new Set([email, CONSTANT, panelist.email])),
      send_updates:"all", description:`Counseling (Region: ${region}, Panelist: ${panelist.name})`,
    });
    await execute("GOOGLESHEETS_VALUES_UPDATE",{spreadsheet_id:STUDENTS,range:`Sheet1!${STATUS_COL_LETTER}${rowNum}`,value_input_option:"RAW",values:[["Done"]]});
    booked={window:w.label,id:ev?.data?.id};
    break;
  }

  if (!booked){
    if (!DRY){
      await execute("GMAIL_SEND_EMAIL",{recipient_email:email,subject:"Please choose a new counseling slot",is_html:true,
        body:`<p>Hi ${name},</p><p>None of your selected slots are available with our counselor. Please update your preferred 1-hour slots in the sheet and we will confirm automatically.</p><p>Thanks,<br/>Sunstone Counseling Team</p>`});
      await execute("GOOGLESHEETS_VALUES_UPDATE",{spreadsheet_id:STUDENTS,range:`Sheet1!${STATUS_COL_LETTER}${rowNum}`,value_input_option:"RAW",values:[["Reslot requested"]]});
    }
    results.push({row:rowNum,name,region,panelist:panelist.name,result:DRY?"would EMAIL (no free slot in hours)":"emailed student, marked Reslot requested"});
  } else {
    results.push({row:rowNum,name,region,panelist:panelist.name,result:`${DRY?"would BOOK":"BOOKED"} @ ${booked.window} with ${panelist.name}`});
  }
}
console.log(JSON.stringify({DRY,nowIST,results},null,2));
