@echo off
rem ORION launcher. Windows will not run this by itself: programs on a USB stick
rem do not start on their own, so this is the double-click. It opens the ORION
rem menu in a window of its own, without a browser toolbar, when Chrome or Edge
rem is on the machine; otherwise it opens the same page in whatever browser is.
setlocal
set "HERE=%~dp0"
set "PAGE=%HERE%ORION.html"
set "URL=file:///%PAGE:\=/%"

set "APP="
for %%B in (
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
) do (
  if not defined APP if exist %%B set "APP=%%~B"
)

if defined APP (
  start "" "%APP%" --app="%URL%" --window-size=720,660 --window-position=140,110
) else (
  start "" "%PAGE%"
)
endlocal
