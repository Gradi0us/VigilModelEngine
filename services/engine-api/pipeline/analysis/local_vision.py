"""One loopback-only, authenticated llama.cpp process per analysis session."""
import atexit, base64, json, os, secrets, socket, subprocess, time, urllib.request
from contextlib import contextmanager
from pathlib import Path

class Vision:
    def __init__(self):
        self.proc=None
        self.failed=False
        self.http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        atexit.register(self.close)

    def close(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:self.proc.wait(5)
            except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait()
        self.proc=None

    def infer(self,cli,model,projector,image,description,schema):
        exe=cli.with_name('llama-server'+cli.suffix)
        if self.failed or not exe.exists():return
        try:
            if not self.proc:
                with socket.socket() as s:
                    s.bind(('127.0.0.1',0))
                    self.url='http://127.0.0.1:'+str(s.getsockname()[1])
                token=secrets.token_hex(24)
                self.headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'}
                ngl = os.getenv('VIGIL_GEMMA_NGL', '99').strip() or '99'
                vk_env = dict(os.environ, GGML_VK_FORCE_MAX_ALLOCATION_SIZE='268435456')
                vk_env['PATH'] = str(cli.parent) + os.pathsep + vk_env.get('PATH', '')

                def _launch(ngl_val: str, extra: list[str]) -> bool:
                    args = [str(exe), '-m', str(model), '--mmproj', str(projector), '--host', '127.0.0.1',
                            '--port', self.url.split(':')[-1], '--api-key', token, '-ngl', ngl_val, *extra,
                            '--jinja', '--no-warmup', '-t', '5', '-c', '4096', '-np', '1']
                    self.proc = subprocess.Popen(args, cwd=cli.parent, env=vk_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
                    start = time.monotonic()
                    while self.proc.poll() is None and time.monotonic() - start < 65:
                        try:
                            with self.http.open(urllib.request.Request(self.url + '/health', headers=self.headers), timeout=2):
                                return True
                        except OSError:
                            time.sleep(.25)
                    self.close()
                    return False

                # Try full Vulkan GPU offload first (LLM + mmproj vision), fall back to CPU only if GPU init fails
                if not _launch(ngl, []) and not _launch('0', ['--no-mmproj-offload']):
                    raise RuntimeError('Vision startup failed')
            payload={'messages':[{'role':'user','content':[
                {'type':'image_url','image_url':{'url':'data:image/png;base64,'+base64.b64encode(image.read_bytes()).decode()}},
                {'type':'text','text':description+' Use only these options: '+json.dumps({k:v['enum'] for k,v in schema['properties'].items()})+'. Return JSON only.'}]}],
                'temperature':0,'max_tokens':512,'chat_template_kwargs':{'enable_thinking':False},
                'response_format':{'type':'json_schema','json_schema':{'name':'scan','strict':True,'schema':schema}}}
            req=urllib.request.Request(self.url+'/v1/chat/completions',data=json.dumps(payload).encode(),headers=self.headers)
            with self.http.open(req,timeout=180) as r:
                obj=json.loads(json.load(r)['choices'][0]['message']['content'])
            if not isinstance(obj,dict) or not all(obj.get(k) in v['enum'] for k,v in schema['properties'].items()):
                raise ValueError('Invalid fields')
            return {k:obj[k] for k in schema['properties']}
        except (OSError,ValueError,RuntimeError,KeyError,IndexError,TypeError) as e:
            print('Using CLI fallback',type(e).__name__,flush=True)
            self.failed=True
            self.close()

session=Vision()
