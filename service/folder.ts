import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { UserError } from './util.ts';

// The browser can ask to display the system sheet but cannot choose or
// authorize a path itself. No request data is interpolated into the script.
const script = [
  'try',
  'set repoFolder to choose folder with prompt "为本机产品知识库选择一个 Git 仓库根目录。该工作区将可以读取此仓库的提交。"',
  'return POSIX path of repoFolder',
  'on error number -128',
  'return ""',
  'end try'
].join('\n');
async function chooseRepository() {
  try {
    const {stdout}=await promisify(execFile)('/usr/bin/osascript',['-e',script],{timeout:180000});
    return stdout.replace(/\r?\n$/,'');
  } catch {
    throw new UserError('无法打开或已超时，请重试，或在启动时用 WIKI_REPO_ROOTS 指定仓库目录');
  }
}
export const nativePicker=process.platform==='darwin'?chooseRepository:null;
