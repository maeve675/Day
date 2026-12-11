# 迁移到 D 盘

主项目目录：`D:\bf\maeve\Day`。

来源：`C:\Users\maeve\Documents\ChatGPT\Day`。迁移时复制全部源码、Git 元数据、项目技能、依赖与已有产物，10,931 个文件逐个通过 SHA-256 校验（1,788,995,134 字节）。校验记录在 `D:\bf\maeve\Day-migration-verification.json`。

后续 0.3.2 安装包配置、版本更新、测试与构建均在 D 盘执行。C 盘原目录因仍被进程占用而保留为旧副本，未强制关闭用户的应用；原目录的 `AGENTS.md` 已标明新工作位置。

安装包输出：`release\Day-Setup-0.3.2.exe`。运行 `npm run dist` 可重新构建 NSIS 安装包，`npm run dist:portable` 可构建便携版。

安装到当前用户的 `%LOCALAPPDATA%\Programs\Day`，创建桌面 / 开始菜单快捷方式并提供卸载入口。原有用户数据仍在 `%APPDATA%\Day`；安装和卸载均不会主动删除该目录中的记录。安装前请从托盘退出旧版。
