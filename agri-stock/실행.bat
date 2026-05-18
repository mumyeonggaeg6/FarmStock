@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 농수산물 모의거래소
echo.
python serve.py
if errorlevel 1 (
  echo.
  echo Python이 없습니다. https://www.python.org/downloads/ 에서 설치하거나
  echo index.html 을 더블클릭해 실행하세요.
  pause
)
