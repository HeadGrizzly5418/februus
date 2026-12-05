@echo off
chcp 65001 > nul
title Februus

cd /d "%~dp0"

echo.
echo  =====================================================
echo            Februus - AI code workspace
echo  =====================================================
echo.

where node > nul 2> nul
if errorlevel 1 goto :no_node

for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo [i] Node.js: %NODE_VER%
node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 20 || (major === 20 && minor >= 19) ? 0 : 1)"
if errorlevel 1 goto :old_node

where ollama > nul 2> nul
if errorlevel 1 (echo [i] Ollama not detected. Local models will be unavailable.) else (echo [i] Ollama detected. Installed models will appear automatically.)

if not exist "node_modules\electron\package.json" goto :install
goto :run

:install
echo.
echo [+] Installing dependencies (first run only)...
call npm ci --no-fund --no-audit
if errorlevel 1 goto :install_failed
goto :run

:run
echo.
echo [+] Starting Februus... (Ctrl+C to stop)
echo.
call npm run start
goto :end

:no_node
echo [!] Node.js not found.
echo     Install Node.js 20.19+ from https://nodejs.org
echo.
pause
exit /b 1

:old_node
echo [!] Node.js 20.19 or newer is required.
pause
exit /b 1

:install_failed
echo.
echo [!] Dependency install failed.
pause
exit /b 1

:end
echo.
pause
