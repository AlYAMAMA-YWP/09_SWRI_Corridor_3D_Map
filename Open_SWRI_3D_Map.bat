@echo off
title SWRI 3D Corridor Google Map Server
start /min "SWRI-3D-Map-Server" cmd /c "python -m http.server 8765 --directory "%~dp0docs""
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8765/"
