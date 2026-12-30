<p align="center">
  <img src="public/fold.svg" alt="" width="80">
</p>

<h1 align="center">Fold</h1>

<p align="center">
  我不想为一个待办清单月月交钱，所以让 AI 给我写了一个。
</p>

<p align="center"><a href="README.md">English</a></p>

Fold 把任务存在你自己的电脑上，不用联网，也不用注册账号。同一个清单有三种视图：

- [看板](#看板)
- [甘特图](#甘特图)
- [环形图](#环形图)

## 看板

在分组之间拖动任务，或者把它拖到另一个任务上，变成子任务。每个任务的底色就是它的进度条。

![看板：在分组之间拖动任务，把一个任务变成子任务，设置优先级，勾选完成，再写一条笔记](docs/images/kanban.zh-CN.gif)

## 甘特图

在日期上拖选几天，就能安排一个任务。有先后关系的任务可以连起来。没有日期的任务，在底部等着。

![甘特图：拖选三天新建任务，移动并拉长任务条，把两个任务连起来，再把一个未安排的任务拖到日期上](docs/images/gantt.zh-CN.gif)

## 环形图

从中心往外，一圈一圈看整个项目：先是分组，再是任务，然后是子任务。优先级越高，扇区越宽。双击一个扇区，就把它放到中心细看。

![环形图：给一个扇区添加子任务，把一个任务放进另一个任务里，再把“写完剧本”放到中心](docs/images/radial.zh-CN.gif)

## 安装

| | 系统要求 | 安装方法 |
| --- | --- | --- |
| **Mac** | Apple 芯片，macOS 13 或更高版本 | 打开 DMG，把 Fold 拖进“应用程序”文件夹。 |
| **Windows**（实验性） | x64 | 运行 EXE，按提示安装。 |

> [!NOTE]
> Mac 版还没有经过 Apple 公证。Windows 安装程序没有签名，也没有在 Windows 上测试过。第一次打开 Fold 时，可能会看到安全警告。

其他内容请看[使用指南](docs/guide.zh-CN.md)，也可以[从源码构建 Fold](docs/development.md)（英文）。

## 许可证

[MIT](LICENSE)
