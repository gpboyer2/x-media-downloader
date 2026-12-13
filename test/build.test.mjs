import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'x-media-download.user.js')

test('产物与 src/ 同步', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs'), '--check'], { encoding: 'utf8' })
})

test('产物仍是合法的油猴脚本', () => {
  const text = fs.readFileSync(OUT, 'utf8')
  assert.ok(text.startsWith('// ==UserScript=='), '必须保留 UserScript 头')
  assert.ok(text.includes('// @grant        GM_setValue'), 'GM 存储授权不能丢')
  assert.ok(text.includes("(function () {\n  'use strict';"), '必须保留 IIFE 包装')
  assert.ok(text.trimEnd().endsWith('})();'), '必须保留收尾')
  for (const section of ['0. 只在 X', '2. 小工具', '7. 下载记录', '10. 每条帖子', '13. 启动']) {
    assert.ok(text.includes(section), `缺少分节：${section}`)
  }
})

test('每个源码模块都在 manifest 里且非空', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'))
  assert.ok(manifest.length >= 10)
  for (const entry of manifest) {
    const file = path.join(ROOT, entry.file)
    assert.ok(fs.existsSync(file), `缺少 ${entry.file}`)
    assert.ok(fs.statSync(file).size > 0, `${entry.file} 是空的`)
  }
  const utils = manifest.find(e => e.file === 'src/utils/index.js')
  assert.ok(utils, '公共小工具必须在 src/utils/ 下')
})
