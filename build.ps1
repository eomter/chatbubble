# SillyTavern 气泡渲染系统 - 打包启动脚本
$baseDir = Split-Path -Parent $MyInvocation.MyCommand.Path
node "$baseDir\build.js"
