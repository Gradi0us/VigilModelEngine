// Only a port is configurable. Local image analysis never accepts a remote host.
declare const __VIGIL_GEMMA_PORT__:number;
const port=typeof __VIGIL_GEMMA_PORT__==='number'?__VIGIL_GEMMA_PORT__:8787;
export const gemmaEndpoint='http://127.0.0.1:'+port+'/api/gemma/';
