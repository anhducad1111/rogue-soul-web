<#
.SYNOPSIS
    One-click local launcher for Rogue Soul Collection (Rogue Soul 1 & 2 self-hosted Ruffle web app).

.DESCRIPTION
    Builds the web application if `web\dist\index.html` is missing or when
    `-Rebuild` is passed, starts `npx vite preview` on 127.0.0.1, waits until
    the port is accepting connections, and opens the game in the default browser.

.PARAMETER Port
    Local TCP port for `vite preview`. Defaults to 4173.

.PARAMETER Rebuild
    Forces a fresh `npm run build` in `web\` before starting the preview server.

.PARAMETER NoBrowser
    Starts the preview server without automatically opening a browser tab.

.NOTES
    Author: Duke Nguyen <duc.nguyen@onethesis.com>
#>

[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)]
    [int]$Port = 4173,

    [switch]$Rebuild,

    [switch]$NoBrowser
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Test-LocalPortOpen {
    param(
        [Parameter(Mandatory = $true)]
        [string]$HostAddress,

        [Parameter(Mandatory = $true)]
        [int]$TargetPort
    )

    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $asyncResult = $client.BeginConnect($HostAddress, $TargetPort, $null, $null)
        $connected = $asyncResult.AsyncWaitHandle.WaitOne(200, $false)
        if ($connected -and $client.Connected) {
            $client.EndConnect($asyncResult)
            return $true
        }
        return $false
    }
    catch {
        return $false
    }
    finally {
        $client.Close()
    }
}

$repoRoot = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($repoRoot)) {
    $repoRoot = (Get-Location).Path
}

$webDir = Join-Path $repoRoot 'web'
$packageJson = Join-Path $webDir 'package.json'
$nodeModulesDir = Join-Path $webDir 'node_modules'
$distIndex = Join-Path $webDir 'dist\index.html'
$hostAddress = '127.0.0.1'
$url = "http://${hostAddress}:${Port}/"

if (-not (Test-Path -LiteralPath $packageJson)) {
    Write-Error "Web project not found at '$webDir'. Expected '$packageJson'."
    exit 1
}

$npmCmd = Get-Command 'npm.cmd' -ErrorAction SilentlyContinue
if ($null -eq $npmCmd) {
    $npmCmd = Get-Command 'npm' -ErrorAction SilentlyContinue
}

$npxCmd = Get-Command 'npx.cmd' -ErrorAction SilentlyContinue
if ($null -eq $npxCmd) {
    $npxCmd = Get-Command 'npx' -ErrorAction SilentlyContinue
}

if ($null -eq $npmCmd -or $null -eq $npxCmd) {
    Write-Error 'Node.js (npm/npx) was not found in PATH. Install Node.js LTS and try again.'
    exit 1
}

if (-not (Test-Path -LiteralPath $nodeModulesDir)) {
    Write-Host '[Rogue Soul] Installing web dependencies...' -ForegroundColor Cyan
    Push-Location -LiteralPath $webDir
    try {
        & $npmCmd.Source install
        if ($LASTEXITCODE -ne 0) {
            Write-Error "Dependency installation failed with exit code $LASTEXITCODE."
            exit $LASTEXITCODE
        }
    }
    finally {
        Pop-Location
    }
}

if ($Rebuild -or -not (Test-Path -LiteralPath $distIndex)) {
    Write-Host '[Rogue Soul] Building Rogue Soul Collection web bundle...' -ForegroundColor Cyan
    Push-Location -LiteralPath $webDir
    try {
        & $npmCmd.Source run build
        if ($LASTEXITCODE -ne 0) {
            Write-Error "Build failed with exit code $LASTEXITCODE."
            exit $LASTEXITCODE
        }
    }
    finally {
        Pop-Location
    }
}

if (-not (Test-Path -LiteralPath $distIndex)) {
    Write-Error "Build completed, but '$distIndex' was not generated."
    exit 1
}

if (Test-LocalPortOpen -HostAddress $hostAddress -TargetPort $Port) {
    $isRogueSoul = $false
    try {
        $resp = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
        if ($resp.Content -match 'Rogue Soul') {
            $isRogueSoul = $true
        }
    }
    catch {
        $isRogueSoul = $false
    }

    if ($isRogueSoul) {
        Write-Host "[Rogue Soul] Rogue Soul Collection is already running at $url" -ForegroundColor Green
        if (-not $NoBrowser) {
            Start-Process $url
        }
        exit 0
    }

    Write-Error "Port $Port on $hostAddress is already in use by another process. Run with -Port <number>."
    exit 1
}

$previewArgs = @(
    'vite',
    'preview',
    '--host', $hostAddress,
    '--port', $Port.ToString(),
    '--strictPort'
)

Write-Host "[Rogue Soul] Starting local preview server on $url ..." -ForegroundColor Cyan

$serverProcess = $null
try {
    $serverProcess = Start-Process `
        -FilePath $npxCmd.Source `
        -ArgumentList $previewArgs `
        -WorkingDirectory $webDir `
        -NoNewWindow `
        -PassThru

    $deadline = (Get-Date).AddSeconds(25)
    $ready = $false

    while ((Get-Date) -lt $deadline) {
        if ($serverProcess.HasExited) {
            Write-Error "Preview server exited prematurely with code $($serverProcess.ExitCode)."
            exit 1
        }

        if (Test-LocalPortOpen -HostAddress $hostAddress -TargetPort $Port) {
            $ready = $true
            break
        }

        Start-Sleep -Milliseconds 200
    }

    if (-not $ready) {
        Write-Error "Timed out waiting for preview server on $url."
        exit 1
    }

    Write-Host ''
    Write-Host '============================================================' -ForegroundColor DarkYellow
    Write-Host '  Rogue Soul Collection (RS1 & RS2) is running locally' -ForegroundColor Yellow
    Write-Host "  URL : $url" -ForegroundColor Green
    Write-Host '  Stop: Press Ctrl+C in this window' -ForegroundColor Gray
    Write-Host '============================================================' -ForegroundColor DarkYellow
    Write-Host ''

    if (-not $NoBrowser) {
        Start-Process $url
    }

    while (-not $serverProcess.HasExited) {
        Start-Sleep -Milliseconds 250
    }
}
finally {
    if ($null -ne $serverProcess) {
        try {
            if (-not $serverProcess.HasExited) {
                Write-Host ''
                Write-Host '[Rogue Soul] Stopping preview server...' -ForegroundColor Yellow
                & taskkill.exe /PID $serverProcess.Id /T /F 2>&1 | Out-Null
            }
        }
        catch {
            # Server process already terminated.
        }
    }
}
