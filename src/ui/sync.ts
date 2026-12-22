/** 三块屏幕一条线程：在终端里发一句，三处同时出现。 */
import { $ } from './dom';

const REPLY = '收到。改完会在这条线程里告诉你。';
export function mountSync(): void {
  const host = $('#sync');
  host.innerHTML = `
    <div class="scr term"><header>oryn thread attach</header><div class="feed"></div><form><label class="sr" for="sync-in">给 Agent 发一句话</label><span aria-hidden="true">›</span><input id="sync-in" maxlength="60" autocomplete="off" value="顺便把重试次数改成 5" /><button type="submit">发送</button></form></div>
    <div class="scr web"><header>修 git 代理的 403</header><div class="feed" aria-live="polite"></div></div>
    <div class="scr hand"><header>修 git 代理的 403</header><div class="feed"></div></div>`;
  const feeds = [...host.querySelectorAll<HTMLElement>('.feed')], input = $<HTMLInputElement>('#sync-in');
  const push = (who: 'me' | 'ai', text: string) => feeds.forEach(f => {
    const p = document.createElement('p');
    p.className = who; p.textContent = text;
    f.append(p);
    while (f.children.length > 5) f.firstElementChild!.remove();
  });
  push('me', '推送时偶尔 403，查一下');
  push('ai', '令牌在重定向后丢了。已修，测试通过，PR 开好了。');
  $('form', host).addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    push('me', text);
    setTimeout(() => push('ai', REPLY), 900);
  });
}
