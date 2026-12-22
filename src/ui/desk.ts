/** 远程桌面：Agent 的光标自己动，走到验证码停下；你接管、输入、交还，它把剩下的做完。 */
import { $, Spring, type Frame } from './dom';

type Mode = 'agent' | 'ask' | 'user' | 'back' | 'done';
const TEXT: Record<Mode, string> = {
  agent: 'Agent 操作中', ask: '需要你在桌面上操作：输入验证码', user: '你已接管', back: 'Agent 操作中', done: '部署完成，桌面已空闲',
};

export function mountDesk(): { el: HTMLElement; frame: (f: Frame) => void } {
  const el = $('#desk');
  el.innerHTML = `
    <div class="desk-bar" data-mode="agent"><i></i><span aria-live="polite">Agent 操作中</span><button type="button" class="btn small" id="tk-btn">接管</button></div>
    <div class="desk-screen">
      <div class="site">
        <div class="tab">控制台登录</div>
        <form autocomplete="off" novalidate>
          <label>账号<input type="text" readonly tabindex="-1" id="tk-user" /></label>
          <label>验证码<input id="tk-input" inputmode="numeric" maxlength="7" placeholder="6 位数字" disabled /></label>
          <button type="submit" id="tk-login" tabindex="-1">登录</button>
          <p id="tk-msg" role="status"></p>
        </form>
        <div class="site-done"><b>v2.3 已上线</b><span>3 个实例，健康检查全部通过</span><button type="button" class="link" id="tk-again">再演示一次</button></div>
      </div>
      <svg class="cursor" viewBox="0 0 20 24" aria-hidden="true"><path d="M2 1.5 17.6 13l-7.2 1-3.9 6.6z"/></svg>
    </div>`;
  const bar = $('.desk-bar', el), say = $('span', bar), btn = $<HTMLButtonElement>('#tk-btn');
  const user = $<HTMLInputElement>('#tk-user'), input = $<HTMLInputElement>('#tk-input'), login = $<HTMLButtonElement>('#tk-login');
  const msg = $('#tk-msg'), site = $('.site', el), cursor = $('.cursor', el) as unknown as SVGElement, phone = $('#tk-phone');
  const code = $('#tk-code').textContent!.replace(/\D/g, '');
  const cx = new Spring(0.8, 0.8, 5), cy = new Spring(0.85, 0.85, 5);
  let mode: Mode = 'agent', t = 0;
  const NAME = 'ops@oryn-demo';

  function go(m: Mode): void {
    mode = m; t = 0;
    bar.dataset['mode'] = m;
    say.textContent = TEXT[m];
    btn.hidden = m === 'done' || m === 'back';
    btn.textContent = m === 'user' ? '交还' : '接管';
    input.disabled = m !== 'user';
    site.classList.toggle('is-done', m === 'done');
    phone.classList.toggle('is-on', m === 'ask' || m === 'user');
    if (m === 'user') input.focus({ preventScroll: true });
    if (m === 'agent') { input.value = ''; user.value = ''; msg.textContent = ''; }
  }
  const ok = () => input.value.replace(/\D/g, '') === code;
  function giveBack(): void {
    if (ok()) go('back');
    else { msg.textContent = '验证码在左边的手机通知里。'; input.focus({ preventScroll: true }); }
  }
  btn.addEventListener('click', () => (mode === 'user' ? giveBack() : go('user')));
  input.addEventListener('input', () => { msg.textContent = ''; if (ok()) { msg.textContent = '对了，点「交还」让它继续。'; btn.classList.add('nudge'); } else btn.classList.remove('nudge'); });
  $('form', el).addEventListener('submit', e => { e.preventDefault(); if (mode === 'user') giveBack(); });
  $('#tk-again').addEventListener('click', () => go('agent'));

  const aim = (target: HTMLElement, dx = 0.5) => {
    const a = target.getBoundingClientRect(), b = cursor.parentElement!.getBoundingClientRect();
    if (b.width) { cx.to = (a.left + a.width * dx - b.left) / b.width; cy.to = (a.top + a.height * 0.55 - b.top) / b.height; }
  };
  go('agent');
  return {
    el,
    frame: f => {
      if (f.seen < 0.35) return;
      t += f.dt;
      if (mode === 'agent') {
        aim(t < 2.4 ? user : input, 0.3);
        user.value = NAME.slice(0, Math.max(0, Math.floor((t - 0.9) * 11)));
        if (t > 3.6) go('ask');
      } else if (mode === 'back') {
        aim(login);
        if (t > 1.5) go('done');
      }
      cx.step(f.dt); cy.step(f.dt);
      cursor.style.transform = `translate(${(cx.x * cursor.parentElement!.clientWidth).toFixed(1)}px,${(cy.x * cursor.parentElement!.clientHeight).toFixed(1)}px)`;
      cursor.style.opacity = mode === 'user' ? '0.25' : '1';
    },
  };
}
