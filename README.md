# UVM Log Viewer 使用手册

## 1. 项目简介
UVM Log Viewer 是一个本地静态网页工具，用于解析与分析 UVM 仿真日志，支持百万行级别日志浏览、过滤和对象内容查看。

## 2. 快速开始
1. 进入目录并启动本地服务：
   ```bash
   cd /home/fpga/work/log_viewer
   python3 -m http.server 8000
   ```
2. 浏览器访问 `http://localhost:8000`。
3. 点击“选择日志文件”加载 `.log/.txt` 文件。

## 3. 界面说明
- 左侧：过滤器（级别、时间、组件、表达式过滤）。
- 中间：日志主表（行号/时间/级别/文件/文件行号/组件/ID/消息）。
- 右侧：详情侧边栏。
  - 结构化视图：多行 class object 的变量树（支持展开/折叠）。
  - 原始文本：完整原文（支持高亮搜索与复制）。

## 4. 过滤功能
### 4.1 常规过滤
- 级别：INFO/WARNING/ERROR/FATAL/UNKNOWN。
- 时间范围：按 ns 数值过滤。
- 组件：组件树勾选过滤。

### 4.2 表达式过滤（单输入框）
关键词输入框支持字段表达式：
- 字段：`FILE` `LINE` `MSG` `ID` `COMP`（常用）
- 逻辑与：`&` 或 `AND`
- 逻辑或：`|` 或 `OR`
- 通配符：`*`（任意长度）、`?`（单字符）

示例：
```text
FILE=*driver.sv & LINE=300 & MSG=*trans* & ID=get_trans
ID=get_trans | MSG=*get_trans*
COMP=*masters[0]* & MSG=*timeout*
```
说明：不带字段名时默认按 `MSG=...` 处理。

## 5. 多行消息与对象查看
- 主表中多行消息显示为两行：
  - 第 1 行：原 message
  - 第 2 行：`[MULTILINE] ...` 元信息
- 点击该行后，右侧侧边栏显示完整多行内容。
- 对于 class/object 表格，会自动解析为树状变量结构，便于查看层级关系。

## 6. 交互能力
- 消息换行开关：`消息换行: 开/关`
- 列宽拖拽：拖动表头分隔条，宽度会保存到 `localStorage`
- 跳转定位：`jumpToLine(lineNumber)`（控制台调用）
- 详情搜索：仅在当前侧边栏内容内搜索并高亮
- 复制详情：一键复制当前详情全文

## 7. 常见问题
- 看不到日志尾部：请确认是否勾选 `UNKNOWN`。仿真尾部统计/结束信息通常属于 UNKNOWN。
- 过滤无结果：逐步减少条件，先验证单个条件（如 `ID=get_trans`）。
- 页面没更新：强制刷新浏览器（`Ctrl+Shift+R`）。

## 8. 开发说明
- 纯静态前端，无构建步骤。
- 主要代码：`js/parser.js`（解析/过滤）、`js/app.js`（UI状态与交互）、`js/utils.js`（虚拟列表与工具函数）。

## 9. Transaction CSV 导出脚本
仓库提供脚本将 log 中解析到的 transaction 导出为透视 CSV：

```bash
node tools/export_transactions_csv.js \
  --input uvs_run_axi3_master_wr_rd_reorder_test.log \
  --output transactions.csv
```

参数：
- `--input`：输入日志文件路径（必填）
- `--output`：输出 CSV 路径（必填）
- `--sep`：同一时间同一类型下多个 transaction id 的分隔符，默认 `;`
- `--time-unit`：`ns` 或 `raw`（当前都输出解析到的时间值）

输出规则：
- 第 1 列固定为 `time`
- 后续每列为一个 `trans_type`（例如 `READ`、`N/A`）
- 单元格内容为 `type-ID`（来自对象首行的 `Type` 与 `Value`，例如 `uvvip_axi_master_transaction-@2002`）
- 多个值按 `;` 拼接
- 若无法提取 `type` 或 object ID，写入 `N/A`
