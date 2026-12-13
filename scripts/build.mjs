#!/usr/bin/env node
/**
 * 把 src/ 下的分节源码拼成 Tampermonkey 用的单文件脚本。
 *
 * 油猴只认单文件（@grant/@match 头必须在最前），所以源码按职责拆开、构建时按
 * src/manifest.json 的顺序拼接。顺序即依赖顺序，别随手改。
 *
 *   node scripts/build.mjs           # 生成 x-media-download.user.js
 *   node scripts/build.mjs --check   # 只校验产物与源码是否同步
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'x-media-download.user.js')

/** 按 manifest 顺序拼出完整脚本。 */
export function build() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'))
  const header = fs.readFileSync(path.join(ROOT, 'src', '_header.txt'), 'utf8')
  const tail = fs.readFileSync(path.join(ROOT, 'src', '_tail.txt'), 'utf8')
  const body = manifest
    .map(entry => fs.readFileSync(path.join(ROOT, entry.file), 'utf8').replace(/\n$/, '\n'))
    .join('')
  return header + body + tail
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const next = build()
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : ''
    if (current !== next) {
      console.error('产物与 src/ 不同步：跑 `node scripts/build.mjs` 重新生成')
      process.exit(1)
    }
    console.log('产物与源码同步')
  } else {
    fs.writeFileSync(OUT, next)
    console.log(`wrote ${path.basename(OUT)} (${next.length} bytes)`)
  }
}
