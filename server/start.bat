@echo off
REM SCRIPTVOICE - demarrage du serveur personnel (Windows). Usage : start.bat  ou  start.bat --lan --https
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Premiere installation...
  py -3 -m venv .venv || python -m venv .venv
  .venv\Scripts\python -m pip install --upgrade pip
  .venv\Scripts\python -m pip install -r requirements.txt
)
.venv\Scripts\python scriptvoice_server.py %*
