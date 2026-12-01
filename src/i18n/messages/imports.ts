import { defineMessages } from "../index";

export default defineMessages("imports", {
  "zh-CN": {
    title: "导入 {name}",
    importer: "格式",
    destination: "位置",
    folders: "文件夹",
    pages: "页面",
    databases: "数据库",
    resources: "附件",
    resourceSize: "{count}（{size}）",
    warnings: "提示（{count}）",
    unmatchedRowPages:
      "无法确定“{title}”的全部行与详情页如何对应。未确定的关联已留空，CSV 记录和详情页正文均已保留。",
    wordEquationXml:
      "第 {number} 个公式含有无法转换的结构或位置（{element}），已在页面中保留其 Office Math XML。",
    wordPartEquations: "来自 {part} 的公式",
    problems: "未导入（{count}）",
    start: "导入",
    stop: "停止",
    stopping: "正在停止",
    close: "关闭",
    open: "打开",
    progress: "导入进度",
    done: "已导入 {pages} 个页面",
    stopped: "已停止：导入了 {pages} 个页面",
    unsupported: "未导入 {names}：没有可读取这种文件的导入方式。",
    tooLarge: "拖入的文件共 {size}，超过 {limit}；请通过「导入文件…」选择。",
  },
  en: {
    title: "Import {name}",
    importer: "Format",
    destination: "Into",
    folders: "Folders",
    pages: "Pages",
    databases: "Databases",
    resources: "Attachments",
    resourceSize: "{count} ({size})",
    warnings: "Notes ({count})",
    unmatchedRowPages:
      "Could not match all records titled “{title}” to their detail pages. Uncertain links were left empty. The CSV records and detail pages were kept.",
    wordEquationXml:
      "Equation {number} uses an unsupported structure or location ({element}). Its Office Math XML was kept on the page.",
    wordPartEquations: "Equations from {part}",
    problems: "Not imported ({count})",
    start: "Import",
    stop: "Stop",
    stopping: "Stopping",
    close: "Close",
    open: "Open",
    progress: "Import progress",
    done: "Pages imported: {pages}",
    stopped: "Stopped; pages imported: {pages}",
    unsupported: "Not imported: {names}. No importer reads these files.",
    tooLarge:
      "The dropped files total {size}, over {limit}; choose them with Import file… instead.",
  },
});
