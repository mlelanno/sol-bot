$ErrorActionPreference = "SilentlyContinue"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Resolve-Path (Join-Path $ScriptDir "..\..")
Set-Location $RepoRoot

$HealthUrl = "http://127.0.0.1:3000/health"

function Get-ServerHealth {
  try {
    return Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
  } catch {
    return $null
  }
}

$health = Get-ServerHealth
if (-not $health) {
  $LogPath = Join-Path $ScriptDir "trenchdesk-server.log"
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "cmd.exe"
  $psi.Arguments = "/c set NODE_ENV=production&& npx --no-install tsx server.ts > `"$LogPath`" 2>&1"
  $psi.WorkingDirectory = $RepoRoot.Path
  $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
  $psi.CreateNoWindow = $true
  [System.Diagnostics.Process]::Start($psi) | Out-Null

  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 600
    $health = Get-ServerHealth
    if ($health) { break }
  }
}

$TargetUrl = "http://127.0.0.1:3000/?setup=1"
if ($health -and $health.setupConfigured -eq $true) {
  $TargetUrl = "http://127.0.0.1:3000/"
}

$BrowserCandidates = @(
  "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
)

$AppBrowser = $BrowserCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($AppBrowser) {
  Start-Process -FilePath $AppBrowser -ArgumentList "--app=$TargetUrl", "--window-size=1420,900"
} else {
  Start-Process $TargetUrl
}
