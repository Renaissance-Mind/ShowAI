import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { InkKernelProvenance } from './compiled-ink.mjs';

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

it.each([
  ['ink', 'showai_ink.cpp'],
  ['boundary', 'boundary-kernel.cpp'],
  ['coverage', 'coverage-kernel.cpp'],
])('pins the checked-in %s WASM and its C++ sources', async (kernel, entry) => {
  const module = await import(`./${kernel}-kernel-wasm.mjs`);
  const provenance: Pick<InkKernelProvenance, 'sourceHashes' | 'bytes' | 'wasmSha256'> =
    module[`${kernel}KernelProvenance`];
  const wasm = Buffer.from(module[`${kernel}KernelWasmBase64`], 'base64');
  expect(wasm.length).toBe(provenance.bytes);
  expect(sha256(wasm)).toBe(provenance.wasmSha256);
  expect(Object.keys(provenance.sourceHashes)).toContain(entry);
  for (const [name, expected] of Object.entries(provenance.sourceHashes)) {
    const source = readFileSync(new URL(name, import.meta.url));
    expect(sha256(source), `${kernel} WASM source: ${name}`).toBe(expected);
  }
});
