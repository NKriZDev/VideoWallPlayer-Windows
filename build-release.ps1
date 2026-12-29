param([string]$Runtime = 'win-x64')
$ErrorActionPreference = 'Stop'
foreach ($name in @('VideoWallPlayer', 'VideoWallConfig')) {
    $folder = if ($name -eq 'VideoWallPlayer') { 'player' } else { 'config' }
    dotnet publish (Join-Path $PSScriptRoot "$name/$name.csproj") -c Release -r $Runtime `
        --self-contained true -o (Join-Path $PSScriptRoot "publish/$folder") `
        -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
        -p:EnableCompressionInSingleFile=true
    if ($LASTEXITCODE -ne 0) { throw "Publish failed: $name" }
}
Write-Output 'Published player and config. Keep player/libvlc beside VideoWallPlayer.exe.'
