$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
py -3.12 -B build.py
if ($LASTEXITCODE -ne 0) { throw 'Assemblage HTML interrompu' }
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll /resource:..\out\Chicago-Navigation.html,Chicago.html /win32icon:Chicago.ico /win32manifest:Chicago.manifest /out:..\out\Chicago-Navigation.exe Navigation.cs
if ($LASTEXITCODE -ne 0) { throw 'Compilation interrompue' }
Get-FileHash -LiteralPath ..\out\Chicago-Navigation.exe
