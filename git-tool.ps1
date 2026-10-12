# ==============================================================================
#  气泡渲染 · Git 存档助手
#  由 存档助手.bat 调用。一般不需要直接双击本文件。
# ==============================================================================

# 让 git 的中文输出能正确显示
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $repo

function Write-Line {
    param([string]$Text = '', [string]$Color = 'Gray')
    Write-Host $Text -ForegroundColor $Color
}

function Write-Title {
    Write-Line ''
    Write-Line '==================================================' 'Cyan'
    Write-Line '        气泡渲染 · Git 存档助手' 'Cyan'
    Write-Line '==================================================' 'Cyan'
}

function Read-Choice {
    param([string]$Prompt)
    Write-Host ''
    Write-Host "  $Prompt " -ForegroundColor Yellow -NoNewline
    return (Read-Host).Trim()
}

function Confirm {
    param([string]$Message)
    Write-Host ''
    Write-Line "  ⚠  $Message" 'Red'
    Write-Host '  确认请输入 YES，其他任何内容都会取消: ' -ForegroundColor Red -NoNewline
    return ((Read-Host).Trim() -eq 'YES')
}

function Get-ChangedCount {
    $out = @(git status --porcelain 2>$null)
    return $out.Count
}

# ---------------------------------------------------------------- 查看改动
function Show-Status {
    Write-Line ''
    Write-Line '--- 还没存档的改动 ---' 'Cyan'
    $out = @(git status --porcelain 2>$null)
    if ($out.Count -eq 0) {
        Write-Line '  （干净，没有未存档的改动）' 'Green'
        return
    }
    $out | ForEach-Object { Write-Line "  $_" 'Yellow' }
    Write-Line ''
    Write-Line "  共 $($out.Count) 处改动" 'Yellow'
}

# ---------------------------------------------------------------- 存档
function Do-Commit {
    Write-Line ''
    Write-Line '--- 存档当前状态 ---' 'Cyan'

    $n = Get-ChangedCount
    if ($n -eq 0) {
        Write-Line '  没有需要存档的改动。' 'Green'
        return
    }

    Show-Status
    Write-Line ''
    Write-Host '  给这次存档写个说明（以后好找，例如「调了气泡圆角」）: ' -ForegroundColor Yellow -NoNewline
    $msg = (Read-Host).Trim()

    if ([string]::IsNullOrWhiteSpace($msg)) {
        Write-Line '  说明为空，已取消存档。' 'Yellow'
        return
    }

    git add -A 2>&1 | Out-Null
    git commit -m $msg 2>&1 | Out-Null

    if ($LASTEXITCODE -eq 0) {
        $sha = (git rev-parse --short HEAD).Trim()
        Write-Line ''
        Write-Line "  ✔ 已存档：$sha  $msg" 'Green'
    }
    else {
        Write-Line '  ✗ 存档失败，请检查上面的信息。' 'Red'
    }
}

# ---------------------------------------------------------------- 看历史
function Show-Log {
    Write-Line ''
    Write-Line '--- 历史存档（新的在最上面）---' 'Cyan'
    Write-Line ''
    $lines = @(git log --pretty=format:'%h  %ad  %s' --date=format:'%m-%d %H:%M' 2>$null)
    if ($lines.Count -eq 0) {
        Write-Line '  （还没有任何存档）' 'Yellow'
        return
    }
    $i = 1
    foreach ($l in $lines) {
        $color = 'Gray'
        if ($i -eq 1) { $color = 'Green' }
        Write-Line ("  {0,2}. {1}" -f $i, $l) $color
        $i++
    }
    Write-Line ''
    Write-Line '  想回退到某一档就用菜单 5，输入上面左边那个编号。' 'DarkGray'
}

# ---------------------------------------------------------------- 撤销上次存档
function Undo-LastCommit {
    Write-Line ''
    Write-Line '--- 撤销上一次存档 ---' 'Cyan'

    $n = @(git log --oneline 2>$null).Count
    if ($n -le 1) {
        Write-Line '  只有一个存档，不能撤销（撤销后就没有历史了）。' 'Yellow'
        return
    }

    $head = (git log -1 --pretty=format:'%h  %s' 2>$null)
    Write-Line ''
    Write-Line "  上一次存档是：$head" 'Yellow'
    Write-Line '  撤销后，文件里的改动会全部保留，只是回到「还没存档」的状态。' 'Gray'

    if (-not (Confirm '确定撤销这一次存档吗？')) {
        Write-Line '  已取消。' 'Gray'
        return
    }

    git reset --soft HEAD~1 2>&1 | Out-Null
    Write-Line ''
    Write-Line '  ✔ 已撤销存档，改动都还在文件里。' 'Green'
    Show-Status
}

# ---------------------------------------------------------------- 回退到指定版本
function RollbackTo {
    Write-Line ''
    Write-Line '--- 回退到指定的历史版本 ---' 'Red'

    $lines = @(git log --pretty=format:'%h  %ad  %s' --date=format:'%m-%d %H:%M' 2>$null)
    if ($lines.Count -eq 0) {
        Write-Line '  （还没有任何存档）' 'Yellow'
        return
    }

    Write-Line ''
    $i = 1
    foreach ($l in $lines) {
        Write-Line ("  {0,2}. {1}" -f $i, $l) 'Gray'
        $i++
    }

    Write-Host ''
    Write-Host '  要回到第几档？（直接输入上面的编号，回车取消）: ' -ForegroundColor Yellow -NoNewline
    $pick = (Read-Host).Trim()
    if ([string]::IsNullOrWhiteSpace($pick)) {
        Write-Line '  已取消。' 'Gray'
        return
    }

    $idx = 0
    if (-not [int]::TryParse($pick, [ref]$idx) -or $idx -lt 1 -or $idx -gt $lines.Count) {
        Write-Line '  输入无效，已取消。' 'Red'
        return
    }

    $target = $lines[$idx - 1].Split(' ')[0]
    $targetDesc = $lines[$idx - 1]

    Write-Line ''
    Write-Line "  目标：$targetDesc" 'Yellow'
    Write-Line '  这会把之后的改动全部丢弃，并把历史改写成只到这一档为止。' 'Red'
    Write-Line '  （万一改错了，还能用菜单 1 把当前状态重新存一档救回来）' 'DarkGray'

    if (-not (Confirm '真的要回退吗？')) {
        Write-Line '  已取消。' 'Gray'
        return
    }

    git reset --hard $target 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Line ''
        Write-Line "  ✔ 已回到：$targetDesc" 'Green'
    }
    else {
        Write-Line '  ✗ 回退失败。' 'Red'
    }
}

# ---------------------------------------------------------------- 构建+测试
function BuildAndTest {
    Write-Line ''
    Write-Line '--- 构建 + 回归测试 ---' 'Cyan'

    if (-not (Test-Path 'build.js')) {
        Write-Line '  这里没有 build.js，可能不是项目根目录。' 'Red'
        return
    }

    Write-Line ''
    Write-Line '  [1/2] 正在构建...' 'Gray'
    & node 'build.js' 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray }

    if ($LASTEXITCODE -ne 0) {
        Write-Line '  ✗ 构建失败，已中止测试。' 'Red'
        return
    }

    Write-Line ''
    Write-Line '  [2/2] 正在跑回归测试...' 'Gray'
    & node 'tests\run_all.js' 2>&1 | ForEach-Object {
        if ($_ -match '\[PASS\]') { Write-Host "    $_" -ForegroundColor DarkGreen }
        elseif ($_ -match '\[FAIL\]') { Write-Host "    $_" -ForegroundColor Red }
        else { Write-Host "    $_" -ForegroundColor DarkGray }
    }

    Write-Line ''
    Write-Line '  记得接着用菜单 1 把成果存一档。' 'Yellow'
}

# ==============================================================================
#  主循环
# ==============================================================================
while ($true) {
    Clear-Host
    Write-Title

    $changed = Get-ChangedCount
    if ($changed -gt 0) {
        Write-Line "  当前有 $changed 处改动还没存档。" 'Yellow'
    }
    else {
        Write-Line '  当前状态：已全部存档。' 'Green'
    }

    Write-Line ''
    Write-Line '  1. 存档当前状态' 'White'
    Write-Line '  2. 查看历史存档' 'White'
    Write-Line '  3. 查看还没存档的改动' 'White'
    Write-Line '  4. 撤销上一次存档（文件改动保留）' 'White'
    Write-Line '  5. 回退到指定的历史版本' 'Red'
    Write-Line '  6. 构建 + 跑回归测试' 'White'
    Write-Line '  0. 退出' 'DarkGray'

    $choice = Read-Choice '请输入数字:'

    switch ($choice) {
        '1' { Do-Commit }
        '2' { Show-Log }
        '3' { Show-Status }
        '4' { Undo-LastCommit }
        '5' { RollbackTo }
        '6' { BuildAndTest }
        '0' { break }
        default {
            Write-Line ''
            Write-Line '  没有这个选项，请输入 0-6。' 'Yellow'
        }
    }

    Write-Host ''
    Write-Host '  按回车继续…' -ForegroundColor DarkGray -NoNewline
    [void](Read-Host)
}