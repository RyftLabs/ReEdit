import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource-variable/space-grotesk/wght.css'
import '@fontsource-variable/playfair-display/wght.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '@fontsource-variable/bricolage-grotesque/wght.css'
import '@fontsource-variable/syne/wght.css'
import '@fontsource-variable/unbounded/wght.css'
import '@fontsource-variable/cormorant-garamond/wght.css'
import '@fontsource-variable/archivo/wght.css'
import '@fontsource-variable/fraunces/index.css'
import '@fontsource-variable/dm-sans/wght.css'
import '@fontsource-variable/oswald/wght.css'
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/lora/wght.css'
import '@fontsource-variable/caveat/wght.css'
import '@fontsource/bebas-neue/latin-400.css'
import '@fontsource/anton/latin-400.css'
import './styles/base.css'
import './styles/home.css'
import './styles/tools.css'
import './styles/editor.css'
import './styles/director.css'
import './styles/chat.css'
import './styles/motion.css'
import './styles/studio.css'
import './styles/settings.css'
import './styles/companions.css'
import App from './App'
import { hydrateEditor } from './editor/store'

const boot = () => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

// Restore the local cut before the first paint so a reload never flashes an
// empty timeline over a project that is about to come back.
void hydrateEditor().finally(boot)
