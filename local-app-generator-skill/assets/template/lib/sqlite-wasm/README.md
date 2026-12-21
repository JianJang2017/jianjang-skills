# sqlite-wasm 文件

此目录需要放置 `@sqlite.org/sqlite-wasm` 的发行文件。

## 安装步骤

1. 下载 `@sqlite.org/sqlite-wasm` 包：
   ```bash
   npm pack @sqlite.org/sqlite-wasm
   tar -xzf sqlite.org-sqlite-wasm-*.tgz
   ```

2. 将以下文件复制到此目录：
   - `package/sqlite3.js` → `sqlite3.js`
   - `package/sqlite3.wasm` → `sqlite3.wasm`

3. 删除下载的 tgz 和 package 目录。

4. 复制 LICENSE 文件：
   ```bash
   cp package/LICENSE ./LICENSE
   ```

## 用途

这些文件用于浏览器端的 SAHPool VFS 存储，实现增量写盘，
避免每次写入都序列化整个数据库。

## 许可证

sqlite-wasm 使用 Apache-2.0 许可证。详见 LICENSE 文件。
