@echo off
rem ============================================================
rem  SCTech - inicia o servidor local e abre o sistema no navegador
rem  Basta dar dois cliques neste arquivo.
rem ============================================================
chcp 65001 >nul
title SCTech - servidor (não feche esta janela)
cd /d "%~dp0"

rem Porta fixa: os dados ficam no navegador separados por endereço.
rem Se mudar a porta, o sistema abre vazio (os dados continuam na porta antiga).
set PORTA=3210
set ENDERECO=http://localhost:%PORTA%/

where node >nul 2>nul
if errorlevel 1 goto SEM_NODE

rem Se o servidor já estiver ligado, só abre o navegador.
node -e "require('http').get('http://127.0.0.1:%PORTA%/api/status',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
if not errorlevel 1 goto JA_LIGADO

echo.
echo  Iniciando o SCTech...
node servidor\servidor.js --porta %PORTA% --abrir
if errorlevel 1 (
    echo.
    echo  O servidor parou com erro. Leia a mensagem acima.
    pause
)
exit /b

:JA_LIGADO
echo.
echo  O SCTech já está ligado. Abrindo o navegador em %ENDERECO%
start "" "%ENDERECO%"
timeout /t 3 >nul
exit /b 0

:SEM_NODE
echo.
echo  ============================================================
echo   O Node.js não está instalado neste computador.
echo   Vou abrir o site do Node.js: baixe a versão LTS, instale
echo   (pode clicar em Next em tudo) e depois execute este arquivo de novo.
echo  ============================================================
echo.
start "" "https://nodejs.org/pt"
pause
exit /b 1
