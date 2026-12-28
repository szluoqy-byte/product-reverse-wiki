import type {Scope} from './domain.ts';

// Match complete path components. A rule for "src/api" must not match "src/api2".
// Check ancestors rather than scanning every configured rule for every file.
export function matchesPath(file:string, roots:Set<string>, matched?:Set<string>) {
  if (!roots?.size) return false;
  let found=false;
  for (let path=file; ; ) {
    if (roots.has(path)) {
      if (!matched) return true;
      matched.add(path);
      found=true;
    }
    const slash=path.lastIndexOf('/');
    if (slash<0) return found;
    path=path.slice(0,slash);
  }
}

// A picker can enter ancestors of an allowed path, but cannot select them.
export function scopeFilter({include,exclude=[]}:Scope) {
  const roots=new Set(include),omitted=new Set(exclude),parents=new Set<string>();
  for(const root of roots) {
    for(let i=root.indexOf('/');i>=0;i=root.indexOf('/',i+1))parents.add(root.slice(0,i));
  }
  const allows=(path:string)=>(!roots.size||matchesPath(path,roots))&&!matchesPath(path,omitted);
  const visible=(path:string,file:boolean)=>allows(path)||(!file&&parents.has(path)&&!matchesPath(path,omitted));
  return {allows,visible};
}
