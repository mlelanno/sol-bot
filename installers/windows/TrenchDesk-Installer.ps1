$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Resolve-Path (Join-Path $ScriptDir "..\..")
Set-Location $RepoRoot

Write-Host ""
Write-Host "[1/5] Verification de Node.js 22+..." -ForegroundColor Cyan

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$needsNode = $true
if ($nodeCmd) {
  $nodeVerRaw = (& node -v).Trim()
  $major = [int]($nodeVerRaw.TrimStart('v').Split('.')[0])
  if ($major -ge 20) {
    $needsNode = $false
    Write-Host "  Node.js detecte : $nodeVerRaw" -ForegroundColor Green
  }
}

if ($needsNode) {
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if (-not $winget) {
    throw "Node.js 22+ est requis. Telechargez-le sur https://nodejs.org/ puis relancez Install-TrenchDesk.bat."
  }
  Write-Host "  Installation de Node.js LTS via winget..." -ForegroundColor Yellow
  & winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
}

Write-Host "[2/5] Installation des dependances et compilation frontend..." -ForegroundColor Cyan
if (Test-Path (Join-Path $RepoRoot "package-lock.json")) { & npm ci } else { & npm install }
if ($LASTEXITCODE -ne 0) { throw "Echec npm install." }

& npm run build
if ($LASTEXITCODE -ne 0) { throw "Echec npm run build." }

Write-Host "[3/5] Installation du wrapper Desktop Electron..." -ForegroundColor Cyan
Set-Location (Join-Path $RepoRoot "desktop")
& npm install
if ($LASTEXITCODE -ne 0) { throw "Echec npm install (desktop)." }

Write-Host "[4/5] Creation de l'installateur Windows (NSIS Setup .exe)..." -ForegroundColor Cyan
& npm run dist:win
if ($LASTEXITCODE -ne 0) { throw "Echec electron-builder." }

$SetupExe = Get-ChildItem (Join-Path $RepoRoot "desktop\dist-electron\TrenchDesk-Setup-*.exe") | Select-Object -First 1
if ($SetupExe) {
  Write-Host "[5/5] Lancement de l'installateur Windows : $($SetupExe.Name)..." -ForegroundColor Green
  Start-Process -FilePath $SetupExe.FullName
} else {
  Write-Host "[5/5] Lancement direct de l'application Desktop..." -ForegroundColor Cyan
  & npm run dev
}
