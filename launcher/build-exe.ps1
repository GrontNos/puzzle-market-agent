$ErrorActionPreference = "Stop"

$cscPath = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $cscPath)) {
  throw "Khong tim thay C# compiler tai $cscPath"
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $scriptDir
$sourceFile = Join-Path $scriptDir "PuzzleMarketAgent.cs"
$iconFile = Join-Path $scriptDir "app.ico"
$outExe = Join-Path $projectRoot "PuzzleMarketAgent.exe"

$cscArgs = @(
  "/nologo",
  "/target:winexe",
  "/optimize+",
  "/utf8output",
  "/r:System.Windows.Forms.dll",
  "/r:System.Drawing.dll"
)

if (Test-Path $iconFile) {
  $cscArgs += "/win32icon:$iconFile"
}

$cscArgs += "/out:$outExe"
$cscArgs += "$sourceFile"

Write-Host "[build:exe] Compiling $sourceFile -> $outExe ..."
& $cscPath @cscArgs

if ($LASTEXITCODE -ne 0) {
  throw "Bien dich that bai voi exit code $LASTEXITCODE"
}

$info = Get-Item $outExe
Write-Host "[build:exe] Thanh cong! File: $($info.FullName) ($([Math]::Round($info.Length / 1KB, 1)) KB)"
