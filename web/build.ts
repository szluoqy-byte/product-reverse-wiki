// Use the package manager's Node binary when the editor embeds a restricted Node.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
execFileSync(process.env.npm_node_execpath || process.execPath, [vite, 'build', root], { stdio: 'inherit' });
