import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main className='p-6'>
      <h1 className='text-2xl font-semibold tracking-tight'>Expense Tracker</h1>
    </main>
  </StrictMode>
)
