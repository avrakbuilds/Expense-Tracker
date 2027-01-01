import {
  ChartColumn,
  LayoutDashboard,
  LogOut,
  PiggyBank,
  ReceiptText,
  Settings,
  Tags,
  UserRound,
} from 'lucide-react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { getCookie } from '@/lib/cookies'
import { type User, useMe, useSignedOut } from '@/lib/queries'
import { SkipToMain } from '@/components/skip-to-main'
import { ErrorState } from '@/components/states'
import { ThemeSwitch } from '@/components/theme-switch'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/expenses', label: 'Expenses', icon: ReceiptText },
  { to: '/budgets', label: 'Budgets', icon: PiggyBank },
  { to: '/categories', label: 'Categories', icon: Tags },
]

export function Brand() {
  return (
    <span className='flex items-center gap-2 font-semibold tracking-tight'>
      <span className='flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground'>
        <ChartColumn aria-hidden className='size-4' />
      </span>
      <span className='group-data-[collapsible=icon]:hidden'>
        Expense Tracker
      </span>
    </span>
  )
}

/** Everything behind the login. */
export function AppLayout() {
  const me = useMe()
  const location = useLocation()

  if (me.error)
    return (
      <main className='mx-auto max-w-md p-6'>
        <ErrorState error={me.error} retry={() => me.refetch()} />
      </main>
    )
  if (me.data === undefined)
    return (
      <p role='status' className='sr-only'>
        Loading
      </p>
    )
  if (me.data === null)
    return (
      <Navigate
        to='/login'
        replace
        state={{ from: location.pathname + location.search }}
      />
    )

  return (
    <SidebarProvider
      className='bg-sidebar'
      defaultOpen={getCookie('sidebar_state') !== 'false'}
    >
      <SkipToMain />
      <AppSidebar user={me.data} />
      <SidebarInset>
        <header className='sticky top-0 z-40 flex h-14 items-center justify-between bg-sidebar px-page'>
          <SidebarTrigger className='-ms-2 size-9' />
          <ThemeSwitch />
        </header>
        <main
          id='content'
          tabIndex={-1}
          className='mx-auto flex w-full max-w-6xl flex-col gap-page p-page outline-none'
        >
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}

function AppSidebar({ user }: { user: User }) {
  const { pathname } = useLocation()
  const { setOpenMobile } = useSidebar()
  const signedOut = useSignedOut()
  const logout = useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSuccess: signedOut,
    onError: (error) => toast.error(error.message),
  })

  return (
    <Sidebar collapsible='icon' className='border-e-0!'>
      <SidebarHeader className='h-14 justify-center'>
        <Brand />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <nav aria-label='Main'>
            <SidebarMenu>
              {NAV.map(({ to, label, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton
                    asChild
                    tooltip={label}
                    isActive={pathname === to}
                    className='max-md:h-11'
                  >
                    <NavLink to={to} end onClick={() => setOpenMobile(false)}>
                      <Icon aria-hidden />
                      <span>{label}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              tooltip={user.desktop ? 'Settings' : 'Profile'}
              isActive={pathname === '/profile'}
              className={user.desktop ? 'max-md:h-11' : 'h-12'}
            >
              <NavLink to='/profile' onClick={() => setOpenMobile(false)}>
                {user.desktop ? (
                  <>
                    <Settings aria-hidden />
                    <span>Settings</span>
                  </>
                ) : (
                  <>
                    <UserRound aria-hidden />
                    <span className='grid leading-tight'>
                      <span className='truncate font-medium'>
                        {user.username}
                      </span>
                      <span className='text-xs opacity-80'>Profile</span>
                    </span>
                  </>
                )}
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {!user.desktop && (
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip='Log out'
                className='max-md:h-11'
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                <LogOut aria-hidden />
                <span>Log out</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
