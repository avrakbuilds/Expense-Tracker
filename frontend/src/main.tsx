import './lib/zod-config'
import { StrictMode } from 'react'
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Link } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { ThemeProvider } from '@/context/theme-provider'
import { ApiError } from '@/lib/api'
import { ME } from '@/lib/queries'
import { AppLayout } from '@/components/layout'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from '@/pages/auth'
import { BudgetsPage } from '@/pages/budgets'
import { CategoriesPage } from '@/pages/categories'
import { ExpensesPage } from '@/pages/expenses'
import { ProfilePage } from '@/pages/profile'
import './styles/index.css'

const client = new QueryClient({
  queryCache: new QueryCache({
    // An expired session shows up as a 401 on any request; this sends the user to the login page.
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401)
        client.setQueryData(ME, null)
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Trying again only helps when the server was unreachable or failed.
      retry: (count, error) =>
        count < 2 &&
        error instanceof ApiError &&
        (error.status === 0 || error.status >= 500),
    },
  },
})

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      {
        index: true,
        // Loaded on demand because the chart library is most of the bundle.
        lazy: async () => ({
          Component: (await import('@/pages/dashboard')).DashboardPage,
        }),
      },
      { path: 'expenses', element: <ExpensesPage /> },
      { path: 'budgets', element: <BudgetsPage /> },
      { path: 'categories', element: <CategoriesPage /> },
      { path: 'profile', element: <ProfilePage /> },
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
    HydrateFallback: () => null,
  },
  { path: 'login', element: <LoginPage /> },
  { path: 'register', element: <RegisterPage /> },
  { path: 'forgot-password', element: <ForgotPasswordPage /> },
  { path: 'reset-password', element: <ResetPasswordPage /> },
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
