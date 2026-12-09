@echo off
rem Serves the ASTRA room on this machine only, then opens it in the browser.
cd /d "%~dp0"
start "" "http://127.0.0.1:8877/rooms/astra/"
python -m http.server 8877 --bind 127.0.0.1 --directory docs
if errorlevel 1 (
  echo Python 3 is needed: https://www.python.org/downloads/
  pause
)
