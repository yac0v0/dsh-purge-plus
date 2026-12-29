@echo off
chcp 65001 >nul 2>&1
title dsh-purge-plus 一键安装

echo ========================================
echo   dsh-purge-plus 一键安装
echo ========================================
echo.

setlocal enabledelayedexpansion

REM ---- [1/5] 检测 DSH 安装目录 ----
echo [1/5] 检测 DSH 安装目录...

set "DSH_HOME=%DSH_HOME%"
if not defined DSH_HOME (
    REM 优先检测 dshmulti 多环境
    if exist "%USERPROFILE%\.dshmulti\environments" (
        for /d %%E in ("%USERPROFILE%\.dshmulti\environments\*") do (
            if exist "%%E\dsh\node_modules\@deepseek-ai" (
                set "DSH_HOME=%%E\dsh"
                echo     [OK] 检测到 dshmulti 环境: %%E
            )
        )
    )
    REM 检测标准安装目录
    if not defined DSH_HOME (
        if exist "%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app\dsh\node_modules\@deepseek-ai" (
            set "DSH_HOME=%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app\dsh"
            echo     [OK] 检测到标准安装目录
        )
    )
    REM 检测 ~/.dsh
    if not defined DSH_HOME (
        if exist "%USERPROFILE%\.dsh\node_modules\@deepseek-ai" (
            set "DSH_HOME=%USERPROFILE%\.dsh"
            echo     [OK] 检测到 ~/.dsh
        )
    )
    REM 检测 ~/.dsh 但无 node_modules（数据目录），仍用之
    if not defined DSH_HOME (
        if exist "%USERPROFILE%\.dsh" (
            set "DSH_HOME=%USERPROFILE%\.dsh"
            echo     [OK] 检测到 ~/.dsh（数据目录，补丁将探测安装目录）
        )
    )
)

if not defined DSH_HOME (
    echo     [X] 找不到 DSH 安装目录
    echo     请先安装并启动一次 DSH，或手动设置 DSH_HOME 环境变量
    pause
    exit /b 1
)
echo     DSH_HOME = %DSH_HOME%

REM ---- [2/5] 检测 Node.js ----
echo.
echo [2/5] 检测 Node.js...
where node >nul 2>&1
if errorlevel 1 (
    echo     [X] 找不到 node，请先安装 Node.js 18+
    pause
    exit /b 1
)
echo     [OK] node 已安装

REM ---- [3/5] 检测 profile ----
echo.
echo [3/5] 检测 DSH profile...

set "PROFILE_DIR="
set "PROFILE_NAME="

REM 优先检测 desktop profile
if exist "%DSH_HOME%\profiles\desktop\node_modules\@deepseek-ai" (
    set "PROFILE_DIR=%DSH_HOME%\profiles\desktop"
    set "PROFILE_NAME=desktop"
    echo     [OK] profile: desktop
)
REM 检测 web profile
if not defined PROFILE_DIR (
    if exist "%DSH_HOME%\profiles\web\node_modules\@deepseek-ai" (
        set "PROFILE_DIR=%DSH_HOME%\profiles\web"
        set "PROFILE_NAME=web"
        echo     [OK] profile: web
    )
)
REM 检测 dshmulti 下的 .dsh/profiles
if not defined PROFILE_DIR (
    if exist "%USERPROFILE%\.dshmulti\environments" (
        for /d %%E in ("%USERPROFILE%\.dshmulti\environments\*") do (
            if exist "%%E\.dsh\profiles\desktop\node_modules\@deepseek-ai" (
                set "PROFILE_DIR=%%E\.dsh\profiles\desktop"
                set "PROFILE_NAME=desktop"
                echo     [OK] profile: desktop (%%E)
            )
            if not defined PROFILE_DIR (
                if exist "%%E\.dsh\profiles\web\node_modules\@deepseek-ai" (
                    set "PROFILE_DIR=%%E\.dsh\profiles\web"
                    set "PROFILE_NAME=web"
                    echo     [OK] profile: web (%%E)
                )
            )
        )
    )
)

if not defined PROFILE_DIR (
    echo     [X] 找不到 DSH profile 目录
    echo     请确认 DSH 已安装并启动过一次
    pause
    exit /b 1
)

set "PLUGIN_DIR=%PROFILE_DIR%\node_modules\dsh-purge-plus"
echo     PLUGIN_DIR = %PLUGIN_DIR%

REM ---- [4/5] 安装插件 ----
echo.
echo [4/5] 安装插件...

if exist "%PLUGIN_DIR%\package.json" (
    echo     插件目录已存在，跳过安装
    echo     如需更新，请运行: git -C "%PLUGIN_DIR%" pull
) else (
    where git >nul 2>&1
    if !errorlevel! equ 0 (
        echo     正在 clone 仓库...
        git clone https://github.com/yac0v0/dsh-purge-plus.git "%PLUGIN_DIR%"
        if !errorlevel! neq 0 (
            echo     [X] git clone 失败，尝试下载 zip...
            goto :download_zip
        )
    ) else (
        echo     未检测到 git，尝试下载 zip...
        goto :download_zip
    )
)
goto :apply_patches

:download_zip
echo     正在下载 zip 包...
powershell -Command "Invoke-WebRequest -Uri 'https://github.com/yac0v0/dsh-purge-plus/archive/refs/heads/master.zip' -OutFile '%TEMP%\dsh-purge-plus.zip' -UseBasicParsing"
if !errorlevel! neq 0 (
    echo     [X] 下载失败，请检查网络或手动下载
    pause
    exit /b 1
)
powershell -Command "Expand-Archive -Path '%TEMP%\dsh-purge-plus.zip' -DestinationPath '%TEMP%\dsh-purge-plus-extract' -Force"
if !errorlevel! neq 0 (
    echo     [X] 解压失败
    pause
    exit /b 1
)
powershell -Command "Move-Item -Path '%TEMP%\dsh-purge-plus-extract\dsh-purge-plus-master' -Destination '%PLUGIN_DIR%' -Force"
if !errorlevel! neq 0 (
    echo     [X] 移动目录失败
    pause
    exit /b 1
)
powershell -Command "Remove-Item '%TEMP%\dsh-purge-plus.zip', '%TEMP%\dsh-purge-plus-extract' -Recurse -Force -ErrorAction SilentlyContinue"
echo     [OK] 插件已就位（zip 安装）
goto :apply_patches

:apply_patches
echo.
echo [5/5] 应用宿主补丁...
node "%PLUGIN_DIR%\bin\dsh-purge-plus.js" --apply
if errorlevel 1 (
    echo     [!] 补丁应用有错误，请查看上方输出
) else (
    echo     [OK] 补丁已应用
)

echo.
echo ========================================
echo   安装完成！
echo   请完全退出 DSH 后重新启动。
echo   重启后新开对话即生效。
echo ========================================
pause
