// The browser and the machine hosting the repositories may use different separators.
export const folderName=(path:string)=>path.split(/[\\/]/).filter(Boolean).pop()||path
export const childPath=(path:string,name:string)=>
  path.replace(/[\\/]+$/,'')+(/^(?:[a-z]:\\|\\\\)/i.test(path)?'\\':'/')+name

// Windows Explorer's "Copy as path" includes double quotes.
export const pastedPath=(path:string)=>path.replace(/^\s*"((?:[a-z]:[\\/]|\\\\)[^"]*)"\s*$/i,'$1')
export const scopePath=(path:string)=>path.replace(/\\/g,'/').replace(/\/+$/,'')||path
