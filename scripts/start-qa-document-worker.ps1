param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $Directory).Path
$repo = (Resolve-Path "$PSScriptRoot/..").Path
$clam = Join-Path $root 'clamav-1.5.5.win.x64'
$env:NODE_USE_SYSTEM_CA = '1'
if (!(Test-Path -LiteralPath "$root/worker.pem")) { throw 'Provision QA signing key outside Git first' }
if (!(Test-Path -LiteralPath "$root/qpdf-12.4.3-mingw64/bin/qpdf.exe")) { throw 'Install the QA qpdf binary first' }
if (Test-Path "$root/worker.pid") {
  $old = Get-Process -Id ([int](Get-Content "$root/worker.pid")) -ErrorAction SilentlyContinue
  if ($old -and $old.Name -eq 'node') { throw 'Worker already running' }
}
if (!(Test-Path "$clam/database/daily.cvd") -or (Get-Item "$clam/database/daily.cvd").LastWriteTime -lt (Get-Date).AddHours(-20)) {
  & "$clam/freshclam.exe" "--config-file=$clam/freshclam.conf"
  if($LASTEXITCODE){ throw 'Definition update failed' }
}
if (!(Get-NetTCPConnection -State Listen -LocalPort 33310 -ErrorAction SilentlyContinue)) {
  $daemon=Start-Process -FilePath "$clam/clamd.exe" -WorkingDirectory $clam -WindowStyle Hidden -ArgumentList ('--config-file="'+$clam+'\clamd.conf"') -PassThru -RedirectStandardError "$root/clamd.err" -RedirectStandardOutput "$root/clamd.log"
  $daemon.Id | Set-Content "$root/clamd.pid"
}
$worker=Start-Process -FilePath (Get-Command node.exe).Source -WorkingDirectory $repo -ArgumentList ('--import tsx scripts/qa-document-worker.ts "'+$root+'"') -WindowStyle Hidden -RedirectStandardError "$root/worker.err" -RedirectStandardOutput "$root/worker.log" -PassThru
$worker.Id | Set-Content "$root/worker.pid"
Write-Output "Started QA worker $($worker.Id). Verify worker.log for connectivity."
