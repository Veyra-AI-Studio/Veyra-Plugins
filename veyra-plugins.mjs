#!/usr/bin/env node
import { openSync, readSync, closeSync } from 'node:fs';
import { validateManifest, importMcpTools, importOpenApi, fingerprintManifest } from './index.mjs';
function read(path) {
  if (typeof path !== 'string') throw new Error('Missing local JSON file');
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(128*1024+1);
    let size=0, n;
    while (size<buf.length && (n=readSync(fd,buf,size,buf.length-size,null))>0) size+=n;
    if (size>=buf.length) throw new Error('Input exceeds 128 KiB');
    return JSON.parse(buf.subarray(0,size).toString('utf8'));
  } finally { closeSync(fd); }
}
try {
  const [command, file, metadata, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error('Too many arguments');
  let out;
  if (command === 'validate' && !metadata) out=validateManifest(read(file));
  else if (command === 'fingerprint' && !metadata) out=fingerprintManifest(read(file));
  else if (command === 'import-mcp') out=importMcpTools(read(metadata),read(file));
  else if (command === 'import-openapi') out=importOpenApi(read(metadata),read(file));
  else throw new Error('Usage: veyra-plugins validate|fingerprint manifest.json OR import-mcp|import-openapi source.json metadata.json');
  process.stdout.write(JSON.stringify(out,null,2)+'\n');
} catch (err) {
  process.stderr.write('Invalid metadata: '+err.message+'\n');
  process.exitCode=1;
}
