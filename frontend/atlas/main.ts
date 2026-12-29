import { createApp } from 'vue'
import Workbench from './Workbench.vue'
import './atlas.css'

// Only run inside a sandboxed frame with an opaque origin. This page has
// no bridge to the host, account services, clipboard or browser storage.
const root = document.getElementById('atlas')!
if (window.self === window.top || window.origin !== 'null') {
  root.textContent = '请从已登录的应用入口打开隔离工作区。'
} else {
  const app = createApp(Workbench)
  // Dragging a URL or another file here must not navigate the workspace.
  for (const type of ['drop', 'dragover', 'dragstart']) {
    document.addEventListener(type, event => event.preventDefault())
  }
  document.addEventListener('submit', event => event.preventDefault(), true)
  app.config.errorHandler = () => {
    root.textContent = '工作区遇到错误，请关闭后重新打开。'
  }
  app.mount(root)
  window.addEventListener('pagehide', () => {
    app.unmount()
    root.replaceChildren()
  }, { once: true })
}
