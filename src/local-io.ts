// Only use for idempotent local operations (read, replace a private staging
// file, or retry an uncommitted rename). Do not retry a whole build or model.
export function retryLocal<T>(operation:()=>T):T {
  const backoff=[20,50,100]
  for(let n=0;;n++){
    try{return operation()}
    catch(error){
      const code=error instanceof Error&&'code' in error?error.code:null
      if(n>=backoff.length||typeof code!=='string'||
        !['EBUSY','EINTR','EAGAIN','EMFILE','ENFILE','ESTALE'].includes(code)&&
        !(process.platform==='win32'&&code==='EPERM'))throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,backoff[n])
    }
  }
}
