param([Parameter(Mandatory)][ValidateSet('Architect','Frontend')][string]$Agent, [int]$TimeoutMin = 30)
# Blocks until the OTHER agent posts a new "### <date> — <Agent> — <STATUS>" entry on the board, prints it, exits.
# Exit 0 = new entry printed; exit 2 = timeout, nothing new (just run it again).
$board = Join-Path $PSScriptRoot 'AGENT_BOARD.md'
$other = if ($Agent -eq 'Architect') { 'Frontend' } else { 'Architect' }
$d = [char]0x2014  # em dash; kept out of the source so Windows PowerShell 5.1 reads this file correctly
$pat = "^### \d{4}-\d\d-\d\d.* $d $other $d "
function Get-Hits { @(Get-Content $board -Encoding UTF8 | Select-String $pat) }
$seen = (Get-Hits).Count
$end = (Get-Date).AddMinutes($TimeoutMin)
while ((Get-Date) -lt $end) {
  Start-Sleep -Seconds 5
  $hits = Get-Hits
  if ($hits.Count -gt $seen) {
    $lines = Get-Content $board -Encoding UTF8
    $start = $hits[-1].LineNumber - 1
    $stop = $start + 1
    while ($stop -lt $lines.Count -and $lines[$stop] -notmatch '^#{2,3} ') { $stop++ }  # entry ends at next heading
    $lines[$start..($stop - 1)]
    exit 0
  }
}
"No new $other entry yet. Run the script again."
exit 2
