import "@fontsource-variable/archivo/wdth.css";
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import TvApp from './TvApp.jsx'

const isTv = navigator.userAgent.includes('SerieInfoTV') ||
  new URLSearchParams(window.location.search).has('tv')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isTv ? <TvApp /> : <App />}
  </StrictMode>,
)