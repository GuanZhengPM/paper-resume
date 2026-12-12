'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { start } = require('../lib/server');
const store = require('../lib/document-store');
const library = require('../lib/library');
const templates = require('../lib/templates');

async function fixture(t) {
  const dir = path.resolve('tmp/tests', randomUUID());
  const file = path.join(dir, 'resume.paper.json');
  const server = start({file,port:0,quiet:true});
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  async function api(route, data, status = 200) {
    const options = data === undefined ? {} : {
      method: route.startsWith('/api/document?') ? 'PUT' : 'POST',
      headers: {'Content-Type':'application/json'}, body: JSON.stringify(data)
    };
    const response = await fetch(url + route, options);
    const value = await response.json();
    assert.equal(response.status, status, JSON.stringify(value.error));
    return value;
  }
  const draft = (from='projects',id=randomUUID()) => '?id=' + id + '&from=' + from;
  return {file,dir,url,api,draft};
}

test('opening, polling and unchanged updates leave no library records or directories', async t => {
  const {file,dir,api,draft} = await fixture(t);
  for (const from of ['projects','internship','academic','bilingual','blank']) {
    const route = '/api/document' + draft(from);
    const doc = await api(route);
    assert.equal(doc.unsaved,true);
    assert.equal(doc.revision,store.revision(templates.example(from)));
    assert.equal(doc.fileName,from === 'blank' ? '新简历' : library.displayName(doc,{}));
    assert.deepEqual(await api(route),doc);
    assert.deepEqual(await api(route,{expectedRevision:doc.revision,document:doc}),doc);
    await api(route,{expectedRevision:'stale',document:doc},409);
    await api(route,{expectedRevision:doc.revision,document:{markdown:'::: center\ninvalid'}},400);
  }
  assert.deepEqual(library.list(file),[]);
  assert.equal(fs.existsSync(dir),false);
});

test('the first edit creates the requested ID once and stale or ambiguous requests cannot replace it', async t => {
  const {file,api,draft} = await fixture(t);
  const primary = store.commit(file,{markdown:'# 原始文档'},null).document;
  const id = randomUUID(), query = draft('blank',id), route='/api/document'+query;
  const initial = await api(route);
  const changed = await api(route,{expectedRevision:initial.revision,operations:[{op:'set-markdown',markdown:'# 李四\n新增正文'}]});
  assert.equal(changed.fileName,'李四');
  assert.ok(!changed.unsaved);
  assert.equal(store.load(library.resolve(file,id)).revision,changed.revision);
  assert.deepEqual(await api(route),changed);
  assert.deepEqual(await api('/api/document?id='+id),changed);
  assert.deepEqual(await api('/api/document'+draft('academic',id)),changed);
  await api(route,{expectedRevision:initial.revision,document:initial},409);
  const next=await api(route,{expectedRevision:changed.revision,document:{markdown:'# 李四\n新内容'}});
  assert.equal(next.markdown,'# 李四\n新内容');
  for (const bad of ['?from=projects','?id=primary&from=projects','?id=..%2Fother&from=blank',
    '?id='+'a'.repeat(36)+'&from=projects',draft('research'),draft('__proto__'),draft(''),draft('blank')+'&from=projects',draft('blank')+'&id=primary']) {
    await api('/api/document'+bad,undefined,400);
  }
  await api('/api/document?id=primary&from=projects',{expectedRevision:primary.revision,document:initial},400);
  assert.equal(store.load(file).revision,primary.revision);
  assert.equal(store.load(library.resolve(file,id)).revision,next.revision);
  assert.equal(library.list(file).length,2);
});

test('a draft name change requires a revision; the resulting document retains that explicit name', async t => {
  const {file,api,draft}=await fixture(t);
  const id=randomUUID(), query=draft('projects',id), doc=await api('/api/document'+query);
  const rename='/api/rename'+query;
  await api(rename,{name:'新文件'},409);
  await api(rename,{name:'新文件',expectedRevision:'outdated'},409);
  await api(rename,{name:'   ',expectedRevision:doc.revision},400);
  assert.ok((await api(rename,{name:doc.fileName,expectedRevision:doc.revision})).document.unsaved);
  assert.equal(fs.existsSync(library.root(file)),false);
  const result=await api(rename,{name:'产品版',expectedRevision:doc.revision});
  assert.equal(result.id,id);
  assert.equal(result.document.fileName,'产品版');
  assert.ok(!result.document.unsaved);
  const saved=await api('/api/document'+query,{document:{markdown:'# 张三'},expectedRevision:doc.revision});
  assert.equal(saved.fileName,'产品版');
  assert.equal(library.list(file).length,1);
  assert.equal((await api('/api/rename?id='+id,{name:'正式版'})).name,'正式版');
});

test('preview, download and template preview use shared artifacts without materializing a draft', async t => {
  const {file,url,dir,api,draft}=await fixture(t);
  // Keep this HTTP/cache test independent of browser availability. The rendering
  // and integration suites exercise the real PDF pipeline.
  const image={id:'照片:example',kind:'照片',height:20,width:15,pageHeight:297,pageWidth:210};
  function report(prefix) {
    assert.equal(path.dirname(prefix),path.join(dir,'.paper-previews'));
    fs.mkdirSync(path.dirname(prefix),{recursive:true});
    const artifacts={pdf:prefix+'.pdf',basePdf:prefix+'.base.pdf'};
    fs.writeFileSync(artifacts.pdf,'PDF');
    fs.writeFileSync(artifacts.basePdf,'BASE');
    return {actualPages:1,images:[image],overflow:[],artifacts};
  }
  let renders=0;
  t.mock.method(require('../lib/render'),'createSession',async()=>({
    measure:async (doc,{prefix})=>{renders++;return report(prefix);}, close:async()=>{}
  }));
  t.mock.method(require('../lib/autolayout'),'layout',async (document,{output,mode})=>({
    fits:true,document:mode==='smart'?{...document,markdown:document.markdown+'\n排版'}:document,report:report(output)
  }));
  const id=randomUUID(),query=draft('internship',id),doc=await api('/api/document'+query);
  const preview=await api('/api/preview'+query);
  await api('/api/preview'+draft('internship'));
  for (const [route,expected] of [[preview.pdfUrl,'PDF'],[preview.basePdfUrl,'BASE']]) {
    assert.equal(new URL(route,url).searchParams.get('from'),'internship');
    const response=await fetch(url+route+'&download=1');
    assert.equal(await response.text(),expected);
    assert.match(decodeURIComponent(response.headers.get('Content-Disposition')),/李四.pdf/);
  }
  assert.equal(renders,1);
  const request={expectedRevision:doc.revision,template:'projects'};
  const proposal=await api('/api/template'+query,{...request,preview:true});
  assert.equal(Buffer.from(proposal.pdf,'base64').toString(),'PDF');
  assert.deepEqual(await api('/api/document'+query),doc);
  const reset=await api('/api/image-position'+query,{expectedRevision:doc.revision,imageId:image.id,position:null});
  assert.ok(reset.document.unsaved);
  assert.equal(fs.existsSync(library.root(file)),false);
  const moved=await api('/api/image-position'+query,{expectedRevision:doc.revision,imageId:image.id,position:{page:1,x:12,y:14}});
  assert.equal(store.load(library.resolve(file,id)).settings.imagePositions[image.id].x,12);
  assert.ok(!moved.document.unsaved);
  await api(preview.pdfUrl,undefined,409);
  const applied=await api('/api/template'+draft('internship'),request);
  assert.equal(applied.document.settings.templateId,'projects');
  assert.ok(!applied.document.unsaved);
  const arranged=await api('/api/layout'+draft('internship'),{expectedRevision:doc.revision});
  assert.match(arranged.document.markdown,/排版/);
  assert.equal(library.list(file).length,3);
  assert.equal(fs.existsSync(file),false);
});

test('inserting a photo creates a separate document and rejects symlinked library IDs', async t => {
  const {file,dir,api,draft}=await fixture(t);
  const query=draft('blank'),doc=await api('/api/document'+query);
  const data=fs.readFileSync('templates/portrait.png').toString('base64');
  const result=await api('/api/image'+query,{kind:'photo',expectedRevision:doc.revision,data});
  assert.match(result.document.markdown,/!\[证件照\]\(assets\//);
  assert.equal(library.list(file).length,1);
  const alias=randomUUID();
  const outside=path.join(dir,'outside-library');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside,path.join(library.root(file),alias),'junction');
  await api('/api/document'+draft('projects',alias),undefined,400);
  assert.deepEqual(fs.readdirSync(outside),[]);
  assert.equal(fs.existsSync(file),false);
});

test('a failed preview startup does not prevent the next PDF download', async t=>{
  const {url,file,draft,api}=await fixture(t);
  const query=draft('projects');
  let starts=0;
  t.mock.method(require('../lib/render'),'createSession',async()=>{
    if(++starts<=2)throw Object.assign(new Error('simulated launch failure'),{code:'BROWSER_LAUNCH_FAILED'});
    return {
      async measure(doc,{prefix}){
        fs.mkdirSync(path.dirname(prefix),{recursive:true});
        fs.writeFileSync(prefix+'.pdf','available');
        return {actualPages:1,artifacts:{pdf:prefix+'.pdf'}};
      },
      async close(){}
    };
  });
  await api('/api/preview'+query,undefined,400);
  const response=await fetch(url+'/api/pdf'+query+'&download=1');
  assert.equal(response.status,200);
  assert.equal(await response.text(),'available');
  assert.equal(starts,3);
  assert.equal(library.list(file).length,0);
});
