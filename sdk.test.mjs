import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {validateManifest,importMcpTools,importOpenApi,fingerprintManifest,createReviewReceipt,matchesReviewReceipt} from './index.mjs';
const load = name => JSON.parse(readFileSync(new URL('./'+name,import.meta.url)));
const manifest = () => load('manifest.json');
const metadata = () => load('metadata.json');
test('native manifest normalization is nonmutating',()=>{
  const m=manifest(); assert.deepEqual(validateManifest(m),m);
  assert.notEqual(validateManifest(m),m);
});
test('MCP capture imports only schema metadata and treats hints as untrusted',()=>{
  const m=load('mcp-tools.json'); m.result.tools[0].annotations={readOnlyHint:true};
  const got=importMcpTools(metadata(),m);
  assert.equal(got.source,'mcp'); assert.deepEqual(got.permissions,['network:external','write:external']);
  assert.deepEqual(got.tools[0],{name:m.result.tools[0].name,description:m.result.tools[0].description,inputSchema:m.result.tools[0].inputSchema});
});
test('partial MCP lists and unsupported URLs rejected',()=>{
  const m=load('mcp-tools.json'); m.result.nextCursor='next'; assert.throws(()=>importMcpTools(metadata(),m));
  assert.throws(()=>importMcpTools(metadata(),'https://example.com'));
});
test('OpenAPI splits parameter locations, retaining required information',()=>{
  const m=importOpenApi(metadata(),load('openapi.json'));
  const schema=m.tools[0].inputSchema;
  assert.deepEqual(schema.required,['path']); assert.deepEqual(schema.properties.path.required,['city']);
  assert.deepEqual(schema.properties.query.properties.units.enum,['metric','imperial']);
});
test('OpenAPI overrides path-level parameter, retains JSON body',()=>{
  const input=load('openapi.json');
  const p=input.paths['/weather/{city}']; p.parameters=[{name:'city',in:'path',required:true,schema:{type:'integer'}}];
  p.get.requestBody={required:true,content:{'application/json':{schema:{type:'object',properties:{count:{type:'integer'}}}}}};
  const m=importOpenApi(metadata(),input).tools[0].inputSchema;
  assert.equal(m.properties.path.properties.city.type,'string'); assert.deepEqual(m.required,['path','body']);
});
test('reject OpenAPI references, missing operationId and secret-shaped transport params',()=>{
  const input=load('openapi.json'); input.paths['/weather/{city}'].get.parameters=[{in:'header',name:'authorization',schema:{type:'string'}}];
  assert.throws(()=>importOpenApi(metadata(),input),/Header/);
  input.paths['/weather/{city}'].get.parameters=[{$ref:'#/components/parameters/x'}];
  assert.throws(()=>importOpenApi(metadata(),input),/references/);
  delete input.paths['/weather/{city}'].get.operationId;
  assert.throws(()=>importOpenApi(metadata(),input),/operationId/);
});
test('reject prototype pollution, arbitrary scripts, duplicates, references, excess length',()=>{
  const m=manifest(); m.command='curl'; assert.throws(()=>validateManifest(m),/Unexpected/);
  const m2=manifest(); m2.tools.push(m2.tools[0]); assert.throws(()=>validateManifest(m2),/Duplicate/);
  const m3=manifest(); m3.tools[0].inputSchema.properties.text={$ref:'https://example.com/schema'}; assert.throws(()=>validateManifest(m3),/references/);
  const m4=manifest(); m4.tools[0].inputSchema.properties=JSON.parse('{"__proto__":{"type":"string"}}'); assert.throws(()=>validateManifest(m4),/Unsafe/);
  const m5=manifest(); m5.description='x'.repeat(130*1024); assert.throws(()=>validateManifest(m5),/128 KiB/);
});
test('reject auth URLs, underdeclared permissions and schema defaults',()=>{
  const m=manifest(); m.homepage='https://user:pass@example.com'; assert.throws(()=>validateManifest(m),/credentials/);
  const m2=manifest(); m2.source='mcp'; assert.throws(()=>validateManifest(m2),/requires/);
  const m3=manifest(); m3.tools[0].inputSchema.properties.text.default='secret'; assert.throws(()=>validateManifest(m3),/defaults/);
});
test('review requires explicit confirmation and exact declared permission list',()=>{
  const m=manifest();
  assert.throws(()=>createReviewReceipt(m));
  assert.throws(()=>createReviewReceipt(m,{confirmed:true,approvedTools:['summarize'],approvedPermissions:[]}));
  assert.throws(()=>createReviewReceipt(m,{confirmed:true,approvedTools:['other'],approvedPermissions:['read:public']}));
  const receipt=createReviewReceipt(m,{confirmed:true,approvedTools:['summarize'],approvedPermissions:['read:public']});
  assert.equal(matchesReviewReceipt(m,receipt),true);
  m.description='Changed'; assert.equal(matchesReviewReceipt(m,receipt),false);
});
test('fingerprints are independent of object key order',()=>{
  const m=manifest(); assert.equal(fingerprintManifest(m),fingerprintManifest(Object.fromEntries(Object.entries(m).reverse())));
});
test('CLI runs from local files',()=>{
  const stdout=execFileSync(process.execPath,['veyra-plugins.mjs','import-mcp','mcp-tools.json','metadata.json'],{encoding:'utf8'});
  assert.equal(JSON.parse(stdout).source,'mcp');
  const openapi=execFileSync(process.execPath,['veyra-plugins.mjs','import-openapi','openapi.json','metadata.json'],{encoding:'utf8'});
  assert.equal(JSON.parse(openapi).source,'openapi');
});
test('explicit local metadata install/remove does not mutate inputs or authorize execution',async()=>{
  const {installManifest,removeManifest}=await import('./index.mjs');
  const registry=[]; const m=manifest();
  const review={confirmed:true,approvedTools:['summarize'],approvedPermissions:['read:public']};
  assert.throws(()=>installManifest(registry,m,{}));
  const installed=installManifest(registry,m,review);
  assert.equal(registry.length,0); assert.equal(installed.length,1);
  assert.equal(matchesReviewReceipt(installed[0].manifest,installed[0].receipt),true);
  assert.throws(()=>installManifest(installed,m,review),/existing/);
  assert.deepEqual(removeManifest(installed,m.id),[]);
  assert.equal(installed.length,1);
});

test('SDK rejects sparse or non-JSON arrays and keys without silently discarding data',()=>{
  const sparse=manifest();
  sparse.tools[0].inputSchema.required=Array(1);
  assert.throws(()=>validateManifest(sparse),/dense plain JSON|plain JSON/);
  const extra=manifest();
  extra.permissions.undeclared='not part of the JSON representation';
  assert.throws(()=>validateManifest(extra),/dense plain JSON|plain JSON/);
  const custom=manifest();
  Object.setPrototypeOf(custom.permissions,Object.create(Array.prototype));
  assert.throws(()=>validateManifest(custom),/dense plain JSON|plain JSON/);
  const hidden=manifest();
  hidden.tools[0].inputSchema[Symbol('hidden')]='not part of JSON';
  assert.throws(()=>validateManifest(hidden),/plain JSON/);
  const imported=load('mcp-tools.json');
  imported.result.tools.length=1000;
  assert.throws(()=>importMcpTools(metadata(),imported),/complex|dense plain JSON/);
});
test('review receipts cannot be created from sparse or non-JSON approvals',()=>{
  const m=manifest();
  const confirmed={confirmed:true,approvedTools:['summarize'],approvedPermissions:['read:public']};
  const missingTool={...confirmed,approvedTools:Array(1)};
  assert.throws(()=>createReviewReceipt(m,missingTool),/dense plain JSON|declared tools/);
  const missingPermission={...confirmed,approvedPermissions:Array(1)};
  assert.throws(()=>createReviewReceipt(m,missingPermission),/dense plain JSON|declared permission/);
  const extra=[...confirmed.approvedTools];
  extra.note='ignored metadata';
  assert.throws(()=>createReviewReceipt(m,{...confirmed,approvedTools:extra}),/dense plain JSON|plain JSON/);
  const valid=createReviewReceipt(m,confirmed);
  assert.ok(matchesReviewReceipt(m,valid));
  assert.deepEqual(valid.approvedTools,['summarize']);
  assert.deepEqual(valid.approvedPermissions,['read:public']);
});
