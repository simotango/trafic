$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
py -3.12 package.py
if ($LASTEXITCODE -ne 0) {throw 'Échec de l assemblage'}
$nav = '..\navigation'
py -3.12 -B "$nav\conduite\build.py"
if ($LASTEXITCODE -ne 0) {throw 'Échec de la carte'}
$env:TMP=Join-Path $PSScriptRoot 'build'
$env:TEMP=$env:TMP
$common=@('/nologo','/utf8output','/codepage:65001','/optimize+','/platform:x64','/r:System.IO.Compression.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Web.Extensions.dll','/resource:build\payload.zip,Chicago.zip','/win32icon:build\Chicago.ico','/win32manifest:src\Chicago.manifest','src\Engine.cs','src\App.cs','build\Data.cs')
$common+=@('/define:LAUNCHER',"$nav\Navigation.cs","/resource:$nav\..\out\Chicago-Conduite.html,Chicago.html")
& $compiler /target:winexe /out:release\Chicago-Trafic-1.3.exe @common
if ($LASTEXITCODE -ne 0) {throw 'Échec de la compilation'}
if (Test-Path -LiteralPath 'Test.cs') {
    & $compiler /target:exe /main:Tests /out:build\Tests.exe @common Test.cs
    if ($LASTEXITCODE -ne 0) {throw 'Échec de la compilation des tests'}
    & .\build\Tests.exe
    if ($LASTEXITCODE -ne 0) {throw 'Tests en erreur'}
}
Get-FileHash -LiteralPath '.\release\Chicago-Trafic-1.3.exe' | Format-List



