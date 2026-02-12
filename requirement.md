解析 UVM simulation log，创建一个可交互的 log viewer 工具，用于查看和分析 simulation log。

log viewer 需要
- 能按时间、组件、文件、行号、日志级别等进行过滤和排序。
- 能正确处理单行和多行日志。
- 能支持在日志中搜索和跳转。

日志规模百万行到数千万行
部署方式是本地部署，支持 windows10 和 rocky8，并且没有管理员权限和sudo权限