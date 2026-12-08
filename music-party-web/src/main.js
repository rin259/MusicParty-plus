import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { getThemeRuntime } from './logic/themeRuntime.js'
import './style.css'
import App from './App.vue'

const pinia = createPinia()
const app = createApp(App)

// 手机上验外观用：?theme=<id> 在 bootstrap 之后、挂载之前写进偏好（走 save，
// 不碰自定义色与模式）。放这里而不是 bootstrap，是因为 bootstrap 在首屏前跑、
// 存读要多一次往返，而外观类的补挂本来就要重渲染一次。
const previewAppearance = new URLSearchParams(location.search).get('theme');
if (previewAppearance) {
    const runtime = getThemeRuntime();
    runtime.save({ ...runtime.getSnapshot().appearance, appearance: previewAppearance });
}

// SPA 自己管理滚动：刷新/回退时不要浏览器擅自恢复到上一次位置，
// 那会让 room select 打开时停在页面中段（一次明显的上下跳）。
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'

app.use(pinia)
app.mount('#app')

/*
 * 禁用态钩子。
 *
 * 配色走 CSS 变量，:disabled 上的 background-color 盖不过 :hover/:focus 与
 * 带 important 的修饰规则，混合态容易卡在「又像能按又像不能按」。这里只把
 * disabled 反映成一个 data-state 属性，外观层用属性选择器统一处理。
 */
const reflect = (el) => {
    if (!el.matches?.('button, [role="button"], input')) return;
    if (el.disabled) el.setAttribute('data-state', 'disabled');
    else el.removeAttribute('data-state');
};
const observer = new MutationObserver((records) => {
    for (const record of records) if (record.target.nodeType === 1) reflect(record.target);
});
observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
// 首屏就有禁用按钮，但那些不会有 mutation 记录，先扫一次
new MutationObserver(() => document.querySelectorAll('button,input').forEach(reflect))
    .observe(document.body, { childList: true, subtree: true });
