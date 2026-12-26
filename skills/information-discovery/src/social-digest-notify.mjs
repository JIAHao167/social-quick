import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {readFileSync,writeFileSync,lstatSync} from 'node:fs';

const safeText=(s,n)=>String(s||'').normalize('NFKC').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n).toWellFormed();

// The PowerShell source is fixed. No title, URL, content, or filename is
// interpolated into it. The system tray icon belongs only to this process.
const balloon=String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
$inputData=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$script:sent=$false
$script:closed=$false
$icon=New-Object System.Windows.Forms.NotifyIcon
try {
  $icon.Icon=[System.Drawing.SystemIcons]::Information
  $icon.Text='Information Discovery'
  $icon.BalloonTipTitle=$inputData.title
  $icon.BalloonTipText=$inputData.body
  $icon.BalloonTipIcon=[System.Windows.Forms.ToolTipIcon]::Info
  $icon.add_BalloonTipShown({$script:sent=$true})
  $icon.add_BalloonTipClosed({$script:closed=$true})
  $icon.Visible=$true
  $icon.ShowBalloonTip(9000)
  $timer=[Diagnostics.Stopwatch]::StartNew()
  while (!$script:closed -and $timer.ElapsedMilliseconds -lt 12000) {
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 80
  }
  if($script:sent){[Console]::WriteLine('shown')}else{[Console]::WriteLine('submitted')}
} finally {
  $icon.Visible=$false
  $icon.Dispose()
}
`;
export function windowsBalloon(payload) {
  if(process.platform!=='win32') return 'unsupported';
  const pwsh=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const r=spawnSync(pwsh,['-NoProfile','-NonInteractive','-STA','-Command',balloon],
    {shell:false,windowsHide:true,timeout:20000,input:JSON.stringify(payload),encoding:'utf8'});
  const signal=r.stdout?.trim();
  return !r.error && r.status===0 && ['shown','submitted'].includes(signal)?signal:'unconfirmed';
}

export function notifyDigest(directory,receipt,send=windowsBalloon) {
  if(!receipt || !/^[a-f0-9-]{36}$/.test(receipt.run) || !['ok','partial'].includes(receipt.state) ||
      !receipt.report?.picks?.length || !lstatSync(directory).isDirectory()) throw Error('nothing_to_deliver');
  const {run,report}=receipt;
  const prefix=join(directory,'desktop-'+run);
  const stamp=()=>new Date().toISOString();
  // If the process dies after calling the OS, do not automatically repeat.
  try {writeFileSync(prefix+'.requested',stamp(),{flag:'wx',mode:0o600});}
  catch(e) {
    if(e.code!=='EEXIST') throw e;
    let status='unconfirmed';
    try {const rec=JSON.parse(readFileSync(prefix+'.json','utf8'));if(rec.run===run)status=rec.status;} catch {}
    return {run,status,duplicateSuppressed:true};
  }
  const title='Information Discovery · '+report.picks.length+' 条推荐';
  const first=report.picks[0];
  const body=safeText(report.title,30)+'\n'+safeText(first.summary || first.title,78);
  let status='unconfirmed';
  try {status=send({title,body});} catch {}
  if(!['shown','submitted','unsupported'].includes(status)) status='unconfirmed';
  const result={run,channel:'windows_tray',status,at:stamp(),readConfirmed:false};
  writeFileSync(prefix+'.json',JSON.stringify(result),{flag:'wx',mode:0o600});
  return result;
}
