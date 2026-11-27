/**
 * 18 块功能碑的名册（故事顺序 = 罗盘顺序）。无任何 import：index.ts 用它生成本章 DOM，
 * chapter / StoneField 用同一份数据，章名与卖点取自 docs/feature-map.md。
 */
export interface StoneSpec {
  /** Story chapter id the stone links to (data-goto). */
  id: string;
  name: string;
  /** One-line pitch from docs/feature-map.md. */
  tag: string;
  /** Stone height (m). */
  h: number;
}

/** Story order, clockwise from the right-hand gate stone when seen from the south. */
export const STONES: readonly StoneSpec[] = [
  { id: 'workbench', name: '工作台', tag: '对话在中间，这台机器的一切在右边。', h: 12 },
  { id: 'transcript', name: '转录与工具卡', tag: '每一步都写着它想干什么。', h: 8 },
  { id: 'selection', name: '输入与选区', tag: '选中一句话，就是一次提问。', h: 7.5 },
  { id: 'views', name: '视图', tag: '不只回文字，直接递给你表单和图表。', h: 10 },
  { id: 'artifacts', name: 'Artifacts', tag: '页面、画布、PPT、Word，直接交作业。', h: 7 },
  { id: 'files', name: '文件预览', tag: 'PDF、Excel、3D 模型，点开就看。', h: 6 },
  { id: 'takeover', name: '远程桌面与接管', tag: '它卡在验证码时，你伸手一接就行。', h: 9 },
  { id: 'projects', name: '项目', tag: '一屏看懂仓库、线程、PR 和花销。', h: 10.5 },
  { id: 'memory', name: '记忆 · GitHub · SSH', tag: '记得住、推得了、连得上。', h: 9 },
  { id: 'orb', name: '执行环境 orb', tag: '一个线程，一台专属机器，用完即冻。', h: 6.5 },
  { id: 'sandbox', name: 'Agent 沙箱', tag: '不可信代码，扔进一次性沙箱。', h: 4.6 },
  { id: 'boxes', name: 'Boxes', tag: '线程负责造，box 负责长期跑。', h: 9 },
  { id: 'config', name: 'Agent 配置', tag: '技能、规则、模型，点点表单就生效。', h: 10 },
  { id: 'security', name: '安全边界', tag: '钥匙留在服务器，机器里只有假的。', h: 7 },
  { id: 'assistant', name: '全局助手', tag: '一个有自己电脑的助手，替你开线程、盯进度。', h: 7.5 },
  { id: 'mainline', name: '主线与后台研究', tag: '不用你问，它替你盯着。', h: 15 },
  { id: 'inbox', name: '收件箱与 ⌘K', tag: '它在等你什么，行里直接写着。', h: 5 },
  { id: 'clients', name: '全端客户端', tag: '浏览器、桌面、手机、终端，无缝切换。', h: 8 },
];
