# Builds the Xbox app: the web UI's file build into Lithium\web, then the UWP package (Windows, VS 2022 + UWP workload).
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
pnpm --filter web build:file
Remove-Item -Recurse -Force "$here\Lithium\web" -ErrorAction SilentlyContinue
Copy-Item -Recurse "$here\..\web\dist-file" "$here\Lithium\web"
msbuild "$here\Lithium\Lithium.csproj" /restore /p:Configuration=Release /p:Platform=x64 /p:AppxBundle=Never /p:UapAppxPackageBuildMode=SideloadOnly
