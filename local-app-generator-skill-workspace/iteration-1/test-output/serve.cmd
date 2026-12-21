@echo off
chcp 65001 >nul
rem 本地 HTTP 服务器启动脚本（Windows）
where node >nul 2>nul
if errorlevel 1 (
  echo 错误: 需要 Node.js 才能运行
  echo 请从 https://nodejs.org/ 下载安装 LTS 版本，或执行: winget install OpenJS.NodeJS.LTS
  pause
  exit /b 1
)
node "%~dp0serve.js" %*
