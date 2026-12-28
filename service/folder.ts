import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { UserError } from './util.ts';

// The browser can ask to display the system sheet but cannot choose or
// authorize a path itself. No request data is interpolated into the script.
const macScript = [
  'try',
  'set repoFolder to choose folder with prompt "为本机产品知识库选择一个 Git 仓库根目录。该工作区将可以读取此仓库的提交。"',
  'return POSIX path of repoFolder',
  'on error number -128',
  'return ""',
  'end try'
].join('\n');
const windowsScript = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$dialog = [System.Windows.Forms.FolderBrowserDialog]::new()',
  'try {',
  "  $dialog.Description = '选择 Git 仓库根目录。此工作区将获得读取该仓库的权限。'",
  '  $dialog.ShowNewFolderButton = $false',
  '  if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {',
  '    [Console]::Write($dialog.SelectedPath)',
  '  }',
  '} finally { $dialog.Dispose() }'
].join('\n');
const powershell=join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
async function chooseRepository() {
  try {
    const run=promisify(execFile);
    const {stdout}=process.platform==='win32'
      ? await run(powershell,['-NoProfile','-NonInteractive','-STA','-Command',windowsScript],{timeout:180000,windowsHide:true})
      : await run('/usr/bin/osascript',['-e',macScript],{timeout:180000});
    return stdout.replace(/\r?\n$/,'');
  } catch {
    throw new UserError('无法打开或已超时，请重试，或在启动时用 WIKI_REPO_ROOTS 指定仓库目录');
  }
}
export const nativePicker=process.platform==='darwin'||(process.platform==='win32'&&existsSync(powershell))?chooseRepository:null;
