@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo 需要 Node.js 18 或更高版本才能启动编辑器。
  echo 安装后双击本文件，或在终端运行：node server.mjs --open
  echo.
  pause
  exit /b 1
)
node server.mjs --open
if errorlevel 1 pause