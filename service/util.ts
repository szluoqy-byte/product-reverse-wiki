import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {retryLocal} from '../src/local-io.ts';

export class UserError extends Error {
  readonly status:number;
  constructor(message:string, status=400) {
    super(message);
    this.status = status;
  }
}
export function ensure(value:unknown, message:string, status?:number):asserts value {
  if (!value) throw new UserError(message, status);
}
export function field(value:unknown, name:string, max=100, optional=false, multiline=false) {
  const raw = value ?? '';
  const invalid = multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
  ensure(typeof raw === 'string' && raw.length <= max && !invalid.test(raw), name+'无效或过长');
  ensure(optional || raw.trim(), '请填写'+name);
  return raw.trim();
}
export function number(value:unknown, min:number, max:number, name:string) {
  ensure(typeof value==='number' && Number.isSafeInteger(value) && value >= min && value <= max, name+'应为 '+min+' 到 '+max+' 的整数');
  return value;
}
export function find<T extends {id:string}>(rows:readonly T[], id:unknown, name:string) {
  const item = rows.find(row => row.id === id);
  ensure(item, '未找到'+name, 404);
  return item;
}
export const now = () => new Date().toISOString();
export function readJSON<T=unknown>(file:string):T { return JSON.parse(retryLocal(()=>readFileSync(file,'utf8'))); }
export function writeJSON(file:string, value:unknown) {
  const body=JSON.stringify(value,null,2)+'\n';
  retryLocal(()=>{
    mkdirSync(dirname(file), {recursive:true,mode:0o700});
    const tmp=file+'.'+randomUUID()+'.tmp';
    try {
      writeFileSync(tmp,body,{mode:0o600,flag:'wx'});
      renameSync(tmp,file);
    } catch(error) {
      try {rmSync(tmp,{force:true});} catch { /* Preserve the original error. */ }
      throw error;
    }
  });
}

export const errorMessage=(error:unknown)=>error instanceof Error?error.message:String(error);
export const errorCode=(error:unknown)=>error instanceof Error && 'code' in error?error.code:undefined;
