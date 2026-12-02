import { build } from 'esbuild';
import { builtinModules } from 'node:module';
await build({ entryPoints: ['companion/src/main.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'es2021', outfile: 'companion/main.js', external: ['obsidian', 'electron', ...builtinModules, ...builtinModules.map((name) => `node:${name}`)], minify: true, legalComments: 'eof' });
