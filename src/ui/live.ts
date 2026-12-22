/** 真的工作台：五个界面先给截图，点了才加载 iframe；收起后回到截图。 */
import { $ } from './dom';

/** route 对应 public/product/manifest.json 里同名截图的路由 */
const VIEWS = [
  { shot: 'workbench', name: '线程', route: '/t/T-0193a1b2-0000-7000-8000-00000000a001', alt: '线程页：左侧是按项目分组的线程，中间是正在运行的并发唤醒测试，右侧是这台机器的 CPU、内存、上下文与待办。' },
  { shot: 'assistant', name: '全局助手', route: '/assistant/T-0193a1b2-0000-7000-8000-00000000b011', alt: '全局助手：中间是主线对话，右侧「现场」列出等你处理、进行中和今天完成的事。' },
  { shot: 'room', name: 'Bot 群聊', route: '/assistant/rooms/room_01JDROOMLAUNCH000000000001', alt: 'Bot 群聊：研究员、写手和全局助手在同一个房间里对齐发布说明，确认卡等主人批准。' },
  { shot: 'canvas', name: '设计画布', route: '/artifacts/art_01JDREADMEVARIANTS00000000', alt: '设计画布：同一屏的三版设计并排，每版都能选定。' },
  { shot: 'boxes', name: 'Boxes', route: '/boxes/box_01JDBX00000000000WORKBENCH', alt: 'box 页：三个常驻应用各有地址，下方是部署记录，右侧是用量。' },
];
const IDLE = '点开后是用演示数据运行的完整界面，不需要注册。';

export function mountLive(): HTMLElement {
  const box = $('#live'), img = $<HTMLImageElement>('img', box), note = $('#live-note'), tabs = $('#live-tabs');
  const open = $<HTMLButtonElement>('#live-open'), label = open.querySelector('span')!;
  const small = matchMedia('(max-width: 820px)');
  const idle = () => (small.matches ? '在新页面打开' : '打开真的工作台');
  let at = 0;
  let frame: HTMLIFrameElement | null = null;
  const src = () => `/product/live/index.html?theme=dark&route=${encodeURIComponent(VIEWS[at]!.route)}${small.matches ? '&sidebar=0' : ''}`;

  tabs.innerHTML = VIEWS.map((v, i) => `<button type="button" role="radio" aria-checked="${!i}" tabindex="${i ? -1 : 0}">${v.name}</button>`).join('');
  const buttons = [...tabs.querySelectorAll('button')];
  const pick = (i: number, focus = false) => {
    if (focus) buttons[i]!.focus();
    if (i === at) return;
    at = i;
    buttons.forEach((b, k) => { b.setAttribute('aria-checked', String(k === i)); b.tabIndex = k === i ? 0 : -1; });
    img.src = `/product/${VIEWS[i]!.shot}-dark.webp`;
    img.alt = VIEWS[i]!.alt;
    if (frame) frame.src = src();
  };
  buttons.forEach((b, i) => {
    b.addEventListener('click', () => pick(i));
    b.addEventListener('pointerenter', () => { new Image().src = `/product/${VIEWS[i]!.shot}-dark.webp`; }, { once: true });
    b.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); pick((i + d + VIEWS.length) % VIEWS.length, true); }
    });
  });
  label.textContent = idle();
  small.addEventListener('change', () => { label.textContent = idle(); });

  open.addEventListener('click', () => {
    if (small.matches) { window.open(src(), '_blank', 'noopener'); return; }
    if (frame) return;
    open.setAttribute('aria-busy', 'true');
    label.textContent = '正在启动…';
    frame = document.createElement('iframe');
    frame.title = 'Oryn 工作台（演示数据）';
    frame.src = src();
    frame.addEventListener('load', () => {
      box.classList.add('is-live');
      open.hidden = true;
      note.innerHTML = '随便点，刷新后恢复原样。演示里没有带上 PDF、Office 等文件预览。<button type="button" class="link">收起</button>';
      note.querySelector('button')!.addEventListener('click', close);
    });
    box.append(frame);
  });
  function close(): void {
    frame?.remove(); frame = null;
    box.classList.remove('is-live');
    open.hidden = false;
    open.removeAttribute('aria-busy');
    label.textContent = idle();
    note.textContent = IDLE;
    open.focus();
  }
  return box;
}
