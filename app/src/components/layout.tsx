import {
  ChartColumn,
  LayoutDashboard,
  PiggyBank,
  ReceiptText,
  Repeat,
  Settings,
  Tags,
} from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useOtherWindows } from '@/lib/queries'
import { BackupReminder } from '@/components/backup-reminder'
import { SkipToMain } from '@/components/skip-to-main'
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
  { to: '/repeating', label: 'Repeating', icon: Repeat },
  { to: '/budgets', label: 'Budgets', icon: PiggyBank },
  { to: '/categories', label: 'Categories', icon: Tags },
]

function Brand() {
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

export function AppLayout() {
  useOtherWindows()
  return (
    <SidebarProvider
      className='bg-sidebar'
      defaultOpen={localStorage.getItem('sidebar') !== 'false'}
    >
      <SkipToMain />
      <AppSidebar />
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
          <BackupReminder />
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}

function AppSidebar() {
  const { pathname } = useLocation()
  const { setOpenMobile } = useSidebar()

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
              tooltip='Settings'
              isActive={pathname === '/settings'}
              className='max-md:h-11'
            >
              <NavLink to='/settings' onClick={() => setOpenMobile(false)}>
                <Settings aria-hidden />
                <span>Settings</span>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
