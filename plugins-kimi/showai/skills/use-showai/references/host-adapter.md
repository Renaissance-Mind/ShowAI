# Kimi Work 展示适配

<!-- showai-host-delivery:start -->

- 使用当前 Widget 的工作区、大小上限与显示动作。已注册的工具可直接调用；当前会话提供 `select_tools` 且延迟加载时，一次选择用到的 ShowAI 工具。用 `show_component` 的 `delivery:"auto"` 取得 `fragment-file`。
- 核对 `display.reader:"bundled"` 和压缩大小，把回执的 `delivery.inline` 原样复制到该 Widget 的 `workspace/index.html`，执行显示动作。
- 新建或续改保存成功后用 `card_present` 取得原页卡片，将卡片的 `delivery.inline` 交给 Widget，并提供 `targets` 里的原页链接。用户要在聊天里读正文时用 `page_present`。缺少 Widget、超限或阅读器为 `cdn` 时查完整宿主适配。

<!-- showai-host-delivery:end -->

此插件声明 `SHOWAI_HOST_DISPLAY=fragment-file`。首次确认当前入口确有 Widget 能力，读取宿主提供的工作区、显示动作与大小限制；不猜固定路径。

show_component 使用 `delivery:"auto"`，取得真实 delivery.inline 后，把完整文件原样复制到当前 Widget 的 workspace/index.html，再执行宿主显示动作。更新时复用该 Widget。不要逐字重写 HTML，不把文件路径当作已显示。

Widget 使用离线阅读器。核对最终压缩字节与宿主限制（以当前宿主说明为准），并确认结果的 display.reader 为 bundled；为 cdn 时 display.readerReason 给出大小与上限，这个片段需要联网，按超限处理。delivery.compact 和 delivery.online 依赖联网，不能用于阻止联网的 Widget。超限时交付完整离线 HTML，或按用户明确的选区展示；保留完整源 Page。嵌入图片会让页面很快超限，结果没有 delivery.inline、只带 `inlineError` 时，用 page_read 的 `detail:"outline"` 取得块 ID，带一到三个不含大图的关键块的 blockIds 再调用一次。

正式 Page 的局部预览用 `page_present` 的 `blockIds`。只分享选区时用 `delivery.selection.html` 或 `delivery.selection.source`。旧运行时没有这两个文件时，按实际 page_export schema 带 blockIds、format:inline、components:bundled、reader:bundled 和宿主提供的 out。没有 Widget 时交付项目与页面身份及可用 HTML 文件。正文不输出其他宿主的展示引用。

用户要求编辑原页时，用 `workbench_page_url` 取得地址。当前宿主提供浏览器并能连接本机地址时，在其中打开原页。否则交付原页的 ShowAI App 链接。
