[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$audioToolRoot = $PSScriptRoot
$audioVendorRoot = Join-Path $audioToolRoot 'vendor'
$audioPythonRoot = Join-Path $audioVendorRoot 'python'
$audioPythonExecutable = Join-Path $audioPythonRoot 'python.exe'
$audioArchive = Join-Path $audioVendorRoot 'python-3.12.10-embed-amd64.zip'
$audioPipBootstrap = Join-Path $audioVendorRoot 'get-pip.py'

New-Item -ItemType Directory -Force -Path $audioVendorRoot | Out-Null
if (-not (Test-Path -LiteralPath $audioPythonExecutable)) {
    if (-not (Test-Path -LiteralPath $audioArchive)) {
        Invoke-WebRequest -Uri 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip' -OutFile $audioArchive
    }
    Expand-Archive -LiteralPath $audioArchive -DestinationPath $audioPythonRoot -Force
}
$audioPathFile = Join-Path $audioPythonRoot 'python312._pth'
$audioPathText = (Get-Content -LiteralPath $audioPathFile -Raw).Replace('#import site', 'import site')
[System.IO.File]::WriteAllText($audioPathFile, $audioPathText, [System.Text.UTF8Encoding]::new($false))
$env:PYTHONUTF8 = '1'
$env:PIP_DISABLE_PIP_VERSION_CHECK = '1'

& $audioPythonExecutable -m pip --version
if ($LASTEXITCODE -ne 0) {
    if (-not (Test-Path -LiteralPath $audioPipBootstrap)) {
        Invoke-WebRequest -Uri 'https://bootstrap.pypa.io/get-pip.py' -OutFile $audioPipBootstrap
    }
    & $audioPythonExecutable $audioPipBootstrap --no-cache-dir --no-warn-script-location
    if ($LASTEXITCODE -ne 0) { throw 'Project-local pip setup failed.' }
}
& $audioPythonExecutable -m pip install --no-warn-script-location setuptools wheel
if ($LASTEXITCODE -ne 0) { throw 'Project-local Python build tools setup failed.' }
& $audioPythonExecutable -m pip install --no-build-isolation --no-warn-script-location -r (Join-Path $audioToolRoot 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Project-local audio dependency setup failed.' }
& $audioPythonExecutable (Join-Path $audioToolRoot 'setup_models.py')
if ($LASTEXITCODE -ne 0) { throw 'Kokoro model download or checksum verification failed.' }
Write-Output 'Offline audio build tools are ready. Run tools/audio/generate.py with the project-local Python.'
