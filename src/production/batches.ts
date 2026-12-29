import type {Generate,Generation} from './document.ts'

// Only use for independent reads of immutable inputs. Parse/apply the replies
// in input order, even when an online host completes the requests out of order.
export class Batches<T> {
  private readonly items:T[]=[]
  private readonly tasks:Generation[]=[]

  add(item:T,task:Omit<Generation,'phase'>){
    this.items.push(item)
    this.tasks.push({...task,phase:'map'})
  }

  async run(generate:Generate){
    const replies:string[]=[]
    if(generate.batch&&this.tasks.length>1)replies.push(...await generate.batch(this.tasks))
    else for(const task of this.tasks)replies.push(await generate(task))
    if(replies.length!==this.items.length)throw Error('独立转换批次与结果数不一致')
    return this.items.map((item,i)=>({item,raw:replies[i]}))
  }
}
