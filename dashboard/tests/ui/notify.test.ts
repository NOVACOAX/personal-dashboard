import { vi } from 'vitest'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('vue-sonner', () => ({ toast }))

const { notify, errorText } = await import('../../app/utils/notify')

beforeEach(() => { toast.success.mockClear(); toast.error.mockClear() })

describe('notify', () => {
  test('ok shows a success toast', () => {
    notify('ok', 'Saved')
    expect(toast.success).toHaveBeenCalledWith('Saved', expect.anything())
    expect(toast.error).not.toHaveBeenCalled()
  })

  test('error shows an error toast', () => {
    notify('error', 'x')
    expect(toast.error).toHaveBeenCalledWith('x', expect.anything())
    expect(toast.success).not.toHaveBeenCalled()
  })

  test('without undo there is no action', () => {
    notify('ok', 'Saved')
    expect(toast.success.mock.calls[0]![1].action).toBeUndefined()
  })

  test('undo adds an Undo action that runs it', () => {
    const undo = vi.fn()
    notify('ok', 'Deleted', { undo })
    const opts = toast.success.mock.calls[0]![1]
    expect(opts.action).toEqual({ label: 'Undo', onClick: expect.any(Function) })
    opts.action.onClick()
    expect(undo).toHaveBeenCalledOnce()
  })
})

describe('toast duration', () => {
  test('an undo toast stays 8 s so Undo can be clicked; a plain one keeps the default', () => {
    notify('ok', 'Deleted', { undo: () => {} })
    expect(toast.success.mock.calls[0]![1].duration).toBe(8000)
    notify('error', 'Saved')
    expect(toast.error.mock.calls[0]![1].duration).toBeUndefined()
  })
})

describe('errorText', () => {
  test('the H3 error message the server sent wins', () => {
    expect(errorText({ data: { statusMessage: 'No such book' }, statusMessage: 'Not Found', message: '[GET] 404' })).toBe('No such book')
  })
  test('statusMessage', () => { expect(errorText({ statusMessage: 'No such book' })).toBe('No such book') })
  test('data.message', () => { expect(errorText({ data: { message: 'm' } })).toBe('m') })
  test('an Error', () => { expect(errorText(new Error('e'))).toBe('e') })
  test('a string', () => { expect(errorText('s')).toBe('s') })
  test('nothing useful still gives text', () => { expect(errorText(null)).toBe('Something went wrong') })
})
