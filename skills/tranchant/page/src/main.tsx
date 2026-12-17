import { createRoot } from 'react-dom/client'
import App from './App'
import { HomeView } from './HomeView'
import { PAGE_CSS } from './styles'

function mount() {
  const root = document.getElementById('root')
  if (!root) return
  const style = document.createElement('style')
  style.textContent = PAGE_CSS
  document.head.append(style)
  // home.mjs's shell marks the home: Tranchant opened on no review.
  createRoot(root).render(root.dataset['mode'] === 'home' ? <HomeView /> : <App />)
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, { once: true })
} else mount()
