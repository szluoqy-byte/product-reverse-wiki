import {setTimeout as sleep} from 'node:timers/promises';

// A single bench process starts every provider job. Reserve slots here so the
// request, argv, metering and cancellation all stay in the regular runner.
export class ProviderQueue {
  private slots:number;
  private readonly interval:number;
  private waiting:(()=>void)[]=[];
  private lastStart=-Infinity;
  private turn:Promise<void>=Promise.resolve();

  constructor(slots:number, seconds=20){
    if(!Number.isInteger(slots)||slots<1||slots>4)throw Error('Choose 1 to 4 concurrent requests');
    if(!Number.isFinite(seconds)||seconds<0)throw Error('Invalid KB_INTERVAL');
    this.slots=slots;
    this.interval=seconds*1000;
  }

  async acquire():Promise<()=>void>{
    if(this.slots>0)this.slots--;
    else await new Promise<void>(resolve=>this.waiting.push(resolve));
    // Serialize the starts, not the jobs. Check the clock after timer wakeup.
    this.turn=this.turn.then(async()=>{
      let wait:number;
      while((wait=this.lastStart+this.interval-performance.now())>0)
        await sleep(Math.min(Math.ceil(wait),2_147_483_647));
      this.lastStart=performance.now();
    });
    await this.turn;
    return ()=>{
      const next=this.waiting.shift();
      if(next)next();
      else this.slots++;
    };
  }
}
