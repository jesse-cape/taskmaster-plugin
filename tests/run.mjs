import esbuild from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const result = await esbuild.build({
	entryPoints: ['tests/actions.test.ts'],
	bundle: true,
	platform: 'node',
	format: 'esm',
	write: false,
	sourcemap: 'inline',
	external: ['node:test', 'node:assert/strict'],
});

const outfile = result.outputFiles?.[0];
if (!outfile) {
	throw new Error('Test bundle was empty.');
}

const dir = await mkdtemp(join(tmpdir(), 'taskmaster-test-'));
const file = join(dir, 'actions.test.mjs');
await writeFile(file, outfile.text);

const child = spawn(process.execPath, ['--test', file], { stdio: 'inherit' });
const code = await new Promise((resolve) => {
	child.on('exit', resolve);
});
process.exit(code ?? 1);
