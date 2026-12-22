/** 凭据代理：左边是机器里看得到的，右边是上游收到的，中间那块碑是控制面。输入只留在页面里。 */
import { $ } from './dom';

const mask = (s: string): string => (s.length <= 8 ? '•'.repeat(s.length) : `${s.slice(0, 4)}${'•'.repeat(Math.min(s.length - 8, 12))}${s.slice(-4)}`);
function ph(s: string): string {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return `oryn-ph-${(h >>> 0).toString(16).padStart(8, '0')}`;
}
export function mountGate(): HTMLElement {
  const host = $('#gate');
  host.innerHTML = `
    <div class="side"><h3>Agent 的机器里</h3><pre><i>POST</i> /v1/messages\n<i>authorization:</i> Bearer <mark data-ph></mark></pre><pre class="back"><i>200</i> 回显的密钥\n<mark data-ph></mark></pre></div>
    <div class="pillar"><span>控制面</span></div>
    <div class="side up"><h3>上游收到的</h3><pre><i>POST</i> /v1/messages\n<i>authorization:</i> Bearer <mark class="real" data-real></mark></pre><pre class="back"><i>200</i> 回显的密钥\n<mark class="real" data-real></mark></pre></div>
    <label class="try">编一个假密钥试试<input id="gate-in" value="sk-demo-9f27c1a84b" maxlength="40" autocomplete="off" spellcheck="false" /></label>`;
  const input = $<HTMLInputElement>('#gate-in');
  const paint = () => {
    const s = input.value.trim();
    host.querySelectorAll('[data-ph]').forEach(n => { n.textContent = s ? ph(s) : '（空）'; });
    host.querySelectorAll('[data-real]').forEach(n => { n.textContent = s ? mask(s) : '（空）'; });
  };
  input.addEventListener('input', paint);
  paint();
  return $('.pillar', host);
}
