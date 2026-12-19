<#
  Install the Windows release, check it starts, and optionally update it
  to a newer release the same way the app's own updater does (Squirrel's
  Update.exe --update with the release's RELEASES file and full nupkg).

  Used by .github/workflows/test-windows-install.yml. Expects release
  assets already downloaded:

    -InstallDir  folder holding GitHubDesktopCustomSetup-x64.exe to install
    -UpdateDir   (optional) folder holding RELEASES and *-x64-full.nupkg
                 to update to afterwards
    -OutDir      where screenshots and logs go
#>
param(
  [Parameter(Mandatory = $true)] [string] $InstallDir,
  [string] $UpdateDir = '',
  [Parameter(Mandatory = $true)] [string] $OutDir,
  [Parameter(Mandatory = $true)] [string] $IconPath
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$appId = 'GitHubDesktopCustom'
$root = Join-Path $env:LOCALAPPDATA $appId
$failures = New-Object System.Collections.Generic.List[string]
New-Item -ItemType Directory -Force $OutDir | Out-Null

function Fail([string] $message) {
  Write-Host "::error::$message"
  $failures.Add($message)
}

function Save-Screenshot([string] $name) {
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $bitmap.Save((Join-Path $OutDir "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bitmap.Dispose()
}

function Stop-App {
  Get-Process -Name $appId -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 3
}

function Get-InstalledVersions {
  if (-not (Test-Path $root)) { return @() }
  return @(Get-ChildItem $root -Directory -Filter 'app-*' | ForEach-Object { $_.Name })
}

function Show-InstallState([string] $label) {
  Write-Host "--- $label"
  Write-Host "Installed app folders: $((Get-InstalledVersions) -join ', ')"

  $key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$appId"
  if (Test-Path $key) {
    $entry = Get-ItemProperty $key
    Write-Host "Installed apps entry: $($entry.DisplayName) $($entry.DisplayVersion)"
    Write-Host "Installed apps icon: $($entry.DisplayIcon)"
    $icon = ($entry.DisplayIcon -split ',')[0].Trim('"')
    if ($icon -and (Test-Path $icon)) {
      $expected = (Get-FileHash $IconPath -Algorithm SHA256).Hash
      $actual = (Get-FileHash $icon -Algorithm SHA256).Hash
      if ($expected -eq $actual) {
        Write-Host 'Installed apps icon is this build''s icon.'
      } else {
        Fail "$label`: the Installed apps icon isn't this build's icon."
      }
    } else {
      Fail "$label`: the Installed apps icon file is missing."
    }
  } else {
    Fail "$label`: no Installed apps entry."
  }

  $shortcuts = @(Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter '*.lnk' |
    Where-Object { $_.Name -like '*GitHub Desktop Custom*' })
  if ($shortcuts.Count -eq 0) {
    Fail "$label`: no Start Menu shortcut."
  } else {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($s in $shortcuts) {
      $link = $shell.CreateShortcut($s.FullName)
      Write-Host "Start Menu shortcut: $($s.Name) -> $($link.TargetPath) $($link.Arguments)"
    }
  }
}

function Test-Launch([string] $label, [string] $expectedVersion) {
  Stop-App
  $launcher = Join-Path $root "$appId.exe"
  if (-not (Test-Path $launcher)) {
    Fail "$label`: $launcher doesn't exist."
    return
  }
  Write-Host "--- $label`: starting $launcher"
  Start-Process $launcher

  $window = $null
  for ($i = 0; $i -lt 60 -and $null -eq $window; $i++) {
    Start-Sleep -Seconds 2
    $window = Get-Process -Name $appId -ErrorAction SilentlyContinue |
      Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } |
      Select-Object -First 1
  }

  if ($null -eq $window) {
    Fail "$label`: the app didn't open a window within two minutes."
  } else {
    # Give it a moment to finish drawing before the screenshot.
    Start-Sleep -Seconds 8
    $path = $window.Path
    $version = (Get-Item $path).VersionInfo.ProductVersion
    Write-Host "Window: '$($window.MainWindowTitle)' from $path (version $version)"
    if ($expectedVersion -and ($path -notlike "*\app-$expectedVersion\*")) {
      Fail "$label`: expected version $expectedVersion to be running, but it was $path."
    }
    Save-Screenshot $label
    Start-Sleep -Seconds 5
    if (-not (Get-Process -Id $window.Id -ErrorAction SilentlyContinue)) {
      Fail "$label`: the app quit shortly after opening."
    }
  }
  Stop-App
}

function Get-PackageVersion([string] $dir) {
  # The setup and nupkg carry the version in their names, e.g.
  # GitHubDesktopCustom-4.0.2-beta1-custom1-b00039-x64-full.nupkg
  $nupkg = Get-ChildItem $dir -Filter '*-x64-full.nupkg' | Select-Object -First 1
  if ($null -eq $nupkg) { return '' }
  return ($nupkg.Name -replace "^$appId-", '' -replace '-x64-full\.nupkg$', '')
}

# --- Install -------------------------------------------------------------
$setup = Join-Path $InstallDir 'GitHubDesktopCustomSetup-x64.exe'
$installVersion = Get-PackageVersion $InstallDir
Write-Host "Installing $installVersion with $setup"
$process = Start-Process $setup -ArgumentList '--silent' -PassThru -Wait
Write-Host "Setup exited with $($process.ExitCode)"
if ($process.ExitCode -ne 0) { Fail "Setup exited with $($process.ExitCode)." }

# Squirrel starts the app once it's installed; let that finish (it also
# creates the shortcuts), then close it.
Start-Sleep -Seconds 20
Save-Screenshot 'after-install'
Stop-App
Show-InstallState 'install'
Test-Launch 'installed' $installVersion

# --- Update --------------------------------------------------------------
if ($UpdateDir) {
  $updateVersion = Get-PackageVersion $UpdateDir
  $releases = Get-Content (Join-Path $UpdateDir 'RELEASES') -Raw
  Write-Host "Updating to $updateVersion. RELEASES: $releases"

  # Like the app's updater: a feed folder holding RELEASES and the nupkg
  # under the name RELEASES gives it.
  $feed = Join-Path $env:RUNNER_TEMP 'update-feed'
  New-Item -ItemType Directory -Force $feed | Out-Null
  Copy-Item (Join-Path $UpdateDir 'RELEASES') $feed
  $listed = (($releases.Trim() -split '\s+')[1])
  $nupkg = Get-ChildItem $UpdateDir -Filter '*-x64-full.nupkg' | Select-Object -First 1
  Copy-Item $nupkg.FullName (Join-Path $feed $listed)

  $update = Start-Process (Join-Path $root 'Update.exe') -ArgumentList '--update', "`"$feed`"" -PassThru -Wait -NoNewWindow
  Write-Host "Update.exe --update exited with $($update.ExitCode)"
  if ($update.ExitCode -ne 0) { Fail "Update.exe --update exited with $($update.ExitCode)." }

  Show-InstallState 'update'
  if (-not ((Get-InstalledVersions) -contains "app-$updateVersion")) {
    Fail "The update didn't install app-$updateVersion."
  }
  Test-Launch 'updated' $updateVersion
}

# --- Logs ----------------------------------------------------------------
foreach ($log in @(
    (Join-Path $root 'SquirrelSetup.log'),
    (Join-Path $env:LOCALAPPDATA 'SquirrelTemp\SquirrelSetup.log'))) {
  if (Test-Path $log) {
    Copy-Item $log (Join-Path $OutDir ((Split-Path (Split-Path $log) -Leaf) + '-SquirrelSetup.log'))
  }
}
$appLogs = Join-Path $env:APPDATA 'GitHub Desktop Custom\logs'
if (Test-Path $appLogs) {
  Copy-Item $appLogs (Join-Path $OutDir 'app-logs') -Recurse
  Get-ChildItem $appLogs -Filter '*.log' | ForEach-Object {
    $errors = Select-String -Path $_.FullName -Pattern '\[error\]' | Select-Object -First 20
    foreach ($e in $errors) { Write-Host "App log: $($e.Line)" }
  }
}

if ($failures.Count -gt 0) {
  Write-Host "$($failures.Count) check(s) failed:"
  $failures | ForEach-Object { Write-Host " - $_" }
  exit 1
}
Write-Host 'All checks passed.'
