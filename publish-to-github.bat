@echo off
setlocal
cd /d "%~dp0"
where git >nul 2>nul || (echo Git is not installed. Get it from https://git-scm.com/download/win & pause & exit /b 1)
where gh >nul 2>nul || (echo GitHub CLI is not installed. Run: winget install GitHub.cli   then reopen this window. & pause & exit /b 1)
git config user.email >nul 2>nul || (
  echo Tell Git who you are, once:
  echo   git config --global user.name "Your Name"
  echo   git config --global user.email "you@example.com"
  pause & exit /b 1
)
set /p REPO=Repository name [printready-ai]: 
if "%REPO%"=="" set REPO=printready-ai
set /p VIS=public or private [public]: 
if "%VIS%"=="" set VIS=public
gh auth status >nul 2>nul || gh auth login
if not exist .git git init
git add .
git commit -m "PrintReady AI v36"
git branch -M main
gh repo create %REPO% --%VIS% --source=. --remote=origin --push
echo.
echo Done. Opening your repository...
gh repo view --web
pause
