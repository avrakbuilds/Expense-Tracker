import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { type CategoryView } from '@/lib/data'
import { showFormErrors } from '@/lib/form-errors'
import { useCategories, useWrite } from '@/lib/queries'
import { deleteCategory, saveCategory } from '@/lib/store'
import {
  Field,
  FormError,
  PageHeader,
  SubmitButton,
} from '@/components/controls'
import { DeleteDialog } from '@/components/delete-dialog'
import { EmptyState, QueryView } from '@/components/states'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'

export function CategoriesPage() {
  const categories = useCategories()
  const [editing, setEditing] = useState<CategoryView | 'new'>()
  const [deleting, setDeleting] = useState<CategoryView>()

  return (
    <>
      <PageHeader title='Categories'>
        <Button onClick={() => setEditing('new')}>
          <Plus aria-hidden /> Add category
        </Button>
      </PageHeader>

      <QueryView query={categories}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title='No categories'>
              Every expense needs a category. Add one to get started.
            </EmptyState>
          ) : (
            <ul className='divide-y rounded-lg border bg-card'>
              {list.map((c) => (
                <li
                  key={c.id}
                  className='flex items-center gap-2 py-2 ps-page pe-2 sm:pe-4'
                >
                  <span className='min-w-0 flex-1 truncate text-sm font-medium'>
                    {c.name}
                  </span>
                  {c.expenseCount > 0 && (
                    <Button variant='link' size='sm' asChild>
                      <Link to={`/expenses?categoryId=${c.id}`}>
                        {c.expenseCount}{' '}
                        {c.expenseCount === 1 ? 'expense' : 'expenses'}
                      </Link>
                    </Button>
                  )}
                  <Button
                    variant='ghost'
                    size='icon'
                    aria-label={`Rename ${c.name}`}
                    onClick={() => setEditing(c)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant='ghost'
                    size='icon'
                    aria-label={`Delete ${c.name}`}
                    onClick={() => setDeleting(c)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>

      {editing && (
        <CategoryDialog
          category={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      )}
      {deleting && (
        <DeleteDialog
          remove={() => deleteCategory(deleting.id)}
          title={`Delete ${deleting.name}?`}
          description='Its budgets are deleted too. A category that has expenses cannot be deleted.'
          onClose={() => setDeleting(undefined)}
        />
      )}
    </>
  )
}

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a name.')
    .max(50, 'Use at most 50 characters.'),
})

function CategoryDialog({
  category,
  onClose,
}: {
  category?: CategoryView
  onClose: () => void
}) {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name: category?.name ?? '' },
  })
  const save = useWrite((name: string) => saveCategory(name, category?.id))
  const submit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync(values.name)
      toast.success(category ? 'Category renamed' : 'Category added')
      onClose()
    } catch (error) {
      showFormErrors(form, error)
    }
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {category ? 'Rename category' : 'Add category'}
          </DialogTitle>
          <DialogDescription className='sr-only'>
            Names must be different from each other.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} noValidate className='grid gap-4'>
            <FormError />
            <Field
              name='name'
              label='Name'
              render={(field) => <Input autoFocus {...field} />}
            />
            <DialogFooter>
              <Button type='button' variant='outline' onClick={onClose}>
                Cancel
              </Button>
              <SubmitButton>{category ? 'Save' : 'Add category'}</SubmitButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
