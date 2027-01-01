import './lib/zod-config'
import './lib/install'
import { lazy, StrictMode, Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { ThemeProvider } from '@/context/theme-provider'
import { startOffline } from '@/lib/offline'
import { AppLayout } from '@/components/layout'
import { EmptyState, ErrorState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { BudgetsPage } from '@/pages/budgets'
import { CategoriesPage } from '@/pages/categories'
import { ExpensesPage } from '@/pages/expenses'
import { RepeatingPage } from '@/pages/repeating'
import { SettingsPage } from '@/pages/settings'
import './styles/index.css'

const client = new QueryClient({
  defaultOptions: {
    // The data is on this device: it only changes through the app, and never needs a connection.
    queries: { staleTime: Infinity, retry: false, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
})

// Loaded on demand because the chart library is most of the bundle. React's lazy and not the route's,
// because a route that fails to load shows an empty screen instead of its errorElement.
// eslint-disable-next-line react-refresh/only-export-components -- the entry file exports nothing
const DashboardPage = lazy(async () => ({
  default: (await import('@/pages/dashboard')).DashboardPage,
}))

// Instead of React Router's own page, which is meant for developers.
const crashed = (
  <ErrorState
    error={new Error('This screen could not be shown. Reload to try again.')}
    retry={() => location.reload()}
  />
)

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    errorElement: crashed,
    children: [
      {
        index: true,
        element: (
          <Suspense>
            <DashboardPage />
          </Suspense>
        ),
        errorElement: crashed,
      },
      { path: 'expenses', element: <ExpensesPage /> },
      { path: 'repeating', element: <RepeatingPage /> },
      { path: 'budgets', element: <BudgetsPage /> },
      { path: 'categories', element: <CategoriesPage /> },
      { path: 'settings', element: <SettingsPage /> },
      {
        path: '*',
        element: (
          <EmptyState
            title='Page not found'
            action={
              <Button asChild>
                <Link to='/'>Go to the dashboard</Link>
              </Button>
            }
          >
            The address may be mistyped, or the page has moved.
          </EmptyState>
        ),
      },
    ],
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <RouterProvider router={router} />
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>
)
startOffline()
