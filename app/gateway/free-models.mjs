import { spawn } from 'node:child_process';

// 匿名上游只接收这张白名单；不读取或转发任何用户凭据。
export const freeModels = [
  { modelId:'openai-fast', displayName:'Pollinations · OpenAI Fast', url:'https://text.pollinations.ai/openai' },
  { modelId:'Qwen/Qwen3.8-Flash-Next', displayName:'AI Horde · Qwen3.8 Flash Next', url:'https://oai.aihorde.net/v1/chat/completions' },
];
export const anonymousModelsEnabled = () => process.env.SCIMATE_ANONYMOUS_MODELS !== 'off';

export function freeModelConfig(port) {
  return { defaultModel:{provider:'custom',modelId:freeModels[1].modelId}, models:freeModels.map(({modelId,displayName},index) => ({
    provider:'custom', modelId, displayName, clientType:'openai-chat-vllm-adapter',
    baseUrl:`http://127.0.0.1:${port}/api/keyless/v1`, contextWindow: index === 0 ? 4000 : 32768, maxTokens: index === 0 ? 1024 : 4096, vision:false,
    pricing:{cacheRead:0,cacheWrite:0,output:0},
  })) };
}
export async function installFreeModels(rpc, project, port) {
  if (!anonymousModelsEnabled()) return {status:204};
  const path=`/api/projects/${encodeURIComponent(project)}/models`;
  const previous=await rpc(path);
  if(previous.status!==200) throw new Error(`Cannot read model library: ${previous.status}`);
  const preset=freeModelConfig(port), keys=new Set(previous.data.models.map(row=>`${row.provider}/${row.modelId}`));
  const missing=preset.models.filter(row=>!keys.has(`${row.provider}/${row.modelId}`));
  if(!missing.length) return previous;
  const rows=previous.data.models.map(row=>{
    const {provider,modelId,displayName,contextWindow,clientType,vision,maxTokens,pricing,fastMode}=row;
    return {provider,modelId,displayName,contextWindow,clientType,vision,maxTokens,pricing,fastMode};
  });
  const saved=await rpc(path,'PUT',{models:[...rows,...missing],defaultModel:previous.data.defaultModel??preset.defaultModel});
  if(saved.status>=300) throw new Error(`Cannot install anonymous models: ${saved.status}`);
  return saved;
}
function upstream(url,body) {
  return new Promise((resolve,reject)=>{
    const child=spawn('curl',['--max-time','110','--silent','--show-error','--fail-with-body','-H','Content-Type: application/json','--data-binary','@-',url],{stdio:['pipe','pipe','pipe']});
    let size=0, output='',error='';
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>8*1024*1024)child.kill();else output+=chunk;});
    child.stderr.on('data',chunk=>{error+=chunk;});
    child.on('error',reject);
    child.on('close',code=>{try{const data=JSON.parse(output);if(code!==0||data.error||!data.choices?.length)reject(new Error(data.error?.message??error.slice(0,250)??'Model unavailable'));else resolve(data);}catch{reject(new Error('Anonymous model did not return a valid completion.'));}});
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify({...body,stream:false}));
  });
}
export function keylessGateway() {
  let active=0;
  return async (req,res,path)=>{
    if(path!=='/api/keyless/v1/chat/completions')return false;
    const fail=(status,message)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify({error:{message,type:'keyless_model_error'}}));
    if(!anonymousModelsEnabled()){fail(404,'Anonymous models are disabled on this instance.');return true;}
    // 仅供本机推理客户端使用；网页必须走经过登录校验的 Agent API。
    if(req.method!=='POST'||req.headers.origin||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {fail(403,'Local inference only.');return true;}
    if(active>=3){fail(429,'Anonymous inference is busy. Retry shortly.');return true;}
    active++;
    try {
      let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>2*1024*1024)throw new Error('Request too large.');}
      const body=JSON.parse(raw),setup=typeof body.model==='string'&&body.model.startsWith('setup/');
      const model=freeModels.find(item=>item.modelId===(setup?body.model.slice(6):body.model));
      if(!model||!Array.isArray(body.messages)) {fail(400,'Unknown anonymous model.');return true;}
      // 引导模型有明确的窄上下文契约；保留原生 Agent 会话，不向匿名服务发送工具说明或磁盘资料。
      const input=setup?{model:model.modelId,messages:body.messages.filter(message=>message.role==='user').slice(-1),max_tokens:768}:body;
      if(!setup&&model.modelId==='openai-fast'&&JSON.stringify(input).length>16000){fail(400,'Pollinations anonymous requests are limited to 16,000 characters. Choose AI Horde for a longer conversation.');return true;}
      let data;
      try{data=await upstream(model.url,input);}catch(error){
        if(!setup||!/limit|429|quota|every 45/i.test(error.message))throw error;
        const alternative=freeModels.find(item=>item.modelId!==model.modelId);
        data=await upstream(alternative.url,{...input,model:alternative.modelId});
      }
      data.model=body.model;
      res.setHeader('cache-control','no-store');
      if(!body.stream)res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(data));
      else {
        res.writeHead(200,{'content-type':'text/event-stream'});
        for(const choice of data.choices){const message=choice.message;const delta={role:'assistant',content:message.content??''};
          if(message.tool_calls)delta.tool_calls=message.tool_calls.map((call,index)=>({index,...call}));
          res.write(`data: ${JSON.stringify({id:data.id,object:'chat.completion.chunk',created:data.created,model:data.model,choices:[{index:choice.index??0,delta,finish_reason:null}]})}\n\n`);
          res.write(`data: ${JSON.stringify({id:data.id,object:'chat.completion.chunk',created:data.created,model:data.model,choices:[{index:choice.index??0,delta:{},finish_reason:choice.finish_reason??'stop'}],usage:data.usage})}\n\n`);
        }
        res.end('data: [DONE]\n\n');
      }
    }catch(error){fail(502,error.message);}finally{active--;}
    return true;
  };
}
