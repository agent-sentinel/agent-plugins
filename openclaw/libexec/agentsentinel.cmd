@echo off
rem AgentSentinel plugin launcher for Windows.
rem Isolated Python (-I -S): no cwd, no PYTHON* variables, no user site, no site-packages.
rem
rem For check and usage, stdin is saved once and replayed to each interpreter. Only an exit
rem code of 0 or 2 is an answer. Anything else (3 = too old or broken bundle, 9009 = the
rem Store python alias, 1 = a crash) means no answer: try the next interpreter, then the
rem PowerShell fallback (reads and web allowed, everything else denied); if that fails too,
rem print a message and exit 2.
rem
rem Do not put %ERRORLEVEL% or %RC% inside a parenthesised block: cmd expands it when the
rem block is parsed, not when it runs. Every decision here is a label and a goto.
setlocal EnableExtensions
set "RUN=%~dp0..\vendor\run.py"
set "SUB=%~1"
rem Bytecode cache in the protected state dir, computed like agentsentinel_local.paths.state_dir:
rem AGENTSENTINEL_STATE_DIR, else %APPDATA%\agentsentinel, else %USERPROFILE%\AppData\Roaming\agentsentinel.
rem Only an absolute path (drive letter or UNC) is used; otherwise no prefix is passed.
set "PYC="
set "SD=%AGENTSENTINEL_STATE_DIR%"
if defined SD goto sd_check
if defined APPDATA set "SD=%APPDATA%\agentsentinel"
if not defined SD if defined USERPROFILE set "SD=%USERPROFILE%\AppData\Roaming\agentsentinel"
:sd_check
if not defined SD goto sd_done
if "%SD:~1,2%"==":\" set PYC=-X "pycache_prefix=%SD%\pycache"
if "%SD:~1,2%"==":/" set PYC=-X "pycache_prefix=%SD%\pycache"
if "%SD:~0,2%"=="\\" set PYC=-X "pycache_prefix=%SD%\pycache"
:sd_done

if /i "%SUB%"=="check" goto buffered
if /i "%SUB%"=="usage" goto buffered
goto direct

:buffered
rem Claim a unique work dir: mkdir fails when the name exists, so two hooks started in the
rem same second never share files. Retry with a new name; give up (block) after 50 tries.
set /a TRIES=0
:claim
set /a TRIES+=1
if %TRIES% GTR 50 goto nodir
set "WORK=%TEMP%\agentsentinel-%RANDOM%%RANDOM%%RANDOM%"
mkdir "%WORK%" 2>nul
if errorlevel 1 goto claim
set "IN=%WORK%\in.json"
set "OUT=%WORK%\out.txt"
findstr "^" > "%IN%"

where py >nul 2>&1
if errorlevel 1 goto try_python
py -3 -I -S %PYC% "%RUN%" %* < "%IN%" > "%OUT%"
set "RC=%ERRORLEVEL%"
if "%RC%"=="0" goto accept
if "%RC%"=="2" goto accept

:try_python
where python >nul 2>&1
if errorlevel 1 goto fallback
python -I -S %PYC% "%RUN%" %* < "%IN%" > "%OUT%"
set "RC=%ERRORLEVEL%"
if "%RC%"=="0" goto accept
if "%RC%"=="2" goto accept

:fallback
where powershell >nul 2>&1
if errorlevel 1 goto failed
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0agentsentinel-fallback.ps1" %* < "%IN%" > "%OUT%"
set "RC=%ERRORLEVEL%"
if "%RC%"=="0" goto accept
if "%RC%"=="2" goto accept

:nodir
set "WORK="

:failed
if /i "%SUB%"=="usage" goto accepted_usage
echo AgentSentinel needs Python 3.9+ to check this action, so it was blocked. Install Python 3.9 or newer. 1>&2
rmdir /s /q "%WORK%" >nul 2>&1
exit /b 2

:accept
if /i "%SUB%"=="usage" goto accepted_usage
type "%OUT%"
rmdir /s /q "%WORK%" >nul 2>&1
exit /b %RC%

:accepted_usage
rmdir /s /q "%WORK%" >nul 2>&1
exit /b 0

:direct
rem Other subcommands: the interpreter's own exit code, except 3 / 9009 (no suitable Python).
where py >nul 2>&1
if errorlevel 1 goto direct_python
py -3 -I -S %PYC% "%RUN%" %*
set "RC=%ERRORLEVEL%"
if "%RC%"=="9009" goto direct_python
if not "%RC%"=="3" exit /b %RC%

:direct_python
where python >nul 2>&1
if errorlevel 1 goto direct_failed
python -I -S %PYC% "%RUN%" %*
set "RC=%ERRORLEVEL%"
if "%RC%"=="9009" goto direct_failed
if not "%RC%"=="3" exit /b %RC%

:direct_failed
echo AgentSentinel needs Python 3.9+ to check this action, so it was blocked. Install Python 3.9 or newer. 1>&2
exit /b 2
