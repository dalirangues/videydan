@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo  ===  Publicar una version nueva de Videydan  ===
echo.
echo  Esto sube los cambios a GitHub. En unos 15-20 minutos estaran listos
echo  los instaladores de Windows y Mac, y los Videydan instalados avisaran
echo  de que hay una actualizacion.
echo.
set /p NOTA=Escribe en una frase que cambia (o pulsa Intro):
if "%NOTA%"=="" set NOTA=Mejoras y correcciones
git add -A
git commit -m "%NOTA%" >nul 2>&1
call npm version patch -m "Videydan %%s: %NOTA%"
if errorlevel 1 goto error
git push
if errorlevel 1 goto error
git push --tags
if errorlevel 1 goto error
echo.
echo  Listo. Puedes ver el progreso en:
echo  https://github.com/dalirangues/videydan/actions
echo.
pause
exit /b 0
:error
echo.
echo  Algo ha fallado. Revisa los mensajes de arriba.
pause
exit /b 1
