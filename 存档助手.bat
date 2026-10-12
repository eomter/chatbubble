@echo off
chcp 65001 >nul
title ChatBubble Git Tool
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0git-tool.ps1"