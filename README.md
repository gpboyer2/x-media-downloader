# [X媒体下载] 帖子 / 评论 一键下载

独立于 `x-bookmark-vault` 的新油猴脚本。在每条 X 帖子与每条评论的右上角、收藏星标的旁边，加一个下载按钮：

- **点帖子右上角的下载** → 只下这条帖子自己的图片 / 视频
- **点某条评论的下载** → 只下那条评论自己的图片 / 视频
- 每条帖子、每条评论各自独立一个按钮，互不干扰，引用帖（引用块里内嵌的帖子）一律跳过
- **下载过的条目按钮变成绿色 ✓**，鼠标悬停显示文件数与下载时间，下次一眼认出来

## 与 x-bookmark-vault 的关系

- 选择器、`visibleArticles()`、绝对定位在帖子右上角、`MutationObserver + setInterval` 自愈机制，全部照抄 `x-bookmark-vault`，X 改版时只改脚本顶部的 `SEL` 即可。
- 按钮样式同样做成圆形半透明小圆，放在 `right:118px`，与收藏星标（`right:86px`）并排、不重叠。
- **不修改** `x-bookmark-vault` 的任何代码，两个脚本可同时运行。

## 安装

1. 安装 Tampermonkey（浏览器扩展）。
2. 打开 Tampermonkey 管理面板 → 「添加新脚本」。
3. 把 [`x-media-download.user.js`](./x-media-download.user.js) 的全部内容粘贴进去，保存。
4. 打开任意 `https://x.com/...` 或 `https://twitter.com/...` 页面，帖子 / 评论右上角会出现蓝色 `⬇` 按钮。

> 也支持直接打开 `x-media-download.user.js` 的本地文件，Tampermonkey 会弹出安装页点「安装」。

## 下载文件命名

与命令行下载器统一，不再带日期前缀：

```
@作者_推文ID_序号.扩展名
```

- 同一帖多图时序号递增，互不覆盖；单条评论也按同样格式命名
- 图片统一取原图（`name=orig`），视频取最高码率 mp4

## 下载记录（存在油猴存储里）

「下载过什么」记在**油猴扩展存储**（`GM_setValue`），不放在站点存储里：

| 存储 | 谁清得掉 | 本脚本怎么用 |
|---|---|---|
| 站点 `localStorage` / `IndexedDB` | 清除浏览数据、清站点数据、退出登录 | 只是镜像副本 |
| 油猴扩展存储（GM_setValue） | 只在删/重装油猴、换 Chrome 配置时才动 | **主存储** |

读取时两份取并集，任一边被清掉另一边都能把记录捞回来。记录按推文 ID 存，帖子与评论共用一个库：

```
{ "2126647291960545664": { tweetId, handle, kind: "post"|"reply",
                           files: [{name, bytes}], savedAt, source } }
```

**备份出口**（油猴菜单里，点浏览器工具栏的 Tampermonkey 图标可见）：

- 📊 下载记录：查看统计
- 💾 下载记录：导出 JSON 备份 → 落到下载目录，可以自己存到网盘/仓库
- 📥 下载记录：从 JSON 恢复 → 换机、重装、清空后一键找回
- 🗑 下载记录：清空标记（只清 ✓ 和记录，不删磁盘上的文件）

> 天然兜底：下载文件名里已经含 `@作者_推文ID`，即使记录全丢，扫一遍 `~/Downloads/@账号/` 也能重建。

## 媒体来源（两级）

1. **页面 DOM**（主路径，不联网）：扫描该 `<article>` 自己的 `<img>` / `<video>`，引用块与头像一律排除。
2. **GraphQL 补全**（有视频或 DOM 抓不到媒体时触发）：用页面登录态调 X 自带的 `TweetResultByRestId`，取该条帖子的完整媒体清单（含视频各清晰度），接口失败自动退回 DOM。

> GraphQL 那段沿用同目录 `0-ppll/ppll-tampermonkey/x-bookmark.js` 的实测实现（queryId 运行时从 client-web JS 包里自动发现，写死值仅作兜底）。

## 自测

- 本地 fixture 断言（无头 Chrome，36 项全过）：按钮注入、引用帖排除、头像排除、图片取原图、文件名格式、媒体去重合并；记录写入油猴存储、localStorage 镜像、同 ID 文件数累加、脏 ID 拒绝、✓ 标记切换、导出/清空/恢复全链路。
- 真实 X 列表页端到端：按钮随收藏星标同批出现、点击后 `~/Downloads` 落地原图并写入记录。

```bash
node --check x-media-download.user.js   # 语法检查
```

## 源码结构（构建后仍是单文件）

油猴只认单文件脚本，所以源码按职责拆在 `src/`，构建时按 `src/manifest.json` 顺序拼接：

```
src/utils/index.js   公共小工具：sleep / dedupe / origUrl / 时间格式化 / 扩展名推断
src/guard.js         只在 X 普通网页运行
src/config.js        选择器与配置（X 改版只改这里）
src/identity.js      帖子身份：ID / 作者 / 类型
src/dom-media.js     从 DOM 取媒体（不联网的主路径）
src/graphql.js       页面自带 GraphQL：单帖完整媒体
src/parse.js         解析一条帖子 / 一条评论的媒体
src/records.js       下载记录：油猴存储 + localStorage 双写
src/download.js      下载与命名
src/toast.js         提示
src/buttons.js       每条帖子 / 评论的下载按钮
src/menu.js          油猴菜单：查看 / 导出 / 恢复 / 清空
src/styles.js        样式
src/boot.js          启动与自愈
scripts/build.mjs    拼接构建（--check 只校验）
```

改完源码跑 `npm run build` 重新生成 `x-media-download.user.js`；`npm test` 会先校验产物与源码是否同步。
