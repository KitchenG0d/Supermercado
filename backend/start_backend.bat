@echo off
title Supermerca2 Backend - Proxy Apify
echo Iniciando el servidor backend en Python...
cd /d "%~dp0\.."
if exist "backend\.venv\Scripts\python.exe" (
  "backend\.venv\Scripts\python.exe" backend/run.py
) else (
  python backend/run.py
)
pause
