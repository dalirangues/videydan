@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ===  Volver a crear el instalador de Mac  ===
echo.
echo  Usalo si GitHub cancelo el instalador de Mac por falta de Macs libres.
echo.
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set VER=%%v
set /p VER=Version (Intro = %VER%):
git tag -f mac-v%VER%
git push -f origin mac-v%VER%
if errorlevel 1 goto error
echo.
echo  Listo. En unos 15 minutos estara el instalador de Mac de la version %VER%:
echo  https://github.com/dalirangues/videydan/actions
echo.
pause
exit /b 0
:error
echo.
echo  Algo ha fallado. Revisa los mensajes de arriba.
pause
exit /b 1
