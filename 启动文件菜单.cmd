@echo off
cd /d "%~dp0"
node "%~dp0main.mjs"
if errorlevel 1 pause
