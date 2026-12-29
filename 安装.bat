@echo off
chcp 65001 >nul 2>&1
title dsh-purge-plus 一键安装

echo ========================================
echo   dsh-purge-plus 一键安装
echo ========================================
echo.

set "DSH_HOME=%USERPROFILE%\.dsh"
set "PROFILE_DIR=%DSH_HOME%\profiles\desktop"
set "PLUGIN_DIR=%PROFILE_DIR%\node_modules\dsh-purge-plus"

echo [1/4] 检查 DSH 配置目录...
if not exist "%DSH_HOME%" (
    echo     [X] 找不到 %DSH_HOME%
    echo     请先安装并启动一次 DSH，让它生成配置目录。
    pause
    exit /b 1
)
echo     [OK] %DSH_HOME%

echo.
echo [2/4] 检查 Node.js...
where node >nul 2>&1
if errorlevel 1 (
    echo     [X] 找不到 node，请先安装 Node.js 18+
    pause
    exit /b 1
)
echo     [OK] node 已安装

echo.
echo [3/4] 安装插件...
if not exist "%PLUGIN_DIR%" (
    echo     正在 clone 仓库...
    git clone https://github.com/yac0v0/dsh-purge-plus.git "%PLUGIN_DIR%"
    if errorlevel 1 (
        echo     [X] clone 失败，请检查网络或手动下载
        pause
        exit /b 1
    )
) else (
    echo     插件目录已存在，跳过 clone
)
echo     [OK] 插件已就位

echo.
echo [4/4] 应用宿主补丁...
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
